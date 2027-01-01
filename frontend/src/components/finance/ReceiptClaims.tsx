import { errorText } from "../../utils/errorText";
import { SheetRows } from "../trip/SheetRow";
import { Check } from "lucide-react";
import { useClaimReceiptItem } from "../../hooks/useExpenses";
import { useMyNames } from "../../hooks/useUsers";
import { formatAmount } from "../../utils/format";
import { isOwnName } from "../../utils/people";
import { toast } from "../../store/toast.store";
import type { Expense } from "../../types";

/** The lines of a receipt: tap yours. What nobody takes stays with the payer, and is shown as open. */
export function ReceiptClaims({ expense, myNames, readOnly }: { expense: Expense; myNames: string[]; readOnly: boolean }) {
  const claim = useClaimReceiptItem(expense.id);
  const { me } = useMyNames();
  const items = expense.receipt_items ?? [];
  const mine = expense.shares.find((s) => isOwnName(myNames, s.participant));
  // Paid, or part of a settle-up payment: your lines stand.
  const fixed = !!mine && !isOwnName(myNames, expense.paid_by) && (mine.status !== "pending" || !!mine.settlement_id);
  const claimed = items.reduce((sum, i) => sum + (i.claimed_by ? Math.round(i.amount * 100) : 0), 0);
  const open = (Math.round(expense.amount * 100) - claimed) / 100;

  async function toggle(itemId: string, take: boolean) {
    try {
      await claim.mutateAsync({ itemId, claim: take, me: me?.name ?? myNames[0] ?? "" });
    } catch (e) {
      toast("error", errorText(e, "Opslaan is niet gelukt. Probeer opnieuw."));
    }
  }

  return (
    <div className="space-y-2">
      <p className="section-label">Wat was van jou?</p>
      <SheetRows label="De bon">
        {items.map((item) => {
          const own = isOwnName(myNames, item.claimed_by ?? undefined);
          const taken = !!item.claimed_by && !own;
          return (
            <li key={item.id}>
            <button
              type="button"
              aria-pressed={own}
              disabled={readOnly || fixed || taken}
              onClick={() => toggle(item.id, !own)}
              className={`flex min-h-[52px] w-full items-center gap-3 px-5 py-2.5 text-left ${own ? "bg-brand-soft" : ""}`}
            >
              <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-lg border-1.5 ${own ? "border-outline bg-brand text-brand-on" : "border-line"}`}>
                {own && <Check size={12} strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-ink">{item.label}</span>
                {taken && <span className="block truncate text-[13px] text-ink-2">{item.claimed_by}</span>}
              </span>
              <span className="shrink-0 font-mono text-[13px] font-semibold tabular-nums text-ink">{formatAmount(item.amount, expense.currency)}</span>
            </button>
            </li>
          );
        })}
      </SheetRows>
      <p className={`text-[13px] ${open > 0 ? "font-semibold text-warn" : "text-ink-2"}`}>
        {open > 0 ? `Nog niet gekozen: ${formatAmount(open, expense.currency)}` : "Alles is gekozen."}
      </p>
    </div>
  );
}
