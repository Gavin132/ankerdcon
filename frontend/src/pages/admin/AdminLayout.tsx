import { Suspense, useState, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { AdminSidebar } from "./components/AdminSidebar";
import { AdminTopbar } from "./components/AdminTopbar";
import { AdminPage } from "./components/AdminPage";
import { AdminSlide } from "./components/AdminSlide";
import { useHasAdminSidebar } from "../../hooks/useIsWideScreen";

// Keeps the sidebar/topbar mounted while an admin page's chunk loads,
// instead of the navigation bubbling to the app's top-level Suspense and
// tearing down this whole layout — same fix as AppShell for the main tabs.
// It draws the shape of a page (a title and three rows), not a spinner.
function AdminTabFallback() {
  return (
    <AdminPage>
      <div className="space-y-2" aria-busy="true" aria-label="Laden…">
        <div className="h-3 w-20 animate-pulse rounded-md bg-sunken" />
        <div className="h-10 w-56 animate-pulse rounded-xl bg-sunken" />
      </div>
      <div className="card-surface space-y-3 p-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-xl bg-sunken" />
        ))}
      </div>
    </AdminPage>
  );
}

const loading = (page: ReactNode) => <Suspense fallback={<AdminTabFallback />}>{page}</Suspense>;

/** On a phone the start page is the menu and the others slide over it (AdminSlide); from lg the same list is a sidebar. */
export function AdminLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const { pathname } = useLocation();
  const sidebar = useHasAdminSidebar();

  return (
    <div className="flex h-dvh overflow-hidden bg-paper text-ink">
      <aside
        className={`hidden shrink-0 flex-col border-r-1.5 border-line bg-surface transition-[width] duration-300 ease-in-out lg:flex ${
          collapsed ? "w-[76px]" : "w-60"
        }`}
      >
        <AdminSidebar collapsed={collapsed} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <AdminTopbar onToggleDesktop={() => setCollapsed((v) => !v)} />
        {sidebar ? (
          // A page of its own starts at its top, not where the last one was scrolled to.
          <main key={pathname} className="flex-1 overflow-y-auto">{loading(<Outlet />)}</main>
        ) : <AdminSlide wrap={loading} />}
      </div>
    </div>
  );
}
