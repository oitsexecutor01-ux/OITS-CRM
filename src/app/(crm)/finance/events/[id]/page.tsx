import FinanceEventDetailClientPage from "./ClientPage";

export const instant = false;

export default async function FinanceEventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FinanceEventDetailClientPage eventId={id} />;
}
