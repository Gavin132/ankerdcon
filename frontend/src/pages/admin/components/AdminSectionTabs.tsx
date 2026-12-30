import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { sectionOf } from "../constants";

/** The other pages of the section you are in. Switching replaces the address, so "back" leaves the section. */
export function AdminSectionTabs() {
  const { pathname } = useLocation();
  const section = sectionOf(pathname);
  const row = useRef<HTMLElement>(null);
  // On a narrow phone the row scrolls sideways: keep the page you are on in sight.
  useEffect(() => {
    row.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);
  if (!section || section.pages.length < 2) return null;

  return (
    <nav
      ref={row}
      aria-label={section.label}
      className="mx-auto flex max-w-6xl gap-1.5 overflow-x-auto px-4 pt-4 [scrollbar-width:none] sm:px-6 lg:px-10 [&::-webkit-scrollbar]:hidden"
    >
      {section.pages.map((p) => (
        <NavLink key={p.path} to={p.path} end replace className={({ isActive }) => `chip ${isActive ? "chip-on" : "chip-off"}`}>
          {p.label}
        </NavLink>
      ))}
    </nav>
  );
}
