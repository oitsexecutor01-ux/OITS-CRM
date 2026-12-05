import { redirect } from "next/navigation";

export default function AppointmentsPage() {
  redirect("/follow-ups?view=ALL");
}
