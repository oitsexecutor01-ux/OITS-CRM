# Google Sheets category sync

The admin sidebar **Sheet Categories** page (`/sheet-categories`) connects a private Google spreadsheet. Each grid tab becomes a category, keyed by spreadsheet ID + Google's stable numeric tab ID. New tabs are discovered every sync, including empty tabs; renaming a tab renames its existing category. Each populated row creates or links a Company, Contact and Client. Sheet category management stays admin-only; linked records are visible through the existing Companies, Contacts and Clients pages and their existing permissions. CRM edits are not sent back to Sheets. Leads, enquiries, sales and financial transactions are not fabricated from directory rows.

## Server setup

1. In Google Cloud Console, select/create a project and enable **Google Sheets API**.
2. Under **IAM & Admin → Service Accounts**, create an account and a JSON key. No project-wide IAM role is needed for reading an explicitly shared sheet.
3. Set `GOOGLE_SHEETS_CLIENT_EMAIL` to its `client_email` and `GOOGLE_SHEETS_PRIVATE_KEY` to its `private_key` in the server environment. Literal `\n` or real PEM newlines are supported. Never commit the key, enter it in a browser form, or send it in chat.
4. Keep the Sheet's **General access Restricted**. Share the spreadsheet with that service account email as **Viewer**. No editor or domain delegation is needed.
5. Apply the additive migration: `npx prisma db execute --file prisma/updates/20261201_google_sheets.sql --schema prisma/schema.prisma`. Also apply `npx prisma db execute --file prisma/updates/20261201_google_sheets_crm.sql --schema prisma/schema.prisma` for CRM links. Generate the client with `npx prisma generate`. Restart the CRM process after changing environment variables or generating the Prisma client.
6. Open **Sheet Categories**, save the prefilled spreadsheet link, and choose **Sync now**. The page shows the sharing email, setup state, last sync and errors.

The supplied spreadsheet ID is `1Qm8IU8CTbsxha_CPZ81llAfy3UG8oiQm8r5LrmB-FOA`. A tab's `gid` is not the connection identifier; the entire spreadsheet is connected.

## Sheet layout

Tabs can be named Hospital, Schools, etc. Row 1 must contain unique, nonblank column headers. Any additional columns are displayed dynamically. For populated tabs, include **Record ID** (`record_id` or `ID` also accepted) and assign each row a unique permanent value such as H001. IDs are scoped to a tab. Keep IDs unchanged when sorting, moving or editing rows. Use a new ID for a genuinely different record. Format phone-number and ID columns as plain text to preserve leading zeroes. Header-only and completely empty tabs create empty categories.

Suggested header row:

```text
Record ID | Name | Contact Person | Phone | Email | City | Address | Notes
```

A sync validates all tabs before committing any changes. Duplicate/missing IDs or invalid headers fail the whole sync and preserve the last successful snapshot. Rows removed from the source are retained and labeled **Source removed**; use **Include removed rows** to see them. Removed tabs remain as labeled categories containing their last successful data. Restoring the same tab/row ID reactivates it. Creating a replacement tab with the same title but a different Google tab ID creates a distinct category.

## Background operation and limits

Next.js Node instrumentation starts a worker which checks every 30 seconds for connections due at five-minute intervals. This requires a continuously running server. For serverless deployments, run `npm run worker:sheets` on an always-on worker host with the same database and credentials. No browser session is needed. Next.js loads `.env.local`; the standalone worker loads `.env`, so configure the actual worker environment accordingly.

A database lease prevents simultaneous manual/background syncs. Fencing prevents an expired worker from committing over a newer sync. Changes are committed atomically. Pausing a connection prevents in-flight snapshots from committing. Google/API/network errors preserve the existing data. Five minutes is a target interval; API latency, retries and large spreadsheets add delay. The page refreshes displayed data every 30 seconds.

The initial implementation supports 10,000 populated rows and 100 columns per tab; full tab ranges are read, and overflow is rejected instead of silently importing a partial snapshot. Responses exceeding 25 MB per batch are rejected with existing data preserved. Archive historical removed rows into a separate spreadsheet if stored snapshots become too large. Other non-grid sheet types are not imported. There is no destructive delete action.

Official references: [service account authentication](https://developers.google.com/identity/protocols/oauth2/service-account), [sheet metadata](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get), [reading values](https://developers.google.com/workspace/sheets/api/guides/values).

## CRM field mapping

`Name` or `Company Name` is required for every populated row. `School Name`, `Hospital Name`, `Organisation Name` and `Organization Name` are accepted aliases. Company names follow the CRM normalized-name matching rule; each source row is permanently linked using category/tab ID + Record ID. A company rename updates the linked company, unless the new name belongs to another company, in which case sync fails with an actionable conflict. Multiple rows/tabs for the same company reuse its single Client profile.

| Sheet column | CRM destination |
| --- | --- |
| Name / Company Name | Company name |
| Tab name | Default company industry and category tag |
| Industry / Category | Explicit company industry override |
| City, Address, State, Postal Code / Pin Code, Country, Website | Company details |
| Contact Person / Contact Name | Contact name (falls back to company Name) |
| Phone / Mobile, Email, WhatsApp, Job Title / Designation | Contact details |
| Service | Client service (new clients default to General) |
| Requirement, Notes | Client requirement and preserved notes |

An existing company is reused by normalized name. An existing contact is reused only within that company, by matching phone/email (or name when neither is supplied). Ambiguous matches fail instead of choosing a person. New contacts have UNKNOWN consent. Existing consent, assignment, client status, quotations, activities and deal values stay unchanged.

For linked rows, a mapped field is overwritten only when that field's Sheet value changes since its last successful sync. This lets staff maintain CRM details without having them reset every five minutes. A present blank value clears that mapped optional field when changed; removing a column leaves the CRM field untouched. CRM records remain when a Sheet row or tab is deleted; source links are marked removed. The Sheet Categories table includes links to Company and Client profiles and the Contacts directory. Existing CRM data remains editable through its normal ownership checks.

All category snapshots and CRM writes commit in the same transaction, so any validation or database failure preserves the previous state. Large first imports may exceed the 60-second database transaction timeout; reduce the spreadsheet size if this happens. A successful directory-only sync from an earlier version is upgraded into linked CRM records on the next sync.
