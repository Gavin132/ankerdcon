import { useMemo } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, CalendarDays, LayoutDashboard, LogOut, type LucideIcon } from "lucide-react";
import { APP_NAME } from "../../../constants";
import { routes } from "../../../config/routes";
import { useAuthStore } from "../../../store/auth.store";
import { useCalendar } from "../../../hooks/useCalendar";
import { useUser } from "../../../hooks/useUsers";
import { confirmLogout, logout } from "../../../services/auth.service";
import { AccountMenu } from "../../../components/layout/AccountMenu";
import { UserAvatar } from "../../../components/common/UserAvatar";
import { buildTrips, isTripOver } from "../../../utils/trips";
import { ADMIN_SECTIONS, sectionOf } from "../constants";

const ACTIVE = "bg-selected text-selected-on";
const IDLE = "text-ink-2 hover:bg-sunken hover:text-ink";

/** How many upcoming events the sidebar lists; the rest is on the start page. */
const TRIPS_SHOWN = 6;

/** From lg: the start page of Beheer as a sidebar, the events on top and what is not about one event below. */
export function AdminSidebar({ collapsed }: { collapsed: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const currentUser = useAuthStore((s) => s.currentUser);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const { data: me } = useUser(currentUser ?? "");
  const { data: events = [] } = useCalendar();
  const trips = useMemo(() => buildTrips(events).filter((t) => !isTripOver(t)).slice(0, TRIPS_SHOWN), [events]);

  async function handleLogout() {
    if (!(await confirmLogout())) return;
    try {
      await logout();
    } finally {
      clearAuth();
      navigate(routes.login, { replace: true });
    }
  }

  const row = (active: boolean) =>
    collapsed
      ? `mx-auto flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${active ? ACTIVE : IDLE}`
      : `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14px] font-medium transition-colors ${active ? ACTIVE : IDLE}`;

  const link = (to: string, label: string, Icon: LucideIcon, active: boolean) => (
    <NavLink key={to} to={to} title={collapsed ? label : undefined} aria-label={collapsed ? label : undefined} className={row(active)}>
      <Icon size={collapsed ? 20 : 16} strokeWidth={active ? 2.4 : 2} className={`shrink-0 ${active ? "text-selected-icon" : ""}`} />
      {!collapsed && <span className="truncate leading-tight">{label}</span>}
    </NavLink>
  );

  const heading = (label: string) =>
    collapsed ? <div className="mx-3 my-2 border-t-1.5 border-line" /> : <p className="section-label px-2.5 pb-1.5 pt-4">{label}</p>;

  return (
    <div className="flex h-full flex-col">
      {/* Logo: the same mark, size and spot as in the app's sidebar, so nothing jumps when switching. */}
      <div className={`flex shrink-0 items-center gap-2.5 pb-3 ${collapsed ? "justify-center pt-4" : "px-5 pt-5"}`}>
        <img src="/icons/icon-192.png" alt="" className="h-9 w-9 shrink-0 object-contain" />
        {!collapsed && (
          <span className="font-display text-[24px] font-black uppercase leading-none tracking-[0.02em] text-ink">
            {APP_NAME}
          </span>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-4 pt-1" aria-label="Beheer">
        {link(routes.admin.base, "Overzicht", LayoutDashboard, pathname === routes.admin.base)}
        {trips.length > 0 && heading("Evenementen")}
        {trips.map((t) => link(routes.admin.trip.view(t.id), t.title, CalendarDays, decodeURIComponent(pathname) === `/admin/trip/${t.id}`))}
        {heading("Algemeen")}
        {ADMIN_SECTIONS.map((s) => {
          const open = sectionOf(pathname) === s;
          return (
            <div key={s.label}>
              {link(s.pages[0].path, s.label, s.icon, open)}
              {open && !collapsed && s.pages.length > 1 && (
                <div className="mb-1 mt-0.5 space-y-0.5 pl-6">
                  {s.pages.map((p) => (
                    <NavLink key={p.path} to={p.path} end className={({ isActive }) => `block rounded-lg px-2.5 py-1.5 text-[13px] ${isActive ? "font-semibold text-ink" : "text-ink-2 hover:bg-sunken hover:text-ink"}`}>{p.label}</NavLink>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* The profile sits exactly where it does in the app's own sidebar, so it does not jump when switching. */}
      <div className={`shrink-0 space-y-0.5 ${collapsed ? "border-t-1.5 border-line p-2.5" : "px-3.5 pb-5"}`}>
        {link(routes.hub, "Terug naar app", ArrowLeft, false)}
        {collapsed ? (
          <div className="flex flex-col items-center gap-1 pt-1">
            <UserAvatar name={me?.name ?? ""} className="h-7 w-7 text-[9px]" />
            <button type="button" title="Uitloggen" aria-label="Uitloggen" onClick={handleLogout} className="icon-btn hover:text-bad">
              <LogOut size={14} />
            </button>
          </div>
        ) : (
          <div className="border-t-1.5 border-line pt-3">
            <AccountMenu variant="row" />
          </div>
        )}
      </div>
    </div>
  );
}
