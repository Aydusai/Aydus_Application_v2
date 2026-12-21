"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser, audit } from "@/lib/core";
import { kycSchema } from "@/lib/kyc";
import { encryptKyc } from "@/lib/secret-box";
import { putKycFile, deleteKycFile, kycFileProblem, type KycKind } from "@/lib/storage";
import { lookupIfsc } from "@/lib/ifsc";
import { asksForKyc } from "@/lib/kyc-status";

type Result = { ok: boolean; message?: string };

const KYC_FILES: KycKind[] = ["aadhaar", "pan", "photo"];
const KYC_FIELDS = ["aadhaarNumber", "panNumber", "uan", "bankName", "accountNumber", "accountNumberConfirm", "ifsc", "branchName",
  "emergency1Name", "emergency1Relation", "emergency1Phone", "emergency2Name", "emergency2Relation", "emergency2Phone"] as const;
const formText = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v : ""; };
const formFile = (f: FormData, k: string) => { const v = f.get(k); return v instanceof File ? v : null; };

/**
 * A signed-in employee fills in their own KYC (people who joined before the
 * intake link collected it). Same checks, same storage and the same
 * EmployeeKyc record as the intake link. Only ever creates: if a KYC is
 * already on file it is left exactly as it is.
 */
export async function submitMyKycAction(form: FormData): Promise<Result> {
  const me = await requireUser();
  if (!asksForKyc(me)) return { ok: false, message: "KYC isn't needed for this login." };
  if (await prisma.employeeKyc.findUnique({ where: { userId: me.id }, select: { id: true } })) {
    return { ok: false, message: "Your KYC is already on file. To change something, ask an admin." };
  }

  const parsed = kycSchema.safeParse(Object.fromEntries(KYC_FIELDS.map((k) => [k, formText(form, k)])));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check your KYC details." };
  const kyc = parsed.data;
  for (const kind of KYC_FILES) {
    const problem = kycFileProblem(kind, formFile(form, kind));
    if (problem) return { ok: false, message: problem };
  }
  const ifsc = await lookupIfsc(kyc.ifsc);
  if (ifsc.status === "notfound") {
    return { ok: false, message: "That IFSC doesn't match any bank branch. Check it on your cheque book or bank app." };
  }

  const person = await prisma.user.findUnique({ where: { id: me.id }, select: { name: true, email: true } });
  const personName = person?.name?.trim() || person?.email || "employee";

  // Documents go to the private bucket first; if saving the record fails they are removed again.
  const folder = randomBytes(12).toString("base64url");
  const stored: Partial<Record<KycKind, { key: string; fileName: string }>> = {};
  const discardUploads = () => Promise.all(Object.values(stored).map((f) => deleteKycFile(f!.key)));
  const puts = await Promise.all(KYC_FILES.map(async (kind) => {
    const file = formFile(form, kind)!;
    const put = await putKycFile({
      folder, kind, bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type, originalName: file.name, personName,
    });
    if (put.ok) stored[kind] = { key: put.key, fileName: put.fileName };
    return put;
  }));
  const failedPut = puts.find((x) => !x.ok);
  if (failedPut && !failedPut.ok) {
    await discardUploads();
    // Storage's own wording speaks to someone on the joining link.
    const message = /whoever sent you this link/i.test(failedPut.message) ? "Document storage isn't set up yet. Please tell an admin." : failedPut.message;
    return { ok: false, message };
  }

  try {
    await prisma.employeeKyc.create({
      data: {
        userId: me.id,
        aadhaarNumber: encryptKyc(kyc.aadhaarNumber),
        panNumber: encryptKyc(kyc.panNumber),
        uan: kyc.uan ? encryptKyc(kyc.uan) : null,
        bankName: kyc.bankName,
        accountNumber: encryptKyc(kyc.accountNumber),
        ifsc: kyc.ifsc,
        branchName: kyc.branchName,
        emergency1Name: kyc.emergency1Name, emergency1Relation: kyc.emergency1Relation, emergency1Phone: kyc.emergency1Phone,
        emergency2Name: kyc.emergency2Name, emergency2Relation: kyc.emergency2Relation, emergency2Phone: kyc.emergency2Phone,
        aadhaarFileKey: stored.aadhaar!.key, aadhaarFileName: stored.aadhaar!.fileName,
        panFileKey: stored.pan!.key, panFileName: stored.pan!.fileName,
        photoFileKey: stored.photo!.key, photoFileName: stored.photo!.fileName,
      },
    });
  } catch (e) {
    await discardUploads();
    // Submitted twice at once (another tab): the first one is kept.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, message: "Your KYC is already on file. To change something, ask an admin." };
    }
    console.error("[kyc] self-submit failed:", e);
    return { ok: false, message: "Couldn't save your KYC. Please try again." };
  }

  await audit({ actorId: me.id, actorEmail: me.email ?? null, action: "user.kyc_submitted", target: me.email ?? me.id }).catch(() => {});
  revalidatePath("/dashboard");
  revalidatePath(`/admin/employees/${me.id}`);
  return { ok: true };
}
