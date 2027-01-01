import type { RouteAction } from "../hooks/useRouteAction";
import { matchesText, normalizeText, searchWords } from "./textMatch";

/**
 * The "Acties" cards in the global search: things a member can *do*, found by
 * what they'd call it ("ping", "lift", "diner") rather than by where it lives.
 * The matching is here, plain and testable; GlobalSearch decides where each one goes.
 */
export type SearchActionId = "ping" | "parking" | "ride" | "meal" | "cosplay" | "photos" | "finance" | "settings" | "notifications";

export interface SearchActionDef {
  id: SearchActionId;
  label: string;
  /** What it does, shown under the label. */
  hint: string;
  /** Other words people look for it with (Dutch and English, no need to repeat the label). */
  aliases: string[];
  /** Belongs to a trip, so it is done on the current one and hidden when there isn't one. */
  needsTrip: boolean;
  /** Only worth offering while the trip can still be changed. */
  needsOpenTrip?: boolean;
  /** What to ask the page to open on arrival, if anything. */
  route?: RouteAction;
}

export const SEARCH_ACTIONS: readonly SearchActionDef[] = [
  {
    id: "ping",
    label: "Locatie delen",
    hint: "Laat de groep zien waar je bent",
    aliases: ["ping", "pingen", "locatie pingen", "waar ben ik", "waar zijn jullie", "positie", "location", "gps", "live locatie"],
    needsTrip: false,
    route: "ping",
  },
  {
    id: "parking",
    label: "Parkeerplek opslaan",
    hint: "Bewaar waar de auto staat",
    aliases: ["parkeren", "parkeerplaats", "geparkeerd", "auto neergezet", "waar staat de auto", "parking", "garage"],
    needsTrip: false,
    route: "parking",
  },
  {
    id: "ride",
    label: "Rit aanbieden",
    hint: "Neem mensen mee in je auto",
    aliases: ["rit aanmaken", "rit toevoegen", "ik rij", "rijden", "meerijden", "lift", "vervoer", "carpool", "auto", "ride", "plek in de auto"],
    needsTrip: true,
    needsOpenTrip: true,
  },
  {
    id: "meal",
    label: "Activiteit toevoegen",
    hint: "Een etentje, bowlen, groepsfoto of iets anders",
    aliases: ["activiteiten", "etentje plannen", "etentje aanmaken", "eten", "maaltijd", "diner", "lunch", "ontbijt", "restaurant", "bowlen", "spel", "groepsfoto", "concert", "plannen", "meal", "uit eten", "food"],
    needsTrip: true,
    needsOpenTrip: true,
    route: "addMeal",
  },
  {
    id: "cosplay",
    label: "Cosplay toevoegen",
    hint: "Meld wat je draagt",
    aliases: ["cosplays", "kostuum", "outfit", "character", "personage", "verkleden"],
    needsTrip: true,
  },
  {
    id: "photos",
    label: "Foto's van het evenement",
    hint: "Bekijk of voeg foto's toe",
    aliases: ["foto", "fotos", "story", "stories", "uploaden", "camera", "plaatjes", "photos"],
    needsTrip: true,
  },
  {
    id: "finance",
    label: "Kosten en afrekenen",
    hint: "Uitgaven toevoegen of verrekenen",
    aliases: ["geld", "betalen", "uitgave", "uitgaven", "afrekenen", "tikkie", "verrekenen", "bonnetje", "expense", "settle up", "schuld"],
    needsTrip: false,
  },
  {
    id: "settings",
    label: "Instellingen",
    hint: "Weergave, account en app",
    aliases: ["donker", "donkere modus", "licht", "thema", "dark mode", "kleur", "databesparing", "uitloggen", "account", "wachtwoord", "settings"],
    needsTrip: false,
  },
  {
    id: "notifications",
    label: "Meldingen",
    hint: "Kies waarvoor je bericht krijgt",
    aliases: ["notificaties", "herinneringen", "push", "berichten", "discord", "notifications"],
    needsTrip: false,
  },
];

export interface ActionContext {
  hasTrip: boolean;
  /** The current trip is over, so adding rides or meals to it makes no sense. */
  tripOver: boolean;
  hasCon: boolean;
}

/** Every word typed must start a word of the label or an alias, so "loc pi" finds "Locatie delen" by its alias "locatie pingen". */
function matchesAction(action: SearchActionDef, query: string, loose: boolean): boolean {
  return matchesText(searchWords(query), [action.label, ...action.aliases], { loose, prefix: true });
}

/** The actions that fit what was typed and can be done right now, label matches first. */
export function matchSearchActions(query: string, ctx: ActionContext, loose = false): SearchActionDef[] {
  const q = normalizeText(query);
  if (!q) return [];
  return SEARCH_ACTIONS.filter((a) => {
    if (a.needsTrip && !ctx.hasTrip) return false;
    if (a.needsOpenTrip && ctx.tripOver) return false;
    if (a.id === "cosplay" && !ctx.hasCon) return false;
    return matchesAction(a, q, loose);
  })
    .map((a) => ({ a, exact: normalizeText(a.label).startsWith(q) }))
    .sort((x, y) => Number(y.exact) - Number(x.exact))
    .map((x) => x.a);
}
