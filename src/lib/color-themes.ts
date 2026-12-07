export const COLOR_THEMES = [
  { id: "honey-glow", name: "Honey Glow", colors: ["#ffffff", "#faf5eb", "#f5e6c5", "#ffcc6b"] },
  { id: "cosmic-night", name: "Cosmic Night", colors: ["#f6f4ff", "#e5e1f5", "#c4b5fd", "#7054c7"] },
  { id: "whatsapp", name: "WhatsApp", colors: ["#f0f4f2", "#d9fdd3", "#4bd76d", "#176b5b"] },
  { id: "clean-slate", name: "Clean Slate", colors: ["#f8fafc", "#e2e8f0", "#c7d2fe", "#6366f1"] },
  { id: "quantum-rose", name: "Quantum Rose", colors: ["#fdf0f8", "#fbcfe8", "#f9a8d4", "#d60078"] },
  { id: "slate-minimal", name: "Slate Minimal", colors: ["#b9d3e9", "#e2e8f0", "#6aa9df", "#334155"] },
  { id: "saffron-light", name: "Saffron Light", colors: ["#ffffff", "#fff3e3", "#fed7aa", "#e56b00"] },
  { id: "burnt-sienna", name: "Burnt Sienna", colors: ["#fcf8f5", "#f1d9cf", "#fed7aa", "#bf3e0b"] },
  { id: "dark-brown", name: "Dark Brown", colors: ["#e5d8ae", "#d3c7a6", "#8d9f53", "#48382d"] },
] as const;

export type ColorTheme = typeof COLOR_THEMES[number]["id"];

export function parseColorTheme(value: string | null | undefined): ColorTheme {
  return COLOR_THEMES.find(theme => theme.id === value)?.id ?? "honey-glow";
}

export function colorThemeStorageKey(userId: string) {
  return `oits-crm-color-theme:${userId}`;
}
