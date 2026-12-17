# WhatsApp Shared Inbox Administrator Guide

Open **My Workspace → WhatsApp Inbox**. Active workspace members can read and reply to the shared threads in their workspace. Assignment identifies the staff member responsible for a conversation. Connection management and template registration require a workspace owner or the Founder Admin role. CRM record search and linked record details also follow the CRM's existing record permissions.

## Deploy the database update and worker

Run the database update against the PostgreSQL database for the deployment, then regenerate Prisma and deploy the application. The inbox update is included in the CRM’s existing sales flow update command. For an already current production database, deploy the inbox update directly as shown below. Supply the deployment’s `DATABASE_URL` to the process explicitly.

```sh
npx prisma db execute --schema prisma/schema.prisma --file prisma/updates/20261216_whatsapp_inbox.sql
npx prisma generate
```

The update preserves the old integration's message history, including direction and creation dates. Old records without a connection or thread stay in integration history. Move callers of `/api/integrations/whatsapp/send` to the conversation messages endpoint. Retrying a request to the old endpoint returns HTTP 410.

Run `npm run worker:whatsapp` on a persistent Node host with the same database and Meta environment variables as the CRM. Set `NODE_ENV=production` for a production worker. The app attempts a send after saving it to the outbox. The worker handles pending work after interruptions and scheduled retries. The worker also needs `REALTIME_SECRET` and `REALTIME_PUBLISH_URL` to refresh open inboxes immediately. The existing CRM Socket.IO relay remains optional. Visible tabs reconcile every 15 seconds without the relay, and every 60 seconds when connected. See [realtime.md](realtime.md) for relay configuration.

## Environment variables

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection for the CRM and worker |
| `JWT_SECRET` | Existing CRM authentication secret, configured on the CRM deployment |
| `WHATSAPP_APP_SECRET` | Meta app secret used to verify signatures on the raw request body |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Random server-side verification token that matches the token entered in the Meta app dashboard |
| `WHATSAPP_GRAPH_API_VERSION` | Supported Graph API version in `vNN.0` format. The default is `v25.0`. |
| `WHATSAPP_META_CONNECTIONS` | Server-side JSON array mapping each Meta business phone ID to one organization, its WABA, and the environment variable names for its credentials |
| `WHATSAPP_WORKSPACE_ACCESS_TOKEN` | Example reference for a workspace-specific system user access token. Provision a separate named variable for each required credential. |

Example registry entry with placeholder IDs and secret references:

```json
[
  {
    "organizationId": "YOUR_CRM_ORGANIZATION_ID",
    "accountId": "100000000000000",
    "phoneNumberId": "200000000000000",
    "secretRef": "WHATSAPP_SIVAN_ACCESS_TOKEN"
  }
]
```

Set `WHATSAPP_SIVAN_ACCESS_TOKEN` in the host's secret manager. Grant the Meta system user access to the WABA and phone number, including `whatsapp_business_messaging` and `whatsapp_business_management` for messaging, health checks and the template registry. A registry entry may include `verifyTokenRef` for a phone-specific callback verification token. Secret names must begin with `WHATSAPP_` and end in `ACCESS_TOKEN` or `VERIFY_TOKEN` as appropriate. Never place credentials in a `NEXT_PUBLIC_` variable. The CRM stores references and resolves values only on the server.

One CRM deployment verifies POST callbacks against one Meta app secret. Each registered Meta phone must be subscribed through that app. The `TWILIO` schema value reserves a transport identifier. This implementation supports Meta Cloud and Sandbox connections.

## Connect Meta Cloud

1. Create the WhatsApp Business Account and configure its business phone in Meta. Provision the organization, WABA and phone IDs in the CRM registry and restart the CRM and worker.
2. Open **WhatsApp Inbox → Connection settings**. Choose **Meta Cloud**, enter the WABA and phone number IDs, and select **Connect**. The health check looks up the phone on that WABA using the configured token. A healthy check confirms Graph access. The **Last webhook** field confirms callback activity separately.
3. In the Meta app dashboard, set the HTTPS callback to `https://YOUR_CRM_DOMAIN/api/webhooks/whatsapp` and enter the same verification token configured on the server. If using a provisioned phone-specific token, append `?phoneNumberId=YOUR_META_PHONE_ID` and use the token from that connection’s `verifyTokenRef`. Keep the global verification token configured.
4. Subscribe the app to the WABA's `messages` field. Send a test customer message from a permitted number. Verify the inbound message, reply within the window, and confirm that real delivery callbacks advance the outgoing status.
5. Create templates and submit them for approval in WhatsApp Manager. In **Connection settings**, register or refresh each by business number, exact name, and language code. The CRM reads the approval state from Meta. The composer supports static templates. Templates with variables, media headers or buttons are visible in the registry and unavailable in the picker. A template's name and language can be registered to one connection per workspace.

For a no-send test, create a **Sandbox** number in **Connection settings**. Use **New chat** and enter an optional simulated inbound message. Register a Sandbox template to exercise closed-window sends. Sandbox never contacts Meta or WhatsApp recipients.

In local development, a General Manager or inbox admin can open a test chat directly from **New chat** when no number is connected. The CRM creates a shared local Sandbox number for that workspace on the first successful test chat. Use a fictional customer number and enter a simulated inbound message to try replying.

## Customer-service window and consent

- Each customer message opens or extends the 24-hour customer-service window. A staff reply leaves its expiry unchanged. Within the window, staff can send text, image links and document links. Use an HTTPS media URL reachable by Meta. The inbox fetches supported inbound images and PDFs through an authenticated CRM endpoint.
- Outside the window, staff need an approved template for the selected business number and recorded opt-in for its category. Marketing templates require recorded category consent at any time. Record the source and scope in the customer panel only when there is evidence of the customer's permission.
- `STOP`, `UNSUBSCRIBE`, `CANCEL`, `END` and `QUIT` block all sends in that conversation. `START`, `SUBSCRIBE` and `UNSTOP` reopen the conversation for utility messages, subject to the messaging window and template rules. Inform customers what these keywords do. Staff can override an opt-out by recording a new customer opt-in with its source and scope.
- Automatic linking uses a unique phone match against eligible CRM contacts. Review unassigned or ambiguous conversations and link the correct record, or create a Company, Contact and Enquiry from the customer panel.

See [WhatsApp Business Messaging Policy](https://www.whatsapp.com/legal/business-policy/) and [Meta WhatsApp Business Platform documentation](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/) for provider requirements.

## Recover from delivery failures

| Inbox state | What to check |
| --- | --- |
| Queued | Confirm the outbox worker can reach PostgreSQL. Check message details for a provider throttle. The worker retries explicit rate-limit rejections with backoff. |
| Sent | Meta acknowledged the send. Delivery and read depend on signed provider callbacks. Verify the `messages` subscription and **Last webhook** activity if the status stops advancing. |
| Failed | Check the error detail. Correct invalid permissions, expired tokens, closed windows or template problems before sending again. Refresh a changed template from Meta. |
| Delivery unconfirmed | Check Meta delivery records before manually sending again. The worker avoids automatic duplicate sends after a timeout, ambiguous provider response, or interrupted dispatch. A signed callback can reconcile an unconfirmed send. |

For a repeated API request after an interrupted browser connection, reuse the same `clientRequestId` with the same conversation. The API returns the original row for that key. A deliberate new send after reconciliation takes a new key.

If Meta cannot verify the callback, check the exact callback URL, token and challenge response. For rejected POST callbacks, confirm that `WHATSAPP_APP_SECRET` belongs to the subscribing Meta app and that any proxy preserves `X-Hub-Signature-256` and the exact body bytes. Rotate secrets in the host and restart the CRM and worker. Use **Check health** for diagnostics and **Reconnect** to restore sends after a connection enters an error state.

## Disconnect a business number

Use **Connection settings → Disconnect**. CRM stops accepting inbound events for that connection and fails queued sends that have not started. In-flight requests may already have reached Meta. Conversation history and the audit log remain available in the workspace. If decommissioning the number, remove the Meta app's WABA subscription where appropriate and revoke the relevant token. To resume, provision working credentials, restore the subscription, and select **Reconnect**.
