# CRM project audit and fixes

Date: 5 December 2026

## Result

Seven confirmed issue groups were corrected. The complete automated suite now passes 120 tests, up from 114. ESLint, TypeScript, Prisma schema validation, and the Webpack production build pass.

This is a source and automated regression audit. Live database, browser, and external-provider verification remain incomplete because the configured Neon database was unreachable from this execution environment and Turbopack could not open its required internal port. Passing mocked API tests does not establish that every deployed workflow is working.

## Coverage

The project inventory contains 174 source files and 74 API route files. Review and checks focused on authentication/session handling, reporting hierarchy and access scopes, Data → Lead → Enquiry → Client conversion, company/contact associations, imports, Google Sheets synchronisation, calendars, reminders, attendance, daily logs, staff tasks, reporting, integrations, and build configuration. The existing test suite covers these areas with isolated database/provider stubs.

Existing in-progress Bulk Import work and its navigation changes were preserved. No CRM records were intentionally changed, no migrations were applied, and no external messages were sent during this audit.

## Confirmed issues and corrections

| Issue | Previous behaviour | Correction |
| --- | --- | --- |
| Build depended on Google Fonts availability | Production compilation failed when Geist and Geist Mono could not download. | `src/app/layout.tsx` uses `next/font/local` with Geist assets already included in the pinned Next.js dependency. The same font families remain in use. |
| Integrations route failed generated Next.js type checks | `GET(request?: Request)` was rejected by production-generated route types, although the initial standalone TypeScript check passed. | The route now requires the `Request` argument that Next.js supplies. |
| Business datetimes depended on server timezone | Several handlers validated IST input but then used `new Date()` on a timezone-free string. An input such as `2026-12-05T00:15` could be stored as UTC instead of IST. | Shared validators normalize datetime input to an explicit UTC ISO string before handlers store it. The example now becomes `2026-12-04T18:45:00.000Z`. Explicit offsets retain their instant; date-only business fields retain their calendar date. Scheduling fields require a time. |
| Tamil company identities could collide | The shared company normalizer removed non-ASCII letters and combining marks. Different Tamil names could collapse into an empty key or the same English suffix. | Company keys preserve Unicode letters, marks, and numbers. Bulk Import uses the same normalizer. Distinct Tamil vowel marks remain distinct, and canonically equivalent Unicode names match. |
| Work could link unrelated companies | Permission checks established access to individual records but did not consistently verify that all supplied links belonged to one company. | Shared work validation rejects mismatched company/contact/lead/enquiry/client/quotation links, including for administrators, and rejects a quotation linked to a different enquiry. Activity validation runs inside its write transaction. |
| Invalid Bulk Import bodies could produce HTTP 500 | A JSON `null` body caused a property-access exception before validation. | The action and request body are validated together with Zod. Null, arrays, and invalid actions return HTTP 400. |
| Calendar exports lacked consistent failure handling and newline escaping | Database failures could escape both ICS handlers. CRLF or lone carriage returns in text could introduce unexpected calendar lines. | Both exports use the shared JSON API error handler and escape CRLF, CR, and LF in text values. |

## Verification

| Check | Result |
| --- | --- |
| `npm test` | PASS — 120 tests; zero failures, skips, or cancellations. |
| `TZ=UTC node --import tsx --test tests/project-audit.test.ts tests/bulk-data-import.test.ts` | PASS — 12 targeted tests, including IST storage on a UTC host. |
| `npm run lint` | PASS. |
| `npx tsc --noEmit` | PASS, including production-generated Next.js types after the build. |
| `npx prisma validate` | PASS. |
| `npx next build --webpack` | PASS — compilation, TypeScript, page generation, and build traces completed. The build logged database connection failures while probing the health route. |
| `git diff --check` | PASS. |
| `npm run build` | BLOCKED after resolving the font issue: Turbopack's CSS processing attempted an internal port bind and received `Operation not permitted`. This is an execution-environment restriction; the default command has not been verified successfully here. |
| Read-only database connectivity probe | BLOCKED — configured Neon database could not be reached. |

Six new regression tests are in `tests/project-audit.test.ts`. Existing Bulk Import API coverage also gained malformed-request cases. The suite checks valid writes as well as rejected requests, preserving normal CRM behaviour alongside the fixes.

## Remaining verification and practical limits

- Run `npm run build` in an environment that permits Turbopack's process and internal port operations. The successful Webpack build is the available compilation check, not a browser visual check of a Webpack deployment.
- Verify authenticated page loading and actual database writes against a reachable test database. Actual transaction locking, migration readiness, and production data consistency were not established here.
- Google Sheets live reads/writes, WhatsApp/AI provider delivery, browser push, OCR, and device GPS still need their real-provider/device checks. Their automated coverage uses stubs.
- Existing timestamps and historical company keys were not rewritten. Previously saved data affected by timezone or company-name collisions needs a separate data review before any repair.
- Local font paths are supplied by the currently pinned Next.js version. Check those asset paths when upgrading Next.js.

No claim is made that the project is free of all possible bugs; the confirmed defects above are fixed and the stated automated checks pass.
