// Commits recheck duplicates under a transaction lock, making retries safe even
// when a response is lost after the server has saved a batch.
export async function requestBulkImport(body: unknown) {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch("/api/data/bulk-import", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (error) {
      if (attempt >= 2) throw new Error("Import connection interrupted. Check your connection and retry.", { cause: error });
      await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
      continue;
    }
    const json = await response.json().catch(() => null);
    if (response.ok) {
      if (!json) throw new Error("The server returned an unreadable import response. Check Data before retrying.");
      return json;
    }
    if (attempt < 2 && [408, 429, 502, 503, 504].includes(response.status) &&
        !["SCHEMA_UPDATE_REQUIRED", "CLIENT_RESTART_REQUIRED"].includes(json?.code)) {
      await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
      continue;
    }
    throw new Error(json?.error || `Import request failed (${response.status}). Please try again.`);
  }
}
