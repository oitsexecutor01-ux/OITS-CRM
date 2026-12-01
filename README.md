# OITS-CRM

This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Client location and nearby search

Add Client uses two steps: client details, then full address and GPS coordinates.
In step 2, **Set Current Location** requests browser permission and fills latitude
and longitude. Capture it at the client premises; otherwise enter the client's
coordinates manually. Fill the postal address separately. Browser GPS requires
localhost or HTTPS. Existing clients can use **Edit location** on their profile.

On Clients, enter an industry (for example `Textile`), select **Within 5 km**,
and choose **Use my current location**. You can also choose a saved client in
the map panel and use that client as the search centre. Results are ordered by
straight-line distance; records without GPS are excluded when a radius is active.
The map panel displays the selected matching client, and each profile has an
OpenStreetMap preview plus an **Open in Google Maps** link. Map previews need
internet access; no API key is required.

For another database, apply the additive location update before starting this
version (ensure `DATABASE_URL` targets the same database used by Next.js;
`.env.local` can override `.env`):

```bash
npx prisma db execute --file prisma/updates/20261130_client_location.sql --schema prisma/schema.prisma
npx prisma generate
```

Validation: `npm test`, `npm run lint`, `npx tsc --noEmit`, and production build.
If the local environment restricts Turbopack's process/port binding, verify with
`npx next build --webpack` (the existing Google Fonts setup needs network access).

### Admin Client Map

The admin sidebar includes **Client Map** (`/client-map`). It lists company and
client locations saved by staff and administrators, with search, industry,
state/city, location status, saved-by person/role, and distance filters. Select
a row to see its map, open its profile, or use it as a distance search centre.
Refresh reloads the team list; returning to the browser window also refreshes it.

Sales staff can add/edit locations from their assigned company or client profile;
admins can edit all company locations from the map. Location saves now record the
saving user and timestamp. Earlier locations remain visible with “Not recorded”
for the saving user until their location is saved again.

For another database, apply the attribution update after the initial location SQL:

```bash
npx prisma db execute --file prisma/updates/20261130_location_attribution.sql --schema prisma/schema.prisma
npx prisma generate
```

Restart the app after applying schema changes so the running Prisma client uses
the new fields. `npm run dev` and `npm run build` now generate Prisma first.

### Staff attendance with location

Open **Attendance** in the sidebar (`/attendance`). Allow browser location access
and choose **Check In** or **Check Out**. Each action saves server time, latitude,
longitude and reported accuracy. Location errors block the action and show retry
instructions. Production requires HTTPS; localhost also supports geolocation.
Maps open in Google Maps without an API key. Location is captured only on the
button action, with no background tracking or office-radius restriction.

Staff see only their own records. Founder/Admin and Sales Manager can switch to
**All staff**, filter by person and month, and inspect both saved locations.
There is currently no reporting-manager mapping, so manager access covers all
staff. Attendance days use Asia/Kolkata. One check-in/out pair is allowed per
staff/day. An open record from an earlier day must be checked out first; it is
flagged as missing checkout in history. Hours show elapsed time including breaks;
this module does not infer absence, leave, lateness or payroll.

Apply the additive database update to the same database used by Next.js before
using this feature (`.env.local` may override `.env`):

```bash
npx prisma db execute --file prisma/updates/20261201_attendance.sql --schema prisma/schema.prisma
npx prisma generate
```

Restart Next.js after updating. The SQL includes an additional unique index
preventing more than one open attendance per user; apply this SQL even if using
`prisma db push`. Browser GPS is device-reported and cannot prove physical
presence or prevent spoofing.

## Staff attendance with location

The sidebar **Attendance** page (`/attendance`) supports one check-in and
check-out per staff member per IST calendar day. Both actions require a fresh
browser location reading and save latitude, longitude, GPS accuracy in metres,
and a server timestamp. History shows both map links and elapsed hours (including
breaks). Month filters apply to the check-in work date. An open record from a
previous day can be checked out before starting today's attendance.

Staff can read only their own attendance. Founder/Admin and Sales Manager can
switch to **All staff** and filter by person. Managers currently see all staff;
there is no reporting-manager mapping in the CRM. Attendance has no manual edit
endpoint. No geofence, leave approvals, payroll calculation, or continuous
location tracking is enabled. Browser coordinates are supporting evidence and
can be spoofed; GPS accuracy varies by device.

Before using attendance, start PostgreSQL and apply this additive SQL update to
the database used by the app. Ensure the CLI's DATABASE_URL matches Next.js
(including any `.env.local` override). This SQL also adds a unique partial index
preventing multiple open records per user; keep it when provisioning a database
with `prisma db push`.

```bash
npx prisma db execute --file prisma/updates/20261201_attendance.sql --schema prisma/schema.prisma
npx prisma generate
```

Restart the app after applying the update. On a phone, open the CRM using HTTPS,
enable device location, and allow site location permission. Desktop localhost
also supports location. Permission denial, unavailable GPS, and timeout display
retry instructions without submitting a location-free attendance record.

Verification: `npm test` covers GPS validation, IST day boundaries, authenticated
API access, staff isolation, manager filters, duplicate attendance, check-out
without check-in, inactive accounts, and closing a previous-day record. These
API tests stub Prisma; actual database locking and physical-device GPS require
a running PostgreSQL instance and a device check. Run `npm run lint`,
`npx tsc --noEmit`, and `npx next build --webpack` for source/build checks.

## Shared daily work logs

Open **Daily Logs** (`/daily-logs`) in the sidebar. Every active CRM member can
add multiple work entries per day and read all members' entries, including full
work details, client/project, status, minutes spent, pending work, blockers and
next plan. Work dates use the IST calendar; future work belongs in Next plan.
Client/project is a free-text label. These logs are separate from attendance.

Filter by month, specific day, member, status or text; results have 25 entries
per page. Authors can edit their own entries; Founder/Admin and Sales Manager
can edit any entry. The latest editor and update time are displayed. A version
check prevents a stale form overwriting a newer edit. Entries cannot be deleted
through the page or API. This stores the latest contents and editor, not a full
revision history.

Apply `prisma/updates/20261201_daily_logs.sql` when provisioning another database,
then generate Prisma and restart the server. Use the same DATABASE_URL as the
app; Next.js `.env.local` can override the URL loaded by Prisma CLI from `.env`.

```bash
npx prisma db execute --file prisma/updates/20261201_daily_logs.sql --schema prisma/schema.prisma
npx prisma generate
```

Validation covers shared visibility for all roles, author identity, ownership
checks, manager editing, stale-version conflicts, date/time validation, filters,
and pagination. Local HTTP/database verification used temporary test users and
logs, which were removed afterward.

### Always-visible nearby map and place search

Client Map now displays an interactive overview even when no CRM locations exist.
Every matching saved GPS record appears as a purple pin. Select a pin or list row
for its profile details. Orange marks the search centre and distance circle.

Use **Use my current location**, search a city/locality in **Search another
location**, or click the map to select a search centre. Choosing a centre defaults
to 10 km if no radius was selected. Set Industry to `Textile` to see saved textile
records within the circle. Place selection clears state/city dropdown restrictions
so a previous region does not hide results around the new centre. Industry and
team filters remain applied. Distances are straight-line distances.

The page refreshes CRM records every 30 seconds while visible and on window focus.
Place search finds geographic centres; the business pins/list contain only records
entered into this CRM. Empty results keep the map visible.

Interactive map: Leaflet with OpenStreetMap tiles. Place search uses Photon via an
admin-only server endpoint, with explicit searches, a 24-hour bounded cache, a
10-second timeout and request throttling per server process. Map tiles and place
search require internet. The public Photon service has no availability guarantee;
configure `PHOTON_SEARCH_URL` with a hosted/private Photon `/api/` endpoint for
larger deployments. Multiple app instances need a shared provider rate limit/cache.

## Private staff tasks and work updates

Open **Staff Tasks** (`/tasks`) in the sidebar. Founder / Admin can assign a task
to one active staff member, with work instructions, client/project label,
priority and optional due date. Only Founder / Admin and the current assignee
can read that task and its complete update history. Sales Manager has no
additional task access; they can read/update only tasks assigned to them.
List results, counts, searches and direct detail/update requests all enforce
this rule on the server.

Open a task to add work details, time spent, blockers and next plan. Each update
can keep or change its status (To do, In progress, Blocked, Completed). Multiple
updates stay under the same task. The current status and its new history entry
save atomically, with version conflicts preventing stale status overwrites.
History records the author, timestamp and status transition. Updates cannot be
edited or deleted through the app. Admin can add comments/work updates too.

Task logs are private and are not copied into the separate shared Daily Logs
page. Task assignment does not send notifications. This version supports
assignment at creation; it has no reassignment or task deletion endpoint.

For another database, apply `prisma/updates/20261201_staff_tasks.sql` to the
same DATABASE_URL used by Next.js (including `.env.local` overrides), then run
`npx prisma generate` and restart the server.

```bash
npx prisma db execute --file prisma/updates/20261201_staff_tasks.sql --schema prisma/schema.prisma
npx prisma generate
```

Tests cover admin-only assignment, assignee scoping for all other roles,
list/count/detail/log isolation, identity injection, validation and stale-update
conflicts. HTTP/database checks use temporary users/tasks that are cleaned up.
