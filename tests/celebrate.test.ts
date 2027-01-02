import assert from "node:assert/strict";
import test from "node:test";
import { CELEBRATION_MS, dailyLogStreak, type CelebrationKind } from "../src/lib/celebrate";
import { createParticles, particleAt } from "../src/lib/celebration-particles";

const KINDS: CelebrationKind[] = ["task", "regular-task", "daily-log", "all-tasks", "won", "new-client", "paid", "lead", "follow-up", "goal", "streak"];

test("every effect is finished within two seconds and appears on screen", () => {
  for (const [width, height] of [[1440, 900], [360, 740]]) {
    for (const kind of KINDS) {
      const particles = createParticles(kind, { width, height, origin: { x: width / 2, y: height / 2 } });
      assert(particles.length > 0 && particles.length <= 220, `${kind} has ${particles.length} pieces`);
      assert(particles.every(piece => particleAt(piece, CELEBRATION_MS) === null), `${kind} ends in time`);
      const visible = particles.filter(piece => {
        const at = particleAt(piece, 700);
        return at && at.x > 0 && at.x < width && at.y > 0 && at.y < height;
      });
      assert(visible.length > 0, `${kind} is visible at ${width}px`);
    }
  }
});

test("small work gets a smaller effect than a big win", () => {
  const count = (kind: CelebrationKind) => createParticles(kind, { width: 1440, height: 900, origin: { x: 100, y: 100 } }).length;
  assert(count("follow-up") < count("task") && count("task") < count("daily-log") && count("daily-log") < count("won"));
});

test("daily log streak counts days in a row and skips only a Sunday without a log", () => {
  // 2027-01-03 is a Sunday.
  const week = ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-04", "2027-01-05"];
  assert.equal(dailyLogStreak(new Set(week), "2027-01-05").count, 7);
  assert.equal(dailyLogStreak(new Set([...week, "2027-01-03"]), "2027-01-05").count, 8);
  assert.equal(dailyLogStreak(new Set(week.filter(day => day !== "2027-01-01")), "2027-01-05").count, 3);
  assert.equal(dailyLogStreak(new Set(week), "2027-01-06").count, 0);
});
