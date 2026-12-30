# Aydus Portal

The internal platform Aydus runs on. **Time Off** is the first module; **Boards
(Kanban)**, embedded client-campaign Sheets, and more will follow - each as a new
module on the same foundation.

## Stack
- **Next.js (App Router) + TypeScript** - UI + API in one scalable codebase
- **PostgreSQL + Prisma** - typed schema
- **Auth.js (NextAuth v5)** - email/password, `@aydus.co`-only
- **RBAC** - Roles × Permissions, toggled by a Super Admin

## Hosting (v2, AWS ap-south-1)
Everything is defined in `infra/aws-v2.yml` (CloudFormation stack `aydus-v2`):
- **ECS Fargate** runs the portal and the Slack relay behind one **ALB** (HTTPS via ACM, DNS in Route 53)
- **RDS PostgreSQL 17** (private subnets, encrypted, 7-day backups)
- **S3** for receipts (task role, no static keys), **EFS** for the relay's SQLite file
- **Secrets Manager** for every credential (`aydus-v2/*`), **SES** for email
- **EventBridge** for the monthly leave-credit job, **CloudWatch** logs + alarms

Deploy: zip the repo to `s3://aydus-v2-artifacts-<account>/source/v2.zip`, start CodeBuild
project `aydus-v2-build` (builds and pushes both images), then
`aws ecs update-service --cluster aydus-v2 --service portal --force-new-deployment`.
On start the container runs `npm run release` (schema sync + idempotent seed) before serving.

Live since 2026-11-21: `team.aydus.co` (portal) and `relay.aydus.co` (relay settings page).
The relay keeps its SQLite file on EFS; never run more than one relay task.

Rollback to v1 (kept intact): scale the `portal` and `relay` services to 0, replace the
`team.aydus.co` A-alias with `CNAME 15a0ec40a8741508.vercel-dns-017.com`, and redeploy the
Railway relay. Data written on AWS after the cutover would need copying back to Neon.

## Architecture at a glance
```
Browser ──▶ Next.js (App Router)
             ├─ middleware  → requires a signed-in session (Google SSO)
             ├─ Server Components / API routes  → business logic
             ├─ RBAC guards (lib/authz)         → permission checks
             └─ Prisma ──▶ MySQL

Auth: Google OAuth → only @aydus.co + pre-provisioned ACTIVE users
Access: each User has a Role; each Role has Permissions the Super Admin toggles
```

---

## 1. Prerequisites
- **Docker Desktop** (recommended path), **or** Node 20+ and a local MySQL 8.
- A **Google Cloud OAuth Client** (below).

## 2. Google OAuth (one time)
1. Go to <https://console.cloud.google.com/apis/credentials> (use your Aydus Workspace).
2. **Create Credentials → OAuth client ID → Web application.**
3. **Authorized redirect URI:** `http://localhost:3000/api/auth/callback/google`
   (add your production URL later, e.g. `https://timeoff.aydus.co/api/auth/callback/google`).
4. Copy the **Client ID** and **Client secret** into `.env` (next step).

## 3. Configure env
```bash
cp .env.example .env
```
Fill in:
- `AUTH_SECRET` → run `openssl rand -base64 32`
- `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` → from step 2
- `SUPER_ADMIN_EMAIL` → your `@aydus.co` email (this becomes the first Super Admin)
- `SMTP_*` → for outbound email (Phase 2 notifications)

## 4. Run it

### Option A - Docker (recommended)
```bash
docker compose up --build
```
This starts MySQL, runs migrations, seeds roles/permissions + your Super Admin,
and serves the app at **http://localhost:3000**.

### Option B - Local (Node)
```bash
# start just the database
docker compose up -d db

npm install
npm run db:migrate      # create tables
npm run db:seed         # roles, permissions, super admin
npm run dev             # http://localhost:3000
```

## 5. Sign in
Open **http://localhost:3000** → you're redirected to `/login` → **Sign in with
Google** using your `@aydus.co` account. Only pre-provisioned **ACTIVE** users can
enter; the seed created you (the Super Admin). Others are added via **Admin →
Employees** (Phase 3) or by inserting a `User` row.

---

## How access control works
- Every route is gated by middleware - anonymous users go to `/login`.
- A signed-in user carries their **role** and **permission keys** in the session.
- Server components/pages call `requireUser()` / `requirePermission("timeoff.approve")`
  from `src/lib/authz.ts`.
- The **Super Admin** toggles which permissions each role has (Phase 3 UI). The
  catalog of permissions lives in `src/lib/rbac.ts` - add one there and reseed.

### Default roles → permissions
| Permission | Super Admin | Founder | HR | Employee |
|---|:--:|:--:|:--:|:--:|
| Request leave | ✅ | ✅ | ✅ | ✅ |
| View own requests | ✅ | ✅ | ✅ | ✅ |
| Approve / deny leave | ✅ | ✅ | – | – |
| View all requests | ✅ | ✅ | ✅ | – |
| Manage employees | ✅ | – | ✅ | – |
| Toggle permissions | ✅🔒 | – | – | – |

## Project layout
```
prisma/schema.prisma     data model (Users, Roles, Permissions, LeaveRequest, AuditLog)
prisma/seed.ts           roles + permissions + super admin
src/lib/rbac.ts          permission catalog (source of truth)
src/lib/authz.ts         server-side permission guards
src/lib/prisma.ts        Prisma client
src/auth.config.ts       edge-safe auth (middleware)
src/auth.ts              Google SSO + session role/permissions
src/middleware.ts        route protection
src/app/login/           login page
src/app/(portal)/        signed-in shell: dashboard, timeoff, admin
```

## Roadmap
- **Phase 1 ✅** Foundation: auth, RBAC, schema, shell, login.
- **Phase 2 ✅** Time-Off module: request form + live balance, in-app + email approvals, notifications.
- **Phase 3 ✅** Super-Admin permission toggles + employee management.
- **Later** Kanban boards, embedded campaign Sheets, more.

## Administration (Phase 3)
- **/admin** - overview with headline stats, gated to admin permissions.
- **/admin/permissions** - the **Roles × Permissions matrix**. A Super Admin
  (`permissions.manage`) flips toggles to grant/revoke each capability per role.
  `permissions.manage` is locked ON for Super Admin so you can't lock yourself
  out. Changes apply the next time an affected user signs in (permissions are
  cached in their session token).
- **/admin/employees** - add/edit people: name, email, **join date**, **annual
  leaves**, **role** (needs `roles.assign`), and **Active/Exited** status. Exited
  people can no longer sign in and drop out of approver lists; their records stay.
  Guards prevent changing your own role or deactivating yourself.
- Every sensitive action writes to the **AuditLog** table.

## Time-Off module (Phase 2)
- **/timeoff** - the request form (themed date pickers, live balance & paid/unpaid
  projection) + "Your requests" history. Personalised to the signed-in user.
- **/timeoff/approvals** - approvers (permission `timeoff.approve`) see pending
  requests with each person's balance and Approve/Deny inline.
- **Email** - on submit, approvers get an email with **one-click Approve/Deny**
  links (token-secured, work without login) *and* a link to the dashboard. On a
  decision the employee is emailed; HR is emailed on approval.
- Core logic lives in `src/lib/timeoff.ts` (balance, create, decide) and
  `src/lib/leave.ts` (working-days + rolling-year math), shared by the in-app
  actions and the email route.

## Tool access (from ayd-sft-test, live 2026-12-10)

A separate module and sidebar tab ("Tool access", `/access`), kept apart from Attendance, Leaves & WFH, Tickets and the rest.

- **Who sees it:** the Super Admin and anyone with the *Access provisioning* (`access.manage`) permission get the whole module. People who manage someone see only **Approvals** for their own people. Turn the permission on per person on their Administration page (Access section).
- **Flow:** new hire fills the `/join` link (access admins get a bell notification) → set job role and checks on their Tool access page → *Send for approval* → their manager(s), or another access admin, approve from the bell / Approvals tab (never the person who asked) → tools are set up on the server; the requester is notified when it's done. Offboarding needs no approval.
- **Emails:** the portal's own onboarding emails (sign-in details, tool links, welcome) are **on hold** unless `ACCESS_SEND_WELCOME_EMAILS=1`; held ones are in the audit log, and the Google temporary password can be revealed once on the run page. Bitwarden sends its own invite: to the work email if their Google account was created, otherwise to their personal email.
- **Connectors:** Google Workspace (new accounts in `/aydus.co`), Bitwarden (shared-login collections), SideShift (team invite), Google sign-in tools (Wispr Flow, Claude). Keys live in Secrets Manager `aydus-v2/access`; the stack parameter `AccessSecretArn` switches them on.
- **Catalog:** `prisma/data/access-catalog.json` is loaded once into an empty environment; after that edit tools and job roles in the app.
- **Testing first:** branch `staging` → App Runner `aydus-v2-staging` (its own database and the sandbox Google folder). Merge to `main` only after it works there.

## Saturdays
Working days, from home by default. Nobody needs to mark anything or apply for WFH. Anyone who comes in (an office swipe, or WFO tapped on Home) shows as in the office. Leave still counts Saturday as a day. The rule is `isSaturday` in `src/lib/team-board.ts`.

## Daily reminders
- **6pm:** office staff with nothing on record for the day (no answer on Home, no leave or WFH request, no clock-in or swipe). Monday to Friday only.
- **11am and 8pm, every day:** managers with leave, WFH or comp-off requests waiting.
- Each goes out by email and as a Slack DM from the relay's bot. Rules and times are in `src/lib/daily-reminders.ts`; the relay calls `/api/cron/reminders` every minute.
- **Off until `REMINDERS_ENABLED` is set to `true`** in that file. Check first who would be reminded, which sends nothing:
  `curl -H "Authorization: Bearer $CRON_SECRET" "https://team.aydus.co/api/cron/reminders?dry=1&kind=status"` (or `kind=approvals-am`).
