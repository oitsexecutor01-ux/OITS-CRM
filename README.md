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

## Daily work approval

New daily logs are submitted as **Pending approval** with zero time spent.
A superior in the author's reporting chain can approve the submission or return
it with a required remark. The author corrects and resubmits returned work, then
uses **Start Work** after approval. Progress, time spent and completion can be
updated after starting. Editing an approved plan before starting requires fresh
approval. Self-approval, review by peers or unrelated teams, and stale updates
are rejected. Submission snapshots and review remarks remain in the history.
Existing work already in progress or completed keeps its current status.

Apply `prisma/updates/20261208_daily_log_approval.sql` to the application's
database and regenerate Prisma before deploying. `npm run dev` performs these
steps automatically through `predev`; restart any running server after updating.
The setup script uses `.env.local` with the same priority as Next.js.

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


### Bulk Data Import

Open **Bulk Data Import** to upload an Excel (.xlsx, .xls) or CSV file into Data, a folder, or a campaign. To import from Google Sheets, download the spreadsheet as Excel or CSV first.

Company and Contacts pages support manual branch and contact entry. For an existing database that needs the branch schema update, apply `prisma/updates/20261204_company_branches.sql` before generating the Prisma client.

### Data → Campaigns → Leads → Enquiry → Clients

Quick Actions has five steps: Data, Campaigns, Leads, Enquiry and Clients. Data uses the same two-step profile/location form as Add Client. Saving Data does not register a client. Create a campaign on `/campaigns`, then use `Move to campaign` on a Data row or on all matching search/folder results across pages. Choose an existing campaign or create one with those results. Adding records preserves existing campaign members, skips duplicates and keeps the original Data records. Campaign membership follows reporting-team and company access.

Inside a campaign, records provide Call, WhatsApp, Email, Schedule, Edit, Delete and Go to Lead actions, plus Status and Remark fields. Multiple-contact records have a contact picker for outreach. `Go to Lead` creates one assigned lead in New and repeated clicks reuse it. Scheduling stays linked to the underlying Data or Lead record. Deleting a Data record removes that record and its campaign memberships; deleting a campaign keeps its original Data.

Leads has four stages: New, Proposal Send, Qualified, Quotation. `Go to Enquiry` opens the enquiry form with saved service, scope and amount. Enquiries have New, Proposal Send, Qualified, Quotation, Negotiation, Won, Repeat. `Go to Client` converts a Won enquiry; Repeat creates one new lead per enquiry, preserving the old enquiry and activity history. Company/location, quote reference and delivery dates are carried through. Existing Converted leads and Lost enquiries remain available as history. The old `/quotations` page redirects to the Quotation enquiry stage; stored quotation records are retained.

Apply the additive database update before running this version:

```sh
npx prisma db execute --file prisma/updates/20261204_sales_flow.sql --schema prisma/schema.prisma
npx prisma generate
```

Data reads follow the owner's reporting tree and company visibility. Data promotion is allowed for the owner and their reporting superiors, preserving the original Executive as lead owner and recording the acting superior in history. Sales staff can convert their own Won enquiries; unrelated teams cannot access or convert records.


Local development now applies the additive sales-flow update before starting Next.js, then regenerates Prisma. Restart an already running dev server using `npm run dev`. To apply the update separately, run `npm run db:update:sales-flow`; this command uses the same `.env.local`/`.env` precedence as Next.js. If Neon is unreachable, startup stops with an actionable error. No reset or deletion is performed. Missing-table/column requests return a setup-pending 503 response, and the Data page offers Retry instead of displaying an empty-data message.


### Scan Front / Back into CRM forms

Data / Add Client, Lead editing, Lead-to-Enquiry, new Enquiry, Enquiry editing and Won-to-Client forms include Scan / Upload. Each scanner has separate **Front** and **Back** photo/upload controls; either side can be used alone. Results merge into one editable review. Conflicting Front/Back values require a source choice or correction. Only selected fields are applied, existing values are initially unchecked, and scanning never saves a record or changes owner, stage, consent or GPS coordinates.

Images are recognized in the browser with Tesseract.js 6.0.1, loaded on demand from jsDelivr; its worker downloads the OCR core and language models. No paid API key is required. Internet is required to load those resources, and downloads may take time on the first scan. English and Tamil + English are available. Supported input: JPG, PNG, WebP, up to 10 MB and 40 megapixels per side. PDF/HEIC files should be supplied as a supported screenshot/photo. Extraction is conservative and works best with clearly printed text and field labels; review and correct uncertain values. Current profile amounts are INR, so foreign-currency amounts are not automatically mapped.

Scanned contact details can be reviewed/edited in the optional contact section of Data / Add Client. Saving creates or reuses a company-local contact with pending consent; existing contact details are not overwritten. A Data record preserves the selected contact through Lead conversion, rather than substituting a different primary contact. Website details are saved on the company. No extra database migration is required for scanning beyond the existing CRM schema.


### Multiple people in Data / Add Client

The profile form now has repeatable Contact 01, Contact 02, etc. blocks with name, designation, phone, WhatsApp and email, plus Add another contact, Remove and Primary contact controls. Each contact has its own Front / Back scanner; applying a scan changes only that person. The company scanner handles company/location/service fields separately. Removing a draft never deletes an already saved CRM contact. Empty optional blocks are skipped, partial contacts require a name, and exact duplicate people are rejected; different people may share a company phone. Up to 20 contacts can be submitted per entry.

Saving creates/reuses one company and its contacts in one transaction. The selected person becomes the company primary and is preserved in the Data record, so Go to Lead still uses that person even if the company's primary later changes. Data cards offer a contact picker for Call / WhatsApp / Email; this picker does not change the saved Lead primary. New Enquiry and Lead-to-Enquiry forms provide company-scoped contact selection. Conversion preserves all company contacts and rejects contact IDs from another company. Add Client also supports multiple people and stores the selected primary contact. Legacy single-contact payloads remain supported; no database migration is needed for this change.


### Search across CRM pages

Record lists have text search above their results, including appointments (list and calendar), follow-ups, reminders, attendance history, team accounts, AI Pending, report tables, imports and integration history. Company/client details include searches for their linked contacts and deals, and activity timelines have a separate history search. Dashboard search covers recent activity; Sheets provides separate connection/category-directory and paginated-row searches. The retired Quotations URL still redirects to the searchable enquiry pipeline.

Date, month, status, owner and team visibility filters remain in effect. Attendance/report summary totals stay unchanged when searching their rows. Import preview search only filters the display; edits retain original row indexes and import still processes all reviewed rows. Clearing submitted Tasks/Daily Logs searches also clears the active filter. Existing server-search pages reject stale responses when queries change quickly. Data search now includes company, contacts, contact methods, location, service, scope, quote reference and owner; integration searches run before history limits and preserve message ownership/global-log restrictions.


### Step calendars and scheduling

Data, Leads, Enquiry and Clients each have their own calendar below the records. Use a record's **Schedule** action to create a follow-up (blue) or appointment (green), choose its company contact and an active assignee in your reporting team. Dates and reminders use IST. Calendar details support completion, rescheduling and downward reassignment; appointments can also be cancelled. Main Follow-ups and Appointments pages include a workflow-step filter and reassignment.

Scheduling visibility follows the assigned member's reporting chain, including on the dashboard and reminders. A previous creator does not retain access after their item is reassigned outside their reporting subtree. Source record permissions are checked separately before creating work; assigning an item does not transfer the company or source record. Pending work follows Data → Lead → Enquiry → Client and Enquiry → Repeat Lead atomically, preserving its creator, contact, assignee, original step and completed history. Work without a step link remains on the main scheduling pages/dashboard; existing enquiry-linked work is backfilled by the update.

Before starting this version, apply the additive update against the same database used by Next.js (including any `.env.local` override), regenerate Prisma, then restart the dev server:

```sh
npm run db:update:sales-flow
npx prisma generate
npm run dev
```

`npm run dev` also runs both additive updates before starting; no data reset is performed.

### Shared categories and services

Founder, CEO, Director, General Manager and HR manage the shared catalogue from
Dashboard → Categories & Services (`/services`). Other signed-in staff can read
and select options but cannot change the catalogue, including through the API.
The initial six categories and 46 options match the supplied screenshots.

`npm run db:update:sales-flow` now includes
`prisma/updates/20261204_service_catalog.sql`; `npm run dev` runs it automatically
through predev. Restart an existing dev server after applying the schema so its
Prisma client picks up ServiceCatalog. The update seeds once and never replaces
administrator edits on subsequent runs.

Forms use a shared checkbox picker. Selections are saved as category-qualified,
newline-separated text in the existing service/profile fields so Data → Lead →
Enquiry → Client conversions and older records continue to work. Existing,
scanned, hidden or renamed service snapshots stay selected until explicitly
unchecked. Hiding categories/services removes them from new choices while
preserving saved records. A catalogue version check rejects concurrent edits
with 409; reload and reapply your changes in that case.

### Personal notification and reminder sounds

Open **Settings → Notification & Sounds** while signed in. Each sound has its own enabled switch and System Default, Custom MP3 or Silent mode. Select an MP3 from the device (up to 5 MB), preview it, set the shared volume, and choose **Save Preferences**. Use **Reset to Default** followed by **Save Preferences** to remove saved MP3s and restore the default chime. Custom clips play for at most 30 seconds.

Preferences and MP3 blobs are stored together in the browser's IndexedDB under the signed-in staff ID. They persist across reloads and sign-out/sign-in on that browser, without adding server storage or a database migration. Other browsers/devices need separate configuration; clearing site data removes the saved sounds. No MP3 is uploaded to the server.

The bell's existing live updates trigger notification sound for new unread notifications, announcements or increases in task/chat/review counts, and a separate sound for newly delivered reminders. The service worker uses the same reminder occurrence ID for foreground push alarms, avoiding duplicate live-refresh/push playback; a snoozed reminder can sound again. Open and interact with CRM to enable browser audio. When the browser/app is closed or audio is blocked, native notification sound follows device settings. Incoming chat-call ringtones remain separate.

Validation: `node --import tsx --test tests/alert-sounds.test.ts tests/pwa-push.test.ts`. On a real device, also test a valid MP3, a corrupt file, mute/volume, account switching, page reload, a due reminder and its snooze, and background push delivery.
