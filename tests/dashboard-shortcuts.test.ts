import assert from "node:assert/strict";
import test from "node:test";
import {
  DASHBOARD_SHORTCUT_PAGES,
  DEFAULT_DASHBOARD_SHORTCUTS,
  dashboardShortcutsStorageKey,
  findDashboardShortcutByPath,
  parseDashboardShortcuts,
  toggleDashboardShortcut,
} from "../src/lib/dashboard-shortcuts";

test("contains all 38 pages across the 5 sidebar sections", () => {
  assert.equal(DASHBOARD_SHORTCUT_PAGES.length, 38);
  const bySection = DASHBOARD_SHORTCUT_PAGES.reduce<Record<string, number>>((acc, item) => {
    acc[item.section] = (acc[item.section] ?? 0) + 1;
    return acc;
  }, {});
  assert.equal(new Set(DASHBOARD_SHORTCUT_PAGES.map(item => item.href)).size, 38, "No page is listed twice");
  assert(findDashboardShortcutByPath("/daily-diary"));
  assert.deepEqual(bySection, {
    "My Workspace": 11,
    "Sales Management": 5,
    Activities: 4,
    Finance: 8,
    "Control Center": 10,
  });
});

test("defaults to the 5 dashboard buttons", () => {
  assert.deepEqual(DEFAULT_DASHBOARD_SHORTCUTS, [
    "/attendance",
    "/today-calendar",
    "/team",
    "/leads",
    "/enquiries",
  ]);
  assert.deepEqual(parseDashboardShortcuts(null), DEFAULT_DASHBOARD_SHORTCUTS);
});

test("persists empty list when user unchecks all default buttons", () => {
  assert.deepEqual(parseDashboardShortcuts("[]"), []);
});

test("filters unknown routes and duplicates when parsing stored shortcuts", () => {
  const stored = JSON.stringify(["/tasks", "/tasks", "/unknown", "/finance/goals"]);
  assert.deepEqual(parseDashboardShortcuts(stored), ["/tasks", "/finance/goals"]);
});

test("falls back to defaults on invalid JSON", () => {
  assert.deepEqual(parseDashboardShortcuts("{bad-json"), DEFAULT_DASHBOARD_SHORTCUTS);
});

test("toggles shortcuts on and off accurately", () => {
  const added = toggleDashboardShortcut(DEFAULT_DASHBOARD_SHORTCUTS, "/tasks", true);
  assert.equal(added.includes("/tasks"), true);
  assert.equal(added.length, 6);

  const removedDefault = toggleDashboardShortcut(added, "/leads", false);
  assert.equal(removedDefault.includes("/leads"), false);
  assert.equal(removedDefault.length, 5);

  const unchangedInvalid = toggleDashboardShortcut(removedDefault, "/not-a-page", true);
  assert.deepEqual(unchangedInvalid, removedDefault);
});

test("matches shortcut pages and normalizes trailing slashes", () => {
  assert.equal(findDashboardShortcutByPath("/group-chat")?.label, "OITS Chat");
  assert.equal(findDashboardShortcutByPath("/finance/events/")?.label, "Events");
  assert.equal(findDashboardShortcutByPath("/"), null);
  assert.equal(findDashboardShortcutByPath("/login"), null);
  assert.equal(dashboardShortcutsStorageKey("u1"), "oits-crm-dashboard-shortcuts:u1");
});
