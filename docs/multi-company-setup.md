# Company accounts and storage

New companies sign up at `/signup` and are signed in to their new company immediately. Email verification is optional and disabled by default. The creator is the company owner. Team & Roles supports typed role/department names, a reporting person, module permissions, and private invitation links. Staff invitations join the existing company; they do not create another company.

## Apply to the existing database

1. Use the same `DATABASE_URL` as the Next.js application. The scripts load `.env.local` before `.env`.
2. Run `npm run db:update:organizations` before serving the updated application, then `npx prisma generate` and restart it. `npm run dev` also runs this additive migration after the existing sales-flow migrations.
3. Existing records, staff IDs, passwords, reporting lines, and attachments/URLs remain in place. Existing records are assigned to `legacy-sivan-films` (Sivan Films). The migration does not reset, delete, or reseed business data. It is transactional and can be run again.
4. If the connection fails, restore database connectivity and rerun the migration. Do not use `prisma migrate reset`, reseeding, or a destructive schema push to apply this change.

The configured Neon database was unreachable during implementation. The migration was verified against an isolated PostgreSQL instance; it has not been applied to the live database.

## Verification email setup (optional)

Direct signup works without an email provider. To require verification later, set `SIGNUP_REQUIRE_EMAIL_VERIFICATION=true` and configure the email settings below. Existing staff invitation links still require the invited staff member to set a password.

Set these on the server that runs the Next.js API (including Vercel when it hosts those API routes):

- `APP_URL`: public HTTPS application URL; use `http://localhost:3000` for local development.
- `ACCOUNT_EMAIL_WEBHOOK_URL`: an HTTPS transactional email endpoint you operate.
- `ACCOUNT_EMAIL_WEBHOOK_SECRET`: bearer secret accepted by that endpoint.

The endpoint receives `Authorization: Bearer <secret>` and JSON `{ "to": "person@example.com", "subject": "Verify your CRM account", "kind": "verify", "url": "https://your-crm/verify?token=..." }`. It must send the URL to that recipient and return a 2xx response only when the delivery request has been accepted. Tokens are random, stored as SHA-256 hashes, single use, and expire after 24 hours. Staff invitations expire after 7 days and are copied privately from Team & Roles. The invited member sets their own password and is signed in automatically when activation commits. For existing active staff, the owner or an authorized team manager can generate a Reset password link in the same reporting branch. Reset links are single use, do not expose the password, and cannot reactivate an account disabled after the link was generated.

When `SIGNUP_REQUIRE_EMAIL_VERIFICATION=true`, signup returns an actionable 503 until verification email is configured. In the default direct signup mode, these email settings are not required and no verification token/email is created. A delivery failure rolls back signup so it can be retried. Existing sign-ins do not depend on this email setup.

## Company boundaries

All Prisma model operations use the authenticated user's organization resolved from the database. Tenant IDs supplied by browsers cannot change that boundary. Nested writes are scoped too. PostgreSQL triggers reject references between different organizations and prevent records from changing organizations. Audited raw chat queries include the organization ID. Worker queues enumerate organizations and process each in its own isolated context. Socket events use tenant-scoped recipient lists.

Custom role names are designations; they do not grant access. Reporting lines determine record scope. Module permissions determine allowed actions. Team managers cannot grant permissions they do not hold, place staff outside their branch, or create reporting cycles. Existing role rules continue to apply to legacy accounts.

The existing environment-wide WhatsApp, AI calling, inbound webhook and Google Sheets credentials remain assigned to Sivan Films. New companies cannot use those credentials; company-specific credential management is not part of this implementation. Shared OCR/maps/assistant services can still operate on the current company's scoped data.

## Storage definition

Each company receives 100,000,000 bytes (100 decimal MB), shared by its staff. This is an application quota: UTF-8 JSON sizes of saved database rows, including sheet snapshots, chat, account tokens and the stored logo. It is not the physical database/index/backup size. Import source files are parsed rather than retained, and external URLs do not add their remote file contents to the quota. Future file-upload storage must reserve/count actual file bytes before accepting uploads.

PostgreSQL accounts for changes atomically, including nested writes, concurrent requests and cascaded deletes. A statement that would grow usage beyond the limit fails and rolls back its storage charges. Existing companies above quota retain their data and can read, delete or shrink records. The Settings meter warns at 80% and 95%, and growth is blocked at the limit. There is no billing/upgrade purchase flow yet.

Run `npm test` for the existing regressions, tenant query checks and real PostgreSQL migration/quota tests. The PostgreSQL tests use PGlite locally and never connect to Neon.
