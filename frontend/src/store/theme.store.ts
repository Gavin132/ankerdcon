import { create } from "zustand";

const STORAGE_KEY = "ankerd-theme";
const ACCENT_KEY = "ankerd-accent";
const DENSITY_KEY = "ankerd-density";

export type Density = "comfortable" | "compact";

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

function getInitialDark(): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null) return stored === "dark";
  } catch {}
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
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

function getInitialDensity(): Density {
  try {
    const stored = localStorage.getItem(DENSITY_KEY);
    if (stored === "compact") return "compact";
  } catch {}
  return "comfortable";
}

// The `.density-compact` rules in index.css tighten gap/space-y/padding by
// overriding Tailwind's own generated classes at higher specificity, rather
// than every card/list/tile component branching on this — see the comment
// there before touching either side of that split.
function applyDensity(density: Density) {
  document.documentElement.classList.toggle("density-compact", density === "compact");
}

interface ThemeStore {
  isDark: boolean;
  /** Per device, like the dark/light choice. */
  accent: AccentId;
  density: Density;
  toggle: () => void;
  setAccent: (accent: AccentId) => void;
  setDensity: (density: Density) => void;
}

const initialAccent = getInitialAccent();
const initialDensity = getInitialDensity();
// Before the first render, so the page never shows the default for a beat.
applyAccent(initialAccent);
applyDensity(initialDensity);

export const useThemeStore = create<ThemeStore>((set) => ({
  isDark: getInitialDark(),
  accent: initialAccent,
  density: initialDensity,
  toggle: () =>
    set((s) => {
      const next = !s.isDark;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "dark" : "light");
      } catch {}
      return { isDark: next };
    }),
  setAccent: (accent) => {
    if (__DEV_BUILD__) return;
    applyAccent(accent);
    try {
      if (accent === "blue") localStorage.removeItem(ACCENT_KEY);
      else localStorage.setItem(ACCENT_KEY, accent);
    } catch {}
    set({ accent });
  },
  setDensity: (density) => {
    applyDensity(density);
    try {
      if (density === "comfortable") localStorage.removeItem(DENSITY_KEY);
      else localStorage.setItem(DENSITY_KEY, density);
    } catch {}
    set({ density });
  },
}));
