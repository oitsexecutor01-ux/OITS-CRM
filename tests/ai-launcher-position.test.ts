import assert from "node:assert/strict";
import { test } from "node:test";
import { clampAiLauncher } from "../src/lib/ai-launcher-position";

test("AI launcher stays inside the mobile viewport and above bottom navigation", () => {
  assert.deepEqual(clampAiLauncher({ x: -50, y: -30 }, 390, 844), { x: 12, y: 12 });
  assert.deepEqual(clampAiLauncher({ x: 900, y: 900 }, 390, 844), { x: 314, y: 676 });
  assert.deepEqual(clampAiLauncher({ x: 120, y: 300 }, 390, 844), { x: 120, y: 300 });
});

test("desktop positions clamp safely after resizing to a smaller screen", () => {
  assert.deepEqual(clampAiLauncher({ x: 2000, y: 1000 }, 1440, 900), { x: 1364, y: 824 });
  assert.deepEqual(clampAiLauncher({ x: 1364, y: 824 }, 320, 568), { x: 244, y: 400 });
});
