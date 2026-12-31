import { useSecondTick } from "../../hooks/useClockTick";
import { getNow } from "../../store/time.store";
import { timeLeft } from "../../utils/countdown";

/** Where the stub stands beside the ticket instead of below it: from there the days are big, with the rest under them. */
const LAYOUT = {
  sm: { row: "sm:grid-cols-3 sm:gap-x-1 sm:gap-y-3", days: "sm:col-span-3", big: "sm:text-[64px]", small: "sm:text-[26px]" },
  md: { row: "md:grid-cols-3 md:gap-x-1 md:gap-y-3", days: "md:col-span-3", big: "md:text-[72px]", small: "md:text-[28px]" },
};

/** Days, hours, minutes and seconds until an event starts (`useCountdownStore`), in the stub of its ticket. */
export function Countdown({ to, besideFrom }: { to: Date; besideFrom: keyof typeof LAYOUT }) {
  useSecondTick();
  const left = timeLeft(to, getNow());
  const l = LAYOUT[besideFrom];
  const two = (n: number) => String(n).padStart(2, "0");
  const parts = [
    { value: String(left.days), unit: left.days === 1 ? "dag" : "dagen" },
    { value: two(left.hours), unit: "uur" },
    { value: two(left.minutes), unit: "min" },
    { value: two(left.seconds), unit: "sec" },
  ];
  return (
    // A screen reader gets the days: a number that changes every second is not to be read out.
    <div role="timer" aria-label={`Nog ${left.days} ${parts[0].unit} en ${left.hours} uur`} className={`grid grid-cols-[repeat(4,auto)] gap-x-4 text-center ${l.row}`}>
      {parts.map((p, i) => (
        <span key={i} aria-hidden className={i === 0 ? l.days : "min-w-[1.9rem]"}>
          <span className={`block font-display text-[32px] font-black leading-[0.85] tabular-nums ${i === 0 ? l.big : l.small}`}>{p.value}</span>
          <span className="mt-1 block text-[12px] leading-none">{p.unit}</span>
        </span>
      ))}
    </div>
  );
}
