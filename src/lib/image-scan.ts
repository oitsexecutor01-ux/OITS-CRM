// Loaded only after the user chooses Scan. Photos are processed locally; only
// OCR code and language models are downloaded from the pinned CDN/library.
const OCR_CDN = "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist";
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export type ScanLanguage = "eng" | "eng+tam";
interface ScanWorker {
  recognize(image: Blob): Promise<{ data: { text: string; confidence: number } }>;
  terminate(): Promise<void>;
}
interface OcrLibrary {
  createWorker(language: string, engine: number, options: {
    workerPath: string; logger: (message: { status: string; progress?: number }) => void;
    errorHandler: (error: unknown) => void;
  }): Promise<ScanWorker>;
}
let libraryPromise: Promise<OcrLibrary> | undefined;
function loadLibrary(): Promise<OcrLibrary> {
  if (libraryPromise) return libraryPromise;
  libraryPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${OCR_CDN}/tesseract.min.js`;
    script.async = true;
    script.crossOrigin = "anonymous";
    const timeout = window.setTimeout(() => fail(), 30000);
    const fail = () => {
      window.clearTimeout(timeout); script.remove(); libraryPromise = undefined;
      reject(new Error("Unable to load the scanner. Check your internet connection and retry."));
    };
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timeout);
      const library = (window as Window & { Tesseract?: OcrLibrary }).Tesseract;
      if (!library?.createWorker) return fail();
      resolve(library);
    };
    document.head.appendChild(script);
  });
  return libraryPromise;
}
export function validateScanImage(file: Pick<File, "type" | "size">) {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error("Choose a JPG, PNG or WebP image. For a PDF, upload a photo or screenshot of the page.");
  if (!file.size) throw new Error("This image is empty. Choose another photo.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Choose an image smaller than 10 MB.");
}
function cancellable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason || new DOMException("Scan cancelled", "AbortError"));
    if (signal.aborted) { void promise.catch(() => {}); abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
async function prepareImage(file: File, signal: AbortSignal): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await cancellable(image.decode(), signal);
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40_000_000) throw new Error("The image is too large. Upload a cropped photo of the card or page.");
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image scanning is unavailable in this browser.");
    context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await cancellable(new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Unable to read this image.")), "image/png")), signal);
  } finally { URL.revokeObjectURL(url); }
}
export async function recognizeScanImage(file: File, language: ScanLanguage, progress: (message: string) => void, signal: AbortSignal) {
  validateScanImage(file);
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const timer = window.setTimeout(() => controller.abort(new Error("Scanning took too long. Check your connection and try a smaller, clear image.")), 120000);
  let worker: ScanWorker | undefined;
  let workerError: (error: unknown) => void = () => {};
  const failed = new Promise<never>((_, reject) => { workerError = reject; });
  try {
    progress("Preparing image…");
    const image = await prepareImage(file, controller.signal);
    progress("Loading scanner and language files…");
    const library = await cancellable(loadLibrary(), controller.signal);
    const starting = library.createWorker(language, 1, {
      workerPath: `${OCR_CDN}/worker.min.js`,
      logger: message => { if (!controller.signal.aborted) progress(message.status === "recognizing text" ? `Reading text… ${Math.round((message.progress || 0) * 100)}%` : "Loading scanner and language files…"); },
      errorHandler: error => workerError(new Error(typeof error === "string" ? error : "The scanner could not read this image. Retry with a clear photo.")),
    });
    // A cancelled initialization can finish later: terminate that worker too.
    void starting.then(created => { if (controller.signal.aborted) void created.terminate().catch(() => {}); }, () => {});
    worker = await cancellable(Promise.race([starting, failed]), controller.signal);
    return await cancellable(Promise.race([worker.recognize(image), failed]), controller.signal);
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error("Unable to scan this image. Use a clear photo and check your connection.");
  } finally {
    controller.abort();
    window.clearTimeout(timer); signal.removeEventListener("abort", abort);
    if (worker) await worker.terminate().catch(() => {});
  }
}
