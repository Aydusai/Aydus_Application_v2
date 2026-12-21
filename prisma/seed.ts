/**
 * Seed: create roles, permissions, default grants, and the bootstrap super admin.
 * Idempotent - safe to run repeatedly (upserts). Run: `npm run db:seed`.
 */
import { PrismaClient } from "@prisma/client";
import { PERMISSIONS, ROLES, DEFAULT_GRANTS, ADMIN_CORE_KEYS, EMPLOYEE_DEFAULT_PERMISSIONS, defaultBoardName, GOAL_STATUS_BUILTINS, RESERVED_SLUGS } from "../src/lib/core";
import { hashPassword, generateTempPassword } from "../src/lib/password";
import { encryptField, encryptionEnabled, isEncrypted } from "../src/lib/secret-box";
import higgsfieldImport from "./data/higgsfield-import.json";
import sathyaWeeklyGoals from "./data/sathya-weekly-goals-import.json";
import aksharaWeeklyGoals from "./data/akshara-weekly-goals-import.json";
import eveekaWeeklyGoals from "./data/eveeka-weekly-goals-import.json";
import deepakWeeklyGoals from "./data/deepak-weekly-goals-import.json";
import accessCatalog from "./data/access-catalog.json";

const prisma = new PrismaClient();

async function main() {
  // 1) Permissions
  for (const p of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key: p.key },
      update: { label: p.label, description: p.description, category: p.category },
      create: { key: p.key, label: p.label, description: p.description, category: p.category },
    });
  }

  // 2) Roles
  for (const r of ROLES) {
    await prisma.role.upsert({
      where: { name: r.name },
      update: { label: r.label, description: r.description, isSystem: r.isSystem },
      create: { name: r.name, label: r.label, description: r.description, isSystem: r.isSystem },
    });
  }

  const employeeRole = await prisma.role.findUniqueOrThrow({ where: { name: "EMPLOYEE" } });

  // Migrate any users with legacy roles (FOUNDER, HR) to EMPLOYEE
  const legacyRoles = await prisma.role.findMany({
    where: { name: { in: ["FOUNDER", "HR"] } },
  });
  for (const leg of legacyRoles) {
    await prisma.user.updateMany({
      where: { roleId: leg.id },
      data: { roleId: employeeRole.id },
    });
    await prisma.role.delete({ where: { id: leg.id } }).catch(() => {});
  }

  // 3) Default role → permission grants
  for (const [roleName, keys] of Object.entries(DEFAULT_GRANTS)) {
    const role = await prisma.role.findUnique({ where: { name: roleName } });
    if (!role) continue;
    for (const key of keys) {
      const perm = await prisma.permission.findUnique({ where: { key } });
      if (!perm) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
  }

  // 3b) Migrate any EMPLOYEE role-level permissions to per-user grants, so the
  // per-employee permission toggles are fully authoritative (grant AND revoke).
  // Copies first, then removes the role grants - no access is lost. Idempotent.
  const empRolePerms = await prisma.rolePermission.findMany({ where: { roleId: employeeRole.id } });
  if (empRolePerms.length > 0) {
    const empUsers = await prisma.user.findMany({ where: { roleId: employeeRole.id }, select: { id: true } });
    for (const u of empUsers) {
      for (const rp of empRolePerms) {
        await prisma.userPermission.upsert({
          where: { userId_permissionId: { userId: u.id, permissionId: rp.permissionId } },
          update: {},
          create: { userId: u.id, permissionId: rp.permissionId },
        });
      }
    }
    await prisma.rolePermission.deleteMany({ where: { roleId: employeeRole.id } });
    console.log(`✓ Moved ${empRolePerms.length} EMPLOYEE role permission(s) to ${empUsers.length} user grant(s)`);
  }

  // 3c) Admin access now includes Access provisioning (access.manage). Give it
  // to everyone who already reads as Admin (holds every Admin permission).
  // Grant only, never remove. Idempotent.
  const accessManage = await prisma.permission.findUnique({ where: { key: "access.manage" } });
  if (accessManage) {
    const withGrants = await prisma.user.findMany({
      where: { userType: { not: "EXTERNAL" }, userPermissions: { none: { permissionId: accessManage.id } } },
      select: { id: true, userPermissions: { select: { permission: { select: { key: true } } } } },
    });
    const admins = withGrants.filter((u) => {
      const keys = u.userPermissions.map((g) => g.permission.key);
      return ADMIN_CORE_KEYS.every((k) => keys.includes(k));
    });
    if (admins.length > 0) {
      await prisma.userPermission.createMany({
        data: admins.map((u) => ({ userId: u.id, permissionId: accessManage.id })),
        skipDuplicates: true,
      });
      console.log(`✓ Gave Access provisioning to ${admins.length} existing Admin(s)`);
    }
  }

  // 4) Bootstrap super admin (from env)
  const email = (process.env.SUPER_ADMIN_EMAIL || "hi@aydus.co").toLowerCase();
  const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { name: "SUPER_ADMIN" } });
  const joinDate = new Date(process.env.SUPER_ADMIN_JOIN_DATE || "2024-01-01");
  const entitlement = Number(process.env.DEFAULT_ANNUAL_LEAVES || 18);

  const existing = await prisma.user.findUnique({ where: { email } });

  if (!existing) {
    // First-ever seed: set the bootstrap password from SUPER_ADMIN_PASSWORD if
    // provided, otherwise generate a random one and print it in the build logs.
    // Either way the admin must change it on first sign-in.
    const envPass = process.env.SUPER_ADMIN_PASSWORD?.trim();
    const bootstrapPass = envPass && envPass.length >= 8 ? envPass : generateTempPassword();

    await prisma.user.create({
      data: {
        email,
        name: process.env.SUPER_ADMIN_NAME || "Aydus Admin",
        status: "ACTIVE",
        joinDate: isNaN(joinDate.getTime()) ? new Date("2024-01-01") : joinDate,
        annualEntitlement: entitlement,
        roleId: superAdminRole.id,
        passwordHash: hashPassword(bootstrapPass),
        mustChangePassword: true,
      },
    });
    if (!envPass) {
      console.log(`⚠ Super Admin created with a generated temporary password: ${bootstrapPass}`);
      console.log("  Set SUPER_ADMIN_PASSWORD in the environment to control this.");
    }
  } else {
    // Idempotent re-seed on every deploy: keep the account current, but NEVER
    // touch the password (previously this reset it to the default each deploy).
    await prisma.user.update({
      where: { email },
      data: { roleId: superAdminRole.id, status: "ACTIVE" },
    });
  }

  // 5) Personal Kanban boards - every active user gets one "{First}'s Kanban"
  // board (idempotent; never deletable). Backfills existing accounts too.
  const activeUsers = await prisma.user.findMany({
    where: { status: "ACTIVE", userType: { not: "EXTERNAL" } },
    select: { id: true, name: true, email: true },
  });
  let boardsCreated = 0;
  for (const u of activeUsers) {
    const has = await prisma.board.findFirst({ where: { type: "DEFAULT", ownerId: u.id }, select: { id: true } });
    if (has) continue;
    await prisma.board.create({
      data: { name: defaultBoardName(u), type: "DEFAULT", ownerId: u.id, createdById: u.id },
    });
    boardsCreated++;
  }

  // 6) Backfill leave requests created before the monthly-accrual policy, which
  // have no paid/unpaid split recorded. Those were all treated as fully paid, so
  // that's what we record. Idempotent: a genuinely all-unpaid request has
  // unpaidDays > 0 and is left alone, and once backfilled a row no longer matches.
  const needsSplit = await prisma.leaveRequest.findMany({
    where: { paidDays: 0, unpaidDays: 0 },
    select: { id: true, workingDays: true },
  });
  for (const r of needsSplit) {
    await prisma.leaveRequest.update({
      where: { id: r.id },
      data: { paidDays: r.workingDays, unpaidDays: 0 },
    });
  }
  if (needsSplit.length > 0) {
    console.log(`✓ Backfilled paid/unpaid split on ${needsSplit.length} existing leave request(s)`);
  }

  // 6b) Carry single ticket assignees over to the many-assignee join table.
  // Ticket.assignedToId is deprecated but still populated by anything deployed
  // before this release; copying is idempotent, so it's safe to run every build.
  const singleAssigned = await prisma.ticket.findMany({
    where: { assignedToId: { not: null } },
    select: { id: true, assignedToId: true },
  });
  if (singleAssigned.length > 0) {
    const copied = await prisma.ticketAssignee.createMany({
      data: singleAssigned.map((t) => ({ ticketId: t.id, userId: t.assignedToId! })),
      skipDuplicates: true,
    });
    if (copied.count > 0) console.log(`✓ Carried ${copied.count} ticket assignee(s) to the new table`);
  }

  // 6c) Personal goal stars become the shared one. Anything anybody had starred
  // stays starred for the whole space. Idempotent, so it's safe every build.
  const personallyStarred = await prisma.goalStar.findMany({
    select: { goalId: true },
    distinct: ["goalId"],
  });
  if (personallyStarred.length > 0) {
    const promoted = await prisma.goal.updateMany({
      where: { id: { in: personallyStarred.map((g) => g.goalId) }, starred: false },
      data: { starred: true },
    });
    if (promoted.count > 0) console.log(`✓ Carried ${promoted.count} goal star(s) to the shared flag`);
  }

  // 6d) "Normal" was dropped from goal types. Anything still holding it becomes
  // Committed, or its dropdown would show a value no longer on the list.
  const renamed = await prisma.goal.updateMany({
    where: { commitment: "NORMAL" },
    data: { commitment: "COMMITTED" },
  });
  if (renamed.count > 0) console.log(`✓ Moved ${renamed.count} goal(s) from Normal to Committed`);

  // 6b) One-time nudge: Higgsfield and VEED move into the "Campaigns" sidebar
  // group. Every other space defaults to "DIVISION" and needs nothing done -
  // this only ever touches these two, and only while they're not already
  // marked CAMPAIGN, so it's a no-op on every deploy after the first.
  const movedToCampaigns = await prisma.campaign.updateMany({
    where: { name: { in: ["Higgsfield", "VEED"], mode: "insensitive" }, kind: { not: "CAMPAIGN" } },
    data: { kind: "CAMPAIGN" },
  });
  if (movedToCampaigns.count > 0) {
    console.log(`✓ Moved ${movedToCampaigns.count} space(s) into the Campaigns group`);
  }

  // 6c) One-time nudge: Creator.contentStatus "POSTING" is retired, split
  // into three narrower stages (TEST/TRIAL/CORE). Any creator already marked
  // POSTING moves to CORE - the closest read of "already posting" - rather
  // than being left on a value the dropdown no longer offers.
  const movedPostingCreators = await prisma.creator.updateMany({
    where: { contentStatus: "POSTING" },
    data: { contentStatus: "CORE" },
  });
  if (movedPostingCreators.count > 0) {
    console.log(`✓ Moved ${movedPostingCreators.count} creator(s) from Posting to Core`);
  }

  // 6d) One-time backfill: an Interview's "Call on" date now auto-creates a
  // matching Applications row so its Call Scheduled count has somewhere to
  // show up - but that only runs going forward, on the next save of a call
  // date. Any interview already scheduled before this shipped needs its row
  // created here once instead of waiting for someone to re-pick the date.
  const scheduledInterviews = await prisma.interview.findMany({
    where: { callOn: { not: null } },
    select: { campaignId: true, callOn: true },
  });
  const missingDates = new Map<string, { campaignId: string; date: Date }>();
  for (const iv of scheduledInterviews) {
    const key = `${iv.campaignId}:${iv.callOn!.toISOString()}`;
    if (!missingDates.has(key)) missingDates.set(key, { campaignId: iv.campaignId, date: iv.callOn! });
  }
  let backfilledApplications = 0;
  for (const { campaignId, date } of missingDates.values()) {
    const existing = await prisma.application.findFirst({ where: { campaignId, date }, select: { id: true } });
    if (existing) continue;
    const last = await prisma.application.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
    await prisma.application.create({ data: { campaignId, date, order: (last?.order ?? 0) + 1 } });
    backfilledApplications++;
  }
  if (backfilledApplications > 0) {
    console.log(`✓ Backfilled ${backfilledApplications} Applications row(s) for already-scheduled interviews`);
  }

  // 6e) One-time import: Higgsfield's existing Google Sheets data (Applications,
  // Interviews, Creators tabs), copied in at the user's request. Idempotent per
  // row - a creator/interview already present by name (interview: name + call
  // date, since the same candidate can legitimately have more than one) is left
  // alone, and an application row is matched on its full set of numbers so a
  // genuine same-day duplicate from the source sheet still comes through once.
  const higgsfieldCampaign = await prisma.campaign.findFirst({
    where: { name: { equals: "Higgsfield", mode: "insensitive" } },
    select: { id: true },
  });
  if (higgsfieldCampaign) {
    const campaignId = higgsfieldCampaign.id;

    let creatorsImported = 0;
    for (const c of higgsfieldImport.creators) {
      const existing = await prisma.creator.findFirst({
        where: { campaignId, name: { equals: c.name, mode: "insensitive" } },
        select: { id: true },
      });
      if (existing) continue;
      const last = await prisma.creator.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
      await prisma.creator.create({
        data: {
          campaignId,
          name: c.name,
          handleLinks: c.handleLinks,
          remarks: c.remarks,
          contentStatus: c.contentStatus,
          contract: c.contract,
          trackerTool: c.trackerTool,
          autoDm: c.autoDm,
          payoutStructure: c.payoutStructure ?? "",
          followups: c.followups,
          order: (last?.order ?? 0) + 1,
        },
      });
      creatorsImported++;
    }

    let interviewsImported = 0;
    for (const iv of higgsfieldImport.interviews) {
      const callOn = iv.callOnISO ? new Date(iv.callOnISO) : null;
      const existing = await prisma.interview.findFirst({
        where: { campaignId, name: { equals: iv.name, mode: "insensitive" }, callOn },
        select: { id: true },
      });
      if (existing) continue;
      const last = await prisma.interview.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
      await prisma.interview.create({
        data: {
          campaignId,
          name: iv.name,
          profileLinks: iv.profileLinks,
          status: iv.status,
          rating: iv.rating,
          notes: iv.notes,
          contact: iv.contact,
          callOn,
          order: (last?.order ?? 0) + 1,
        },
      });
      interviewsImported++;

      // Same rule as updateInterviewCallOnAction: a scheduled call gets an
      // Applications row for its date if one doesn't already exist.
      if (callOn) {
        const appExisting = await prisma.application.findFirst({ where: { campaignId, date: callOn }, select: { id: true } });
        if (!appExisting) {
          const lastApp = await prisma.application.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
          await prisma.application.create({ data: { campaignId, date: callOn, order: (lastApp?.order ?? 0) + 1 } });
        }
      }
    }

    let applicationsImported = 0;
    for (const a of higgsfieldImport.applications) {
      if (!a.dateISO) continue;
      const date = new Date(a.dateISO);
      const existing = await prisma.application.findFirst({
        where: {
          campaignId, date,
          newApplicants: a.newApplicants, reviewed: a.reviewed, rejected: a.rejected, messaged: a.messaged,
        },
        select: { id: true },
      });
      if (existing) continue;
      const last = await prisma.application.findFirst({ where: { campaignId }, orderBy: { order: "desc" }, select: { order: true } });
      await prisma.application.create({
        data: {
          campaignId, date,
          newApplicants: a.newApplicants, reviewed: a.reviewed, rejected: a.rejected, messaged: a.messaged,
          order: (last?.order ?? 0) + 1,
        },
      });
      applicationsImported++;
    }

    if (creatorsImported || interviewsImported || applicationsImported) {
      console.log(`✓ Imported Higgsfield data from Google Sheets: ${creatorsImported} creator(s), ${interviewsImported} interview(s), ${applicationsImported} application row(s)`);
    }
  }

  // 7a) Assign URL slugs to boards that don't have one yet.
  // DEFAULT boards: slug = owner's first name in lowercase (e.g. "akshara").
  // CUSTOM boards: slug = kebab-cased board name.
  {
    function toSlugLocal(text: string): string {
      return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "board";
    }
    const boardsWithoutSlug = await prisma.board.findMany({
      where: { slug: null },
      select: { id: true, name: true, type: true, owner: { select: { name: true, email: true } } },
    });
    const takenSlugs = new Set(
      (await prisma.board.findMany({ where: { slug: { not: null } }, select: { slug: true } }))
        .map((b) => b.slug as string)
    );
    for (const b of boardsWithoutSlug) {
      const base =
        b.type === "DEFAULT" && b.owner
          ? toSlugLocal((b.owner.name || b.owner.email).split(/\s+/)[0])
          : toSlugLocal(b.name);
      let slug = base;
      let i = 2;
      while (takenSlugs.has(slug)) { slug = `${base}-${i++}`; }
      takenSlugs.add(slug);
      await prisma.board.update({ where: { id: b.id }, data: { slug } });
    }
    if (boardsWithoutSlug.length > 0) {
      console.log(`✓ Assigned slugs to ${boardsWithoutSlug.length} board(s)`);
    }
  }

  // 7b) Give every space without one a URL name from its own name, e.g.
  // "Higgsfield" -> /campaigns/higgsfield. Unique across campaigns and divisions.
  {
    const spaces = await prisma.campaign.findMany({ where: { slug: null }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
    if (spaces.length > 0) {
      const taken = new Set(
        (await prisma.campaign.findMany({ where: { slug: { not: null } }, select: { slug: true } })).map((c) => c.slug as string)
      );
      for (const sp of spaces) {
        const base = sp.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "space";
        let slug = base;
        let i = 2;
        while (taken.has(slug)) slug = `${base}-${i++}`;
        taken.add(slug);
        await prisma.campaign.update({ where: { id: sp.id }, data: { slug } });
      }
      console.log(`✓ Assigned URL names to ${spaces.length} space(s)`);
    }
  }

  // 7c) Projects now live at /<slug>, alongside people's Boards. Any project
  // whose slug is already a Board's (or one of the app's own pages) moves to
  // the next free name, e.g. "sales" -> "sales-2". Only the address changes;
  // the project and everything in it stay as they are.
  {
    const boardSlugs = new Set(
      (await prisma.board.findMany({ where: { slug: { not: null } }, select: { slug: true } })).map((b) => b.slug as string)
    );
    const clashing = (await prisma.campaign.findMany({ where: { slug: { not: null } }, select: { id: true, slug: true } }))
      .filter((c) => boardSlugs.has(c.slug!) || RESERVED_SLUGS.includes(c.slug!));
    if (clashing.length > 0) {
      const taken = new Set([
        ...boardSlugs,
        ...RESERVED_SLUGS,
        ...(await prisma.campaign.findMany({ where: { slug: { not: null } }, select: { slug: true } })).map((c) => c.slug as string),
      ]);
      for (const c of clashing) {
        let i = 2;
        while (taken.has(`${c.slug}-${i}`)) i++;
        const slug = `${c.slug}-${i}`;
        taken.add(slug);
        await prisma.campaign.update({ where: { id: c.id }, data: { slug } });
        console.log(`✓ Project address /${c.slug} clashed with a Board or page; moved to /${slug}`);
      }
    }
  }

  // 7) Retire permissions that are no longer in the catalog. "timeoff.view_own"
  // was folded into "timeoff.request" - seeing your own leave was never a
  // separate decision from being able to request it. Deleting the row cascades
  // to its role and per-user grants, so no orphaned toggles linger in the DB.
  const catalogKeys = PERMISSIONS.map((p) => p.key) as string[];
  const retired = await prisma.permission.deleteMany({ where: { key: { notIn: catalogKeys } } });
  if (retired.count > 0) {
    console.log(`✓ Retired ${retired.count} permission(s) no longer in the catalog`);
  }

  // 8) One-time: give every current employee the default permissions (Request
  // leave, Raise ticket, Create spaces). Runs once, marked by
  // an audit row, so an admin switching one off later isn't overridden on the
  // next deploy. New people get the same set when they're added or accept an invite.
  const BACKFILL_MARK = "permissions.backfill_employee_defaults_v1";
  if (!(await prisma.auditLog.findFirst({ where: { action: BACKFILL_MARK } }))) {
    const defaultPerms = await prisma.permission.findMany({
      where: { key: { in: EMPLOYEE_DEFAULT_PERMISSIONS as unknown as string[] } },
      select: { id: true },
    });
    const employees = await prisma.user.findMany({
      where: { userType: "EMPLOYEE", status: "ACTIVE", role: { name: { not: "SUPER_ADMIN" } } },
      select: { id: true },
    });
    const granted = await prisma.userPermission.createMany({
      data: employees.flatMap((u) => defaultPerms.map((p) => ({ userId: u.id, permissionId: p.id }))),
      skipDuplicates: true,
    });
    await prisma.auditLog.create({
      data: { action: BACKFILL_MARK, meta: JSON.stringify({ employees: employees.length, granted: granted.count }) },
    });
    console.log(`✓ Granted default permissions to ${employees.length} employee(s) (${granted.count} new grant(s))`);
  }

  // 9) One-time: switch "Create documents" off for everyone who holds it as a
  // personal grant. The Super Admin keeps it through its role. Marked like step
  // 8, so turning it back on for someone later sticks.
  const DOCS_OFF_MARK = "permissions.revoke_docs_manage_v1";
  if (!(await prisma.auditLog.findFirst({ where: { action: DOCS_OFF_MARK } }))) {
    const docs = await prisma.permission.findUnique({ where: { key: "docs.manage" }, select: { id: true } });
    const revoked = docs ? await prisma.userPermission.deleteMany({ where: { permissionId: docs.id } }) : { count: 0 };
    await prisma.auditLog.create({ data: { action: DOCS_OFF_MARK, meta: JSON.stringify({ revoked: revoked.count }) } });
    console.log(`✓ Turned off Create documents for ${revoked.count} person/people`);
  }

  // 10) One-time: put every open ticket on its assignees' personal boards, as
  // new tickets now are. Skips anyone who already has that ticket's card.
  const TICKET_TASKS_MARK = "tickets.backfill_board_tasks_v1";
  if (!(await prisma.auditLog.findFirst({ where: { action: TICKET_TASKS_MARK } }))) {
    const open = await prisma.ticket.findMany({
      where: { status: "UNRESOLVED" },
      orderBy: { createdAt: "asc" },
      select: { id: true, title: true, description: true, deadline: true, raisedById: true, assignees: { select: { userId: true } } },
    });
    let added = 0;
    for (const t of open) {
      for (const a of t.assignees) {
        const board = await prisma.board.findFirst({ where: { type: "DEFAULT", ownerId: a.userId }, select: { id: true } });
        if (!board) continue;
        if (await prisma.task.findFirst({ where: { boardId: board.id, ticketId: t.id }, select: { id: true } })) continue;
        const last = await prisma.task.findFirst({
          where: { boardId: board.id, status: "NOT_STARTED" }, orderBy: { order: "desc" }, select: { order: true },
        });
        await prisma.task.create({
          data: {
            boardId: board.id, ticketId: t.id, status: "NOT_STARTED", title: t.title, description: t.description,
            deadline: t.deadline, createdById: t.raisedById, order: (last?.order ?? 0) + 1,
          },
        });
        added += 1;
      }
    }
    await prisma.auditLog.create({ data: { action: TICKET_TASKS_MARK, meta: JSON.stringify({ tickets: open.length, added }) } });
    console.log(`✓ Put ${added} open ticket card(s) on assignees' boards`);
  }

  // 11) One-time imports of past weekly goals from the goals sheet. Each file is
  // marked in the audit log once done; titles already in a week are skipped. A
  // goal's assignedByEmail overrides the file's; null means self-assigned.
  type GoalImport = {
    ownerEmail: string;
    assignedByEmail: string | null;
    weeks: { weekOf: string; goals: { title: string; status: string; deadline?: string; description?: string; probability?: number; assignedByEmail?: string | null }[] }[];
  };
  const goalImports: { mark: string; data: GoalImport }[] = [
    { mark: "weeklygoals.import_sathya_aug_oct_2026_v1", data: sathyaWeeklyGoals as GoalImport },
    { mark: "weeklygoals.import_akshara_sep_2026_v1", data: aksharaWeeklyGoals as GoalImport },
    { mark: "weeklygoals.import_eveeka_sep_2026_v1", data: eveekaWeeklyGoals as GoalImport },
    { mark: "weeklygoals.import_deepak_aug_oct_2026_v1", data: deepakWeeklyGoals as GoalImport },
  ];
  for (const { mark, data } of goalImports) {
    if (await prisma.auditLog.findFirst({ where: { action: mark } })) continue;
    const owner = await prisma.user.findUnique({ where: { email: data.ownerEmail }, select: { id: true } });
    const board = owner
      ? await prisma.board.findFirst({ where: { type: "DEFAULT", ownerId: owner.id }, select: { id: true } })
      : null;
    if (!owner || !board) {
      console.log("⚠ Weekly goals import skipped: no personal board for", data.ownerEmail);
      continue;
    }
    const idByEmail = new Map<string, string | null>();
    const assignerId = async (email: string | null | undefined) => {
      if (!email) return owner.id;
      if (!idByEmail.has(email)) {
        const u = await prisma.user.findUnique({ where: { email }, select: { id: true } });
        idByEmail.set(email, u?.id ?? null);
      }
      return idByEmail.get(email) ?? null;
    };
    const last = await prisma.task.findFirst({ where: { boardId: board.id, isWeeklyGoal: true }, orderBy: { order: "desc" }, select: { order: true } });
    let order = (last?.order ?? 0) + 1;
    let added = 0;
    for (const week of data.weeks) {
      const existing = await prisma.task.findMany({ where: { boardId: board.id, isWeeklyGoal: true, weekOf: week.weekOf }, select: { title: true } });
      const have = new Set(existing.map((t) => t.title.trim().toLowerCase()));
      for (const g of week.goals) {
        if (have.has(g.title.trim().toLowerCase())) continue;
        await prisma.task.create({
          data: {
            boardId: board.id, isWeeklyGoal: true, weekOf: week.weekOf,
            title: g.title, description: g.description ?? null, status: g.status,
            deadline: g.deadline ? new Date(`${g.deadline}T00:00:00.000Z`) : null,
            probability: g.probability ?? 0,
            createdById: await assignerId(g.assignedByEmail !== undefined ? g.assignedByEmail : data.assignedByEmail),
            order: order++,
          },
        });
        have.add(g.title.trim().toLowerCase());
        added += 1;
      }
    }
    await prisma.auditLog.create({ data: { action: mark, meta: JSON.stringify({ added }) } });
    console.log(`✓ Imported ${added} past weekly goal(s) for ${data.ownerEmail}`);
  }

  // 12) One-time fix: Akshara's imported goals were all assigned by Ayushmaan,
  // not self-assigned. Re-points any that went in as self-assigned.
  const AKSHARA_FIX_MARK = "weeklygoals.fix_akshara_assigner_v1";
  if (!(await prisma.auditLog.findFirst({ where: { action: AKSHARA_FIX_MARK } }))) {
    const akshara = await prisma.user.findUnique({ where: { email: aksharaWeeklyGoals.ownerEmail }, select: { id: true } });
    const ak = await prisma.user.findUnique({ where: { email: "ak@aydus.co" }, select: { id: true } });
    let fixed = 0;
    if (akshara && ak) {
      const titles = aksharaWeeklyGoals.weeks.flatMap((w) => w.goals.map((g) => g.title));
      const res = await prisma.task.updateMany({
        where: { board: { type: "DEFAULT", ownerId: akshara.id }, isWeeklyGoal: true, createdById: akshara.id, title: { in: titles } },
        data: { createdById: ak.id },
      });
      fixed = res.count;
    }
    await prisma.auditLog.create({ data: { action: AKSHARA_FIX_MARK, meta: JSON.stringify({ fixed }) } });
    if (fixed) console.log(`✓ Set Ayushmaan as assigner on ${fixed} of Akshara's imported goal(s)`);
  }

  // 13) One-time: probability moved from a 0–10 scale to a 0–1 chance. Runs
  // after the imports above, which still carry 0–10 values, so both convert.
  const PROB_MARK = "weeklygoals.probability_0_1_v1";
  if (!(await prisma.auditLog.findFirst({ where: { action: PROB_MARK } }))) {
    const withProb = await prisma.task.findMany({ where: { probability: { gt: 0 } }, select: { id: true, probability: true } });
    for (const t of withProb) {
      const p = Math.min(1, Math.round((t.probability / 10) * 10) / 10);
      await prisma.task.update({ where: { id: t.id }, data: { probability: p } });
    }
    await prisma.auditLog.create({ data: { action: PROB_MARK, meta: JSON.stringify({ converted: withProb.length }) } });
    console.log(`✓ Converted ${withProb.length} probability value(s) to a 0–1 scale`);
  }

  // 14) One-time: probability is now just 0 or 1. Runs after step 13's 0–1
  // conversion; 0.5 and up becomes 1, anything lower 0.
  const PROB01_MARK = "weeklygoals.probability_binary_v1";
  if (!(await prisma.auditLog.findFirst({ where: { action: PROB01_MARK } }))) {
    const up = await prisma.task.updateMany({ where: { probability: { gte: 0.5 } }, data: { probability: 1 } });
    const down = await prisma.task.updateMany({ where: { probability: { gt: 0, lt: 0.5 } }, data: { probability: 0 } });
    await prisma.auditLog.create({ data: { action: PROB01_MARK, meta: JSON.stringify({ toOne: up.count, toZero: down.count }) } });
    console.log(`✓ Probability set to 0/1 (${up.count} to 1, ${down.count} to 0)`);
  }

  // The built-in statuses and priorities. Laid down once per list, so later
  // renames stick and a removed priority stays removed.
  for (const scope of ["GOAL", "TASK", "PRIORITY"] as const) {
    if ((await prisma.goalStatus.count({ where: { scope } })) > 0) continue;
    await prisma.goalStatus.createMany({
      data: GOAL_STATUS_BUILTINS.filter((s) => s.scope === scope)
        .map((s) => ({ id: s.id, scope: s.scope, label: s.label, tone: s.tone, category: s.category, order: s.order, builtIn: true })),
      skipDuplicates: true,
    });
  }

  // Low priority went from teal to green; move it over unless someone recoloured it.
  await prisma.goalStatus.updateMany({ where: { id: "prio-low", tone: "teal" }, data: { tone: "green" } });
  // Normal priority went from blue to grey, likewise.
  await prisma.goalStatus.updateMany({ where: { id: "prio-normal", tone: "blue" }, data: { tone: "grey" } });

  // Secrets at rest: creators' account logins and staff bank details / PAN are
  // stored encrypted (see src/lib/secret-box). Anything still in plain text from
  // before is encrypted here. Idempotent - an encrypted value is left alone.
  // Skipped (not failed) until DATA_ENCRYPTION_KEY is set for this environment.
  if (!encryptionEnabled()) {
    console.warn("! DATA_ENCRYPTION_KEY not set - stored secrets stay unencrypted");
  } else {
    const plainCreds = await prisma.creator.findMany({
      where: { credentials: { not: "" }, NOT: { credentials: { startsWith: "enc:" } } },
      select: { id: true, credentials: true },
    });
    for (const c of plainCreds) {
      await prisma.creator.update({ where: { id: c.id }, data: { credentials: encryptField(c.credentials) } });
    }
    const BANK_FIELDS = ["bankName", "accountNumber", "ifsc", "pan"] as const;
    const plainBank = await prisma.user.findMany({
      where: { OR: BANK_FIELDS.map((f) => ({ AND: [{ [f]: { not: null } }, { NOT: { [f]: { startsWith: "enc:" } } }] })) },
      select: { id: true, bankName: true, accountNumber: true, ifsc: true, pan: true },
    });
    for (const u of plainBank) {
      const data: Partial<Record<(typeof BANK_FIELDS)[number], string>> = {};
      for (const f of BANK_FIELDS) {
        const v = u[f];
        if (v && !isEncrypted(v)) data[f] = encryptField(v);
      }
      await prisma.user.update({ where: { id: u.id }, data });
    }
    if (plainCreds.length || plainBank.length) {
      console.log(`✓ Encrypted stored secrets (${plainCreds.length} creator logins, ${plainBank.length} bank records)`);
    }
  }

  await seedAccessCatalog();

  console.log(`✓ Seeded ${PERMISSIONS.length} permissions, ${ROLES.length} roles, super admin: ${email}, personal boards: +${boardsCreated}`);
}

/**
 * The Access tool catalog (job roles, apps, which role gets which app), loaded
 * once into an environment that has none yet. After that it's edited in the app
 * (Tool access → Apps / Job roles), so a re-seed never overwrites those edits.
 */
async function seedAccessCatalog(): Promise<void> {
  if ((await prisma.accessApp.count()) > 0) return;
  const roleIds = new Map<string, string>();
  for (const r of accessCatalog.jobRoles) {
    const row = await prisma.jobRole.upsert({
      where: { key: r.key },
      update: {},
      create: { key: r.key, name: r.name, description: r.description ?? null, isDefault: r.isDefault, sortOrder: r.sortOrder },
    });
    roleIds.set(r.key, row.id);
  }
  const appIds = new Map<string, string>();
  for (const a of accessCatalog.apps) {
    const row = await prisma.accessApp.create({
      data: {
        key: a.key, name: a.name, category: a.category, tier: a.tier, connector: a.connector, identity: a.identity,
        enabled: a.enabled, levels: a.levels, config: a.config, ownerEmail: a.ownerEmail ?? null, sortOrder: a.sortOrder, notes: a.notes ?? null,
      },
    });
    appIds.set(a.key, row.id);
  }
  for (const m of accessCatalog.matrix) {
    const jobRoleId = roleIds.get(m.role);
    const appId = appIds.get(m.app);
    if (jobRoleId && appId) await prisma.jobRoleApp.create({ data: { jobRoleId, appId, level: m.level, params: m.params } });
  }
  console.log(`✓ Access catalog: ${accessCatalog.jobRoles.length} job roles, ${accessCatalog.apps.length} apps`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
