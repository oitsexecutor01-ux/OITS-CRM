# OITS CRM analysis and improvements

Reviewed: 30 November 2026.

## Scope and current architecture

The project has 20 page files and 49 API route files. It uses Next.js App Router, React, TypeScript, PostgreSQL through Prisma, signed JWT cookies, and four roles: Founder/Admin, Sales Manager, Sales Staff, and Delivery Staff.

Existing modules cover leads, companies, contacts, enquiry stages, quotations, receipts, follow-ups, appointments, reminders, spreadsheet import, client conversion, delivery handoffs, reports, WhatsApp, AI calling, and an administrator review queue for inbound AI records. These modules already form a useful sales-to-delivery workflow.

The review covered the route inventory, schema and relationships, authorization helpers, conversion flows, integrations, scheduling, imports, reporting, shared components, and page request patterns. This is a source review with automated regression checks, not a completed live end-to-end or penetration test.

## Bugs fixed in this pass

| Area | Original problem | Change |
| --- | --- | --- |
| Quick Actions | React effect state updates failed lint; mobile and main progress could disagree | Shared storage subscription with `useSyncExternalStore`, same-tab events, cross-tab updates and validated stored steps |
| Webhooks | Missing configured secrets allowed public requests to write CRM records | HMAC verification fails closed; AI calling and Oculix return 503 until their secrets are configured |
| AI calling | A provider callback for an already-created outbound call was discarded as a duplicate | Updates the existing call, retains its company/contact links, and checks event status/summary before ignoring repeats |
| Lead conversion | Conversion checks happened outside the transaction, allowing overlapping conversions | Reads and guards moved inside a serializable transaction; existing converted enquiry also blocks conversion |
| Lead editing | Editing without a status reset the lead to NEW; conversion could be faked through normal creation | Preserves existing status; converted links retain CONVERTED; conversion must use its dedicated endpoint |
| Client conversion | Later WON enquiries for an existing client could produce repeated delivery handoffs | Checks existing handoffs inside a serializable transaction; prevents selecting a client from a different company |
| AI review | Simultaneous review requests could create multiple CRM records | Conditional status claim inside the write transaction; rejection also checks pending status atomically |
| Record relationships | Independent company/contact/enquiry/quotation IDs could mix unrelated customers | Added company relationship checks on enquiry create/update, appointment/follow-up/quotation/receipt creation, conversion contacts and import updates; AI review checks contact ownership |
| References | `count + 1001` reused identifiers after deletion and collided during parallel saves | UUID-based generated client, quotation and receipt references, retaining their prefixes; existing references are unchanged |
| Dates | Datetime-local values with seconds/fractions could fail; invalid calendar values reached Prisma | Correct IST parsing, calendar validation and shared date validation before writes |
| Appointment reminders | Cancellation left reminders active; editing allowed end before start; reopening did not recreate a usable reminder | Validates effective start/end, completes reminders for inactive appointments, resets or creates reminders on scheduling |
| Reminder state | Rescheduling/snoozing retained completed timestamps; follow-up snooze lost changed reminder minutes | Resets completion state and persists snooze reminder settings |
| Reminder worker | Separate app/worker processes could send the same fetched reminder | Conditional database claim, earliest-first batches, accurate processed count, bounded webhook request time |
| Calendar export | A staff member could export another user's private reminder using its ID | Added the same owner/admin/manager check used by reminder mutation |
| Service worker | Authentication redirects could intercept `/sw.js` after session expiry | Service worker script is public so background push registration can access it |
| Import validation | One blank company name prevented the entire batch from reaching row-by-row review | Invalid company rows can reach duplicate review and individual rejection |
| Phone numbers | Phone normalization discarded every country code; WhatsApp received truncated destinations | Explicit country codes retained; local ten-digit numbers use the CRM's India default; international `00` prefix supported |
| API errors | Malformed JSON, missing foreign keys and transaction conflicts produced generic failures | Returns 400 for malformed/invalid links and 409 for conflicting transactions |
| Administration | An administrator could remove their own admin role | Self-demotion blocked, alongside the existing self-deactivation protection |
| Demo accounts | Demo login shortcuts and their shared password appeared on production login pages | Shortcuts shown only in development; production seeding requires a supplied password of at least 12 characters |
| Integration requests | A stalled provider could hold an API request indefinitely | Default ten-second timeout per retry attempt |

No database migration or existing-data write was performed. Production seed protection does not rotate passwords in databases that were already seeded.

## Verification

- `npm test`: **16 passed**. Tests cover IST parsing including seconds/fractions and invalid dates, import row review, country code matching, webhook authentication, outbound AI callback updates, company relationship rejection, reference generation, API error statuses, and competing worker claims. Database calls in these tests are mocked.
- `npm run lint`: **passed** after the fixes.
- `npx tsc --noEmit`: **passed** after the fixes.
- `npm run build`: **not verified**. The initial attempt failed fetching configured Google Fonts. A subsequent attempt failed because Turbopack's CSS loader could not bind a process port in this execution environment (`Operation not permitted`). Neither result establishes a successful production build.
- Read-only PostgreSQL connectivity check: **unavailable** at the configured local `127.0.0.1:55432` endpoint. Login, real CRUD, transaction concurrency, UI interactions and persistence need verification with the database running.
- No live WhatsApp messages, calls, push notifications, deployments or provider-account changes were performed.
- The folder has no Git repository metadata, so a Git diff/commit was unavailable.

## Remaining findings and implementation priorities

| Priority | Finding | Required improvement |
| --- | --- | --- |
| P1 | Login has no application rate limiting, password recovery or session revocation; existing seeded accounts may still have demo passwords | Add a shared login limiter, recovery flow, session version/revocation and verify existing production account passwords |
| P1 | Most entity APIs expose records at role/module level, rather than consistently restricting records to the assigned staff member | Define whether sales staff should see all records or only assigned records, then enforce that policy in every list/detail/write/export endpoint |
| P1 | Reminder status means available in-app, not guaranteed external delivery; failed push/webhook sends are not durably retried | Use a persistent delivery queue with per-channel attempts, retry/backoff, failure logs and worker heartbeat; run a dedicated worker where app processes can sleep |
| P1 | Reports and dashboard sum monetary values across currencies; monthly WON counts use mutable record dates rather than a dedicated won-at timestamp | Group money by currency or define exchange-rate rules; store stage transition timestamps and report from them |
| P1 | Several page actions ignore unsuccessful HTTP responses and some loading paths lack a visible error state | Add consistent request handling, visible errors, retry and pending-submit protection throughout the UI; make navigation/actions follow role permissions |
| P1 | A complete production build and database-backed workflow test remain unverified | Re-run build in an environment supporting font download and loader processes; test each role through lead → enquiry → quotation → WON → client → delivery |
| P2 | Lists generally return every matching record; integration matching reads the whole contacts table | Add server pagination, indexed normalized contact fields, narrow search queries and request cancellation |
| P2 | Import duplicate checks primarily compare against saved records and can miss repeats within the uploaded file | Detect within-batch duplicates, validate update targets and add an idempotent import commit token |
| P2 | Webhook arrival order, concurrent duplicate delivery and provider-specific intermediate events need stronger handling | Persist provider event IDs, process state transitions monotonically and exercise retry/out-of-order contract tests for the selected provider |
| P2 | Company name normalization strips non-Latin characters | Add Unicode-aware normalization with a backfill and collision review before changing existing unique keys |
| P2 | No migration history or dependency lockfile was found in this source folder; README is starter text | Add reviewed migrations, reproducible dependency locking, setup/runbook docs, backups and CI checks |

## Suggested pro features

These are proposals, not features implemented in this pass. They are based on the project's existing modules.

### First: improve daily sales operations

1. **Today / My Work dashboard:** assigned leads, overdue tasks, appointments, unanswered proposals and next action in one view.
2. **Stage automation:** create follow-up tasks when a quotation is sent, escalate overdue leads and require a loss reason when closing a deal.
3. **Quotation documents and approvals:** branded PDF, line items, configurable taxes/discounts, version history, manager approval and customer acceptance tracking.
4. **Revenue reporting:** currency-safe booked value, collections, outstanding balance, staff targets, source conversion and pipeline ageing.
5. **Reliable notifications:** in-app notification centre, unread badges, channel delivery status and retry controls.

### Next: reduce manual work

6. **Unified customer timeline:** notes, messages, call summaries, files, tasks, quotes and payments on a single customer page.
7. **Lead routing and deduplication:** round-robin assignment, ownership rules, duplicate merge preview and import history.
8. **Calendar workflow:** availability, conflict detection, recurring appointments and selected calendar synchronization.
9. **Delivery milestones:** owner, checklist, due dates, blockers, attachments, scope changes and completion approval per client project.
10. **Search and saved views:** global search, reusable filters, bulk assignment, bulk task creation and controlled exports.

### Later: customer and AI capabilities

11. **Customer portal:** customer-scoped access to quotations, approvals, project status, files and receipts.
12. **AI assistance with review:** summarize conversations, suggest next steps, draft responses and surface neglected deals before a user approves any outbound action.
13. **Management controls:** configurable permissions, detailed audit history, soft deletion/recovery, backup verification and account session controls.

Recommended implementation order: finish database/build verification → reporting and notification reliability → Today dashboard and stage automation → quotation documents → delivery milestones → customer portal and AI assistance.
