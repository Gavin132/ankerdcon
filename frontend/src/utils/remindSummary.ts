import type { RemindResult } from "../services/admin.service";

/** What became of a reminder, and why somebody did not get it. */
export function remindSummary({ sent, unreachable, refused, problem }: RemindResult): string {
  if (problem) return sent > 0 ? `${sent} verstuurd. ${problem}` : problem;
  return [
    sent > 0 ? `${sent} ${sent === 1 ? "persoon heeft" : "mensen hebben"} een bericht op Discord.` : "Niemand heeft een bericht gekregen.",
    unreachable.length > 0 && `Geen Discord bekend, of berichten uit: ${unreachable.join(", ")}.`,
    refused.length > 0 && `Discord liet het niet door: ${refused.join(", ")}. Zij staan geen berichten van de bot toe.`,
  ].filter(Boolean).join(" ");
}
