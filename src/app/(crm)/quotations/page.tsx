import { redirect } from "next/navigation";

export default function QuotationsPage() {
  redirect("/enquiries?stage=QUOTATION");
}
