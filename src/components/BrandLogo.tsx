import Image from "next/image";

export function BrandLogo({ size = 48 }: { size?: number }) {
  return <Image src="/branding/oits-crm-logo.png" alt="OITS CRM logo" width={size} height={size} className="shrink-0 rounded-lg bg-white object-contain p-1" />;
}
