import { Car, Footprints, Hand } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { TransportAnswer } from "../../types";

type Answer = TransportAnswer["answer"];

/**
 * "Hoe kom je er?": shown on Heen or Terug while you are in no car that way. Offering a car opens the form; the other
 * two are remembered, so others see who needs a lift and who to leave alone. Tapping your answer again takes it back.
 */
export function MyWay({ direction, answer, everyDay, onDrive, onAnswer }: {
  direction: "Inbound" | "Outbound";
  answer: Answer | null;
  /** The answer counts for every day of the trip (no hotel, several days). */
  everyDay: boolean;
  /** Absent when you cannot offer a car that way. */
  onDrive?: () => void;
  onAnswer: (answer: Answer | null) => void;
}) {
  const question = direction === "Inbound" ? "Hoe kom je er?" : "Hoe ga je naar huis?";
  const choice = (icon: LucideIcon, label: string, on: boolean, onClick: () => void, pressed?: boolean) => {
    const Icon = icon;
    return (
      <button
        type="button"
        aria-pressed={pressed}
        onClick={onClick}
        className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-[12px] font-semibold leading-tight transition-colors ${
          on ? "chip-on" : "border-line bg-surface text-ink hover:border-ink-3"
        }`}
      >
        <Icon size={16} aria-hidden />
        {label}
      </button>
    );
  };
  return (
    <div role="group" aria-label={question} className="space-y-2">
      <p className="text-[13.5px] font-semibold text-ink">{question}</p>
      <div className={`grid gap-2 ${onDrive ? "grid-cols-3" : "grid-cols-2"}`}>
        {onDrive && choice(Car, "Ik rijd", false, onDrive)}
        {choice(Hand, "Ik zoek een lift", answer === "lift", () => onAnswer(answer === "lift" ? null : "lift"), answer === "lift")}
        {choice(Footprints, "Ik regel het zelf", answer === "self", () => onAnswer(answer === "self" ? null : "self"), answer === "self")}
      </div>
      {answer && (
        <p className="text-[12px] text-ink-3">
          {answer === "lift"
            ? "Iedereen ziet dat je een lift zoekt. Stap hieronder in als er plek is."
            : "Je telt niet mee bij wie nog een rit zoekt."}
          {everyDay && " Geldt voor alle dagen."}
        </p>
      )}
    </div>
  );
}
