import { parseEventDate } from "./date";
import type { Trip } from "./trips";
import type { StoryDaySummary } from "../types";

export interface PhotoDay {
  key: string;
  dayId: string;
  /** Set for a day just before or after the event: it is no event day, so its photos hang on the nearest one. */
  takenOn: string | null;
  date: Date;
  count: number;
  preview: string;
}

/** The days a trip has photos of, in the order of the calendar, the days just around it included. */
export function photoDays(trip: Trip, summary: Record<string, StoryDaySummary> | undefined): PhotoDay[] {
  return trip.days
    .flatMap((day) => {
      const s = summary?.[day.ev.id];
      const own: PhotoDay[] = s && s.photo_count > 0 ? [{ key: day.ev.id, dayId: day.ev.id, takenOn: null, date: day.date, count: s.photo_count, preview: s.preview_url }] : [];
      const around = (s?.extra_days ?? []).flatMap((x): PhotoDay[] => {
        const date = parseEventDate(x.date);
        return date ? [{ key: `${day.ev.id}@${x.date}`, dayId: day.ev.id, takenOn: x.date, date, count: x.photo_count, preview: x.preview_url }] : [];
      });
      return [...own, ...around];
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}
