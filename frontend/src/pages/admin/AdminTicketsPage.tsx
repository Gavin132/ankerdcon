import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { Link } from "react-router-dom";
import { AdminPage } from "./components/AdminPage";
import { AdminRows } from "./components/AdminRows";
import { UserAvatar } from "../../components/common/UserAvatar";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { TripSheet } from "../../components/trip/TripSheet";
import { StartTicketVote, TicketBoughtView, TicketPollManage, TicketVoteView, choiceLabel } from "../../components/trip/TicketVote";
import { routes } from "../../config/routes";
import { useIsDesktop } from "../../hooks/useIsWideScreen";
import { useExpenses } from "../../hooks/useExpenses";
import { useSetTicketMark, useTicketMarks, useTicketPoll } from "../../hooks/useTicketPoll";
import { useUsers } from "../../hooks/useUsers";
import { findUser } from "../../utils/people";
import { toast, toastUndo } from "../../store/toast.store";
import { countOf, formatAmount } from "../../utils/format";
import { defaultTicketExpenseIds, ticketOverview, tripExpenses, type TicketRow } from "../../utils/ticketOverview";
import type { Trip } from "../../utils/trips";
import type { ExpenseShare } from "../../types";

const SHARE_STATUS: Record<ExpenseShare["status"], { label: string; tone: string }> = {
  pending: { label: "nog betalen", tone: "text-warn" },
  claimed: { label: "gemeld", tone: "text-warn" },
  confirmed: { label: "betaald", tone: "text-ok" },
};

/** How many of the trip's days the person signed up for; null for all of them, the normal case. */
function daysLine(trip: Trip, row: TicketRow): string | null {
  const names = new Set(row.person.names);
  const n = trip.days.filter((d) => (d.ev.participants ?? []).some((p) => names.has(p))).length;
  return n === trip.days.length ? null : `${n} van ${trip.days.length} dagen`;
}

type View = "has" | "requests" | "poll" | "manage" | "person";

/**
 * Beheer > an event > Tickets: who is signed up and has no ticket yet (a ticket is a line on a ticket payment request on the
 * Finance page). A tap on a name says more and corrects it by hand; the rest is one row each.
 */
export function AdminTicketsPage({ trip }: { trip: Trip }) {
  const { data: users = [] } = useUsers();
  const { data: expenses = [] } = useExpenses();
  // The ticket requests: ticked by their description to begin with; the admin can correct it for what is on screen.
  const [picked, setPicked] = useState<string[] | null>(null);
  const [open, setOpen] = useState(false);
  const desktop = useIsDesktop();
  const [view, setView] = useState<View>("has");
  const [name, setName] = useState("");
  /** The person was opened from the list in the sheet: "back" goes there. */
  const [fromList, setFromList] = useState(false);
  const { data: poll = null } = useTicketPoll(trip.id);
  const { data: marks = [] } = useTicketMarks(trip.id);
  const setMark = useSetTicketMark(trip.id);

  const candidates = tripExpenses(trip, expenses);
  const pickedIds = picked ?? defaultTicketExpenseIds(candidates);
  const ticketExpenses = candidates.filter((e) => pickedIds.includes(e.id));
  const { has, missing, unmatched } = ticketOverview(trip, users, ticketExpenses, poll, marks);
  const signedUp = has.length + missing.length;
  const row = [...has, ...missing].find((r) => r.person.name === name);
  const hasTicket = !!row && has.includes(row);

  const show = (v: View) => { setView(v); setFromList(false); setOpen(true); };
  const showPerson = (r: TicketRow, list = false) => { setName(r.person.name); setFromList(list); setView("person"); setOpen(true); };
  const toggle = (id: string) => setPicked(pickedIds.includes(id) ? pickedIds.filter((x) => x !== id) : [...pickedIds, id]);
  const saveMark = (who: string, value: boolean | null, onSuccess?: () => void) =>
    setMark.mutate(
      { name: who, hasTicket: value },
      { onSuccess, onError: (e) => toast("error", errorText(e, "Kon dit niet opslaan. Probeer opnieuw.")) },
    );
  // The person moves to the other list, so say where they went.
  const mark = (r: TicketRow, value: boolean | null) =>
    saveMark(r.person.name, value, () => {
      setOpen(false);
      toastUndo(
        value === null ? `Het betaalverzoek bepaalt weer of ${r.person.name} een ticket heeft.` : `${r.person.name} ${value ? "heeft een ticket" : "heeft nog geen ticket"}.`,
        () => saveMark(r.person.name, r.mark ?? null),
      );
    });
  const boughtLabel = poll?.options.find((o) => o.id === poll.chosen_option)?.label;
  const choice = (r: TicketRow) => (poll ? choiceLabel(poll, r.choice) : null);
  const personRow = (r: TicketRow, list = false) => (
    <SheetRow
      key={r.person.name}
      lead={<UserAvatar name={r.person.name} user={r.person.user} className="h-9 w-9 text-[13px]" />}
      title={r.person.name}
      sub={[daysLine(trip, r), choice(r) && `koos ${choice(r)}`].filter(Boolean).join(" · ") || undefined}
      onClick={() => showPerson(r, list)}
    />
  );

  const titles: Record<View, string> = { has: "Heeft een ticket", requests: "Betaalverzoeken", poll: "Ticket poll", manage: "Poll beheren", person: row?.person.name ?? name };

  return (
    <AdminPage embedded>
      <p className="flex items-baseline gap-2.5">
        {missing.length > 0 && <span className="font-display text-[40px] font-extrabold leading-none tabular-nums text-ink">{missing.length}</span>}
        <span className="text-[15px] text-ink-2">{signedUp === 0 ? "Nog niemand aangemeld." : missing.length === 0 ? "Iedereen heeft een ticket." : "nog geen ticket"}</span>
      </p>

      <AdminRows>
        <SheetRow title="Ticket poll" right={!poll ? "Starten" : { open: "Loopt", closed: "Gesloten", bought: "Gekocht" }[poll.status]} onClick={() => show("poll")} />
      </AdminRows>

      {/* The payment requests decide who has a ticket, not the vote: so say it when tickets were bought that are on none yet. */}
      {poll?.status === "bought" && poll.buyer && missing.length > 0 && (
        <div className="notice-warn space-y-1 px-4 py-3 text-[13px] leading-relaxed text-ink-2">
          <p className="font-semibold text-ink">
            {findUser(users, poll.buyer)?.name ?? poll.buyer} heeft al tickets gekocht{boughtLabel ? ` (${boughtLabel})` : ""}
          </p>
          <p>
            {ticketExpenses.length === 0
              ? "Er is nog geen betaalverzoek, dus deze lijst weet niet wie er een heeft. Koop niets dubbel."
              : "Wie hier staat, staat niet op het betaalverzoek. Vraag het na voordat je er een bijkoopt."}
          </p>
        </div>
      )}

      {/* On a computer who has one and who has not are beside each other. */}
      <div className="space-y-5 xl:grid xl:grid-cols-2 xl:items-start xl:gap-6 xl:space-y-0">
      <div className="space-y-5">
      {missing.length > 0 && <AdminRows label={desktop ? "Nog geen ticket" : undefined}>{missing.map((r) => personRow(r))}</AdminRows>}

      {unmatched.length > 0 && (
        <AdminRows label="Wel een betaalverzoek, niet aangemeld">
          {unmatched.map(({ name: who, request }) => (
            <SheetRow key={`${request.expense.id}-${who}`} title={who} sub={request.expense.description} right={formatAmount(request.share.amount, request.expense.currency)} />
          ))}
        </AdminRows>
      )}

      </div>
      <div className="space-y-5">
      {desktop && has.length > 0 && <AdminRows label={`Heeft een ticket (${has.length})`}>{has.map((r) => personRow(r))}</AdminRows>}
      <AdminRows>
        {!desktop && <SheetRow title="Heeft een ticket" right={has.length} onClick={() => show("has")} />}
        <SheetRow title="Betaalverzoeken" sub="Welke uitgaven voor tickets zijn" right={ticketExpenses.length} onClick={() => show("requests")} />
      </AdminRows>
      </div>
      </div>

      <TripSheet open={open} onClose={() => setOpen(false)} title={titles[view]} viewKey={view} onBack={view === "manage" ? () => setView("poll") : view === "person" && fromList ? () => setView("has") : undefined}>
        {view === "has" && (has.length === 0
          ? <p className="text-[15px] text-ink-2">Nog niemand.</p>
          : <SheetRows label="Heeft een ticket">{has.map((r) => personRow(r, true))}</SheetRows>)}

        {view === "requests" && (candidates.length === 0 ? (
          <p className="text-[15px] text-ink-2">Er staat nog geen uitgave bij dit evenement. Maak er een in <Link to={`${routes.finance}?trip=${encodeURIComponent(trip.id)}`} className="font-semibold text-brand-text hover:underline">Financiën</Link>, met tickets als omschrijving.</p>
        ) : (
          <>
            <p className="mb-3 text-[13px] text-ink-2">Wie op een aangevinkte uitgave staat, heeft een ticket.</p>
            <SheetRows label="Uitgaven">
              {candidates.map((e) => (
                <li key={e.id} className="flex items-center">
                  <label className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2.5 pl-5">
                    <input type="checkbox" className="cb shrink-0" checked={pickedIds.includes(e.id)} onChange={() => toggle(e.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-ink">{e.description}</span>
                      <span className="block text-[13px] text-ink-2">{formatAmount(e.amount, e.currency)} · {countOf(e.shares.length, "persoon", "mensen")}</span>
                    </span>
                  </label>
                  <Link to={routes.expense.view(e.id)} className="flex min-h-11 shrink-0 items-center px-5 text-[13px] font-semibold text-brand-text hover:underline">Openen</Link>
                </li>
              ))}
            </SheetRows>
          </>
        ))}

        {view === "poll" && (!poll ? <StartTicketVote trip={trip} /> : poll.status === "bought" ? <TicketBoughtView trip={trip} poll={poll} /> : <TicketVoteView trip={trip} poll={poll} onManage={() => setView("manage")} />)}

        {view === "manage" && poll && <TicketPollManage trip={trip} poll={poll} onDone={() => setView("poll")} />}

        {view === "person" && row && (
          <div className="space-y-8">
            <SheetRows>
              <SheetRow title="Ticket" right={<span className={hasTicket ? "text-ok" : "text-warn"}>{hasTicket ? "ja" : "nog niet"}{row.mark != null ? ", met de hand gezet" : ""}</span>} />
              {row.requests.map(({ expense, share }) => (
                <SheetRow key={expense.id} title={expense.description} right={<>{formatAmount(share.amount, expense.currency)} · <span className={SHARE_STATUS[share.status].tone}>{SHARE_STATUS[share.status].label}</span></>} />
              ))}
              <SheetRow title="Aangemeld" right={`als nr. ${row.joined}, ${daysLine(trip, row) ?? "alle dagen"}`} />
              {poll && <SheetRow title="Ticket poll" right={choice(row) ?? "nog niet gekozen"} />}
            </SheetRows>
            <button type="button" className="btn-soft w-full" disabled={setMark.isPending} onClick={() => mark(row, row.mark != null ? null : !hasTicket)}>
              {row.mark != null ? "Herstellen: het betaalverzoek beslist" : hasTicket ? "Toch geen ticket" : "Heeft er al een"}
            </button>
          </div>
        )}
      </TripSheet>
    </AdminPage>
  );
}
