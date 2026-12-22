import { useState } from "react";
import { CheckCircle2, Clock, Circle, Pencil, Trash2, Check, ExternalLink } from "lucide-react";
import { TripSheet } from "../trip/TripSheet";
import { Button } from "../common/Button";
import { UserAvatar } from "../common/UserAvatar";
import { useClaimShare, useConfirmShare, useDeleteExpense } from "../../hooks/useExpenses";
import { CreateExpenseDrawer } from "./CreateExpenseDrawer";
import { OwnShareForm } from "./OwnShareForm";
import { ReceiptClaims } from "./ReceiptClaims";
import { useIsViewer } from "../../hooks/useIsViewer";
import { linkInfo } from "../../utils/paymentLink";
import { useCurrentUser } from "../../hooks/useUsers";
import { formatAmount, formatDate } from "../../utils/format";
import { toast } from "../../store/toast.store";
import { findUser, isOwnName } from "../../utils/people";
import type { Expense, ExpenseShare, User } from "../../types";

interface Props {
  expense: Expense | null;
  onClose: () => void;
  users: User[];
  /** Every name the signed-in member is stored under (`useMyNames`). */
  myNames: string[];
  /** The settle-up payments this member is part of; a share paid through one is confirmed there. */
  settlementIds: string[];
  onOpenSettlement: (settlementId: string) => void;
}

function resolveUser(name: string, users: User[]) {
  return users.find((u) => u.name === name || u.discord_username === name || u.aliases?.includes(name));
}

const STATUS_CONFIG = {
  pending:   { label: "Nog niet betaald",     pill: "pill-bad" },
  claimed:   { label: "Zegt betaald te hebben", pill: "pill-warn" },
  confirmed: { label: "Betaald",              pill: "pill-ok" },
} as const;

const OWN_PART_CONFIG = { label: "Eigen deel", pill: "pill-neutral" };
const IN_SETTLEMENT_CONFIG = { label: "In afrekening", pill: "bg-brand-soft text-brand-text" };

function StatusIcon({ status }: { status: ExpenseShare["status"] }) {
  if (status === "confirmed") return <CheckCircle2 size={12} />;
  if (status === "claimed")   return <Clock        size={12} />;
  return                             <Circle       size={12} />;
}

export function ExpenseDetailDrawer({ expense, onClose, users, myNames, settlementIds, onOpenSettlement }: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const { data: me } = useCurrentUser();
  const viewer = useIsViewer();

  const claimMutation   = useClaimShare();
  const confirmMutation = useConfirmShare();
  const deleteMutation  = useDeleteExpense();

  const isPayer = isOwnName(myNames, expense?.paid_by);
  const payer   = expense ? findUser(users, expense.paid_by) : undefined;
  // The payer, or an admin helping out.
  const canManage = isPayer || !!me?.is_admin;

  async function handleClaim(shareId: string) {
    try {
      await claimMutation.mutateAsync(shareId);
      toast("success", "Betaling gemarkeerd als verzonden.");
    } catch {
      toast("error", "Kon status niet bijwerken.");
    }
  }

  async function handleConfirm(shareId: string) {
    try {
      await confirmMutation.mutateAsync(shareId);
      toast("success", "Betaling bevestigd!");
    } catch {
      toast("error", "Kon status niet bijwerken.");
    }
  }

  async function handleDelete() {
    if (!expense || myNames.length === 0) return;
    try {
      await deleteMutation.mutateAsync(expense.id);
      toast("success", `"${expense.description}" verwijderd.`);
      setConfirmDelete(false);
      onClose();
    } catch {
      toast("error", "Kon de uitgave niet verwijderen.");
    }
  }

  if (!expense) return null;

  const confirmedCount = expense.shares.filter((s) => s.status === "confirmed").length;
  const totalShares    = expense.shares.length;
  const link           = expense.payment_url ? linkInfo(expense.payment_url) : null;

  return (
    <TripSheet
      open={!!expense}
      onClose={() => { onClose(); setConfirmDelete(false); }}
      title={expense.description}
      subtitle={`${formatDate(expense.date)} · betaald door ${expense.paid_by}`}
    >
      <div className="space-y-5">

        {/* ── Amount hero ─────────────────────────────────────── */}
        <div className="flex items-center justify-between card-surface gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <UserAvatar
              name={expense.paid_by}
              user={resolveUser(expense.paid_by, users)}
              className="h-10 w-10 shrink-0 text-sm"
            />
            <div className="min-w-0">
              <p className="section-label">Betaald door</p>
              <p className="truncate text-sm font-semibold text-ink">{expense.paid_by}</p>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-mono text-[26px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-ink">
              {formatAmount(expense.amount, expense.currency)}
            </p>
            {totalShares > 0 && (
              <p className="mt-1 font-mono text-[12px] tabular-nums text-ink-3">{confirmedCount} van {totalShares} betaald</p>
            )}
          </div>
        </div>

        {/* ── Open bill: fill in your own part ─────────────── */}
        {expense.open_split && (expense.receipt_items?.length
          ? <ReceiptClaims expense={expense} myNames={myNames} readOnly={viewer} />
          : <OwnShareForm key={expense.id} expense={expense} myNames={myNames} />)}

        {expense.receipt_url && (
          <a href={expense.receipt_url} target="_blank" rel="noopener noreferrer" className="btn-primary flex w-full items-center justify-center gap-2 px-4">
            <ExternalLink size={16} />
            Bekijk de bon
          </a>
        )}

        {link && (
          <a
            href={expense.payment_url!}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary flex w-full items-center justify-center gap-2 px-4"
          >
            <ExternalLink size={16} />
            Betalen via {link.provider ?? "betaallink"}
          </a>
        )}

        {/* ── Shares list ─────────────────────────────────────── */}
        {expense.shares.length > 0 && (
          <div>
            <p className="section-label mb-2">
              Verdeling
            </p>
            <div className="card-surface divide-y divide-line overflow-hidden">
              {expense.shares.map((share) => {
                // The payer's own part of the bill — settled from the start, nothing to pay or confirm.
                const isOwnPart = share.participant === expense.paid_by || (!!payer && findUser(users, share.participant) === payer);
                // Being paid as part of a settle-up payment (Afrekenen) — handled there.
                const inSettlement = !!share.settlement_id && share.status !== "confirmed";
                const cfg       = isOwnPart ? OWN_PART_CONFIG : inSettlement ? IN_SETTLEMENT_CONFIG : STATUS_CONFIG[share.status];
                const isMe      = isOwnName(myNames, share.participant);
                const canClaim  = isMe && !isOwnPart && !inSettlement && share.status === "pending";
                // Straight from pending too, for cash handed over in person.
                const canConfirm = isPayer && !isOwnPart && !inSettlement && share.status !== "confirmed";
                const isLoading = claimMutation.isPending || confirmMutation.isPending;

                return (
                  <div
                    key={share.id}
                    className="px-3 py-2.5"
                  >
                    {/* Row: avatar + name + amount + status */}
                    <div className="flex items-center gap-2.5">
                      <UserAvatar
                        name={share.participant}
                        user={resolveUser(share.participant, users)}
                        className="h-7 w-7 shrink-0 text-[12px]"
                      />
                      <span className="flex-1 truncate text-[13.5px] font-semibold text-ink">
                        {share.participant}
                        {isMe && <span className="ml-1.5 text-[12px] font-medium text-ink-3">(jij)</span>}
                      </span>
                      <span className="shrink-0 font-mono text-[14px] font-semibold tabular-nums text-ink">
                        {formatAmount(share.amount, expense.currency)}
                      </span>
                    </div>

                    {/* Status + action */}
                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                      <span className={`pill gap-1.5 ${cfg.pill}`}>
                        <StatusIcon status={share.status} />
                        {cfg.label}
                      </span>

                      {/* Action button */}
                      {canClaim && (
                        <button
                          type="button"
                          onClick={() => handleClaim(share.id)}
                          disabled={isLoading}
                          className={`${link ? "btn-soft" : "btn-primary"} btn-compact ml-auto px-3`}
                        >
                          Ik heb betaald
                        </button>
                      )}
                      {/* Somebody who says they paid is waiting on you: that is the main button. Marking an unpaid
                          share as received (cash handed over) is the exception, so it is the quiet one. */}
                      {canConfirm && (
                        <button
                          type="button"
                          onClick={() => handleConfirm(share.id)}
                          disabled={isLoading}
                          className={`${share.status === "claimed" ? "btn-primary" : "btn-soft"} btn-compact ml-auto px-3`}
                        >
                          <Check size={12} />
                          {share.status === "claimed" ? "Ontvangen" : "Toch ontvangen?"}
                        </button>
                      )}
                      {inSettlement && share.settlement_id && settlementIds.includes(share.settlement_id) && (
                        <button
                          type="button"
                          onClick={() => onOpenSettlement(share.settlement_id!)}
                          className="btn-primary btn-compact ml-auto px-3"
                        >
                          {isPayer && share.status === "claimed" ? "Bevestigen" : "Bekijk afrekening"}
                        </button>
                      )}
                      {share.status === "confirmed" && (
                        <CheckCircle2 size={14} className="ml-auto text-ok" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Edit and delete (payer or admin) ─────────────── */}
        {canManage && (
          <div className="border-t-1.5 border-line pt-3">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-3 transition-colors hover:text-ink"
            >
              <Pencil size={14} />
              Uitgave aanpassen
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-3 transition-colors hover:text-bad"
              >
                <Trash2 size={14} />
                Uitgave verwijderen
              </button>
            ) : (
              <div className="space-y-3 rounded-xl bg-bad-soft p-3">
                <p className="text-xs font-semibold text-bad">
                  Weet je zeker dat je "{expense.description}" wilt verwijderen? Dit kan niet ongedaan worden gemaakt.
                  {(() => {
                    const paid = expense.shares.filter((s) => s.status === "claimed" || s.status === "confirmed").length;
                    return paid > 0 ? ` Er is al betaald door ${paid} ${paid === 1 ? "persoon" : "personen"}; ${paid === 1 ? "die betaling verdwijnt" : "die betalingen verdwijnen"} mee.` : "";
                  })()}
                </p>
                <div className="flex gap-2">
                  <Button variant="secondary" className="flex-1" onClick={() => setConfirmDelete(false)}>
                    Annuleren
                  </Button>
                  <Button
                    variant="danger"
                    className="flex-1"
                    loading={deleteMutation.isPending}
                    onClick={handleDelete}
                  >
                    <Trash2 size={12} />
                    Verwijderen
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <CreateExpenseDrawer open={editing} onClose={() => setEditing(false)} me={me?.name} expense={expense} />
    </TripSheet>
  );
}
