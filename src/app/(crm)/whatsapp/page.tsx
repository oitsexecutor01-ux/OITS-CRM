import Inbox from "./Inbox";

// AppShell mounts this inbox after checking the browser session.
export const instant = false;

export default function WhatsAppPage() {
  return <Inbox />;
}
