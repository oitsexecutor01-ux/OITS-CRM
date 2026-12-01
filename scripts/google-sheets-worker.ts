import "dotenv/config";
import { startGoogleSheetsWorker } from "../src/lib/google-sheets";
startGoogleSheetsWorker();
console.log("[OITS CRM] Google Sheets worker started. Enabled connections sync every 5 minutes.");
// Keep the standalone worker alive (the embedded timer is intentionally unreferenced).
setInterval(() => {}, 60000);
