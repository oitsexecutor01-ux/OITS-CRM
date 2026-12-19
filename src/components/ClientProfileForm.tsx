"use client";
import { ServicePicker } from "@/components/ServicePicker";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormScanner } from "@/components/FormScanner";
import { ProfileContactsForm } from "@/components/ProfileContactsForm";
import { newContactDraft, prepareProfileContacts } from "@/lib/profile-contact-draft";
import { CONTACT_SCAN_FIELDS, PROFILE_SCAN_FIELDS, matchScannedCompany, type ScanValues } from "@/lib/form-scan";
import { Plus } from "lucide-react";
import { Modal } from "@/components/Modal";
import { LocationFields, emptyLocation, locationDraft } from "@/components/ClientLocation";
import { locationSchema, type LocationCompany } from "@/lib/location";

export function ClientProfileForm({ destination = "clients", campaignId, onSaved, disabled = false, disabledTitle }: { destination?: "clients" | "data"; campaignId?: string; onSaved?: () => void; disabled?: boolean; disabledTitle?: string }) {
  const router = useRouter();
  const [companies, setCompanies] = useState<(LocationCompany & { id: string; name: string; client?: { id: string } | null })[]>([]);
  const [step, setStep] = useState(1);
  const [location, setLocation] = useState({ ...emptyLocation });

  // Add Client Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<"EXISTING_COMPANY" | "NEW_COMPANY">("EXISTING_COMPANY");
  const [companyId, setCompanyId] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [industry, setIndustry] = useState("");
  const [contactDrafts, setContactDrafts] = useState(() => [newContactDraft()]);
  const [primaryContactId, setPrimaryContactId] = useState("");
  const [website, setWebsite] = useState("");
  const [service, setService] = useState("");
  const [acceptedQuoteRef, setAcceptedQuoteRef] = useState("");
  const [quotedAmount, setQuotedAmount] = useState("");
  const [agreedScope, setAgreedScope] = useState("");
  const [kickoffDate, setKickoffDate] = useState("");
  const [targetDeliveryDate, setTargetDeliveryDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadAvailableCompanies = async () => {
    const res = await fetch("/api/companies");
    if (res.ok) {
      const json = await res.json();
      const all = json.companies || [];
      setCompanies(all);
      const nonClients = all.filter((c: { client?: unknown }) => !c.client);
      if (nonClients.length > 0) {
        setCompanyId(nonClients[0].id);
        setMode("EXISTING_COMPANY");
      } else {
        setMode("NEW_COMPANY");
      }
    }
  };

  const openCreate = () => {
    setStep(1);
    setLocation({ ...emptyLocation });
    setCompanyName("");
    setIndustry("");
    const initialContact = newContactDraft();
    setContactDrafts([initialContact]); setPrimaryContactId(initialContact.id); setWebsite("");
    setService("");
    setAcceptedQuoteRef("");
    setQuotedAmount("");
    setAgreedScope("");
    setKickoffDate("");
    setTargetDeliveryDate("");
    setFormError(null);
    void loadAvailableCompanies();
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    let people;
    try { people = prepareProfileContacts(contactDrafts, primaryContactId); }
    catch (error) { setStep(1); setFormError(error instanceof Error ? error.message : "Check the contact details."); return; }
    if (!service.trim()) { setStep(1); setFormError("Select at least one service."); return; }
    if (step === 1) {
      const existing = companies.find((c) => c.id === companyId);
      if (location.address === "" && location.latitude === "") setLocation(mode === "EXISTING_COMPANY" && existing ? locationDraft(existing) : { ...location });
      setStep(2); setFormError(null); return;
    }
    const validated = locationSchema.safeParse({ ...location, latitude: location.latitude === "" ? undefined : Number(location.latitude), longitude: location.longitude === "" ? undefined : Number(location.longitude) });
    if (!validated.success) { setFormError(validated.error.issues[0].message); return; }
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/${destination}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(destination === "data" && campaignId ? { campaignId } : {}),
          location: validated.data,
          website: website || null,
          ...people,
          mode,
          companyId: mode === "EXISTING_COMPANY" ? companyId : null,
          companyName: mode === "NEW_COMPANY" ? companyName : null,
          industry: mode === "NEW_COMPANY" ? industry || null : null,
          city: mode === "NEW_COMPANY" ? validated.data.city : null,
          service,
          acceptedQuoteRef: acceptedQuoteRef || null,
          quotedAmount: quotedAmount ? Number(quotedAmount) : null,
          agreedScope: agreedScope || null,
          kickoffDate: kickoffDate || null,
          targetDeliveryDate: targetDeliveryDate || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || (destination === "data" ? "Failed to save Data." : "Failed to create client."));
        return;
      }
      setModalOpen(false);
      if (destination === "data") onSaved?.();
      else router.push(`/clients/${json.client.id}`);
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const applyScan = (scan: ScanValues) => {
    if (scan.companyName) {
      const match = matchScannedCompany(companies.filter(company => !company.client), scan.companyName);
      setMode(match ? "EXISTING_COMPANY" : "NEW_COMPANY");
      if (match) setCompanyId(match.id);
      setCompanyName(scan.companyName);
    }
    if (scan.industry) setIndustry(scan.industry);
    if (scan.website) setWebsite(scan.website);
    if (scan.service) setService(scan.service);
    if (scan.requirement) setAgreedScope(scan.requirement);
    if (scan.quotedAmount) setQuotedAmount(scan.quotedAmount);
    if (scan.acceptedQuoteRef) setAcceptedQuoteRef(scan.acceptedQuoteRef);
    if (scan.kickoffDate) setKickoffDate(scan.kickoffDate);
    if (scan.targetDeliveryDate) setTargetDeliveryDate(scan.targetDeliveryDate);
    setLocation(current => ({ ...current, ...Object.fromEntries(["address", "city", "state", "postalCode", "country"].filter(key => scan[key as keyof ScanValues]).map(key => [key, scan[key as keyof ScanValues]])) }));
  };
  const nonClientCompanies = companies.filter((c) => !c.client);
  return <>
    <button type="button" onClick={openCreate} disabled={disabled} title={disabledTitle} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" />{destination === "data" ? "Add Data" : "Add Client"}</button>
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={destination === "data" ? (campaignId ? "Add Data to Campaign" : "Add Data Profile") : "Add Client Profile"}
        subtitle="Step 1: Client details · Step 2: Full location"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <FormScanner fields={PROFILE_SCAN_FIELDS.filter(field => !CONTACT_SCAN_FIELDS.includes(field))} companies={nonClientCompanies} values={{ companyName: mode === "EXISTING_COMPANY" ? companies.find(c => c.id === companyId)?.name : companyName, industry, website, ...location, service, requirement: agreedScope, quotedAmount, acceptedQuoteRef, kickoffDate, targetDeliveryDate }} onApply={applyScan} />
          <div className="flex gap-2 text-xs font-semibold"><span className={step === 1 ? "text-indigo-700" : "text-slate-400"}>1. Client Details</span><span>→</span><span className={step === 2 ? "text-indigo-700" : "text-slate-400"}>2. Full Location</span></div>
          {step === 1 ? <>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => { setMode("EXISTING_COMPANY"); setLocation({ ...emptyLocation }); }}
              disabled={nonClientCompanies.length === 0}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                mode === "EXISTING_COMPANY"
                  ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 text-slate-600"
              } disabled:opacity-50`}
            >
              Existing Company ({nonClientCompanies.length})
            </button>
            <button
              type="button"
              onClick={() => { setMode("NEW_COMPANY"); setLocation({ ...emptyLocation }); }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                mode === "NEW_COMPANY"
                  ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 text-slate-600"
              }`}
            >
              New Company
            </button>
          </div>

          {mode === "EXISTING_COMPANY" ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Company *</label>
              <select
                value={companyId}
                onChange={(e) => { setCompanyId(e.target.value); setLocation({ ...emptyLocation }); }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              >
                {nonClientCompanies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Company Name *
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Industry</label>
                <input
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <label className="block text-xs font-semibold text-slate-700">Company website<input value={website} maxLength={255} onChange={e => setWebsite(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal" /></label>
          <ProfileContactsForm contacts={contactDrafts} primaryId={primaryContactId} onChange={setContactDrafts} onPrimaryChange={setPrimaryContactId} />
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <ServicePicker value={service} onChange={setService} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Quote Ref
              </label>
              <input
                type="text"
                value={acceptedQuoteRef}
                onChange={(e) => setAcceptedQuoteRef(e.target.value)}
                placeholder="QT-2026-1001"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Amount (INR)
              </label>
              <input
                type="number"
                min={0}
                value={quotedAmount}
                onChange={(e) => setQuotedAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kickoff Date
              </label>
              <input
                type="date"
                value={kickoffDate}
                onChange={(e) => setKickoffDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Target Delivery
              </label>
              <input
                type="date"
                value={targetDeliveryDate}
                onChange={(e) => setTargetDeliveryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Agreed Scope</label>
            <textarea
              rows={2}
              value={agreedScope}
              onChange={(e) => setAgreedScope(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>

          </> : <LocationFields value={location} onChange={setLocation} />}

          {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}
          <div className="flex justify-end gap-2">
            {step === 2 && <button type="button" disabled={submitting} onClick={() => setStep(1)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Back</button>}
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Creating..." : step === 1 ? "Next: Add Location" : destination === "data" ? "Save Data" : "Create Client"}
            </button>
          </div>
        </form>
      </Modal>
  </>;
}
