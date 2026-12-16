import { create } from "zustand";

const STORAGE_KEY = "ankerd-theme";
const ACCENT_KEY = "ankerd-accent";
// The density setting is gone; whoever had it on compact gets the normal spacing back.
const OLD_DENSITY_KEY = "ankerd-density";

/** "system" follows the phone's own light/dark setting, and is what a new device starts on. */
export type ThemeMode = "system" | "light" | "dark";

/** The accent colour choices under Instellingen. `blue` is the default and sets no
 * attribute; the others are the `[data-accent]` blocks in index.css (keep in sync).
 * `swatch` is only what the picker shows. */
export const ACCENTS = [
  { id: "blue", label: "Blauw", swatch: "#0078D4" },
  { id: "teal", label: "Turquoise", swatch: "#0D7C72" },
  { id: "green", label: "Groen", swatch: "#15803D" },
  { id: "gold", label: "Goud", swatch: "#A66506" },
  { id: "orange", label: "Oranje", swatch: "#CA480E" },
  { id: "pink", label: "Roze", swatch: "#DB2777" },
  { id: "purple", label: "Paars", swatch: "#8242F0" },
  { id: "sky", label: "Hemelsblauw (klassiek)", swatch: "#0EA5E9" },
] as const;

export type AccentId = (typeof ACCENTS)[number]["id"];

function isAccent(value: string | null): value is AccentId {
  return ACCENTS.some((a) => a.id === value);
}

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

function getInitialMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {}
  return "system";
}

/** The dev site is always orange, whatever was chosen, so it cannot be mistaken for the real app. */
const DEV_ACCENT: AccentId = "orange";

function getInitialAccent(): AccentId {
  if (__DEV_BUILD__) return DEV_ACCENT;
  try {
    const stored = localStorage.getItem(ACCENT_KEY);
    if (isAccent(stored)) return stored;
  } catch {}
  return "blue";
}

function applyAccent(accent: AccentId) {
  if (accent === "blue") document.documentElement.removeAttribute("data-accent");
  else document.documentElement.setAttribute("data-accent", accent);
}

interface ThemeStore {
  isDark: boolean;
  mode: ThemeMode;
  /** Per device, like the dark/light choice. */
  accent: AccentId;
  /** Flips between light and dark (the admin top bar's button): a fixed choice from then on. */
  toggle: () => void;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: AccentId) => void;
}

const initialAccent = getInitialAccent();
const initialMode = getInitialMode();
// Before the first render, so the page never shows the default for a beat.
applyAccent(initialAccent);
try {
  localStorage.removeItem(OLD_DENSITY_KEY);
} catch {}

function saveMode(mode: ThemeMode) {
  try {
    if (mode === "system") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, mode);
  } catch {}
}

export const useThemeStore = create<ThemeStore>((set, get) => ({
  isDark: initialMode === "system" ? systemDark() : initialMode === "dark",
  mode: initialMode,
  accent: initialAccent,
  toggle: () => get().setMode(get().isDark ? "light" : "dark"),
  setMode: (mode) => {
    saveMode(mode);
    set({ mode, isDark: mode === "system" ? systemDark() : mode === "dark" });
  },
  setAccent: (accent) => {
    if (__DEV_BUILD__) return;
    applyAccent(accent);
    try {
      if (accent === "blue") localStorage.removeItem(ACCENT_KEY);
      else localStorage.setItem(ACCENT_KEY, accent);
    } catch {}
    set({ accent });
  },
}));

// On "system" the app follows the phone when it switches (at sunset, say) while the app is open.
try {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (useThemeStore.getState().mode === "system") useThemeStore.setState({ isDark: e.matches });
  });
} catch {}
