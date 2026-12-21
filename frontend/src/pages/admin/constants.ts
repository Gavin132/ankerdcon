import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Users,
  Car,
  UtensilsCrossed,
  CalendarDays,
  ShieldCheck,
  Layers,
  Euro,
  Ticket,
  FlaskConical,
  Megaphone,
  UserCog,
  Sparkles,
  Clock,
  ListChecks,
  AlertTriangle,
  HardDrive,
  Route,
  ParkingCircle,
  MessageSquareText,
} from "lucide-react";
import { routes } from "../../config/routes";

export interface SubNavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  end?: boolean;
}

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  end?: boolean;
  children?: SubNavItem[];
}

export interface NavGroup {
  key: string;
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    key: "beheer",
    label: "Beheer",
    items: [
      {
        label: "Dashboard",
        path: routes.admin.base,
        icon: LayoutDashboard,
        end: true,
      },
      { label: "Opslag", path: routes.admin.cdn, icon: HardDrive },
    ],
  },
  {
    key: "planning",
    label: "Planning",
    items: [
      { label: "Autoplanning", path: routes.admin.planning, icon: Route },
      { label: "Parkeerplekken", path: routes.admin.parking, icon: ParkingCircle },
    ],
  },
  {
    key: "entiteiten",
    label: "Inhoud",
    items: [
      { label: "Gebruikers",  path: routes.admin.users,  icon: Users },
      { label: "Toegangslijst", path: routes.admin.whitelist, icon: ListChecks },
      { label: "Ritten",      path: routes.admin.rides,  icon: Car },
      {
        label: "Activiteiten",
        path: routes.admin.meals,
        icon: UtensilsCrossed,
        children: [
          { label: "Overzicht",   path: routes.admin.meals,          icon: UtensilsCrossed, end: true },
          { label: "Categorieën", path: routes.admin.mealCategories, icon: Layers },
        ],
      },
      {
        label: "Evenementen",
        path: routes.admin.events,
        icon: CalendarDays,
        children: [
          { label: "Overzicht", path: routes.admin.events,      icon: CalendarDays, end: true },
          { label: "Groepen",   path: routes.admin.eventGroups, icon: Layers },
        ],
      },
      { label: "Badges",      path: routes.admin.badges,     icon: ShieldCheck },
      { label: "Betalingen",  path: routes.admin.betalingen, icon: Euro },
      { label: "Tickets",     path: routes.admin.tickets,    icon: Ticket },
      { label: "Aankondigingen", path: routes.admin.announcements, icon: Megaphone },
      { label: "Feedback", path: routes.admin.feedback, icon: MessageSquareText },
      { label: "Wat is nieuw", path: routes.admin.changelog, icon: Sparkles },
    ],
  },
  {
    key: "testen",
    label: "Testen",
    items: [
      { label: "Voorbeeld: Onboarding", path: routes.admin.previewOnboarding, icon: FlaskConical },
      { label: "Inloggen als gebruiker", path: routes.admin.impersonate, icon: UserCog },
      { label: "Tijdreis", path: routes.admin.timeTravel, icon: Clock },
      { label: "Schermen testen", path: routes.admin.screens, icon: AlertTriangle },
    ],
  },
];

/** The API stores the English values; admins read these. */
export const EVENT_TYPE_LABEL: Record<string, string> = {
  con: "Con",
  gathering: "Feestje",
  concert: "Concert",
};
export const DIRECTION_LABEL: Record<string, string> = {
  Inbound: "Heen",
  Outbound: "Terug",
  Restaurant: "Restaurant",
};
export const VEHICLE_LABEL: Record<string, string> = {
  Car: "Auto",
  "Public Transport": "Openbaar vervoer",
};
