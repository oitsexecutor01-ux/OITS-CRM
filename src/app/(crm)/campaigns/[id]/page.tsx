import { CampaignDetail } from "@/components/CampaignDetail";

// Company authentication gates the client-rendered campaign details.
export const instant = false;

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CampaignDetail key={id} id={id} />;
}
