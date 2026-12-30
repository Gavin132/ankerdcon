import { dayShort, monthShort } from "../../utils/multiDay";
import type { TripDay, TripOutlier } from "../../utils/trips";

const dayLabel = (d: TripDay) => `${dayShort(d.date)} ${d.date.getDate()} ${monthShort(d.date)}`;

/** When someone is on a trip but not on all of its days: "vertrekt wo 18 nov", "komt do 19 nov", "alleen di, do". */
export function outlierText(o: TripOutlier): string {
  if (o.kind === "leaves-early") return `vertrekt ${dayLabel(o.days[o.days.length - 1])}`;
  if (o.kind === "arrives-late") return `komt ${dayLabel(o.days[0])}`;
  return `alleen ${o.days.map((d) => dayShort(d.date)).join(", ")}`;
}

/** Who is not there all days, one line per day they come or go: "Vertrekt wo 20 jan: Lotte, Bram". */
export function OutlierList({ outliers }: { outliers: TripOutlier[] }) {
  const byText = new Map<string, string[]>();
  for (const o of outliers) {
    const text = outlierText(o);
    byText.set(text, [...(byText.get(text) ?? []), o.name]);
  }
  return (
    <ul className="mt-1 space-y-3">
      {[...byText].map(([text, names]) => (
        <li key={text} className="text-[15px] leading-snug">
          <span className="block font-semibold text-ink first-letter:uppercase">{text}</span>
          <span className="block break-words text-[13px] text-ink-2">{names.join(", ")}</span>
        </li>
      ))}
    </ul>
  );
}
