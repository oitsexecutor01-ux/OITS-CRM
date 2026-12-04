"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, ScanLine, Upload, X } from "lucide-react";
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
  const inputSide = useRef<ScanSide>("front");
  const operation = useRef<AbortController | null>(null);
  const busy = workingSide !== null;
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
  return <section className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><span className="text-sm font-semibold text-indigo-900">Fill from a card or document</span><p className="text-xs text-slate-500">Scan Front / Back, review details, then apply to this form.</p></div>
      <button type="button" onClick={() => { if (open) cancel(); setOpen(value => !value); }} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white">{open ? <X size={15} /> : <ScanLine size={15} />}{open ? "Close scanner" : "Scan / Upload"}</button>
    </div>
    {notice && <p role="status" className="mt-2 text-xs font-medium text-emerald-700">{notice}</p>}
    {open && <div className="mt-3 space-y-3">
      <p className="text-xs text-slate-600">Scan one side or both. JPG, PNG or WebP · up to 10 MB each. Image text is read on this device; internet is needed to load the scanner.</p>
      <label className="block text-xs text-slate-600">Text language <select disabled={busy} value={language} onChange={e => setLanguage(e.target.value as ScanLanguage)} className="ml-1 rounded-lg border border-slate-200 bg-white p-2"><option value="eng">English</option><option value="eng+tam">Tamil + English</option></select></label>
      <div className="grid gap-3 sm:grid-cols-2">{(["front", "back"] as const).map(side => <div key={side} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center justify-between"><h3 className="text-xs font-bold uppercase text-slate-700">{side === "front" ? "Front" : "Back"}</h3><span className="text-[11px] text-slate-500">{workingSide === side ? "Reading…" : sides[side].text ? "Scanned" : "Optional"}</span></div>
        {sides[side].preview && <>
          {/* Local object URLs do not use the Next.js image optimizer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sides[side].preview} alt={`${side} of selected card or document`} className="mx-auto h-28 max-w-full object-contain" />
        </>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => { inputSide.current = side; camera.current?.click(); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-2 text-xs font-semibold disabled:opacity-50"><Camera size={14} />Photo {side}</button>
          <button type="button" disabled={busy} onClick={() => { inputSide.current = side; upload.current?.click(); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-2 text-xs font-semibold disabled:opacity-50"><Upload size={14} />Upload {side}</button>
          {sides[side].preview && <button type="button" disabled={busy} onClick={() => { const next = { ...sides, [side]: { preview: "", text: "", confidence: null } }; setSides(next); detect(next); setError(""); }} className="text-xs text-rose-700 disabled:opacity-50">Remove</button>}
        </div>
        {sides[side].confidence !== null && sides[side].confidence! < 65 && <p className="text-xs text-amber-700">Hard to read. Retake this side or correct its extracted text.</p>}
      </div>)}</div>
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
