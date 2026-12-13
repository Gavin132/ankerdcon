import { X } from "lucide-react";
import { NamePicker } from "../../../components/common/NamePicker";
import { useAdminAssignReceiptItem } from "../../../hooks/useAdmin";
import { useUsers } from "../../../hooks/useUsers";
import { toast } from "../../../store/toast.store";
import { formatAmount } from "../../../utils/format";
import type { Expense } from "../../../types";

/** A scanned receipt in the admin panel: say for every line who it was for. */
export function ReceiptLines({ expense }: { expense: Expense }) {
  const { data: users = [] } = useUsers();
  const assign = useAdminAssignReceiptItem();
  const names = users.map((u) => u.name).sort((a, b) => a.localeCompare(b, "nl"));

  async function choose(itemId: string, participant: string | null) {
    try {
      await assign.mutateAsync({ id: expense.id, itemId, participant });
    } catch (e) {
      toast("error", e instanceof Error && e.message ? e.message : "Toewijzen is niet gelukt. Probeer opnieuw.");
    }
  }

  return (
    <div className="border-b border-line px-4 py-3">
      <p className="label-quiet mb-1">Bon</p>
      <div className="divide-y divide-line">
        {(expense.receipt_items ?? []).map((item) => (
          <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2 sm:flex">
            <span className="min-w-0 truncate text-sm text-ink-2 sm:flex-1">{item.label}</span>
            <span className="text-right font-mono text-sm font-medium tabular-nums text-ink sm:w-24">{formatAmount(item.amount, expense.currency)}</span>
            {/* A search, not a dropdown: with every member in it that is a list as long as the group. */}
            <div className="col-span-2 flex min-w-0 items-center gap-1 sm:w-60">
              <div className="min-w-0 flex-1">
                <NamePicker
                  options={names}
                  value={item.claimed_by ?? ""}
                  onChange={(name) => choose(item.id, name)}
                  placeholder={item.claimed_by ?? "Niet gekozen"}
                  ariaLabel={`Van wie is ${item.label}`}
                />
              </div>
              {item.claimed_by ? (
                <button type="button" onClick={() => choose(item.id, null)} disabled={assign.isPending} aria-label={`Keuze bij ${item.label} wissen`} className="btn-ghost w-11 shrink-0 px-0 lg:w-9">
                  <X size={16} />
                </button>
              ) : (
                <span className="w-11 shrink-0 lg:w-9" aria-hidden="true" />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
