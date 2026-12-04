import assert from "node:assert/strict";
import { test } from "node:test";
import { ENQUIRY_SCAN_FIELDS, PROFILE_SCAN_FIELDS, extractScanFields, matchScannedCompany, mergeScanSides, selectScanValues, type ScanValues } from "../src/lib/form-scan";
import { validateScanImage } from "../src/lib/image-scan";
import { createClientSchema } from "../src/lib/validators";

test("visiting-card Front and Back combine contact and address details and expose conflicting values", () => {
  const front = extractScanFields(`SIVAN FILMS
Ramesh Kumar
Managing Director
Mobile: +91 98765 43210
Email: ramesh@example.com
www.sivanfilms.com`);
  const back = extractScanFields(`Company: SIVAN FILMS
Address: 23 Main Road
Salem, Tamil Nadu 636001
India
Phone: +91 91234 56789
Industry: Advertising`);
  assert.equal(front.companyName, "SIVAN FILMS");
  assert.equal(front.contactName, "Ramesh Kumar");
  assert.equal(front.jobTitle, "Managing Director");
  assert.equal(front.phone, "+91 98765 43210");
  assert.equal(front.email, "ramesh@example.com");
  assert.equal(front.website, "www.sivanfilms.com");
  const merged = mergeScanSides(front, back);
  assert.equal(merged.values.address, "23 Main Road, Salem, Tamil Nadu 636001, India");
  assert.equal(merged.values.city, "Salem");
  assert.equal(merged.values.state, "Tamil Nadu");
  assert.equal(merged.values.postalCode, "636001");
  assert.equal(merged.conflicts.companyName, undefined);
  assert.deepEqual(merged.conflicts.phone, { front: "+91 98765 43210", back: "+91 91234 56789" });
  assert.equal(merged.values.phone, front.phone, "Back cannot silently replace a Front value");
  assert.deepEqual(mergeScanSides({}, back).values, back, "Back-only scans are supported");
  assert.deepEqual(mergeScanSides(front, {}).values, front, "Front-only scans are supported");
});

test("quotation fields use labelled totals and valid Indian dates, never inferred workflow/ownership/GPS", () => {
  const result = extractScanFields(`Company: Lotus Textiles
Subject: Annual Product Film
Service: Advertising Film
Requirement: One corporate film
Grand Total: INR 1,25,000.50
Quote Ref: SF-2026-004
Start Date: 10/12/2026
Delivery Date: 2026-12-20
Decision Date: 31/02/2026
GST: 123456789012345
Owner: founder
Stage: WON
Latitude: 11.67`);
  assert.equal(result.title, "Annual Product Film");
  assert.equal(result.service, "Advertising Film");
  assert.equal(result.requirement, "One corporate film");
  assert.equal(result.quotedAmount, "125000.50");
  assert.equal(result.acceptedQuoteRef, "SF-2026-004");
  assert.equal(result.kickoffDate, "2026-12-10");
  assert.equal(result.targetDeliveryDate, "2026-12-20");
  assert.equal(result.expectedDecisionDate, undefined);
  assert.equal(result.phone, undefined);
  assert.equal("ownerId" in result, false); assert.equal("stage" in result, false); assert.equal("latitude" in result, false);
  assert.equal(extractScanFields("Date: 04/12/2026\nTotal: 9876543210").phone, undefined);
  assert.equal(extractScanFields("Total: USD 500").quotedAmount, undefined);
});

test("Tamil labels extract names/address and selected fields are constrained to the destination form", () => {
  const result = extractScanFields("நிறுவனம்: சிவன் பிலிம்ஸ்\nபெயர்: ரமேஷ்\nமுகவரி: 23 மெயின் ரோடு\nநகரம்: சேலம்\nமின்னஞ்சல்: hello@example.com");
  assert.equal(result.companyName, "சிவன் பிலிம்ஸ்");
  assert.equal(result.contactName, "ரமேஷ்");
  assert.equal(result.city, "சேலம்");
  const selected = selectScanValues({ ...result, quotedAmount: "100", country: "India" }, ["companyName", "contactName", "quotedAmount", "country"], ENQUIRY_SCAN_FIELDS);
  assert.deepEqual(selected, { companyName: "சிவன் பிலிம்ஸ்", quotedAmount: "100" });
  assert.deepEqual(selectScanValues(result, [], PROFILE_SCAN_FIELDS), {});
  assert.throws(() => selectScanValues({ email: "broken@" }, ["email"], PROFILE_SCAN_FIELDS), /email/);
  assert.throws(() => selectScanValues({ quotedAmount: "-1" }, ["quotedAmount"], PROFILE_SCAN_FIELDS), /amount/);
  assert.throws(() => selectScanValues({ kickoffDate: "2026-02-31" }, ["kickoffDate"], PROFILE_SCAN_FIELDS), /date/);
  assert.throws(() => selectScanValues({ website: "javascript:alert(1)" }, ["website"], PROFILE_SCAN_FIELDS), /website/);
});

test("company selection requires a unique full-name match and uploads reject unsupported/empty/large files", () => {
  const choices = [{ id: "1", name: "Sivan Films" }, { id: "2", name: "Sivan Film Productions" }];
  assert.equal(matchScannedCompany(choices, "SIVAN FILMS.")?.id, "1");
  assert.equal(matchScannedCompany(choices, "Sivan"), undefined);
  assert.equal(matchScannedCompany([...choices, { id: "3", name: "Sivan Films" }], "Sivan Films"), undefined);
  assert.equal(matchScannedCompany([{ id: "ta", name: "சிவன்" }], "சிவன்")?.id, "ta");
  assert.doesNotThrow(() => validateScanImage({ type: "image/jpeg", size: 1000 }));
  assert.throws(() => validateScanImage({ type: "application/pdf", size: 1000 }), /screenshot/);
  assert.throws(() => validateScanImage({ type: "image/svg+xml", size: 1000 }), /JPG/);
  assert.throws(() => validateScanImage({ type: "image/png", size: 0 }), /empty/);
  assert.throws(() => validateScanImage({ type: "image/png", size: 11 * 1024 * 1024 }), /10 MB/);
});

test("scanned contact details validate before Save, without granting marketing consent", () => {
  const common = { mode: "NEW_COMPANY", companyName: "Sivan Films", service: "Advertising Film" };
  assert.equal(createClientSchema.safeParse({ ...common, contact: { name: "", phone: "9876543210" } }).success, false);
  assert.equal(createClientSchema.safeParse({ ...common, contact: { name: "Ramesh", email: "broken" } }).success, false);
  const saved = createClientSchema.parse({ ...common, contact: { name: "Ramesh", email: "hello@example.com", consentStatus: "OPTED_IN" } });
  assert.equal(saved.contact?.email, "hello@example.com");
  assert.equal("consentStatus" in saved.contact!, false);
  const injected = { companyName: "Test", ownerId: "other", latitude: "11" } as ScanValues;
  assert.deepEqual(selectScanValues(injected, ["companyName"], PROFILE_SCAN_FIELDS), { companyName: "Test" });
});

test("OCR processes locally, releases workers after success/cancel, and terminates late initialization", async (t) => {
  const { recognizeScanImage } = await import("../src/lib/image-scan");
  const originals = new Map(["window", "document", "Image"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => { for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else Reflect.deleteProperty(globalThis, key); } });
  let terminated = 0, downloaded = 0;
  const worker = { recognize: async (image: Blob) => { assert.equal(image.type, "image/png"); return { data: { text: "Company: Sivan Films", confidence: 92 } }; }, terminate: async () => { terminated++; } };
  let create = async (language: string) => { assert(language); return worker; };
  const library = { createWorker: (language: string) => create(language) };
  const mockWindow = { Tesseract: library, setTimeout, clearTimeout };
  Reflect.set(globalThis, "window", mockWindow);
  Reflect.set(globalThis, "Image", class {
    src = ""; naturalWidth = 640; naturalHeight = 400;
    async decode() { /* Browser image decode is mocked independently of OCR. */ }
  });
  Reflect.set(globalThis, "document", {
    createElement: (tag: string) => tag === "script" ? { src: "", remove() {}, onload: () => {} } : {
      width: 0, height: 0,
      getContext: () => ({ fillStyle: "", fillRect() {}, drawImage() {} }),
      toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["pixels"], { type: "image/png" })),
    },
    head: { appendChild: (script: { src: string; onload: () => void }) => {
      downloaded++; assert.match(script.src, /tesseract\.js@6\.0\.1/); queueMicrotask(() => script.onload());
    } },
  });
  const image = new File(["image fixture"], "front.png", { type: "image/png" });
  create = async language => { assert.equal(language, "eng+tam"); return worker; };
  const result = await recognizeScanImage(image, "eng+tam", () => {}, new AbortController().signal);
  assert.equal(result.data.text, "Company: Sivan Films"); assert.equal(terminated, 1);
  let started!: () => void;
  const runningRecognition = new Promise<void>(resolve => { started = resolve; });
  const pendingWorker = { ...worker, recognize: () => { started(); return new Promise<never>(() => {}); } };
  create = async () => pendingWorker;
  const controller = new AbortController();
  const cancelled = recognizeScanImage(image, "eng", () => {}, controller.signal);
  const expectCancelled = assert.rejects(cancelled, error => error instanceof DOMException && error.name === "AbortError");
  await runningRecognition; controller.abort(); await expectCancelled;
  assert.equal(terminated, 2);
  let initialize!: (value: typeof worker) => void;
  let initializing!: () => void;
  const waiting = new Promise<void>(resolve => { initializing = resolve; });
  create = () => { initializing(); return new Promise(resolve => { initialize = resolve; }); };
  const next = new AbortController();
  const late = recognizeScanImage(image, "eng", () => {}, next.signal);
  const expectLateCancellation = assert.rejects(late, error => error instanceof DOMException && error.name === "AbortError");
  await waiting; next.abort(); await expectLateCancellation;
  initialize(worker); await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(terminated, 3, "A worker that finishes loading after cancellation is released");
  assert.equal(downloaded, 1, "The library is shared; no image upload request is made");
});
