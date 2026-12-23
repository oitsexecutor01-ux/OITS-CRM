import RegularTasksClient from "./RegularTasksClient";

export const metadata = {
  title: "Regular Tasks · OITS CRM",
};

// AppShell mounts this page only after browser authentication completes.
export const instant = false;

export default function RegularTasksPage() {
  return <RegularTasksClient />;
}
