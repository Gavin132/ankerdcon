import { BedDouble } from "lucide-react";

/** Marks a travel day (no con, only getting there or back) on a day box. A word, not stripes: stripes read as "closed". */
export function TravelDayTag() {
  return (
    <span className="mx-auto mt-1 flex w-fit max-w-full items-center gap-0.5 rounded-full bg-sunken px-1.5 py-px text-[12px] font-semibold leading-tight text-ink-2">
      <BedDouble size={10} className="shrink-0" aria-hidden />
      <span className="truncate">reisdag</span>
    </span>
  );
}
