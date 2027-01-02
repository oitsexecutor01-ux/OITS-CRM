import type { AiRobotFacts } from "./ai-robot-facts";

export const ROBOT_CHAT_GAP_MS = 90 * 60_000;
const PRAISE_IDS = ["tasks-done", "new-client"];

/** `ask` marks a work line that also reads well as a question to the AI, so a click puts it in the text box. */
export type RobotChatMessage = { id: string; text: string; ask?: boolean };
/** Saved per user in this browser. `last` remembers older days so messages rotate. */
export type RobotChatState = { day: string; shown: string[]; firstAt: number; lastAt: number; last: Record<string, number> };

const istMinutes = (now: number) => Math.floor((now + 330 * 60_000) / 60_000) % 1440;
const istDay = (now: number) => new Date(now + 330 * 60_000).toISOString().slice(0, 10);
const clock = (value: string) => { const [hour, minute] = value.split(":").map(Number); return hour * 60 + minute; };

export function parseRobotChatState(raw: string | null, now: number): RobotChatState {
  const day = istDay(now);
  let saved: Partial<RobotChatState> = {};
  try { saved = (JSON.parse(raw || "{}") || {}) as Partial<RobotChatState>; } catch { /* Start fresh. */ }
  const last = saved.last && typeof saved.last === "object" ? saved.last : {};
  return saved.day === day && Array.isArray(saved.shown) && Number.isFinite(saved.firstAt) && Number.isFinite(saved.lastAt)
    ? { day, shown: saved.shown, firstAt: saved.firstAt!, lastAt: Math.min(saved.lastAt!, now), last }
    : { day, shown: [], firstAt: now, lastAt: 0, last };
}

export function robotDisplayName(name: string) {
  const full = name.trim();
  const first = full.split(/\s+/)[0] || "";
  return first.replace(/\./g, "").length > 2 ? first : full;
}

const regularCount = (state: RobotChatState) => state.shown.filter(id => !PRAISE_IDS.includes(id)).length;

/** Cheap check made before asking the server for facts. */
export function robotChatSlotOpen(state: RobotChatState, now: number) {
  const minutes = istMinutes(now);
  const count = regularCount(state);
  // Hold back messages so the daily-log and day-end ones still fit within five a day.
  const limit = minutes >= 16 * 60 ? 5 : 3;
  return minutes >= 7 * 60 && minutes < 23 * 60 && count < limit && now - state.lastAt >= ROBOT_CHAT_GAP_MS;
}

/** Praise follows real work, so it does not wait for a slot. Each kind appears once a day. */
export function pickRobotPraise(state: RobotChatState, name: string, facts: AiRobotFacts | null): RobotChatMessage | null {
  if (!facts) return null;
  if (facts.tasksPending === 0 && facts.tasksCompletedToday > 0 && !state.shown.includes("tasks-done"))
    return { id: "tasks-done", text: `Semma ${name}! Ella tasks-um mudichita 🎉` };
  if (facts.newClientsToday > 0 && !state.shown.includes("new-client"))
    return { id: "new-client", text: "Pudhu client vandhaachu! Congrats 🥳" };
  return null;
}

export function pickRobotChat(state: RobotChatState, name: string, facts: AiRobotFacts | null, now: number): RobotChatMessage | null {
  if (!robotChatSlotOpen(state, now)) return null;
  const minutes = istMinutes(now);
  const oldestFirst = (messages: RobotChatMessage[]) => messages
    .filter(message => !state.shown.includes(message.id))
    .sort((a, b) => (state.last[a.id] ?? 0) - (state.last[b.id] ?? 0))[0] ?? null;

  const dayOver = !!facts?.checkedOut || minutes >= clock(facts?.shiftEnd ?? "19:00");
  if (dayOver) {
    const workedToday = state.shown.length > 0 || !!facts?.checkedOut;
    return workedToday ? oldestFirst([{ id: "day-end", text: `Innaikku nalla work ${name}! Naalaikku paakalaam 👋` }]) : null;
  }
  if (regularCount(state) >= 4) return null; // The fifth is kept for the day-end message.

  if (!state.shown.some(id => id.startsWith("greet-"))) {
    const greetings = [{ id: "greet-hi", text: `Hii ${name}! Innaikku epdi pogudhu? 😊` }];
    if (minutes < 12 * 60) greetings.unshift({ id: "greet-morning", text: `Good morning ${name}! Coffee aacha? Work start pannalaama?` });
    return oldestFirst(greetings);
  }
  if (minutes >= 12 * 60 + 30 && minutes < 14 * 60 + 30 && !state.shown.includes("lunch"))
    return { id: "lunch", text: `Lunch saaptiya ${name}?` };
  if (minutes >= 16 * 60 && facts?.dailyLogsToday === 0 && !state.shown.includes("daily-log"))
    return { id: "daily-log", text: "Innaikku daily log innum podala, 2 nimisham dhaan!", ask: true };

  const rest: RobotChatMessage[] = [];
  if (facts?.followUpsToday)
    rest.push({ id: "follow-ups", text: `${name}, innaikku ${facts.followUpsToday} follow-ups irukku. Mudhalla edha paakalaam?`, ask: true });
  if (facts?.quietCompany)
    rest.push({ id: "quiet-company", text: `${facts.quietCompany.name} kitta pesi ${facts.quietCompany.days} naal aachu, oru call pannalaama?`, ask: true });
  rest.push({ id: "whats-new", text: `Whatsapp ${name}! What's new?` });
  if (now - state.firstAt >= 2 * 60 * 60_000) rest.push({ id: "water", text: "Romba neram work panra, konjam thanni kudi 💧" });
  return oldestFirst(rest);
}

/** Gives the AI the robot line a person is answering, within the 3,000-character question limit. */
export function withRobotLine(question: string, robotLine?: string) {
  const text = robotLine ? `(Replying to your message: "${robotLine}")\n${question}` : question;
  return text.length <= 3000 ? text : question;
}

export function recordRobotChat(state: RobotChatState, id: string, now: number): RobotChatState {
  return { ...state, shown: [...state.shown, id], lastAt: now, last: { ...state.last, [id]: now } };
}
