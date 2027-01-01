import { errorText } from "../../utils/errorText";
import { useEffect, useState } from "react";
import { TripSheet } from "../trip/TripSheet";
import { SheetSection } from "../trip/SheetSection";
import { Button } from "../common/Button";
import { useSubmitFeedback } from "../../hooks/useFeedback";
import { toast } from "../../store/toast.store";
import type { FeedbackKind } from "../../types";

export const FEEDBACK_KINDS: { id: FeedbackKind; label: string; hint: string }[] = [
  { id: "bug", label: "Bug", hint: "Er werkt iets niet zoals het hoort. Wat deed je, en wat gebeurde er?" },
  { id: "idea", label: "Idee", hint: "Iets wat de app beter of leuker zou maken." },
  { id: "other", label: "Anders", hint: "Een vraag, compliment of iets anders." },
];

const MIN = 5;
const MAX = 2000;

/** Settings › Feedback geven: a bug, idea or remark for the admins, optionally without your name. */
export function FeedbackSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [message, setMessage] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [tried, setTried] = useState(false);
  const submit = useSubmitFeedback();

  // A draft survives a failed send and a closed sheet; only a sent message clears it.
  useEffect(() => {
    if (!open) return;
    submit.reset();
    setTried(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const trimmed = message.trim();
  const canSend = trimmed.length >= MIN && trimmed.length <= MAX;
  const hint = FEEDBACK_KINDS.find((k) => k.id === kind)?.hint;

  async function send() {
    if (!canSend) {
      setTried(true);
      document.getElementById("feedback-message")?.focus();
      return;
    }
    try {
      await submit.mutateAsync({ kind, message: trimmed, anonymous });
      toast("success", "Bedankt voor je feedback!");
      setMessage("");
      setKind("bug");
      setAnonymous(false);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Versturen is niet gelukt. Probeer het opnieuw."));
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      guard
      title="Feedback geven"
      footer={
        <Button onClick={send} loading={submit.isPending} className="w-full">
          Versturen
        </Button>
      }
    >
      <>
        <SheetSection className="space-y-4">
        <div>
          <p className="field-label">Waar gaat het over?</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Soort feedback">
            {FEEDBACK_KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setKind(k.id)}
                aria-pressed={kind === k.id}
                className={`chip ${kind === k.id ? "chip-on" : "chip-off"}`}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="feedback-message" className="field-label">Je bericht</label>
          <textarea
            id="feedback-message"
            className={`input-field resize-none ${tried && !canSend ? "input-invalid" : ""}`}
            rows={6}
            maxLength={MAX}
            placeholder={hint}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          {tried && !canSend && <p className="field-error" role="alert">Schrijf iets meer: minstens {MIN} tekens.</p>}
          {/* The counter only matters near the end. */}
          {trimmed.length > MAX * 0.8 && <p className="mt-1 text-right text-[13px] tabular-nums text-ink-2">{trimmed.length} / {MAX}</p>}
        </div>
        </SheetSection>

        <SheetSection>
        <label htmlFor="feedback-anonymous" className="flex cursor-pointer items-start gap-2.5 text-[15px] text-ink-2">
          <input
            id="feedback-anonymous"
            type="checkbox"
            className="cb mt-0.5"
            checked={anonymous}
            onChange={(e) => setAnonymous(e.target.checked)}
          />
          <span>
            <span className="font-semibold text-ink">Anoniem versturen</span>
            <span className="block text-[13px] text-ink-2">
              Zonder je naam. We kunnen dan niet reageren.
            </span>
          </span>
        </label>
        </SheetSection>
      </>
    </TripSheet>
  );
}
