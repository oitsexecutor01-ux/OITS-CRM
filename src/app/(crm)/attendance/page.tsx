import AttendanceClient from "./AttendanceClient";

// AppShell mounts this page only after browser authentication completes.
// Its client-rendered contents cannot participate in static instant validation.
export const instant = false;

export default function AttendancePage() {
  return <AttendanceClient />;
}
