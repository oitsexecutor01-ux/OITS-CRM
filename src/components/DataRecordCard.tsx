"use client";

import { useId } from "react";
import { profileContacts, primaryProfileContact } from "@/lib/profile-contact";
import { formatCurrency, formatDate } from "@/lib/utils";
import { DataRecordStatus, type DataStatus } from "./DataRecordStatus";
import { DataRecordRemark } from "./DataRecordRemark";
import { DataRecordCall } from "./DataRecordCall";
import { normalizePhone } from "@/lib/validators";
import { DataRowActions, type ActionDataRecord } from "./DataRowActions";
import { CampaignRecordCardFrame } from "./CampaignRecordCardFrame";

type Props = {
  record: ActionDataRecord & { payload: { status?: DataStatus } };
  selectedContactIndex?: number;
  onContactChange: (index: number) => void;
  onStatusSaved: (status: DataStatus) => void;
  onRemarkSaved: (remark: string) => void;
  onChanged: () => void;
  onMoveToCampaign?: () => void;
  onClient360Saved?: () => void;
  campaignId?: string;
  groupName?: string;
};

export function DataRecordCard({
  record, selectedContactIndex, onContactChange, onStatusSaved, onRemarkSaved,
  onChanged, onMoveToCampaign, onClient360Saved, campaignId, groupName,
}: Props) {
  const contactSelectId = useId();
  const { company, payload } = record;
  const people = profileContacts(payload);
  const primaryContact = primaryProfileContact(payload);
  const primaryIndex = payload.primaryContactIndex ?? 0;
  const contactIndex = selectedContactIndex ?? primaryIndex;
  const contact = people[contactIndex] ?? primaryContact;

  return (
    <CampaignRecordCardFrame title={company.name} subtitle={primaryContact?.name || "Name not provided"} groupName={groupName}>
          <div className="space-y-4 border-t border-slate-100 px-4 py-4 sm:px-5">
            <dl className="grid grid-cols-2 items-start gap-x-4 gap-y-3 text-sm lg:grid-cols-3 lg:gap-x-6 [&_dt]:mb-1 [&_dt]:text-xs [&_dt]:font-semibold [&_dt]:text-slate-500 [&_dd]:wrap-break-word [&_dd]:text-slate-800">
              <div className="min-w-0">
                <dt>Industry / City</dt>
                <dd>{[company.industry, company.city].filter(Boolean).join(" · ") || "—"}</dd>
                {company.website && <dd className="mt-1 text-xs">{company.website}</dd>}
              </div>
              <div className="min-w-0">
                <dt>{people.length > 1 ? <label htmlFor={contactSelectId}>Contact person · {people.length} people</label> : "Contact person"}</dt>
                <dd>
                  {people.length > 1 ? (
                    <select id={contactSelectId} value={people[contactIndex] ? contactIndex : primaryIndex} onChange={event => onContactChange(Number(event.target.value))} className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs">
                      {people.map((person, index) => <option key={index} value={index}>{person.name}{person.jobTitle ? ` · ${person.jobTitle}` : ""}{index === primaryIndex ? " · Primary" : ""}</option>)}
                    </select>
                  ) : [contact?.name, contact?.jobTitle].filter(Boolean).join(" · ") || "Name not provided"}
                </dd>
              </div>
              <div className="min-w-0">
                <dt>Phone / Email</dt>
                <dd>{contact?.phone || contact?.whatsappNumber || "Phone number not provided"}</dd>
                {contact?.extraPhones?.map(phone => {
                  const number = normalizePhone(phone);
                  const valid = /^[1-9]\d{6,14}$/.test(number);
                  return <dd key={phone} className="my-1 flex flex-wrap items-center gap-2">{phone}
                    <DataRecordCall compact id={record.id} phone={number} name={`${contact.name} on ${phone}`} disabled={!valid || !record.canManage} onSaved={onChanged} />
                    {valid && <a href={`https://wa.me/${number}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${contact.name} on ${phone}`} className="text-xs font-semibold text-emerald-700 hover:underline">WhatsApp</a>}
                  </dd>;
                })}
                {contact?.whatsappNumber && contact.whatsappNumber !== contact.phone && <dd>WhatsApp {contact.whatsappNumber}</dd>}
                {contact?.extraWhatsapps?.map(phone => {
                  const number = normalizePhone(phone);
                  return <dd key={phone}>WhatsApp {/^[1-9]\d{6,14}$/.test(number)
                    ? <a href={`https://wa.me/${number}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${contact.name} on ${phone}`} className="font-semibold text-emerald-700 hover:underline">{phone}</a> : phone}</dd>;
                })}
                <dd>{contact?.email?.trim() || "Email not provided"}</dd>
                {contact?.extraEmails?.map(email => <dd key={email}><a href={`mailto:${encodeURIComponent(email)}`} className="hover:underline">{email}</a></dd>)}
              </div>
              <div className="min-w-0">
                <dt>Service / Quote</dt>
                <dd>{payload.service || "—"}</dd>
                <dd>{formatCurrency(payload.quotedAmount)}{payload.acceptedQuoteRef ? ` · ${payload.acceptedQuoteRef}` : ""}</dd>
                {payload.agreedScope && <dd className="whitespace-pre-wrap">{payload.agreedScope}</dd>}
              </div>
              <div className="min-w-0">
                <dt>Owner / Date</dt>
                <dd>{record.owner.name}</dd>
                <dd>{formatDate(record.createdAt)}</dd>
              </div>
              <div className="min-w-0">
                <dt>Status</dt>
                <dd className="[&>div]:min-w-0"><DataRecordStatus id={record.id} companyName={company.name} value={payload.status ?? null} canManage={record.canManage} onSaved={onStatusSaved} /></dd>
              </div>
              <div className="col-span-full min-w-0">
                <dt>Remark</dt>
                <dd className="[&>div]:w-full [&>p]:min-w-0 [&>p]:max-w-none"><DataRecordRemark id={record.id} companyName={company.name} value={payload.remark ?? ""} canManage={record.canManage} onSaved={onRemarkSaved} /></dd>
              </div>
            </dl>
            <div className="border-t border-slate-100 pt-4">
              <DataRowActions record={record} contact={contact} campaignId={campaignId} onChanged={onChanged} onMoveToCampaign={onMoveToCampaign} onClient360Saved={onClient360Saved} />
            </div>
          </div>
    </CampaignRecordCardFrame>
  );
}
