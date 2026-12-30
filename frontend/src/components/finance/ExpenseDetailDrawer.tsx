import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { TripSheet } from "../trip/TripSheet";
import { SheetDanger } from "../trip/SheetDanger";
import { SheetRow, SheetRows } from "../trip/SheetRow";
import { Button } from "../common/Button";
import { UserAvatar } from "../common/UserAvatar";
import { useSettleUp } from "../../hooks/useSettlements";
import { useClaimShare, useConfirmShare, useDeleteExpense, useReopenShare } from "../../hooks/useExpenses";
import { CreateExpenseDrawer } from "./CreateExpenseDrawer";
import { OwnShareForm } from "./OwnShareForm";
import { ReceiptClaims } from "./ReceiptClaims";
import { useIsViewer } from "../../hooks/useIsViewer";
import { linkInfo } from "../../utils/paymentLink";
import { useCurrentUser } from "../../hooks/useUsers";
import { formatAmount, formatDate } from "../../utils/format";
import { toast, toastUndo } from "../../store/toast.store";
import { findUser, isOwnName } from "../../utils/people";
import type { Expense, User } from "../../types";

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
  pending:   { label: "nog niet betaald",       tone: "text-bad" },
  claimed:   { label: "zegt betaald te hebben", tone: "text-warn" },
  confirmed: { label: "betaald",                tone: "text-ok" },
} as const;

const OWN_PART_CONFIG = { label: "eigen deel", tone: "" };
const IN_SETTLEMENT_CONFIG = { label: "in afrekening", tone: "" };

export function ExpenseDetailDrawer({ expense, onClose, users, myNames, settlementIds, onOpenSettlement }: Props) {
  const [editing, setEditing] = useState(false);
  const { data: me } = useCurrentUser();
  const viewer = useIsViewer();

  const claimMutation   = useClaimShare();
  const confirmMutation = useConfirmShare();
  const reopenMutation  = useReopenShare();
  const deleteMutation  = useDeleteExpense();
  const { data: settle } = useSettleUp();

  const isPayer = isOwnName(myNames, expense?.paid_by);
  const payer   = expense ? findUser(users, expense.paid_by) : undefined;
  // The payer, or an admin helping out.
  const canManage = isPayer || !!me?.is_admin;

  async function handleClaim(shareId: string) {
    try {
      await claimMutation.mutateAsync(shareId);
      toast("success", "Betaling gemarkeerd als verzonden.");
    } catch (e) {
      toast("error", errorText(e, "Kon status niet bijwerken."));
    }
  }

  async function handleConfirm(shareId: string) {
    try {
      await confirmMutation.mutateAsync(shareId);
      toastUndo("Ontvangen, staat als betaald.", () => reopenMutation.mutate({ shareId, seen: "confirmed" }, {
        onSuccess: () => toast("success", "Teruggezet."),
        onError: (e) => toast("error", errorText(e, "Terugzetten lukte niet. Probeer het opnieuw.")),
      }));
    } catch (e) {
      toast("error", errorText(e, "Kon status niet bijwerken."));
    }
  }

  async function handleNotReceived(shareId: string, name: string) {
    try {
      await reopenMutation.mutateAsync({ shareId, seen: "claimed" });
      toast("success", `${name} krijgt bericht dat het nog niet binnen is.`);
    } catch (e) {
      toast("error", errorText(e, "Kon status niet bijwerken."));
    }
  }

  async function handleDelete() {
    if (!expense || myNames.length === 0) return;
    try {
      await deleteMutation.mutateAsync(expense.id);
      toast("success", `"${expense.description}" verwijderd.`);
      setEditing(false);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon de uitgave niet verwijderen."));
    }
  }

  if (!expense) return null;

  const confirmedCount = expense.shares.filter((s) => s.status === "confirmed").length;
  const totalShares    = expense.shares.length;
  const paidCount      = expense.shares.filter((s) => s.status !== "pending" && findUser(users, s.participant) !== payer && s.participant !== expense.paid_by).length;
  const deleteMessage  = `"${expense.description}" verdwijnt voor iedereen.${
    paidCount > 0 ? ` ${paidCount === 1 ? "1 persoon heeft al betaald of dat gemeld; die betaling verdwijnt" : `${paidCount} personen hebben al betaald of dat gemeld; die betalingen verdwijnen`} mee.` : ""
  } Dit kan niet ongedaan worden gemaakt.`;
  const link           = expense.payment_url ? linkInfo(expense.payment_url) : null;

  // What is left between you two after what they owe you: paying this one part in full would then be too much.
  const myOpenShare = !isPayer && expense.shares.find((s) => isOwnName(myNames, s.participant) && s.status === "pending" && !s.settlement_id);
  const between = myOpenShare ? settle?.items.find((i) => i.counterparty_id === payer?.id && i.currency === expense.currency) : undefined;
  const leftToPay = between ? (between.direction === "i_owe" ? between.amount : 0) : null;
  const tooMuch = !!myOpenShare && leftToPay !== null && leftToPay < myOpenShare.amount - 0.005;

  return (
    <TripSheet
      open={!!expense}
      onClose={onClose}
      title={expense.description}
      subtitle={`${formatDate(expense.date)} · betaald door ${isPayer ? "jou" : expense.paid_by}`}
      footer={canManage && <Button variant="soft" className="w-full" onClick={() => setEditing(true)}>Wijzigen</Button>}
    >
      <div className="space-y-8">

        <div>
          <p className="font-display text-[40px] font-extrabold leading-tight tabular-nums text-ink">{formatAmount(expense.amount, expense.currency)}</p>
          {totalShares > 0 && <p className="text-[13px] tabular-nums text-ink-2">{confirmedCount} van {totalShares} betaald</p>}
        </div>

        {/* ── Open bill: fill in your own part ─────────────── */}
        {expense.open_split && (expense.receipt_items?.length
          ? <ReceiptClaims expense={expense} myNames={myNames} readOnly={viewer} />
          : <OwnShareForm key={expense.id} expense={expense} myNames={myNames} />)}

        {expense.receipt_url && (
          <a href={expense.receipt_url} target="_blank" rel="noopener noreferrer" className="btn-soft flex w-full items-center justify-center px-4">
            Bekijk de bon
          </a>
        )}

        {link && !isPayer && (
          <a
            href={expense.payment_url!}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary flex w-full items-center justify-center px-4"
          >
            Betalen via {link.provider ?? "betaallink"}
          </a>
        )}

        {tooMuch && (
          <p className="notice-warn px-4 py-3 text-[13px] leading-snug text-ink">
            {leftToPay! > 0
              ? `${expense.paid_by} is jou ook nog iets schuldig. Samen blijft er ${formatAmount(leftToPay!, expense.currency)} over: betaal dat in één keer via Afrekenen.`
              : `${expense.paid_by} is jou minstens zoveel schuldig. Je hoeft dit niet te betalen: streep het weg via Afrekenen.`}
          </p>
        )}

        {/* ── Shares list ─────────────────────────────────────── */}
        {expense.shares.length > 0 && (
          <div>
            <p className="section-label">Verdeling</p>
            <SheetRows className="mt-1" label="Verdeling">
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
                const isLoading = claimMutation.isPending || confirmMutation.isPending || reopenMutation.isPending;
                const saysPaid = canConfirm && share.status === "claimed";

                // The one button of the row, at most.
                const action = canClaim ? (
                  <button type="button" onClick={() => handleClaim(share.id)} disabled={isLoading} className={`${link ? "btn-soft" : "btn-primary"} btn-compact px-3`}>
                    Ik heb betaald
                  </button>
                ) : canConfirm && !saysPaid ? (
                  // Cash handed over: the exception, so the quiet button. Who says they paid gets two of their own, below.
                  <button type="button" onClick={() => handleConfirm(share.id)} disabled={isLoading} className="btn-soft btn-compact px-3">
                    Al ontvangen
                  </button>
                ) : inSettlement && share.settlement_id && settlementIds.includes(share.settlement_id) ? (
                  <button type="button" onClick={() => onOpenSettlement(share.settlement_id!)} className="btn-soft btn-compact px-3">
                    {isPayer && share.status === "claimed" ? "Bevestigen" : "Bekijken"}
                  </button>
                ) : undefined;

                return (
                  <SheetRow
                    key={share.id}
                    lead={<UserAvatar name={share.participant} user={resolveUser(share.participant, users)} className="h-8 w-8 shrink-0 text-[12px]" />}
                    title={isMe ? "Jij" : share.participant}
                    sub={<><span className="font-semibold tabular-nums text-ink">{formatAmount(share.amount, expense.currency)}</span> · <span className={cfg.tone}>{cfg.label}</span></>}
                    action={action}
                  >
                    {saysPaid && (
                      <div className="grid grid-cols-2 gap-2 px-5 pb-3">
                        <button type="button" onClick={() => void handleNotReceived(share.id, share.participant)} disabled={isLoading} className="btn-soft px-3">Niet ontvangen</button>
                        <button type="button" onClick={() => handleConfirm(share.id)} disabled={isLoading} className="btn-primary px-3">Ontvangen</button>
                      </div>
                    )}
                  </SheetRow>
                );
              })}
            </SheetRows>
          </div>
        )}

      </div>
      <CreateExpenseDrawer
        open={editing}
        onClose={() => setEditing(false)}
        me={me?.name}
        expense={expense}
        danger={
          <SheetDanger
            label="Uitgave verwijderen"
            title="Uitgave verwijderen?"
            message={deleteMessage}
            onConfirm={() => void handleDelete()}
            disabled={deleteMutation.isPending}
          />
        }
      />
    </TripSheet>
  );
}
