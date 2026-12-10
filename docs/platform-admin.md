# Platform Admin

Open `/platform-admin/login` (also linked below the company login form). The platform owner's requested bootstrap account is configured in the server-only authentication module as an email and bcrypt hash. It is independent of all company staff accounts and requires no database user seed. Password hashes never appear in API responses or client code.

The panel at `/platform-admin` includes total companies, owners, workers, enabled worker accounts, suspended companies and storage usage. Search/filter the company list, open a company's paginated staff list, and suspend/reactivate company access. Workers exclude owners and archived accounts. An enabled worker account may belong to a suspended company; the company suspension always takes precedence over individual activation.

## Database update

Run `npm run db:update:organizations`, followed by `npx prisma generate`, then restart the application. The organization update now includes `prisma/updates/20261210_platform_admin.sql`. Normal `npm run dev` also applies it through the existing sales-flow setup. The migration adds `Organization.isSuspended` with a default of false and preserves existing companies, records and staff activation states. It is safe to rerun. Production builds generate the Prisma client but do not execute database migrations; apply the update against the production database before deploying the code.

The live Neon database could not be reached from the development environment when implementing this change, so the live migration remains pending. Migration behavior is covered against local PostgreSQL through PGlite.

## Access and credentials

Company founders, CEOs and owners do not receive platform access. Platform authentication uses a separate HttpOnly, SameSite=Strict cookie, an eight-hour token with a dedicated audience/issuer, and same-origin administrative mutations. The server checks platform authorization independently on every admin API request. Company JWTs cannot authorize platform APIs, and platform JWTs cannot authorize company APIs. The login endpoint has a per-instance, per-IP attempt limit; multi-instance deployments can add a shared rate limiter at their ingress.

Optional server environment overrides: `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD_HASH` (bcrypt). Use `JWT_SECRET` as with the existing application. Changing either admin override invalidates previously issued platform sessions. Configure overrides on the service hosting the Next.js API and never prefix them with `NEXT_PUBLIC_`.

Suspension blocks company sign-in and existing authenticated API requests, including tenant resolution. It also pauses reminder delivery and scheduled Google Sheets sync for that company. Reactivation restores company access without activating staff who were individually inactive. Existing realtime sockets only receive invalidation topics, not record content; their subsequent API reads are denied while the company is suspended. Saved data is not deleted. Requests already in progress when suspension commits may finish.
