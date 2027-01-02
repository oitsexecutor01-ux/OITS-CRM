import test from "node:test";
import assert from "node:assert/strict";
import type { AiRobotFacts } from "../src/lib/ai-robot-facts";
import { parseRobotChatState, pickRobotChat, pickRobotPraise, recordRobotChat, robotDisplayName, withRobotLine, type RobotChatState } from "../src/lib/ai-robot-chat";

const at = (time: string, day = "2027-01-04") => new Date(`${day}T${time}:00+05:30`).getTime();
const quiet: AiRobotFacts = { followUpsToday: 0, tasksPending: 0, tasksCompletedToday: 0, dailyLogsToday: 1, newClientsToday: 0, checkedOut: false, shiftEnd: "19:00", quietCompany: null };
const busy: AiRobotFacts = { ...quiet, followUpsToday: 4, tasksPending: 2, dailyLogsToday: 0, quietCompany: { name: "Acme", days: 6 } };

/** Simulates a tab left open all day, checking every 5 minutes. */
function day(facts: AiRobotFacts | null, date: string, saved: RobotChatState | null = null, from = "09:30", to = "22:30") {
  let state = parseRobotChatState(saved && JSON.stringify(saved), at(from, date));
  const shown: { id: string; text: string; time: number }[] = [];
  for (let now = at(from, date); now <= at(to, date); now += 5 * 60_000) {
    const message = pickRobotChat(state, "Priya", facts, now);
    if (message) { state = recordRobotChat(state, message.id, now); shown.push({ ...message, time: now }); }
  }
  return { state, shown };
}

test("a full day has at most five spaced, different messages from greeting to day end", () => {
  for (const facts of [busy, quiet, null]) {
    const { shown } = day(facts, "2027-01-04");
    assert.ok(shown.length >= 4 && shown.length <= 5, String(shown.length));
    assert.equal(new Set(shown.map(item => item.id)).size, shown.length);
    assert.match(shown[0].id, /^greet-/);
    assert.equal(shown.at(-1)!.id, "day-end");
    shown.slice(1).forEach((item, index) => assert.ok(item.time - shown[index].time >= 90 * 60_000));
  }
  assert.ok(day(busy, "2027-01-04").shown.some(item => item.id === "daily-log"));
});

test("messages rotate across days", () => {
  const first = day(busy, "2027-01-04");
  const second = day(busy, "2027-01-05", first.state);
  assert.notEqual(second.shown[0].id, first.shown[0].id);
});

test("work messages need real data", () => {
  const ids = (facts: AiRobotFacts | null) => day(facts, "2027-01-04").shown.map(item => item.id);
  for (const facts of [quiet, null]) for (const id of ["follow-ups", "quiet-company", "daily-log"]) assert.ok(!ids(facts).includes(id));
  const state = { ...parseRobotChatState(null, at("10:00")), shown: ["greet-hi"] };
  assert.equal(pickRobotChat(state, "Priya", busy, at("11:45"))?.text, "Priya, innaikku 4 follow-ups irukku. Mudhalla edha paakalaam?");
});

test("praise appears once, only after the person's last open task is finished", () => {
  const state = parseRobotChatState(null, at("11:00"));
  assert.equal(pickRobotPraise(state, "Priya", quiet), null, "no tasks at all is not praise");
  assert.equal(pickRobotPraise(state, "Priya", { ...quiet, tasksCompletedToday: 1, tasksPending: 1 }), null);
  const done = { ...quiet, tasksCompletedToday: 2 };
  assert.equal(pickRobotPraise(state, "Priya", done)?.text, "Semma Priya! Ella tasks-um mudichita 🎉");
  assert.equal(pickRobotPraise(recordRobotChat(state, "tasks-done", at("11:00")), "Priya", done), null);
  assert.equal(pickRobotPraise(state, "Priya", { ...quiet, newClientsToday: 1 })?.id, "new-client");
});

test("day end follows checkout or the shift, and nothing appears at night", () => {
  const state = { ...parseRobotChatState(null, at("10:00")), shown: ["greet-hi"] };
  assert.equal(pickRobotChat(state, "Priya", { ...quiet, checkedOut: true }, at("16:30"))?.id, "day-end");
  assert.equal(pickRobotChat(state, "Priya", { ...quiet, shiftEnd: "14:00" }, at("14:05"))?.id, "day-end");
  assert.equal(pickRobotChat(state, "Priya", busy, at("23:30")), null);
  assert.equal(pickRobotChat(parseRobotChatState(null, at("05:00")), "Priya", busy, at("05:00")), null);
});

test("a reply carries the robot line it answers without passing the question limit", () => {
  assert.equal(withRobotLine("Nalla iruken"), "Nalla iruken");
  assert.equal(withRobotLine("Nalla iruken", "Hii Priya!"), '(Replying to your message: "Hii Priya!")\nNalla iruken');
  assert.equal(withRobotLine("x".repeat(3000), "Hii Priya!").length, 3000);
});

test("broken saved state starts fresh and names are shortened sensibly", () => {
  for (const raw of ["{", "null", "[]", '{"day":"2027-01-04","shown":5}']) assert.deepEqual(parseRobotChatState(raw, at("10:00")).shown, []);
  assert.equal(robotDisplayName("Priya Kumar"), "Priya");
  assert.equal(robotDisplayName("K. Raj"), "K. Raj");
});
