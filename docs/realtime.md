# Live CRM updates

Chat messages/unread counts, tasks, task work history, daily logs/reviews, follow-ups, reminders, record lists/details, dashboard/calendar/maps, folders/campaigns, attendance, team, notes and reports re-read data in place. Form drafts, filters, current pagination and selections stay in client state. Enquiry/task edit drafts are deliberately preserved when their displayed record refreshes; existing version-conflict checks still apply.

The browser uses one authenticated Socket.IO connection per tab. The persistent relay serves the matching browser client bundle. Successful API mutations publish topic-only invalidations to user rooms; clients never join arbitrary rooms, publish record changes, or receive private records over the socket. Pages fetch their existing permission-checked APIs. Work updates go to the owner, upper reporting chain and leadership. Reassignment also refreshes the previous owner. Personal notes and chat read acknowledgements are private; department/personal message invalidations follow chat membership.

## Start locally

1. Run `npm install socket.io` to install the server package and update `package-lock.json`. Package installation needs npm registry access.
2. Run `node scripts/setup-realtime.mjs` once to create a shared secret and localhost URLs in `.env.local` (existing values are preserved).
3. Restart CRM using `npm run dev`.
4. In a second terminal, run `npm run realtime` and keep it running. The default bind address is 127.0.0.1 and port is 4001.
5. Sign in with two staff accounts using separate browser profiles. Assign a task, submit/review a log, send a chat message and reassign a follow-up. Verify each permitted account updates without refreshing.

When the relay is disconnected, visible CRM pages reconcile silently every 60 seconds. While connected, topic events refresh affected data immediately, with a five-minute reconciliation for missed events and background changes. Most background updates wait until the user stops scrolling or interacting with an editor or modal. Chat and notification checks retain their faster fallback; calls retain their own polling and heartbeat. Reconnecting refreshes current data without reloading the browser.

The bell shows unread chat messages plus active tasks, logs awaiting review and delivered reminders. Its number is the total items needing attention, not a count of persisted unread notification events.

## Deploy with a Vercel CRM

Deploy `npm run realtime` on a persistent Node host (VPS/Render/Railway or equivalent). Keep a single relay process for now; multiple replicas require a shared Socket.IO adapter. Expose the relay through HTTPS with WebSocket upgrades and long polling enabled, and serve `/socket.io/socket.io.js`. Do not use a serverless function for this process.

Set these on the CRM deployment:

- `NEXT_PUBLIC_REALTIME_URL`: the browser-accessible HTTPS relay origin.
- `REALTIME_PUBLISH_URL`: the relay origin reachable by CRM server functions.
- `REALTIME_SECRET`: a random secret of at least 32 characters, identical on both services.

Set `REALTIME_SECRET`, `REALTIME_ALLOWED_ORIGINS` (exact CRM origins separated by commas), `REALTIME_HOST=0.0.0.0`, `REALTIME_PORT` (host's assigned listening port) and `NODE_ENV=production` on the relay. If REALTIME_PORT is unset, the relay uses the hosting platform’s PORT. The relay needs no CRM database credentials. `/publish` only accepts the server secret; `/health` returns a minimal public health check. Authenticated browser credentials expire after five minutes, requiring a fresh active-account check through CRM before reconnecting. No session cookie or JWT signing key is shared with the relay.

The browser loads executable Socket.IO code from this configured relay, so use only your trusted relay origin. If using a Content Security Policy, allow that origin in script-src and connect-src (including wss).

## Limits and verification

Only successful route mutations publish events; failed or unauthorized writes publish none. Relay outages never convert a saved mutation into an error. Reconciliation recovers events missed during an outage. Bulk imports and spreadsheet workers also reconcile through the fallback; this is not a durable event queue. Socket.IO does not replace the separate PWA push delivery path when the app is closed.

Tests cover reporting-chain audiences, private chat membership, token signature/audience/expiry, publish-after-success behavior, relay outages and existing task/log/follow-up access controls. Verify actual multi-device socket delivery after installing the package and starting the relay.
