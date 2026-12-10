import assert from "node:assert/strict";
import { test } from "node:test";
import { removeRobotBackdrop } from "../src/lib/robot-transparency";

test("robot backdrop becomes transparent while enclosed white and colored details stay visible", () => {
  const size = 7;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) {
    if (x === 1 || x === 5 || y === 1 || y === 5) {
      const offset = (y * size + x) * 4;
      pixels.set([20, 30, 40, 255], offset);
    }
  }
  pixels.set([255, 200, 0, 255], 3 * 4);
  pixels.set([235, 236, 237, 255], 0);
  removeRobotBackdrop(pixels, size, size);
  assert.equal(pixels[3], 0, "Compressed near-white background is removed");
  assert.equal(pixels[(6 * size + 6) * 4 + 3], 0);
  assert.equal(pixels[(3 * size + 3) * 4 + 3], 255, "White robot body stays opaque");
  assert.equal(pixels[(size + 1) * 4 + 3], 255, "Dark outline stays opaque");
  assert.equal(pixels[3 * 4 + 3], 255, "Yellow robot detail stays opaque");
});
