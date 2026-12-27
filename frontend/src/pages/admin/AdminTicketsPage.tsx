import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ExternalLink, Ticket } from "lucide-react";
import { AdminPage } from "./components/AdminPage";
import { AdminPageHeader } from "./components/AdminPageHeader";
import { EmptyState } from "../../components/common/EmptyState";
import { UserAvatar } from "../../components/common/UserAvatar";
import { StartTicketVote, TicketBoughtView, TicketVoteView, choiceLabel } from "../../components/trip/TicketVote";
import { routes } from "../../config/routes";
import { useCalendar } from "../../hooks/useCalendar";
import { useExpenses } from "../../hooks/useExpenses";
import { useAskedTrip } from "../../hooks/useAskedTrip";
import { useStoredState } from "../../hooks/useStoredState";
import { useSetTicketMark, useTicketMarks, useTicketPoll } from "../../hooks/useTicketPoll";
import { useUsers } from "../../hooks/useUsers";
import { findUser } from "../../utils/people";
import { toast, toastUndo } from "../../store/toast.store";
import { formatAmount } from "../../utils/format";
import { defaultTicketExpenseIds, ticketOverview, tripExpenses, type TicketRow } from "../../utils/ticketOverview";
import { buildTrips, isTripOver, type Trip } from "../../utils/trips";
import { FS, L } from "./styles";
import type { ExpenseShare, TicketPoll } from "../../types";

const SHARE_STATUS: Record<ExpenseShare["status"], { label: string; pill: string }> = {
  pending: { label: "Nog betalen", pill: "pill-warn" },
  claimed: { label: "Gemeld", pill: "pill-warn" },
  confirmed: { label: "Betaald", pill: "pill-ok" },
};

/** "alle dagen", or how many of the trip's days the person signed up for. */
function daysLine(trip: Trip, row: TicketRow): string {
  const names = new Set(row.person.names);
  const n = trip.days.filter((d) => (d.ev.participants ?? []).some((p) => names.has(p))).length;
  return n === trip.days.length ? "alle dagen" : `${n} van ${trip.days.length} dagen`;
}

/**
 * Admin > Tickets: for one event, who is signed up, who has a ticket (a line on a ticket payment request on the
 * Finance page), who has not, what everybody wants in the ticket vote, and the vote itself.
 */
export function AdminTicketsPage() {
  const { data: events = [] } = useCalendar();
  const { data: users = [] } = useUsers();
  const { data: expenses = [] } = useExpenses();
  const trips = useMemo(() => buildTrips(events).filter((t) => !isTripOver(t)), [events]);
  const [stored, setStored] = useStoredState<string | null>("ankerd:tickets:trip", null, (v): v is string | null => v === null || typeof v === "string");
  useAskedTrip(setStored);
  const trip = trips.find((t) => t.id === stored) ?? trips[0];
  // The ticket requests: ticked by their description to begin with; the admin can correct it for what is on screen.
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const { data: poll = null } = useTicketPoll(trip?.id ?? "", !!trip);
  const { data: marks = [] } = useTicketMarks(trip?.id ?? "", !!trip);
  const setMark = useSetTicketMark(trip?.id ?? "");

  if (!trip) {
    return (
      <AdminPage>
        <AdminPageHeader eyebrow="Planning" title="Tickets" subtitle="Er zijn geen komende evenementen." />
      </AdminPage>
    );
  }

  const candidates = tripExpenses(trip, expenses);
  const pickedIds = picked[trip.id] ?? defaultTicketExpenseIds(candidates);
  const ticketExpenses = candidates.filter((e) => pickedIds.includes(e.id));
  const overview = ticketOverview(trip, users, ticketExpenses, poll, marks);
  const signedUp = overview.has.length + overview.missing.length;
  const toggle = (id: string) =>
    setPicked({ ...picked, [trip.id]: pickedIds.includes(id) ? pickedIds.filter((x) => x !== id) : [...pickedIds, id] });
  const saveMark = (name: string, hasTicket: boolean | null, onSuccess?: () => void) =>
    setMark.mutate(
      { name, hasTicket },
      { onSuccess, onError: (e) => toast("error", e instanceof Error && e.message ? e.message : "Kon dit niet opslaan. Probeer opnieuw.") },
    );
  // The row jumps to the other list, so say where it went.
  const mark = (row: TicketRow, hasTicket: boolean | null) =>
    saveMark(row.person.name, hasTicket, () =>
      toastUndo(
        hasTicket === null ? `Het betaalverzoek bepaalt weer of ${row.person.name} een ticket heeft.` : `${row.person.name} staat nu bij ${hasTicket ? "Heeft een ticket" : "Nog geen ticket"}.`,
        () => saveMark(row.person.name, row.mark ?? null),
      ),
    );
  const boughtLabel = poll?.options.find((o) => o.id === poll.chosen_option)?.label;
  const choice = (row: TicketRow) => (poll ? choiceLabel(poll, row.choice) : null);

  return (
    <AdminPage>
      <AdminPageHeader eyebrow="Planning" title="Tickets" subtitle="Wie is aangemeld, wie heeft een ticket en wie nog niet." />

      <div className="max-w-md">
        <label className={L} htmlFor="tickets-trip">Evenement</label>
        <select id="tickets-trip" className={FS} value={trip.id} onChange={(e) => setStored(e.target.value)}>
          {trips.map((t) => <option key={t.id} value={t.id}>{t.title} · {t.dateRange}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Aangemeld" value={signedUp} />
        <Stat label="Met ticket" value={overview.has.length} />
        <Stat label="Nog geen ticket" value={overview.missing.length} warn={overview.missing.length > 0} />
      </div>

      {/* The payment requests decide who has a ticket, not the vote: so say it when tickets were bought that are on none yet. */}
      {poll?.status === "bought" && poll.buyer && overview.missing.length > 0 && (
        <div className="notice-warn space-y-1 px-4 py-3 text-[13px] leading-relaxed text-ink-2">
          <p className="font-semibold text-ink">
            {findUser(users, poll.buyer)?.name ?? poll.buyer} heeft al tickets gekocht{boughtLabel ? ` (${boughtLabel})` : ""}
          </p>
          <p>
            {ticketExpenses.length === 0
              ? "Er staat nog geen betaalverzoek voor, dus de lijst hieronder weet niet wie er een heeft. Koop niets dubbel: maak eerst de uitgave in Financiën."
              : "Wie hieronder nog geen ticket heeft, staat niet op het betaalverzoek. Vraag het na voordat je er een bijkoopt."}
          </p>
        </div>
      )}

      <section className="card-surface space-y-3 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="section-label">Betaalverzoeken voor tickets</p>
          <Link to={`${routes.finance}?trip=${encodeURIComponent(trip.id)}`} className="hit-area inline-flex items-center gap-1 text-[13px] font-semibold text-brand-text hover:underline">
            Financiën <ExternalLink size={13} />
          </Link>
        </div>
        {candidates.length === 0 ? (
          <p className="text-[13px] text-ink-3">Er staat nog geen uitgave bij dit evenement. Maak er een in Financiën, met de tickets als omschrijving.</p>
        ) : (
          <>
            <p className="text-[13px] leading-relaxed text-ink-2">
              Wie op één van de aangevinkte uitgaven staat, heeft een ticket. Vink af wat geen ticket is.
            </p>
            <ul className="divide-y divide-line">
              {candidates.map((e) => (
                <li key={e.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2">
                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-[rgb(var(--brand))]" checked={pickedIds.includes(e.id)} onChange={() => toggle(e.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-ink">{e.description}</span>
                      <span className="block text-[12.5px] text-ink-3">{formatAmount(e.amount, e.currency)} · {e.shares.length} {e.shares.length === 1 ? "persoon" : "mensen"}</span>
                    </span>
                    <Link to={routes.expense.view(e.id)} className="hit-area shrink-0 text-[12.5px] font-semibold text-brand-text hover:underline" onClick={(ev) => ev.stopPropagation()}>
                      Openen
                    </Link>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <Block title={`Nog geen ticket (${overview.missing.length})`} empty={signedUp === 0 ? "Nog niemand aangemeld." : "Iedereen die is aangemeld staat op een ticketverzoek."}>
        {overview.missing.map((row) => (
          <PersonRow key={row.person.name} row={row} sub={`${daysLine(trip, row)} · als nr. ${row.joined} aangemeld`}>
            <span className="flex flex-col items-end gap-1">
              <span className="text-[12.5px] text-ink-2">{choice(row) ? `Koos: ${choice(row)}` : poll?.status === "open" ? "Nog niet gekozen" : null}</span>
              {row.mark === false ? (
                <MarkButtons note="Zelf gezet: geen ticket" undo={() => mark(row, null)} />
              ) : (
                <button type="button" className="btn-secondary btn-compact px-3" onClick={() => mark(row, true)}>Heeft er al een</button>
              )}
            </span>
          </PersonRow>
        ))}
      </Block>

      <Block title={`Heeft een ticket (${overview.has.length})`} empty="Nog niemand staat op een ticketverzoek.">
        {overview.has.map((row) => (
          <PersonRow key={row.person.name} row={row} sub={`${daysLine(trip, row)} · als nr. ${row.joined} aangemeld${choice(row) ? ` · koos ${choice(row)}` : ""}`}>
            <span className="flex flex-col items-end gap-1">
              {row.mark === true && <MarkButtons note="Zelf gezet: heeft een ticket" undo={() => mark(row, null)} />}
              {row.mark !== true && (
                <button type="button" className="text-[12.5px] font-semibold text-brand-text hover:underline hit-area" onClick={() => mark(row, false)}>Toch geen ticket</button>
              )}
              {row.requests.map(({ expense, share }) => (
                <span key={expense.id} className="flex items-center gap-2 text-[12.5px] text-ink-2">
                  <span className="max-w-[10rem] truncate">{expense.description}</span>
                  <span className="font-mono tabular-nums text-ink">{formatAmount(share.amount, expense.currency)}</span>
                  <span className={`pill ${SHARE_STATUS[share.status].pill}`}>{share.status === "confirmed" && <Check size={11} />}{SHARE_STATUS[share.status].label}</span>
                </span>
              ))}
            </span>
          </PersonRow>
        ))}
      </Block>

      {overview.unmatched.length > 0 && (
        <section className="card-surface space-y-2 p-4">
          <p className="section-label">Op een ticketverzoek, maar niet aangemeld ({overview.unmatched.length})</p>
          <p className="text-[13px] leading-relaxed text-ink-2">
            Een naam die bij niemand van de aanmeldingen past: een typefout, een andere naam of iemand die niet meer meegaat.
          </p>
          <ul className="divide-y divide-line">
            {overview.unmatched.map(({ name, request }) => (
              <li key={`${request.expense.id}-${name}`} className="flex items-center justify-between gap-3 py-2 text-[14px]">
                <span className="min-w-0 truncate font-semibold text-ink">{name}</span>
                <span className="shrink-0 text-[12.5px] text-ink-3">{request.expense.description} · {formatAmount(request.share.amount, request.expense.currency)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card-surface space-y-3 p-4">
        <p className="section-label">Ticket poll</p>
        <PollSection trip={trip} poll={poll} />
      </section>
    </AdminPage>
  );
}

/** What an admin set by hand, with the way back to the payment requests deciding. */
function MarkButtons({ note, undo }: { note: string; undo: () => void }) {
  return (
    <span className="flex items-center gap-2 text-[12.5px] text-ink-2">
      <span className="pill pill-warn">{note}</span>
      <button type="button" className="hit-area font-semibold text-brand-text hover:underline" onClick={undo}>Herstellen</button>
    </span>
  );
}

function PollSection({ trip, poll }: { trip: Trip; poll: TicketPoll | null }) {
  if (!poll) return <StartTicketVote trip={trip} />;
  return poll.status === "open" ? <TicketVoteView trip={trip} poll={poll} /> : <TicketBoughtView trip={trip} poll={poll} />;
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="card-surface px-3.5 py-3">
      <p className="label-quiet">{label}</p>
      <p className={`mt-1 font-display text-[34px] font-extrabold leading-none ${warn ? "text-warn" : "text-ink"}`}>{value}</p>
    </div>
  );
}

function Block({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <section className="card-surface overflow-hidden">
      <p className="section-label px-4 pb-2 pt-3.5">{title}</p>
      {children.length === 0 ? (
        <EmptyState compact icon={<Ticket size={20} />} title={empty} />
      ) : (
        <ul className="divide-y divide-line border-t-1.5 border-line">{children}</ul>
      )}
    </section>
  );
}

function PersonRow({ row, sub, children }: { row: TicketRow; sub: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <UserAvatar name={row.person.name} user={row.person.user} className="h-9 w-9 text-[13px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-ink">{row.person.name}</span>
        <span className="block break-words text-[12.5px] leading-snug text-ink-3">{sub}</span>
      </span>
      <span className="shrink-0 text-right">{children}</span>
    </li>
  );
}
