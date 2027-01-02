import test from "node:test";
import assert from "node:assert/strict";
import { checkUnlockReminder, UNLOCK_REMINDER_INTERVAL_MS as HOUR } from "../src/lib/ai-unlock-reminder";

const now = 1_800_000_000_000;

test("a newly locked robot waits a full hour before asking", () => {
  assert.deepEqual(checkUnlockReminder(null, now), { due: false, since: now });
  assert.deepEqual(checkUnlockReminder(now, now + HOUR - 1), { due: false, since: now });
  assert.deepEqual(checkUnlockReminder(now, now + HOUR), { due: true, since: now + HOUR });
});

test("after asking, the next reminder is an hour later", () => {
  const { since } = checkUnlockReminder(now, now + 5 * HOUR);
  assert.equal(checkUnlockReminder(since, since + 60_000).due, false);
  assert.equal(checkUnlockReminder(since, since + HOUR).due, true);
});

test("a broken or future saved time starts a new hour", () => {
  for (const since of [Number.NaN, 0, now + HOUR]) assert.deepEqual(checkUnlockReminder(since, now), { due: false, since: now });
});
