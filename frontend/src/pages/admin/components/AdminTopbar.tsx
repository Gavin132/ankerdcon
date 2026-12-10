import { Menu, Sun, Moon } from "lucide-react";
import { useThemeStore } from "../../../store/theme.store";
import { TimeTravelControl } from "../../../components/common/TimeTravelWidget";

interface Props {
  onToggleDesktop: () => void;
  onToggleMobile: () => void;
}

const ICON_BTN = "icon-btn";

export function AdminTopbar({ onToggleDesktop, onToggleMobile }: Props) {
  const isDark = useThemeStore((s) => s.isDark);
  const toggleTheme = useThemeStore((s) => s.toggle);

  return (
    // Same height, padding and title as the app's header (components/layout/Header.tsx).
    <header className="sticky top-0 z-20 shrink-0 border-b-1.5 border-line bg-surface pt-[env(safe-area-inset-top,0px)] lg:bg-paper">
      <div className="flex h-14 items-center gap-3 px-4 md:px-8 lg:px-10">
        <button onClick={onToggleMobile} className={`${ICON_BTN} -ml-2 shrink-0 lg:hidden`} aria-label="Menu openen">
          <Menu size={16} />
        </button>
        {/* The page's own title is the h1 below; the bar only says where you are. */}
        <p className="min-w-0 flex-1 truncate font-display text-[22px] font-extrabold uppercase leading-none tracking-[0.02em] text-ink">
          Admin
        </p>
        <button onClick={onToggleDesktop} className={`${ICON_BTN} hidden lg:flex`} aria-label="Menu in- of uitklappen">
          <Menu size={16} />
        </button>
        <div className="flex items-center gap-2">
          <TimeTravelControl variant="icon" />
          <button
            onClick={toggleTheme}
            title={isDark ? "Lichte modus" : "Donkere modus"}
            aria-label={isDark ? "Lichte modus" : "Donkere modus"}
            className={ICON_BTN}
          >
            {isDark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </div>
    </header>
  );
}
