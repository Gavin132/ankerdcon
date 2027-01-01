import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/** One line of a day: the time (or an icon) in front, what it is, and where. Shared by "Vandaag" and "Programma". */
export const PLAN_ROW = "flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-sunken";

/** "07:15" of "2027-01-02 07:15:00"; empty when the stored value has no time. */
export const clock = (value: string) => value.slice(11, 16);

export function PlanRowBody({ lead, title, sub }: { lead: ReactNode; title: string; sub?: string }) {
  return (
    <>
      <span className="flex w-14 shrink-0 justify-center font-display text-[20px] font-extrabold leading-none tabular-nums text-ink">{lead}</span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-[14px] leading-snug font-semibold text-ink">{title}</span>
        {sub && <span className="block truncate text-[12.5px] text-ink-3">{sub}</span>}
      </span>
      <ChevronRight size={16} className="shrink-0 text-ink-3" />
    </>
  );
}
