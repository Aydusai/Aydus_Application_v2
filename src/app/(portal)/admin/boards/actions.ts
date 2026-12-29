"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, isAdminAccess } from "@/lib/core";

type Result = { ok: boolean; message?: string };

async function adminOrNull() {
  const user = await requireUser();
  return isAdminAccess(user) ? user : null;
}

async function personalBoard(boardId: string) {
  if (typeof boardId !== "string" || !boardId) return null;
  return prisma.board.findFirst({
    where: { id: boardId, type: "DEFAULT" },
    select: { id: true, ownerId: true, owner: { select: { name: true, email: true } } },
  });
}

/** Admins: make someone's personal board private (only them and the people given access) or open to team access again. */
export async function setBoardPrivateAction(boardId: string, isPrivate: boolean): Promise<Result> {
  const actor = await adminOrNull();
  if (!actor) return { ok: false, message: "Only admins can change who sees a board." };
  const board = await personalBoard(boardId);
  if (!board) return { ok: false, message: "Board not found." };
  await prisma.board.update({ where: { id: board.id }, data: { isPrivate: !!isPrivate } });
  await prisma.auditLog.create({
    data: { actorId: actor.id, actorEmail: actor.email, action: "board.private", target: board.owner?.email ?? board.id, meta: JSON.stringify({ isPrivate: !!isPrivate }) },
  });
  revalidatePath("/", "layout");
  const who = board.owner?.name?.trim() || board.owner?.email || "This";
  return { ok: true, message: isPrivate ? `${who}'s board is private now.` : `${who}'s board is open to team access again.` };
}

/** Admins: the people who may open and edit someone's personal board, whatever their own access. */
export async function setBoardAccessAction(boardId: string, userIds: string[]): Promise<Result> {
  const actor = await adminOrNull();
  if (!actor) return { ok: false, message: "Only admins can change who sees a board." };
  const board = await personalBoard(boardId);
  if (!board) return { ok: false, message: "Board not found." };
  const wanted = Array.from(new Set((Array.isArray(userIds) ? userIds : []).filter((id) => typeof id === "string" && id && id !== board.ownerId))).slice(0, 200);
  const real = await prisma.user.findMany({
    where: { id: { in: wanted }, status: "ACTIVE", deletedAt: null, userType: "EMPLOYEE" },
    select: { id: true, email: true },
  });
  const ids = real.map((u) => u.id);
  await prisma.$transaction([
    prisma.boardMember.deleteMany({ where: { boardId: board.id, userId: { notIn: ids } } }),
    prisma.boardMember.createMany({ data: ids.map((userId) => ({ boardId: board.id, userId })), skipDuplicates: true }),
  ]);
  await prisma.auditLog.create({
    data: { actorId: actor.id, actorEmail: actor.email, action: "board.access", target: board.owner?.email ?? board.id, meta: JSON.stringify({ people: real.map((u) => u.email) }) },
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved who has access." };
}
