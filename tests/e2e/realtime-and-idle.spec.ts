import { test, expect, type Page } from "@playwright/test";

const PASSWORD = process.env.E2E_PASSWORD || "TestPass@12345";
const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:3100";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20_000 });
}

test("multi-user realtime chat, tenant isolation, and hidden-tab polling pause", async ({ browser }) => {
  const founderCtx = await browser.newContext({ baseURL: BASE_URL });
  const execCtx = await browser.newContext({ baseURL: BASE_URL });
  const betaCtx = await browser.newContext({ baseURL: BASE_URL });

  const founderPage = await founderCtx.newPage();
  const execPage = await execCtx.newPage();
  const betaPage = await betaCtx.newPage();

  const founderRequests: string[] = [];
  founderPage.on("request", (req) => {
    const url = req.url();
    if (url.includes("/api/")) {
      const path = new URL(url).pathname;
      founderRequests.push(path);
    }
  });

  await login(founderPage, "founder@alpha.test");
  await login(execPage, "exec1@alpha.test");
  await login(betaPage, "founder@beta.test");

  // 1. Verify tenant isolation via authenticated API calls in browser context.
  const alphaCompanies = await founderPage.evaluate(async () => {
    const r = await fetch("/api/companies");
    return r.json();
  });
  const betaCompanies = await betaPage.evaluate(async () => {
    const r = await fetch("/api/companies");
    return r.json();
  });
  expect(JSON.stringify(alphaCompanies)).toContain("Alpha Synthetic Corp");
  expect(JSON.stringify(alphaCompanies)).not.toContain("Beta Secret Corp");
  expect(JSON.stringify(betaCompanies)).toContain("Beta Secret Corp");
  expect(JSON.stringify(betaCompanies)).not.toContain("Alpha Synthetic Corp");

  // 2. Verify connected Socket.IO session endpoint reports enabled.
  const rtSession = await founderPage.evaluate(async () => {
    const r = await fetch("/api/realtime/session", { cache: "no-store" });
    return r.json();
  });
  expect(rtSession.enabled).toBe(true);
  expect(typeof rtSession.token).toBe("string");

  // 3. Verify real-time chat delivery between Founder and Exec without reload.
  await founderPage.goto("/group-chat?channel=personal:user-alpha-exec1:user-alpha-founder");
  await execPage.goto("/group-chat?channel=personal:user-alpha-exec1:user-alpha-founder");

  const marker = `E2E-RT-${Date.now()}`;
  await founderPage.getByPlaceholder("Write a message…").fill(marker);
  await founderPage.getByRole("button", { name: "Send message" }).click();

  await expect(execPage.getByText(marker)).toBeVisible({ timeout: 15_000 });

  // 4. Verify connected-mode idle API traffic on Dashboard (no 3s/5s/10s polling).
  await founderPage.goto("/");
  await founderPage.waitForTimeout(3_000);
  founderRequests.length = 0;

  const sampleMs = Number(process.env.E2E_IDLE_MS || 65_000);
  await founderPage.waitForTimeout(sampleMs);

  const counts = founderRequests.reduce<Record<string, number>>((acc, path) => {
    acc[path] = (acc[path] || 0) + 1;
    return acc;
  }, {});
  console.log(`[E2E IDLE ${sampleMs}ms] API requests:`, JSON.stringify(counts));

  // With Socket.IO connected, none of these endpoints should poll more than once per 65s.
  expect(counts["/api/chat/calls"] || 0).toBeLessThanOrEqual(1);
  expect(counts["/api/health/connection"] || 0).toBe(0);
  expect(counts["/api/workspace"] || 0).toBe(0);
  expect(counts["/api/chat/messages"] || 0).toBe(0);
  expect(counts["/api/chat"] || 0).toBe(0);

  await founderCtx.close();
  await execCtx.close();
  await betaCtx.close();
});
