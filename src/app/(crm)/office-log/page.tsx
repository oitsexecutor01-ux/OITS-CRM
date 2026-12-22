import OfficeLogClient from "./OfficeLogClient";

export const metadata = {
  title: "Office Log · OITS CRM",
};

// AppShell mounts this page only after browser authentication completes.
// Its client-rendered contents cannot participate in static instant validation.
export const instant = false;

export default function OfficeLogPage() {
  return <OfficeLogClient />;
}
