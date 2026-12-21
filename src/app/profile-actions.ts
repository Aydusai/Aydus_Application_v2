"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, audit } from "@/lib/core";
import { putAvatar } from "@/lib/storage";
import { AVATAR_TYPES, AVATAR_MAX_UPLOAD_BYTES } from "@/lib/avatar";

type Result = { ok: boolean; message?: string };

/**
 * Your own profile photo, from the side menu. Only ever the signed-in person's
 * own account: there is no user id to pass. The browser has already cropped
 * and shrunk it; the type, size and file signature are checked again here.
 */
export async function setMyPhotoAction(form: FormData): Promise<Result> {
  const me = await requireUser();
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a photo first." };
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) return { ok: false, message: "Photos must be a JPG, PNG or WebP image." };
  if (file.size > AVATAR_MAX_UPLOAD_BYTES) return { ok: false, message: "That photo is too large. Please pick a smaller one." };

  const stored = await putAvatar({ userId: me.id, bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type });
  if (!stored.ok) return stored;
  // The previous photo stays in storage; only the pointer moves.
  await prisma.user.update({ where: { id: me.id }, data: { image: stored.key } });
  await audit({ actorId: me.id, actorEmail: me.email, action: "user.photo_set", target: me.email ?? me.id }).catch(() => {});
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Back to initials. The file itself is kept in storage. */
export async function removeMyPhotoAction(): Promise<Result> {
  const me = await requireUser();
  const before = await prisma.user.findUnique({ where: { id: me.id }, select: { image: true } });
  await prisma.user.update({ where: { id: me.id }, data: { image: null } });
  // The old pointer goes in the audit log, so the photo can be put back.
  await audit({ actorId: me.id, actorEmail: me.email, action: "user.photo_removed", target: me.email ?? me.id, meta: { previous: before?.image ?? null } }).catch(() => {});
  revalidatePath("/", "layout");
  return { ok: true };
}
