import DailyLogsClient from "./DailyLogsClient";

// AppShell mounts this page only after its browser-side session check.
// The initial navigation render therefore cannot validate this segment.
export const instant = false;

export default function DailyLogsPage() {
  return <DailyLogsClient />;
}
