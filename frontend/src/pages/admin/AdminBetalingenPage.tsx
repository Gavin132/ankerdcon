import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { Euro } from "lucide-react";
import { useExpenses } from "../../hooks/useExpenses";
import { useAdminDeleteExpense, useAdminSetShareStatus, useAdminUpdateExpense } from "../../hooks/useAdmin";
import { useCalendar } from "../../hooks/useCalendar";
import { useUsers } from "../../hooks/useUsers";
import { Segmented } from "../../components/common/Segmented";
import { UserAvatar } from "../../components/common/UserAvatar";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { toast } from "../../store/toast.store";
import type { Expense, ExpenseShare } from "../../types";
import { unclaimedAmount } from "../../utils/expenses";
import { countOf, formatAmount, formatDateShort } from "../../utils/format";
import { findUser } from "../../utils/people";
import { tripExpenses } from "../../utils/ticketOverview";
import type { Trip } from "../../utils/trips";
import { AdminDrawer } from "./AdminDrawer";
import { AdminList } from "./components/AdminList";
import { AdminHead } from "./components/AdminHead";
import { useIsDesktop } from "../../hooks/useIsWideScreen";
import { AdminPage } from "./components/AdminPage";
import { ReceiptLines } from "./components/ReceiptLines";
import { F, L } from "./styles";

type Status = ExpenseShare["status"];

const STATUS: { value: Status; label: string }[] = [
  { value: "pending", label: "Openstaand" },
  { value: "claimed", label: "Geclaimd" },
  { value: "confirmed", label: "Bevestigd" },
];

/** Sets a share to any status directly. It shows the status as well, so there is no second label for it. */
function StatusPicker({ status, who, onSet }: { status: Status; who: string; onSet: (status: Status) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  async function change(next: Status) {
    setBusy(true);
    try {
      await onSet(next);
    } finally {
      setBusy(false);
    }
  }
  return (
    <select value={status} disabled={busy} onChange={(e) => void change(e.target.value as Status)} aria-label={`Status van ${who}`} className="input-field !w-auto !px-3 !py-2 !text-sm">
      {STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
    </select>
  );
}

interface PersonLine {
  expense: Expense;
  share: ExpenseShare;
}
interface PersonMoney {
  name: string;
  lines: PersonLine[];
}

const sum = (shares: ExpenseShare[], status: Status) => shares.reduce((n, s) => (s.status === status ? n + s.amount : n), 0);
/** What nobody has put their name on yet is still open. */
const amountOf = (e: Expense, status: Status) => sum(e.shares, status) + (status === "pending" ? unclaimedAmount(e) : 0);

/** All expenses, or those of one event inside its page (`trip`): what is open, by person or by expense. */
export function AdminBetalingenPage({ trip }: { trip?: Trip }) {
  const desktop = useIsDesktop();
  const { data: allExpenses = [], isLoading } = useExpenses();
  const { data: events = [] } = useCalendar();
  const { data: users = [] } = useUsers();
  const setShareStatus = useAdminSetShareStatus();
  const updateExpense = useAdminUpdateExpense();
  const deleteExpense = useAdminDeleteExpense();
  const [status, setStatus] = useState<Status>("pending");
  const [by, setBy] = useState<"person" | "expense">("person");
  const [open, setOpen] = useState<{ kind: "person" | "expense"; id: string } | null>(null);
  // What the sheet shows while it slides away.
  const [last, setLast] = useState(open);
  const show = (kind: "person" | "expense", id: string) => { setLast({ kind, id }); setOpen({ kind, id }); };

  const expenses = trip ? tripExpenses(trip, allExpenses) : allExpenses;
  const people = new Map<string, PersonMoney>();
  for (const expense of expenses) {
    for (const share of expense.shares) {
      // One person can be on expenses under two names.
      const name = findUser(users, share.participant)?.name ?? share.participant;
      const person = people.get(name) ?? { name, lines: [] };
      person.lines.push({ expense, share });
      people.set(name, person);
    }
  }
  const owed = (p: PersonMoney, s: Status) => sum(p.lines.map((l) => l.share), s);
  const personRows = [...people.values()].filter((p) => p.lines.some((l) => l.share.status === status)).sort((a, b) => owed(b, status) - owed(a, status));
  const eventOf = (e: Expense) => events.find((ev) => ev.id === e.linked_event_id)?.event_name ?? "Geen evenement";
  const expenseRows = expenses
    .filter((e) => e.shares.some((s) => s.status === status) || (status === "pending" && unclaimedAmount(e) > 0))
    .sort((a, b) => (status === "confirmed" && !trip ? eventOf(a).localeCompare(eventOf(b), "nl") : 0) || b.date.localeCompare(a.date));
  const unclaimed = expenses.filter((e) => unclaimedAmount(e) > 0);
  const unclaimedTotal = unclaimed.reduce((n, e) => n + unclaimedAmount(e), 0);

  const person = last?.kind === "person" ? people.get(last.id) : undefined;
  const expense = last?.kind === "expense" ? expenses.find((e) => e.id === last.id) : undefined;

  async function setShare(shareId: string, next: Status) {
    try {
      await setShareStatus.mutateAsync({ shareId, status: next });
      toast("success", "Status bijgewerkt.");
    } catch (e) {
      // The server says why, for instance that the share is part of an open settlement.
      toast("error", errorText(e, "Bijwerken mislukt. Probeer het opnieuw."));
    }
  }

  async function setEvent(id: string, eventId: string | null) {
    try {
      await updateExpense.mutateAsync({ id, linkedEventId: eventId });
      toast("success", "Evenement bijgewerkt.");
    } catch (e) {
      toast("error", errorText(e, "Bijwerken mislukt. Probeer het opnieuw."));
    }
  }

  async function remove(id: string) {
    try {
      await deleteExpense.mutateAsync(id);
      toast("success", "Uitgave verwijderd.");
      setOpen(null);
    } catch (e) {
      toast("error", errorText(e, "Verwijderen mislukt. Probeer het opnieuw."));
    }
  }

  // The amounts are the filter: what you tap is what the list shows.
  const top = expenses.length > 0 && (
    <div className="space-y-4">
      <div role="group" aria-label="Status" className="card-surface grid grid-cols-3 divide-x divide-line overflow-hidden">
        {STATUS.map((s) => (
          <button key={s.value} type="button" aria-pressed={status === s.value} onClick={() => setStatus(s.value)} className={`min-w-0 px-1.5 py-3 text-left min-[380px]:px-2.5 sm:px-4 ${status === s.value ? "bg-selected text-selected-on" : "text-ink-2 hover:bg-sunken"}`}>
            <span className="block truncate text-[13px]">{s.label}</span>
            <span className={`mt-1 block truncate font-display text-[21px] font-extrabold leading-none tabular-nums sm:text-[26px] ${status === s.value ? "" : "text-ink"}`}>
              {formatAmount(expenses.reduce((n, e) => n + amountOf(e, s.value), 0))}
            </span>
          </button>
        ))}
      </div>
      {status === "pending" && unclaimedTotal > 0 && (
        <button type="button" onClick={() => (unclaimed.length === 1 ? show("expense", unclaimed[0].id) : setBy("expense"))} className="hit-area text-left text-[13px] font-semibold text-brand-text hover:underline">
          {formatAmount(unclaimedTotal)} is nog door niemand gekozen
        </button>
      )}
      {!desktop && <Segmented fill label="Weergave" value={by} onChange={setBy} options={[{ value: "person", label: "Per persoon" }, { value: "expense", label: "Per uitgave" }]} />}
    </div>
  );

  const shared = { title: trip || desktop ? undefined : "Betalingen", top: desktop ? undefined : top, single: desktop, isLoading, emptyIcon: <Euro size={22} />, emptyTitle: expenses.length === 0 ? "Nog geen uitgaven" : status === "pending" ? "Alles is betaald" : "Niets in deze lijst" };

  const perPerson = (
        <AdminList
          key="person"
          {...shared}
          items={personRows}
          noun={["persoon", "mensen"]}
          idOf={(p) => p.name}
          row={(p) => ({
            lead: <UserAvatar name={p.name} className="h-9 w-9 text-xs" />,
            title: p.name,
            sub: countOf(p.lines.filter((l) => l.share.status === status).length, "uitgave", "uitgaven"),
            right: formatAmount(owed(p, status)),
          })}
          onOpen={(p) => show("person", p.name)}
          matches={(p, q) => p.name.toLowerCase().includes(q)}
        />
  );
  const perExpense = (
        <AdminList
          key="expense"
          {...shared}
          items={expenseRows}
          noun={["uitgave", "uitgaven"]}
          idOf={(e) => e.id}
          row={(e) => ({
            title: e.description,
            sub: `${formatDateShort(e.date)} · betaald door ${findUser(users, e.paid_by)?.name ?? e.paid_by}`,
            right: formatAmount(amountOf(e, status), e.currency),
          })}
          // What is settled is history: easier to find under its event.
          groupOf={status === "confirmed" && !trip ? eventOf : undefined}
          onOpen={(e) => show("expense", e.id)}
          matches={(e, q) => `${e.description} ${e.paid_by}`.toLowerCase().includes(q)}
        />
  );

  return (
    <AdminPage embedded={!!trip}>
      {desktop ? (
        <>
          {!trip && <AdminHead title="Betalingen" />}
          {top}
          <div className="grid grid-cols-2 items-start gap-6">
            <section className="space-y-2"><h2 className="section-label">Per persoon</h2>{perPerson}</section>
            <section className="space-y-2"><h2 className="section-label">Per uitgave</h2>{perExpense}</section>
          </div>
        </>
      ) : by === "person" ? perPerson : perExpense}

      <AdminDrawer
        open={open !== null && (!!person || !!expense)}
        onClose={() => setOpen(null)}
        title={person?.name ?? expense?.description ?? ""}
        subtitle={expense && `${formatAmount(expense.amount, expense.currency)} · ${formatDateShort(expense.date)} · betaald door ${findUser(users, expense.paid_by)?.name ?? expense.paid_by}`}
        remove={expense ? { label: "Uitgave verwijderen", title: `${expense.description} verwijderen?`, message: "De uitgave verdwijnt voor iedereen, ook wat al betaald is.", onConfirm: () => void remove(expense.id), disabled: deleteExpense.isPending } : undefined}
      >
        {person && (
          <SheetRows label="Uitgaven">
            {[...person.lines].sort((a, b) => Number(b.share.status === status) - Number(a.share.status === status)).map(({ expense: e, share }) => (
              <SheetRow key={share.id} title={e.description} sub={formatAmount(share.amount, e.currency)} action={<StatusPicker status={share.status} who={e.description} onSet={(s) => setShare(share.id, s)} />} />
            ))}
          </SheetRows>
        )}
        {expense && (
          <div className="space-y-8">
            {expense.shares.length > 0 && (
              <SheetRows label="Wie betaalt mee">
                {expense.shares.map((s) => (
                  <SheetRow
                    key={s.id}
                    lead={<UserAvatar name={s.participant} className="h-8 w-8 text-[10px]" />}
                    title={findUser(users, s.participant)?.name ?? s.participant}
                    sub={formatAmount(s.amount, expense.currency)}
                    action={<StatusPicker status={s.status} who={s.participant} onSet={(next) => setShare(s.id, next)} />}
                  />
                ))}
              </SheetRows>
            )}
            {!!expense.receipt_items?.length && <ReceiptLines expense={expense} />}
            <div>
              <label className={L} htmlFor="expense-event">Evenement</label>
              <select id="expense-event" className={F} value={expense.linked_event_id ?? ""} onChange={(e) => void setEvent(expense.id, e.target.value || null)}>
                <option value="">Geen evenement</option>
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.event_name} ({formatDateShort(ev.date)})</option>)}
              </select>
            </div>
          </div>
        )}
      </AdminDrawer>
    </AdminPage>
  );
}
