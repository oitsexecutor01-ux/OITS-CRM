import { MessageSquare, Phone } from "lucide-react";
import { normalizePhone } from "@/lib/validators";

const VALID_PHONE = /^[1-9]\d{6,14}$/;
const linkClass = "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

interface ContactDirectLinksProps {
  contact: { name: string; phone?: string | null; whatsappNumber?: string | null };
}

/** One-tap dialer and WhatsApp chat links. These do not log an activity. */
export function ContactDirectLinks({ contact }: ContactDirectLinksProps) {
  const phone = normalizePhone(contact.phone || contact.whatsappNumber);
  const whatsapp = normalizePhone(contact.whatsappNumber || contact.phone);
  const canCall = VALID_PHONE.test(phone);
  const canWhatsApp = VALID_PHONE.test(whatsapp);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={canCall ? `tel:+${phone}` : undefined}
        aria-label={`Call ${contact.name}`}
        aria-disabled={!canCall}
        title={canCall ? `Call +${phone}` : "No valid phone number saved"}
        className={`${linkClass} border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100`}
      >
        <Phone className="h-3.5 w-3.5" />
        Call
      </a>
      <a
        href={canWhatsApp ? `https://wa.me/${whatsapp}` : undefined}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`WhatsApp ${contact.name}`}
        aria-disabled={!canWhatsApp}
        title={canWhatsApp ? `WhatsApp +${whatsapp}` : "No valid WhatsApp number saved"}
        className={`${linkClass} border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}
      >
        <MessageSquare className="h-3.5 w-3.5" />
        WhatsApp
      </a>
    </div>
  );
}
