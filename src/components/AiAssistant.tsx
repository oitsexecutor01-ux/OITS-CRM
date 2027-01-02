"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, LoaderCircle, Lock, LockOpen, Mic, MicOff, Send, Settings, Sparkles, Square, Trash2, Volume2, X } from "lucide-react";
import { AiRobotAvatar, type RobotMood, type RobotStyle } from "./AiRobotAvatar";
import { isLateCheckIn, OFFICE_END_HOUR, OFFICE_END_MINUTE } from "@/lib/attendance";
import { isInteracting, useLiveRefresh } from "./RealtimeProvider";
import type { AiWorkContext } from "@/lib/ai-work-context";
import { formatInTimezone } from "@/lib/timezone";
import { clampAiLauncher } from "@/lib/ai-launcher-position";
import { checkUnlockReminder } from "@/lib/ai-unlock-reminder";
import type { AiRobotFacts } from "@/lib/ai-robot-facts";
import { parseRobotChatState, pickRobotChat, pickRobotPraise, recordRobotChat, robotChatSlotOpen, robotDisplayName, withRobotLine, type RobotChatMessage } from "@/lib/ai-robot-chat";

type Message = { role: "user" | "assistant"; content: string; replyTo?: string };
type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};
const suggestions = ["Innaiku enna work pending?", "Which follow-ups need attention first?", "Summarize my team's tasks and daily logs"];

const ROBOT_STYLE_KEY = "oits-ai-robot-style";
const ROBOT_THEME_SYNC_KEY = "oits-ai-robot-theme-sync";
const ROBOT_LOCKED_KEY = "oits-ai-locked";
const ROBOT_UNLOCK_REMINDER_KEY = "oits-ai-unlock-reminder-since";
const ROBOT_CHAT_OFF_KEY = "oits-ai-friendly-messages-off";
const ROBOT_CHAT_STATE_KEY = "oits-ai-friendly-messages:";
const ROBOT_CHAT_VISIBLE_MS = 45_000;
const ROBOT_CHAT_RETRY_MS = 15 * 60_000;

const robotBubble = (text: string) => <div className="flex justify-start"><div className="max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-muted px-3 py-2.5 text-sm leading-relaxed"><span className="sr-only">OITS AI: </span>{text}</div></div>;

export function AiAssistant({ userId, userName }: { userId: string; userName: string }) {
  const robotName = robotDisplayName(userName);
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [robotStyle, setRobotStyle] = useState<RobotStyle>("oits");
  const [themeSync, setThemeSync] = useState(true);
  const [locked, setLocked] = useState(false);
  const [unlockReminder, setUnlockReminder] = useState(false);
  const unlockReminderSince = useRef<number | null>(null);
  const [friendlyMessages, setFriendlyMessages] = useState(true);
  const [robotChat, setRobotChat] = useState<RobotChatMessage | null>(null);
  // A clicked robot message waiting in the chat for an answer. Nothing goes to the AI until the person sends.
  const [robotLine, setRobotLine] = useState("");
  const robotChatMemory = useRef<string | null>(null);
  const robotChatRetryAt = useRef(0);
  const robotChatChecking = useRef(false);
  const [celebrateText, setCelebrateText] = useState("");
  const prevPendingTasks = useRef<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [voiceLanguage, setVoiceLanguage] = useState<"en-IN" | "ta-IN">("en-IN");
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [voiceStatus, setVoiceStatus] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const cancelRecognition = useRef(false);
  const voiceReplyLanguage = useRef<"en-IN" | "ta-IN">("en-IN");
  const speechId = useRef(0);
  const [work, setWork] = useState<AiWorkContext | null>(null);
  const [workError, setWorkError] = useState("");
  const [isLateToday, setIsLateToday] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => 0);
  const launcher = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [roaming, setRoaming] = useState(false);
  const [hovered, setHovered] = useState(false);
  const isDraggingRef = useRef(false);
  const drag = useRef<{ pointerId: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  const sending = useRef(false);
  useEffect(() => {
    void Promise.resolve().then(() => {
      try {
        const savedStyle = window.localStorage.getItem(ROBOT_STYLE_KEY);
        if (savedStyle === "sprout" || savedStyle === "oits") setRobotStyle(savedStyle);
        const savedSync = window.localStorage.getItem(ROBOT_THEME_SYNC_KEY);
        if (savedSync === "0") setThemeSync(false);
        const savedLock = window.localStorage.getItem(ROBOT_LOCKED_KEY);
        if (savedLock === "1") setLocked(true);
        if (window.localStorage.getItem(ROBOT_CHAT_OFF_KEY) === "1") setFriendlyMessages(false);
      } catch {
        // Ignore storage access errors.
      }
    });
  }, []);

  const updateRobotStyle = (next: RobotStyle) => {
    setRobotStyle(next);
    try {
      window.localStorage.setItem(ROBOT_STYLE_KEY, next);
    } catch {
      // Ignore storage access errors.
    }
  };

  const toggleThemeSync = (checked: boolean) => {
    setThemeSync(checked);
    try {
      window.localStorage.setItem(ROBOT_THEME_SYNC_KEY, checked ? "1" : "0");
    } catch {
      // Ignore storage access errors.
    }
  };

  const toggleFriendlyMessages = (checked: boolean) => {
    setFriendlyMessages(checked);
    setRobotChat(null);
    try {
      window.localStorage.setItem(ROBOT_CHAT_OFF_KEY, checked ? "0" : "1");
    } catch {
      // Ignore storage access errors.
    }
  };

  const saveUnlockReminderSince = useCallback((since: number | null) => {
    unlockReminderSince.current = since;
    try {
      if (since === null) window.localStorage.removeItem(ROBOT_UNLOCK_REMINDER_KEY);
      else window.localStorage.setItem(ROBOT_UNLOCK_REMINDER_KEY, String(since));
    } catch {
      // Keep the in-memory time when storage is blocked.
    }
  }, []);

  const toggleLocked = () => {
    setUnlockReminder(false);
    setRobotChat(null);
    saveUnlockReminderSince(locked ? null : Date.now());
    setLocked((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ROBOT_LOCKED_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage access errors.
      }
      return next;
    });
  };

  const loadWork = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch("/api/ai-assistant", { cache: "no-store", signal });
      const data = await response.json();
      if (response.status === 403) throw new Error("AI summary access is disabled. Ask your company owner to enable assistant · read in Team & Roles.");
      if (!response.ok) throw new Error(data.error || "Could not read your work summary.");
      if (!signal.aborted) {
        const nextPending = typeof data?.counts?.taskPending === "number" ? data.counts.taskPending : null;
        if (prevPendingTasks.current !== null && nextPending !== null && nextPending < prevPendingTasks.current) {
          const finished = prevPendingTasks.current - nextPending;
          setCelebrateText(`Super! 🎉 ${finished} task${finished > 1 ? "s" : ""} finished!`);
          setHint(true);
          window.setTimeout(() => setCelebrateText(""), 7000);
        }
        if (nextPending !== null) prevPendingTasks.current = nextPending;
        setWork(data);
        setWorkError("");
      }
    } catch (failure) {
      if (!signal.aborted) setWorkError(failure instanceof Error ? failure.message : "Could not read your work summary.");
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => { if (!controller.signal.aborted) return loadWork(controller.signal); });
    return () => controller.abort();
  }, [loadWork]);
  const loadAttendanceMood = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/attendance", { cache: "no-store", signal });
      if (!response.ok) return;
      const data = await response.json();
      const checkInAt = data?.todayRecord?.checkInAt;
      if (!signal?.aborted) {
        setIsLateToday(typeof checkInAt === "string" && isLateCheckIn(checkInAt, data.todayRecord));
      }
    } catch {
      // Keep default robot mood if attendance cannot be read.
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => { if (!controller.signal.aborted) return loadAttendanceMood(controller.signal); });
    return () => controller.abort();
  }, [loadAttendanceMood]);
  useLiveRefresh(["attendance"], () => loadAttendanceMood());
  useLiveRefresh(["follow-ups", "tasks", "daily-logs", "team"], loadWork);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    void Promise.resolve().then(tick);
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const dueSoonAlert = (() => {
    if (!work || !nowMs) return null;
    // 1. Check upcoming follow-ups due within the next 60 minutes.
    const soonFollowUp = work.records.upcomingFollowUps.find((f) => {
      const dueMs = new Date(f.dueAt).getTime();
      return Number.isFinite(dueMs) && dueMs > nowMs && dueMs - nowMs <= 60 * 60_000;
    });
    if (soonFollowUp) {
      const minsLeft = Math.max(1, Math.round((new Date(soonFollowUp.dueAt).getTime() - nowMs) / 60_000));
      return {
        title: "Due within 1 hour!",
        text: `${soonFollowUp.title} is due in ${minsLeft}m.`,
      };
    }
    // 2. Check pending tasks due today within 1 hour of office end time (6:00 PM - 7:00 PM IST).
    const todayTasks = work.records.pendingTasks.filter((t) => t.dueDate === work.today);
    if (todayTasks.length > 0) {
      const officeEndMs = new Date(
        `${work.today}T${String(OFFICE_END_HOUR).padStart(2, "0")}:${String(OFFICE_END_MINUTE).padStart(2, "0")}:00+05:30`,
      ).getTime();
      const diffMs = officeEndMs - nowMs;
      if (diffMs > 0 && diffMs <= 60 * 60_000) {
        const minsLeft = Math.max(1, Math.round(diffMs / 60_000));
        return {
          title: "1 hour left today!",
          text: `${todayTasks.length} task${todayTasks.length > 1 ? "s" : ""} due today (${minsLeft}m left before 7:00 PM).`,
        };
      }
    }
    return null;
  })();

  const isBeforeNoonIst = (() => {
    if (!nowMs) return false;
    const hourStr = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date(nowMs));
    return Number(hourStr) < 12;
  })();

  const showLateMood = isLateToday && isBeforeNoonIst;
  const robotMood: RobotMood = dueSoonAlert ? "urgent" : showLateMood ? "late" : "default";

  useEffect(() => () => {
    pending.current?.abort();
    cancelRecognition.current = true;
    recognition.current?.abort();
    window.speechSynthesis?.cancel();
  }, []);
  useEffect(() => {
    const resize = () => setPosition(current => current ? clampAiLauncher(current, window.innerWidth, window.innerHeight) : null);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (open || hovered || locked) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const roamOnce = () => {
      if (document.hidden || isDraggingRef.current) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const btnSize = 96;
      const minX = vw >= 1024 ? 276 : 16;
      const maxX = Math.max(minX, vw - btnSize - 24);
      const minY = 96;
      const maxY = Math.max(minY, vh - btnSize - (vw >= 1024 ? 48 : 112));
      const nextX = Math.round(minX + Math.random() * (maxX - minX));
      const nextY = Math.round(minY + Math.random() * (maxY - minY));
      setRoaming(true);
      setPosition(clampAiLauncher({ x: nextX, y: nextY }, vw, vh));
    };

    const id = window.setInterval(roamOnce, 22_000);
    return () => window.clearInterval(id);
  }, [open, hovered, locked]);

  // While locked, ask to be unlocked once an hour. The saved time survives page changes and refreshes.
  useEffect(() => {
    if (!locked || open) return;
    let active = true;
    const check = () => {
      if (!active || document.hidden) return;
      let since = unlockReminderSince.current;
      try {
        const saved = window.localStorage.getItem(ROBOT_UNLOCK_REMINDER_KEY);
        if (saved !== null) since = Number(saved);
      } catch {
        // Use the in-memory time when storage is blocked.
      }
      const result = checkUnlockReminder(since, Date.now());
      if (result.since !== since) saveUnlockReminderSince(result.since);
      if (result.due) setUnlockReminder(true);
    };
    void Promise.resolve().then(check);
    const id = window.setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, [locked, open, saveUnlockReminderSince]);

  // Short friendly messages: a few a day, never while typing, locked or chatting. `force` also looks for praise outside a slot.
  const checkRobotChat = useCallback(async (force: boolean, signal?: AbortSignal) => {
    const ready = () => friendlyMessages && !locked && !open && !signal?.aborted && !document.hidden && !isInteracting();
    const readState = () => {
      try {
        robotChatMemory.current = window.localStorage.getItem(ROBOT_CHAT_STATE_KEY + userId) ?? robotChatMemory.current;
      } catch {
        // Use the in-memory state when storage is blocked.
      }
      return parseRobotChatState(robotChatMemory.current, Date.now());
    };
    if (robotChatChecking.current || !ready()) return;
    if (!force && (Date.now() < robotChatRetryAt.current || !robotChatSlotOpen(readState(), Date.now()))) return;
    robotChatChecking.current = true;
    try {
      const response = await fetch("/api/ai-assistant/robot", { cache: "no-store", signal }).catch(() => null);
      const facts: AiRobotFacts | null = response?.ok ? await response.json().catch(() => null) : null;
      if (!ready()) return;
      const now = Date.now();
      const state = readState();
      const message = pickRobotPraise(state, robotName, facts) ?? pickRobotChat(state, robotName, facts, now);
      if (!message) {
        robotChatRetryAt.current = now + ROBOT_CHAT_RETRY_MS;
        return;
      }
      robotChatMemory.current = JSON.stringify(recordRobotChat(state, message.id, now));
      try {
        window.localStorage.setItem(ROBOT_CHAT_STATE_KEY + userId, robotChatMemory.current);
      } catch {
        // Keep the in-memory state when storage is blocked.
      }
      setRobotChat(message);
    } finally {
      robotChatChecking.current = false;
    }
  }, [friendlyMessages, locked, open, robotName, userId]);
  useEffect(() => {
    if (!friendlyMessages || locked || open) return;
    const controller = new AbortController();
    const first = window.setTimeout(() => void checkRobotChat(true, controller.signal), 4_000);
    const id = window.setInterval(() => void checkRobotChat(false, controller.signal), 30_000);
    return () => { controller.abort(); window.clearTimeout(first); window.clearInterval(id); };
  }, [friendlyMessages, locked, open, checkRobotChat]);
  useLiveRefresh(["tasks", "clients"], signal => checkRobotChat(true, signal), "changes-only");
  useEffect(() => {
    if (!robotChat) return;
    const hide = () => setRobotChat(null);
    const hideWhenTyping = (event: FocusEvent) => { if ((event.target as Element).matches("input, textarea, select, [contenteditable=true]")) hide(); };
    const id = window.setTimeout(hide, ROBOT_CHAT_VISIBLE_MS);
    document.addEventListener("input", hide);
    document.addEventListener("focusin", hideWhenTyping);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("input", hide);
      document.removeEventListener("focusin", hideWhenTyping);
    };
  }, [robotChat]);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [messages, busy, error, open, robotLine]);

  function stopSpeaking() {
    speechId.current += 1;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }

  function speak(text: string, language: "en-IN" | "ta-IN") {
    if (!("speechSynthesis" in window)) {
      setVoiceStatus("Speech playback is unavailable in this browser. The reply is shown in chat.");
      return;
    }
    stopSpeaking();
    const currentSpeech = speechId.current;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    const matchingVoice = window.speechSynthesis.getVoices().find(voice => voice.lang.toLowerCase() === language.toLowerCase());
    if (matchingVoice) utterance.voice = matchingVoice;
    utterance.onstart = () => { if (speechId.current === currentSpeech) setSpeaking(true); };
    utterance.onend = () => { if (speechId.current === currentSpeech) setSpeaking(false); };
    utterance.onerror = () => {
      if (speechId.current !== currentSpeech) return;
      setSpeaking(false);
      setVoiceStatus("Could not play this reply aloud. You can still read it in chat.");
    };
    window.speechSynthesis.speak(utterance);
  }

  function cancelListening() {
    cancelRecognition.current = true;
    recognition.current?.abort();
    recognition.current = null;
    setListening(false);
    setHeard("");
    setVoiceStatus("Voice input cancelled.");
  }

  function startListening() {
    if (busy || sending.current || listening || draft.trim()) return;
    const browser = window as SpeechWindow;
    const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceStatus("Speech recognition is unavailable in this browser. You can type your message below.");
      return;
    }
    stopSpeaking();
    const instance = new Recognition();
    recognition.current = instance;
    cancelRecognition.current = false;
    voiceReplyLanguage.current = voiceLanguage;
    let finalTranscript = "";
    let interimTranscript = "";
    let recognitionError = false;
    instance.lang = voiceLanguage;
    instance.continuous = false;
    instance.interimResults = true;
    instance.onresult = event => {
      if (recognition.current !== instance) return;
      interimTranscript = "";
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        if (result.isFinal) finalTranscript += result[0].transcript;
        else interimTranscript += result[0].transcript;
      }
      setHeard(`${finalTranscript} ${interimTranscript}`.trim());
    };
    instance.onerror = event => {
      if (recognition.current !== instance || cancelRecognition.current) return;
      recognitionError = true;
      const reason = event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "Microphone access was denied. Allow microphone access in your browser settings, or type below."
        : event.error === "no-speech"
          ? "No speech was heard. Try the microphone again."
          : `Voice input stopped (${event.error}). Try again or type below.`;
      setVoiceStatus(reason);
    };
    instance.onend = () => {
      if (recognition.current !== instance) return;
      recognition.current = null;
      setListening(false);
      setHeard("");
      const transcript = (finalTranscript || interimTranscript).trim();
      if (!cancelRecognition.current && !recognitionError && transcript.length > 3000) {
        setDraft(transcript.slice(0, 3000));
        setVoiceStatus("Voice message was too long. Review the shortened text and press Send.");
      } else if (!cancelRecognition.current && !recognitionError && transcript) {
        setVoiceStatus("Sending your voice message…");
        void send(transcript, true, voiceReplyLanguage.current);
      } else if (!cancelRecognition.current && !recognitionError) {
        setVoiceStatus("No speech was captured. Try again or type below.");
      }
    };
    try {
      instance.start();
      setListening(true);
      setHeard("");
      setVoiceStatus("Listening… Speak, then pause or press Stop.");
    } catch {
      recognition.current = null;
      setVoiceStatus("Could not start the microphone. Check browser access or type below.");
    }
  }

  function openRobotChat(message: RobotChatMessage) {
    if (message.ask && !draft.trim()) setDraft(message.text);
    else setRobotLine(message.text);
    setRobotChat(null);
    setOpen(true);
  }

  function close() {
    if (listening) cancelListening();
    stopSpeaking();
    setOpen(false);
    launcher.current?.focus();
  }
  const summary = work
    ? `${work.counts.followUpOverdue === null ? "Follow-ups unavailable" : `${work.counts.followUpOverdue} overdue follow-ups`}, ${work.counts.taskPending} pending tasks, ${work.counts.logPendingApproval} logs awaiting approval.`
    : "Checking your follow-ups, tasks and daily logs…";

  async function send(text = draft, speakReply = false, language = voiceLanguage) {
    const question = text.trim();
    if (!question || question.length > 3000 || sending.current) return;
    sending.current = true;
    // Preserve complete user/assistant turns when limiting context.
    const history: Message[] = [...messages.slice(-14), { role: "user", content: question, ...(robotLine ? { replyTo: robotLine } : {}) }];
    while (history.length > 1 && JSON.stringify(history).length > 48000) history.splice(0, 2);
    setMessages(history); setRobotLine(""); setDraft(""); setBusy(true); setError("");
    const controller = new AbortController();
    pending.current = controller;
    try {
      const response = await fetch("/api/ai-assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.map(({ role, content, replyTo }) => ({ role, content: withRobotLine(content, replyTo) })), page: pathname }), signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok || typeof data.reply !== "string") throw new Error(data.error || "AI could not reply. Please try again.");
      setMessages([...history, { role: "assistant", content: data.reply }]);
      if (speakReply) {
        setVoiceStatus("");
        speak(data.reply, language);
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      setMessages(history.slice(0, -1)); setRobotLine(robotLine); setDraft(question);
      if (speakReply) setVoiceStatus("Voice message failed to send. Review the text below and try again.");
      setError(failure instanceof Error ? failure.message : "Connection failed. Please try again.");
    } finally {
      sending.current = false; setBusy(false); pending.current = null;
    }
  }

  // Keep bubbles on screen when the robot was parked near an edge (it can overhang the right one by 20px).
  const bubblesBelow = !!position && position.y < 260;
  const bubblesFromLeft = !!position && position.x < 150;

  // A friendly message takes the ordinary work update's place for a moment; urgent alerts stay.
  const showHint = hint && (!robotChat || !!dueSoonAlert || (!!celebrateText && robotChat.id !== "tasks-done"));

  return (
    <div
      className="fixed bottom-[calc(104px+env(safe-area-inset-bottom,0px))] right-4 z-40 sm:right-6 lg:bottom-16"
      style={
        !open && position
          ? {
              left: position.x,
              top: position.y,
              right: "auto",
              bottom: "auto",
              transition: roaming
                ? "left 3.2s ease-in-out, top 3.2s ease-in-out"
                : "none",
            }
          : undefined
      }
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {open && (
        <section id="oits-ai-chat" role="dialog" aria-modal="false" aria-labelledby="oits-ai-title"
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}
          className="absolute bottom-0 right-0 flex h-[min(560px,calc(100dvh-220px))] min-h-0 w-[min(380px,calc(100vw-32px))] flex-col overflow-hidden rounded-3xl border border-border bg-card text-card-foreground shadow-2xl lg:h-[min(560px,calc(100dvh-100px))]">
          <header className="flex shrink-0 items-center gap-3 border-b border-border bg-muted/50 px-4 py-3">
            <AiRobotAvatar className="h-11 w-11 shrink-0" mood={robotMood} style={robotStyle} themeSync={themeSync} />
            <div className="flex-1"><h2 id="oits-ai-title" className="text-sm font-bold">OITS AI</h2><p className="text-[11px] text-muted-foreground">Your work & team · Tamil / English</p></div>
            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              aria-label="Robot settings"
              aria-pressed={showSettings}
              title="Robot settings"
              className={`rounded-lg p-2 transition hover:bg-muted ${showSettings ? "bg-muted text-primary" : ""}`}
            >
              <Settings size={16} />
            </button>
            <button
              type="button"
              onClick={toggleLocked}
              aria-label={locked ? "Unlock AI position" : "Lock AI position"}
              aria-pressed={locked}
              title={locked ? "Position locked (click to unlock movement)" : "Lock AI position (stop auto-moving)"}
              className={`rounded-lg p-2 transition hover:bg-muted ${locked ? "bg-primary/15 text-primary" : ""}`}
            >
              {locked ? <Lock size={16} /> : <LockOpen size={16} />}
            </button>
            <button type="button" disabled={busy || (!messages.length && !robotLine)} onClick={() => { if (listening) cancelListening(); stopSpeaking(); setMessages([]); setRobotLine(""); setError(""); setDraft(""); setVoiceStatus(""); input.current?.focus(); }} aria-label="New AI chat" title="New chat" className="rounded-lg p-2 hover:bg-muted disabled:opacity-30"><Trash2 size={16} /></button>
            <button type="button" onClick={close} aria-label="Minimize AI chat" className="rounded-lg p-2 hover:bg-muted"><ChevronDown size={19} /></button>
          </header>
          {showSettings && (
            <div className="shrink-0 space-y-3 border-b border-border bg-background/95 px-4 py-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">Choose Robot Style</span>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  aria-label="Close robot settings"
                  className="rounded p-1 text-muted-foreground hover:bg-muted"
                >
                  <X size={13} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateRobotStyle("sprout")}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 transition ${
                    robotStyle === "sprout"
                      ? "border-primary bg-primary/10 ring-1 ring-primary"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  <AiRobotAvatar className="h-12 w-12" style="sprout" themeSync={themeSync} />
                  <span className="font-semibold">Sprout Bot</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateRobotStyle("oits")}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 transition ${
                    robotStyle === "oits"
                      ? "border-primary bg-primary/10 ring-1 ring-primary"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  <AiRobotAvatar className="h-12 w-12" style="oits" themeSync={themeSync} />
                  <span className="font-semibold">OITS Bot</span>
                </button>
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 pt-0.5 text-[11px] text-muted-foreground">
                <span>Match robot glow to CRM theme</span>
                <input
                  type="checkbox"
                  checked={themeSync}
                  onChange={(e) => toggleThemeSync(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>Show friendly messages</span>
                <input
                  type="checkbox"
                  checked={friendlyMessages}
                  onChange={(e) => toggleFriendlyMessages(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
              </label>
            </div>
          )}
          <div role="log" aria-label="AI conversation" aria-live="polite" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
            <div className="space-y-3 rounded-2xl rounded-tl-sm bg-muted p-3 text-sm leading-relaxed">
              <p className="font-semibold">Your work at a glance</p>
              <p>{workError || summary}</p>
              {workError && <button type="button" onClick={() => void loadWork(new AbortController().signal)} className="text-xs font-semibold text-primary underline">Retry work summary</button>}
              {work && <>
                <div className="grid grid-cols-3 gap-2 text-center text-[11px] leading-snug">
                  <Link href="/follow-ups" className="rounded-xl bg-background p-2"><strong className="block text-lg">{work.counts.followUpToday ?? "—"}</strong>Today’s follow-ups</Link>
                  <Link href="/tasks" className="rounded-xl bg-background p-2"><strong className="block text-lg">{work.counts.taskOverdue}</strong>Overdue tasks</Link>
                  <Link href="/daily-logs" className="rounded-xl bg-background p-2"><strong className="block text-lg">{work.counts.logToday}</strong>Today’s logs</Link>
                </div>
                {work.records.overdueFollowUps[0] && <p className="break-words text-xs"><strong>Oldest overdue follow-up:</strong> {work.records.overdueFollowUps[0].title} · {work.records.overdueFollowUps[0].assignedTo.name}</p>}
                {!work.records.overdueFollowUps.length && work.records.upcomingFollowUps[0] && <p className="break-words text-xs"><strong>Next follow-up:</strong> {work.records.upcomingFollowUps[0].title} · {formatInTimezone(work.records.upcomingFollowUps[0].dueAt)}</p>}
                {work.records.pendingTasks[0] && <p className="break-words text-xs"><strong>Pending task:</strong> {work.records.pendingTasks[0].title} · {work.records.pendingTasks[0].assignee.name}</p>}
                <p className="text-[10px] text-muted-foreground">Your accessible team · Updated {formatInTimezone(work.generatedAt)} IST{workError ? " · Refresh failed; showing last summary" : ""}</p>
              </>}
            </div>
            {!messages.length && <div className="flex flex-col items-start gap-2">{suggestions.map(text => <button key={text} type="button" disabled={busy} onClick={() => void send(text)} className="rounded-xl border border-border px-3 py-2 text-left text-xs transition hover:bg-muted">{text}</button>)}</div>}
            {messages.map((message, index) => <Fragment key={index}>{message.replyTo && robotBubble(message.replyTo)}<div className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}><div className={`max-w-[90%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2.5 text-sm leading-relaxed ${message.role === "user" ? "rounded-tr-sm bg-primary text-primary-foreground" : "rounded-tl-sm bg-muted"}`}><span className="sr-only">{message.role === "user" ? "You" : "OITS AI"}: </span>{message.content}{message.role === "assistant" && <button type="button" onClick={() => speak(message.content, voiceLanguage)} aria-label="Play AI reply" title="Play reply aloud" className="ml-2 inline-flex align-middle text-primary hover:opacity-70"><Volume2 size={15} /></button>}</div></div></Fragment>)}
            {robotLine && robotBubble(robotLine)}
            {busy && <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" />Thinking…</p>}
            {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">{error}</p>}
            <div ref={end} />
          </div>
          <form onSubmit={event => { event.preventDefault(); void send(); }} className="shrink-0 border-t border-border p-3">
            <div className="mb-2 flex items-center gap-2 text-xs">
              <label htmlFor="oits-ai-voice-language" className="text-muted-foreground">Voice</label>
              <select id="oits-ai-voice-language" value={voiceLanguage} onChange={event => setVoiceLanguage(event.target.value as "en-IN" | "ta-IN")} disabled={listening} className="rounded-lg border border-border bg-background px-2 py-1" aria-label="Voice language"><option value="en-IN">English</option><option value="ta-IN">தமிழ்</option></select>
              {speaking && <button type="button" onClick={stopSpeaking} className="ml-auto inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1" aria-label="Stop AI speech"><Square size={12} /> Stop audio</button>}
            </div>
            {voiceStatus && <p role="status" className="mb-2 text-xs text-muted-foreground">{voiceStatus}</p>}
            {listening && heard && <p className="mb-2 text-xs text-muted-foreground">Heard: {heard}</p>}
            <div className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-ring">
              <textarea ref={input} value={draft} onChange={event => setDraft(event.target.value)} disabled={listening} maxLength={3000} rows={2} aria-label="Message OITS AI" placeholder="Ask anything about your CRM…" className="max-h-24 min-h-10 flex-1 resize-none bg-transparent px-1 py-1 text-sm outline-none placeholder:text-muted-foreground" onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
              {listening ? <><button type="button" onClick={() => recognition.current?.stop()} aria-label="Stop listening and send" title="Stop and send" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Square size={16} /></button><button type="button" onClick={cancelListening} aria-label="Cancel voice input" title="Cancel voice input" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border"><MicOff size={16} /></button></> : <button type="button" onClick={startListening} disabled={busy || !!draft.trim()} aria-label="Start voice input" title={draft.trim() ? "Send or clear the typed message before speaking" : "Speak to OITS AI"} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border hover:bg-muted disabled:opacity-40"><Mic size={16} /></button>}
              <button type="submit" disabled={busy || listening || !draft.trim()} aria-label="Send AI message" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition hover:opacity-90 disabled:opacity-40"><Send size={16} /></button>
            </div>
            <p className="mt-2 text-center text-[10px] text-muted-foreground">Uses accessible follow-ups, tasks & logs · Read only</p>
          </form>
        </section>
      )}
      {!open && <>
        {(showHint || unlockReminder || robotChat) && <div className={`pointer-events-none absolute flex flex-col gap-2 ${bubblesBelow ? "top-[106px]" : "bottom-[106px]"} ${bubblesFromLeft ? "left-0 items-start" : position ? "right-8 items-end" : "right-0 items-end"}`}>
        {showHint && <div className="pointer-events-auto relative hidden w-60 rounded-2xl rounded-br-sm sm:block border border-border bg-card p-3 pr-7 text-sm text-card-foreground shadow-lg">
          <button type="button" onClick={() => { setHint(false); setCelebrateText(""); }} aria-label="Dismiss AI greeting" className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:bg-muted"><X size={12} /></button>
          <p className={`mb-1 flex items-center gap-1.5 text-xs font-semibold ${celebrateText ? "text-emerald-600" : dueSoonAlert ? "text-amber-600" : isLateToday ? "text-rose-600" : "text-primary"}`}>
            <Sparkles size={13} /> {celebrateText ? "Awesome work!" : dueSoonAlert ? dueSoonAlert.title : isLateToday ? "Late entry noted" : "Your work update"}
          </p>
          <button type="button" onClick={() => { setOpen(true); setHint(false); setUnlockReminder(false); setRobotChat(null); setCelebrateText(""); }} className="text-left text-xs leading-relaxed">
            {celebrateText || (dueSoonAlert ? dueSoonAlert.text : workError || summary)}
            <span className="mt-1 block text-[10px] text-muted-foreground">Your accessible team · Tap to review</span>
          </button>
        </div>}
        {robotChat && <div role="status" className="pointer-events-auto relative w-52 rounded-2xl rounded-br-sm border border-border bg-card p-3 pr-7 text-sm leading-relaxed text-card-foreground shadow-lg">
          <button type="button" onClick={() => setRobotChat(null)} aria-label="Dismiss robot message" className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:bg-muted"><X size={12} /></button>
          <button type="button" onClick={() => openRobotChat(robotChat)} className="block w-full break-words text-left">{robotChat.text}</button>
        </div>}
        {locked && unlockReminder && <div role="status" className="pointer-events-auto relative w-52 rounded-2xl rounded-br-sm border border-border bg-card p-3 pr-7 text-card-foreground shadow-lg">
          <button type="button" onClick={() => setUnlockReminder(false)} aria-label="Dismiss unlock reminder" className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:bg-muted"><X size={12} /></button>
          <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-primary"><Lock size={13} className="shrink-0" /> Robot locked</p>
          <p className="break-words text-sm leading-relaxed">{robotName}, unlock me! Naan help panren 🔓</p>
          <button type="button" onClick={toggleLocked} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"><LockOpen size={12} /> Unlock</button>
        </div>}
        </div>}
        <button ref={launcher} type="button"
          onPointerDown={event => {
            if (locked || !event.isPrimary || event.button !== 0) return;
            const rect = event.currentTarget.getBoundingClientRect();
            suppressClick.current = false;
            isDraggingRef.current = true;
            setRoaming(false);
            drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const current = drag.current;
            if (!current || current.pointerId !== event.pointerId) return;
            const dx = event.clientX - current.x, dy = event.clientY - current.y;
            if (!current.moved && Math.hypot(dx, dy) < 6) return;
            current.moved = true; suppressClick.current = true;
            setHint(false);
            setPosition(clampAiLauncher({ x: current.left + dx, y: current.top + dy }, window.innerWidth, window.innerHeight));
          }}
          onPointerUp={event => {
            if (drag.current?.pointerId !== event.pointerId) return;
            drag.current = null;
            isDraggingRef.current = false;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => { drag.current = null; isDraggingRef.current = false; }}
          onLostPointerCapture={() => { drag.current = null; isDraggingRef.current = false; }}
          onKeyDown={event => {
            const steps: Record<string, [number, number]> = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
            const step = steps[event.key];
            if (!step) return;
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            setHint(false);
            setPosition(clampAiLauncher({ x: rect.left + step[0], y: rect.top + step[1] }, window.innerWidth, window.innerHeight));
          }}
          onClick={event => {
            if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; return; }
            setOpen(true); setHint(false); setUnlockReminder(false); setRobotChat(null);
          }} aria-label="Open OITS AI assistant" aria-describedby="ai-move-help" aria-expanded={open} aria-controls="oits-ai-chat" title={locked ? "AI Locked · Click to chat" : "Drag to move · Click to chat"} className={`group relative flex h-24 w-24 touch-none select-none items-center justify-center bg-transparent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${locked ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}>
          <AiRobotAvatar className="h-[92px] w-[92px]" mood={robotMood} style={robotStyle} themeSync={themeSync} />
          {locked && (
            <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-primary shadow-sm" aria-hidden="true">
              <Lock size={11} />
            </span>
          )}
        </button>
        <span id="ai-move-help" className="sr-only">Drag to move, or use arrow keys when focused. Click or press Enter to open chat.</span>
      </>}
    </div>
  );
}
