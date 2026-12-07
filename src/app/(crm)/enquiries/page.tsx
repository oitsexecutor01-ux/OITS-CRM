import EnquiriesPage from "./EnquiriesPage";

// AppShell waits for browser authentication before mounting this page.
// This must be set on the page itself: the layout's opt-out is not inherited.
export const instant = false;

export default function Page() {
  return <EnquiriesPage />;
}
