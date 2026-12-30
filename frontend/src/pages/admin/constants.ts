import type { LucideIcon } from "lucide-react";
import { Euro, FlaskConical, HardDrive, Layers, Megaphone, MessageSquareText, Rows3, Sparkles, Users } from "lucide-react";
import { routes } from "../../config/routes";

export interface AdminSectionDef {
  label: string;
  /** What is inside, on the start page of Beheer. */
  hint: string;
  icon: LucideIcon;
  /** The pages of the section, the first one is where it opens. The title of a page switches between them. */
  pages: { label: string; path: string }[];
}

/** What is not about one event. Everything that is, hangs under the event (`AdminTripPage`). */
export const ADMIN_SECTIONS: AdminSectionDef[] = [
  {
    label: "Leden",
    hint: "Toegang en badges",
    icon: Users,
    pages: [
      { label: "Leden", path: routes.admin.users },
      { label: "Toegang", path: routes.admin.whitelist },
      { label: "Badges", path: routes.admin.badges },
    ],
  },
  { label: "Aankondigingen", hint: "Een bericht bovenaan de app", icon: Megaphone, pages: [{ label: "Aankondigingen", path: routes.admin.announcements }] },
  { label: "Feedback", hint: "Wat leden insturen", icon: MessageSquareText, pages: [{ label: "Feedback", path: routes.admin.feedback }] },
  { label: "Betalingen", hint: "Van alle evenementen, en zonder evenement", icon: Euro, pages: [{ label: "Betalingen", path: routes.admin.betalingen }] },
  {
    label: "Alle lijsten",
    hint: "Evenementen (ook geweest), ritten, activiteiten, parkeren",
    icon: Rows3,
    pages: [
      { label: "Evenementen", path: routes.admin.events },
      { label: "Ritten", path: routes.admin.rides },
      { label: "Activiteiten", path: routes.admin.meals },
      { label: "Parkeren", path: routes.admin.parking },
    ],
  },
  {
    label: "Groepen en categorieën",
    hint: "Van evenementen en activiteiten",
    icon: Layers,
    pages: [
      { label: "Groepen", path: routes.admin.eventGroups },
      { label: "Categorieën", path: routes.admin.mealCategories },
    ],
  },
  { label: "Opslag", hint: "Alle foto's en bestanden", icon: HardDrive, pages: [{ label: "Opslag", path: routes.admin.cdn }] },
  { label: "Wat is nieuw", hint: "Wat leden lezen na een update", icon: Sparkles, pages: [{ label: "Wat is nieuw", path: routes.admin.changelog }] },
  {
    label: "Testen",
    hint: "Tijdreis, onboarding, foutschermen",
    icon: FlaskConical,
    pages: [
      { label: "Tijdreis", path: routes.admin.timeTravel },
      { label: "Schermen", path: routes.admin.screens },
      { label: "Onboarding", path: routes.admin.previewOnboarding },
    ],
  },
];

/** The section a page of Beheer is in, if any. */
export const sectionOf = (pathname: string): AdminSectionDef | undefined =>
  ADMIN_SECTIONS.find((s) => s.pages.some((p) => p.path === pathname));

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
