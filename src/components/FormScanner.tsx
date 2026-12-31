"use client";
import { useEffect, useRef, useState } from "react";
import { BookUser, Camera, ScanLine, Upload, X } from "lucide-react";
import { mapPickedContactToScanValues, parseVCardContact } from "@/lib/contact-picker";
import { DATE_SCAN_FIELDS, SCAN_FIELDS, extractScanFields, matchScannedCompany, mergeScanSides, selectScanValues, type ScanField, type ScanSide, type ScanValues } from "@/lib/form-scan";
import { recognizeScanImage, validateScanImage, type ScanLanguage } from "@/lib/image-scan";

type SideResult = { preview: string; text: string; confidence: number | null };
const emptySides = (): Record<ScanSide, SideResult> => ({ front: { preview: "", text: "", confidence: null }, back: { preview: "", text: "", confidence: null } });
export function FormScanner({ fields, values, onApply, companies }: {
  fields: readonly ScanField[]; values: ScanValues; onApply: (values: ScanValues) => void;
  companies?: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [workingSide, setWorkingSide] = useState<ScanSide | null>(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [language, setLanguage] = useState<ScanLanguage>("eng");
  const [sides, setSides] = useState(emptySides);
  const [review, setReview] = useState<ScanValues>({});
  const [conflicts, setConflicts] = useState<ReturnType<typeof mergeScanSides>["conflicts"]>({});
  const [resolved, setResolved] = useState<ScanField[]>([]);
  const [selected, setSelected] = useState<ScanField[]>([]);
  const [approvedOverwrite, setApprovedOverwrite] = useState<ScanField[]>([]);
  const upload = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const vcfInput = useRef<HTMLInputElement>(null);
  const inputSide = useRef<ScanSide>("front");
  const operation = useRef<AbortController | null>(null);
  const busy = workingSide !== null;
  const supportsContactImport = fields.some(f => f === "contactName" || f === "phone" || f === "whatsappNumber" || f === "email");
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => () => { if (sides.front.preview) URL.revokeObjectURL(sides.front.preview); }, [sides.front.preview]);
  useEffect(() => () => { if (sides.back.preview) URL.revokeObjectURL(sides.back.preview); }, [sides.back.preview]);
  const detect = (next: Record<ScanSide, SideResult>) => {
    const merged = mergeScanSides(extractScanFields(next.front.text), extractScanFields(next.back.text));
    setReview(merged.values); setConflicts(merged.conflicts); setResolved([]); setApprovedOverwrite([]);
    setSelected(fields.filter(key => merged.values[key] && !merged.conflicts[key] && !values[key]?.trim()));
  };
  const cancel = () => {
    operation.current?.abort(); operation.current = null;
    setWorkingSide(null); setProgress("");
  };
  const read = async (file: File | undefined, side: ScanSide) => {
    if (!file) return;
    cancel(); setError(""); setNotice("");
    try { validateScanImage(file); }
    catch (error) { setError(error instanceof Error ? error.message : "Choose a valid image."); return; }
    const next = { ...sides, [side]: { preview: URL.createObjectURL(file), text: "", confidence: null } };
    setSides(next); detect(next);
    const controller = new AbortController(); operation.current = controller; setWorkingSide(side);
    try {
      const result = await recognizeScanImage(file, language, message => { if (operation.current === controller) setProgress(message); }, controller.signal);
      if (operation.current !== controller || controller.signal.aborted) return;
      const completed = { ...next, [side]: { ...next[side], text: result.data.text, confidence: result.data.confidence } };
      setSides(completed); detect(completed);
      if (!result.data.text.trim()) setError(`No readable text on the ${side}. Retake the photo in good light with the card or page facing the camera.`);
    } catch (error) {
      if (operation.current === controller && !controller.signal.aborted) setError(error instanceof Error ? error.message : "Unable to read this image.");
    } finally {
      if (operation.current === controller) { setWorkingSide(null); setProgress(""); operation.current = null; }
    }
  };
  const choose = (key: ScanField, value: string) => {
    setReview(current => ({ ...current, [key]: value }));
    setResolved(current => [...new Set([...current, key])]);
    setSelected(current => [...new Set([...current, key])]);
    setApprovedOverwrite(current => [...new Set([...current, key])]);
  };
  const apply = () => {
    try {
      for (const key of selected) {
        if (conflicts[key] && !resolved.includes(key)) throw new Error(`Front and Back differ for ${SCAN_FIELDS[key]}. Choose a side or correct the value.`);
        if (values[key]?.trim() && !approvedOverwrite.includes(key)) throw new Error(`${SCAN_FIELDS[key]} now has a value. Uncheck and select it again to confirm replacement.`);
      }
      const chosen = selectScanValues(review, selected, fields);
      if (Object.keys(chosen).length === 0) throw new Error("Select at least one field to apply.");
      onApply(chosen); setError(""); setNotice("Selected Front / Back details filled in. Check the form, then Save when ready."); setOpen(false);
      setSides(emptySides()); setReview({}); setSelected([]); setConflicts({}); setResolved([]);
    } catch (error) { setError(error instanceof Error ? error.message : "Check the scanned details."); }
  };
  const detectedFields = fields.filter(key => review[key] !== undefined);
  const hasText = Boolean(sides.front.text.trim() || sides.back.text.trim());
  const companyMatch = companies && review.companyName ? matchScannedCompany(companies, review.companyName) : undefined;
  const importContact = async () => {
    setError("");
    setNotice("");
    const nav = navigator as Navigator & {
      contacts?: {
        select?: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ name?: string[]; tel?: string[]; email?: string[] }>>;
      };
    };
    if (nav.contacts && typeof nav.contacts.select === "function") {
      try {
        const picked = await nav.contacts.select(["name", "tel", "email"], { multiple: false });
        const first = picked?.[0];
        if (!first) return;
        const mapped = mapPickedContactToScanValues(
          {
            name: first.name?.[0],
            phone: first.tel?.[0],
            email: first.email?.[0],
          },
          fields,
        );
        if (Object.keys(mapped).length === 0) {
          setError("Selected contact has no matching fields for this form.");
          return;
        }
        onApply(mapped);
        setNotice("Contact details imported from your phone.");
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }
    vcfInput.current?.click();
  };

  const handleVcfFile = async (file?: File) => {
    if (!file) return;
    setError("");
    setNotice("");
    try {
      const text = await file.text();
      const parsed = parseVCardContact(text);
      const mapped = mapPickedContactToScanValues(parsed, fields);
      if (Object.keys(mapped).length === 0) {
        setError("No usable contact details found in this vCard file.");
        return;
      }
      onApply(mapped);
      setNotice(`Imported contact${parsed.name ? `: ${parsed.name}` : ""}.`);
    } catch {
      setError("Unable to read this contact file.");
    }
  };

  return <section className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 truncate text-xs font-semibold text-indigo-900">Scan card / document</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {supportsContactImport && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void importContact()}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
          >
            <BookUser size={15} />Import Contact
          </button>
        )}
        <button type="button" onClick={() => { if (open) cancel(); setOpen(value => !value); }} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white">{open ? <X size={15} /> : <ScanLine size={15} />}{open ? "Close scanner" : "Scan / Upload"}</button>
      </div>
    </div>
    <input
      ref={vcfInput}
      type="file"
      accept=".vcf,text/vcard"
      className="hidden"
      onChange={e => { void handleVcfFile(e.target.files?.[0]); e.target.value = ""; }}
    />
    {notice && <p role="status" className="mt-2 text-xs font-medium text-emerald-700">{notice}</p>}
    {open && <div className="mt-3 space-y-3">
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <select aria-label="Scan text language" disabled={busy} value={language} onChange={e => setLanguage(e.target.value as ScanLanguage)} className="shrink-0 rounded-lg border border-slate-200 bg-white p-2 text-xs"><option value="eng">English</option><option value="eng+tam">Tamil + English</option></select>
        {(["front", "back"] as const).map(side => <div key={side} className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1">
          <span className="mr-1 text-xs font-semibold capitalize text-slate-700">{side}</span>
          <button type="button" disabled={busy} aria-label={`Take ${side} photo`} title={`Take ${side} photo`} onClick={() => { inputSide.current = side; camera.current?.click(); }} className="rounded-md p-1.5 text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"><Camera size={16} /></button>
          <button type="button" disabled={busy} aria-label={`Upload ${side} image`} title={`Upload ${side} image`} onClick={() => { inputSide.current = side; upload.current?.click(); }} className="rounded-md p-1.5 text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"><Upload size={16} /></button>
        </div>)}
      </div>
      {(sides.front.preview || sides.back.preview) && <div className="grid grid-cols-2 gap-2">{(["front", "back"] as const).filter(side => sides[side].preview).map(side => <div key={side} className="space-y-1 rounded-lg border border-slate-200 bg-white p-2">
        <div className="flex items-center justify-between gap-1"><span className="text-[11px] font-semibold capitalize">{side}{workingSide === side ? " · Reading…" : sides[side].text ? " · Scanned" : ""}</span><button type="button" disabled={busy} aria-label={`Remove ${side} image`} onClick={() => { const next = { ...sides, [side]: { preview: "", text: "", confidence: null } }; setSides(next); detect(next); setError(""); }} className="p-1 text-rose-700 disabled:opacity-50"><X size={13} /></button></div>
        {/* Local object URLs do not use the Next.js image optimizer. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sides[side].preview} alt={`${side} of selected card or document`} className="mx-auto h-20 max-w-full object-contain" />
        {sides[side].confidence !== null && sides[side].confidence! < 65 && <p className="text-[11px] text-amber-700">Hard to read. Retake or correct the text.</p>}
      </div>)}</div>}
      <details className="text-[11px] text-slate-500"><summary className="cursor-pointer">Scan tips</summary><p className="mt-1">One side or both · JPG, PNG, WebP · 10 MB each. Text is read on this device; internet is needed to load the scanner.</p></details>
      <input ref={upload} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Upload image to scan" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; void read(file, inputSide.current); }} />
      <input ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" aria-label="Take photo to scan" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; void read(file, inputSide.current); }} />
      {busy && <div className="flex items-center justify-between gap-2"><p role="status" aria-live="polite" className="text-xs font-semibold text-indigo-700">{workingSide}: {progress || "Starting scanner…"}</p><button type="button" onClick={cancel} className="text-xs font-semibold text-rose-700">Cancel scan</button></div>}
      {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
      {!busy && hasText && <>
        <p className="text-xs text-slate-600">Review every selected field. Existing values are unchecked. If Front and Back differ, choose which value to use. Scanning another side rebuilds this review.</p>
        {companies && review.companyName && <p className="text-xs text-indigo-700">{companyMatch ? `Existing company match: ${companyMatch.name}` : "No unique existing company match. Choose the company in the form, or add it in Data first."}</p>}
        <div className="grid gap-3 sm:grid-cols-2">{detectedFields.map(key => <div key={key} className="space-y-1">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={selected.includes(key)} onChange={e => { setSelected(current => e.target.checked ? [...new Set([...current, key])] : current.filter(item => item !== key)); if (e.target.checked) setApprovedOverwrite(current => [...new Set([...current, key])]); }} />{SCAN_FIELDS[key]}</label>
          {values[key] && <p className="break-words text-[11px] text-amber-700">Current: {values[key]}</p>}
          {conflicts[key] && <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2"><p className="text-[11px] font-semibold text-amber-800">Front / Back differ — choose one:</p>{(["front", "back"] as const).map(side => <button key={side} type="button" onClick={() => choose(key, conflicts[key]![side])} className="block max-w-full break-words text-left text-[11px] text-indigo-700 underline">Use {side}: {conflicts[key]![side]}</button>)}</div>}
          <input aria-label={`Scanned ${SCAN_FIELDS[key]}`} type={DATE_SCAN_FIELDS.includes(key) ? "date" : key === "quotedAmount" ? "number" : "text"} min={key === "quotedAmount" ? 0 : undefined} step={key === "quotedAmount" ? "0.01" : undefined} value={review[key] || ""} onChange={e => choose(key, e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" />
        </div>)}</div>
        {detectedFields.length === 0 && <p className="text-xs text-amber-700">Text was read, but no matching form fields were found. Correct or label the text below, then detect fields again.</p>}
        {(["front", "back"] as const).filter(side => sides[side].text).map(side => <details key={side} className="rounded-lg border border-slate-200 bg-white p-3"><summary className="cursor-pointer text-xs font-semibold text-slate-600">Review / correct {side} text</summary><textarea aria-label={`Extracted ${side} text`} value={sides[side].text} onChange={e => setSides(current => ({ ...current, [side]: { ...current[side], text: e.target.value } }))} rows={5} className="mt-2 w-full rounded-lg border border-slate-200 p-2 text-xs" /><button type="button" onClick={() => { detect(sides); setError(""); }} className="mt-2 text-xs font-semibold text-indigo-700">Detect fields again</button></details>)}
        <button type="button" disabled={selected.length === 0} onClick={apply} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Apply selected fields</button>
      </>}
    </div>}
  </section>;
}
