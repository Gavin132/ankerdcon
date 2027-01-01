import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { Button } from "../common/Button";
import { useSetOwnShare } from "../../hooks/useExpenses";
import { formatAmount } from "../../utils/format";
import { BAD_PRICE, parsePrice, priceText } from "../../utils/price";
import { isOwnName } from "../../utils/people";
import { toast } from "../../store/toast.store";
import type { Expense } from "../../types";

/** On an open bill: what of the total is yours, and how much nobody has claimed yet. */
export function OwnShareForm({ expense, myNames }: { expense: Expense; myNames: string[] }) {
  const mine = expense.shares.find((s) => isOwnName(myNames, s.participant));
  const [value, setValue] = useState(mine ? priceText(mine.amount) : "");
  const save = useSetOwnShare();

  const claimed = expense.shares.reduce((sum, s) => sum + Math.round(s.amount * 100), 0);
  const left = (Math.round(expense.amount * 100) - claimed) / 100;
  // Paid, or part of a settle-up payment: the amount stands. The payer's own part is only a record.
  const fixed = !!mine && !isOwnName(myNames, expense.paid_by) && (mine.status !== "pending" || !!mine.settlement_id);
  const amount = parsePrice(value);
  const changed = value.trim() !== "" && amount !== null && amount !== (mine?.amount ?? 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (amount === null) return;
    try {
      await save.mutateAsync({ id: expense.id, amount });
      toast("success", amount === 0 ? "Je staat niet meer op deze uitgave." : "Je bedrag is opgeslagen.");
    } catch (err) {
      toast("error", errorText(err, "Opslaan is niet gelukt. Probeer opnieuw."));
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <p className="text-[13px] text-ink-2">
        {left > 0 ? `Nog niet ingevuld: ${formatAmount(left, expense.currency)}` : "Het hele bedrag is ingevuld."}
      </p>
      {!fixed && (
        <>
          <label className="field-label" htmlFor="own-share">Jouw deel ({expense.currency})</label>
          <div className="flex gap-2">
            <input
              id="own-share"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              className="input-field min-w-0 flex-1"
              placeholder="0,00"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <Button type="submit" disabled={!changed} loading={save.isPending}>
              Opslaan
            </Button>
          </div>
          {amount === null && <p role="alert" className="field-error">{BAD_PRICE}</p>}
          {mine && <p className="text-[13px] text-ink-2">Vul 0 in om je van de uitgave te halen.</p>}
        </>
      )}
    </form>
  );
}
