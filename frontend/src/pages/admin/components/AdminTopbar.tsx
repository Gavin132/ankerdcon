import { ChevronLeft, Menu } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { routes } from "../../../config/routes";
import { useSmartBack } from "../../../hooks/useSmartBack";
import { AccountMenu } from "../../../components/layout/AccountMenu";
import { TimeTravelControl } from "../../../components/common/TimeTravelWidget";

export function AdminTopbar({ onToggleDesktop }: { onToggleDesktop: () => void }) {
  const navigate = useNavigate();
  const atHome = useLocation().pathname === routes.admin.base;
  const back = useSmartBack(routes.admin.base);

  return (
    // Same height, padding and title as the app's header (components/layout/Header.tsx).
    <header className="sticky top-0 z-20 shrink-0 border-b-1.5 border-line bg-surface pt-[env(safe-area-inset-top,0px)] lg:bg-paper">
      <div className="flex h-14 items-center gap-3 px-4 max-[399px]:gap-1.5 max-[399px]:px-3 md:px-8 lg:px-10">
        <button
          type="button"
          onClick={() => (atHome ? navigate(routes.hub) : back())}
          className="icon-btn -ml-2 shrink-0 lg:hidden"
          aria-label={atHome ? "Terug naar app" : "Terug"}
        >
          <ChevronLeft size={20} />
        </button>
        {/* Beside the sidebar it folds. */}
        <button type="button" onClick={onToggleDesktop} className="icon-btn -ml-2 hidden lg:flex" aria-label="Menu in- of uitklappen">
          <Menu size={16} />
        </button>
        {/* The page's own title is the h1 below; the bar only says where you are. */}
        <p className="min-w-0 flex-1 truncate font-display text-[22px] font-extrabold uppercase leading-none tracking-[0.02em] text-ink">
          Beheer
        </p>
        {/* Only while the app is on another time; it is switched on under Testen. */}
        <TimeTravelControl variant="icon" onlyWhenOn />
        <div className="lg:hidden">
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
