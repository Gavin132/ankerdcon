import { parsePrice } from "../../utils/price";
import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Plus, Trash2 } from "lucide-react";
import { AvatarStack } from "../common/AvatarStack";
import { Button } from "../common/Button";
import { NamePicker } from "../common/NamePicker";
import { SheetDanger } from "./SheetDanger";
import { SheetRow, SheetRows } from "./SheetRow";
import { votersNotGoing } from "../../utils/ticketShares";
import { useIsViewer } from "../../hooks/useIsViewer";
import {
  useCastTicketVote, useCloseTicketPoll, useDeleteTicketPoll, useEditTicketOptions, useOpenTicketPoll, useTicketsBought, useWithdrawTicketVote,
} from "../../hooks/useTicketPoll";
import { useMyNames, useUsers } from "../../hooks/useUsers";
import { remindPeople } from "../../services/admin.service";
import { askConfirm } from "../../store/confirm.store";
import { toast } from "../../store/toast.store";
import { countOf, formatAmount, ticketSaleLine } from "../../utils/format";
import { groupPeople } from "../../utils/people";
import { remindSummary } from "../../utils/remindSummary";
import { joinNames } from "../../utils/rooms";
import { myTicketChoice, notVotedYet, tallyTicketPoll, ticketChoiceOf, VOTE_UNSURE, type TicketTally } from "../../utils/ticketPoll";
import { tripInfo, tripPeople, type Trip } from "../../utils/trips";
import type { TicketPoll, TicketPollOption } from "../../types";


/** What a member picked, in words: the ticket's name, or "Weet ik nog niet". */
export function choiceLabel(poll: Pick<TicketPoll, "options">, choice: string | null): string | null {
  if (choice === null) return null;
  if (choice === VOTE_UNSURE) return "Weet ik nog niet";
  return poll.options.find((o) => o.id === choice)?.label ?? null;
}

/** The ticket options with a bar for how many people want each: the card on the overview while the vote is open. */
export function TicketBars({ tally, myChoice }: { tally: TicketTally; myChoice: string | null }) {
  const most = Math.max(1, ...tally.options.map((o) => o.people.length));
  return (
    <ul className="space-y-2.5">
      {tally.options.map(({ option, people }) => (
        <li key={option.id}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
              <span className="truncate">{option.label}</span>
              {myChoice === option.id && <Check size={14} className="shrink-0 text-brand-text" aria-label="Jouw keuze" />}
            </span>
            <span className="shrink-0 font-mono tabular-nums text-ink-2">
              {people.length} {people.length === 1 ? "stem" : "stemmen"}
              {option.price > 0 && <span className="text-ink-3"> · {formatAmount(option.price)}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-sunken" aria-hidden>
            <div className="h-full rounded-full bg-brand" style={{ width: `${(people.length / most) * 100}%` }} />
          </div>
        </li>
      ))}
      {tally.unsure.length > 0 && <li className="text-[12.5px] text-ink-3">{tally.unsure.length} weet het nog niet</li>}
    </ul>
  );
}

/** One thing to pick: a ticket, or "unsure". The chosen one is the blue row with a tick. */
function ChoiceButton({
  label, detail, chosen, people, disabled, onClick,
}: { label: string; detail?: string; chosen: boolean; people: string[]; disabled: boolean; onClick: () => void }) {
  return (
    <li>
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={chosen}
      className={`flex min-h-[56px] w-full items-center gap-3 px-5 py-2.5 text-left transition-colors disabled:cursor-not-allowed ${
        chosen ? "bg-brand-soft" : "hover:bg-sunken"
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-ink">{label}</span>
        {detail && <span className="block text-[13px] text-ink-2">{detail}</span>}
      </span>
      <AvatarStack names={people} size="sm" max={4} />
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${chosen ? "bg-selected text-selected-on" : "border-1.5 border-line"}`}>
        {chosen && <Check size={12} />}
      </span>
    </button>
    </li>
  );
}

/** Pick your ticket. Below it, a row each: who has not chosen, choosing for somebody else and, for admins, "Poll beheren". */
export function TicketVoteView({ trip, poll, onManage }: { trip: Trip; poll: TicketPoll; /** Opens TicketPollManage; only shown to admins. */ onManage: () => void }) {
  const { me, myNames } = useMyNames();
  const { data: users = [] } = useUsers();
  const viewer = useIsViewer();
  const vote = useCastTicketVote(trip.id);
  const info = tripInfo(trip);
  const tally = tallyTicketPoll(poll, users);
  const myChoice = myTicketChoice(poll, myNames);
  const missing = notVotedYet(tripPeople(trip, users), tally);
  // Their vote still shows at the ticket, so whoever buys has to know not to count them.
  const notGoing = votersNotGoing(poll, users, tripPeople(trip, users)).map((p) => p.name);
  const withdraw = useWithdrawTicketVote(trip.id);
  const closed = poll.status === "closed";
  // Closed: to look at. An admin can still put a choice right.
  const canVote = !viewer && !!me && (!closed || me.is_admin);
  // Whose vote the buttons below show and change: yours, or the member you are filling it in for.
  const [forName, setForName] = useState("");
  const [forOther, setForOther] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const manage = me?.is_admin ? onManage : undefined;
  const other = forName ? groupPeople([forName], users)[0] : null;
  const shownChoice = other ? ticketChoiceOf(tally, other) : myChoice;
  // Under the name that person already voted with, so a changed vote replaces the old one.
  const votingName = other
    ? poll.votes.find((v) => other.identities.has(v.voter.toLowerCase()))?.voter ?? forName
    : poll.votes.find((v) => myNames.includes(v.voter))?.voter ?? me?.name ?? "";

  async function pick(choice: string) {
    if (!votingName) return;
    try {
      await vote.mutateAsync({ choice, userName: votingName });
    } catch (e) {
      toast("error", errorText(e, "De stem is niet opgeslagen. Probeer opnieuw."));
    }
  }

  async function takeBack() {
    if (!votingName) return;
    try {
      await withdraw.mutateAsync({ userName: votingName });
    } catch (e) {
      toast("error", errorText(e, "De stem is niet ingetrokken. Probeer opnieuw."));
    }
  }

  // You need no message from yourself.
  const toRemind = missing.filter((p) => !myNames.includes(p.name)).map((p) => p.name);
  const remind = useMutation({
    mutationFn: () => remindPeople(trip.id, toRemind.map((name) => ({ name, items: ["vote" as const] }))),
    onSuccess: (result) => toast(result.sent > 0 ? "success" : "error", remindSummary(result)),
    onError: (e) => toast("error", errorText(e, "Kon geen herinnering sturen. Probeer opnieuw.")),
  });
  async function sendReminder() {
    const sure = await askConfirm({
      title: `${countOf(toRemind.length, "persoon", "mensen")} herinneren?`,
      message: "Een persoonlijk bericht op Discord of als pushmelding, dat ze nog een ticket moeten kiezen.",
      confirmLabel: "Versturen",
      cancelLabel: "Annuleren",
    });
    if (sure) remind.mutate();
  }

  const peopleOf = (names: { name: string }[]) => names.map((p) => p.name);

  return (
    <div className="space-y-6">
      {closed && (
        <p className="rounded-xl bg-sunken px-4 py-3 text-[13px] leading-relaxed text-ink-2">
          <b className="block text-ink">De ticket poll is gesloten.</b>
          {canVote ? "Leden kunnen niets meer veranderen, jij als beheerder wel." : "Moet je keuze nog anders? Vraag het een beheerder."}
        </p>
      )}
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <p className="section-label min-w-0 break-words">{other ? `Welk ticket wil ${other.name}?` : canVote ? "Welk ticket wil jij?" : "Wie wil welk ticket?"}</p>
          {canVote && shownChoice !== null && (
            <button
              type="button"
              onClick={takeBack}
              disabled={withdraw.isPending}
              aria-label={other ? `Stem van ${other.name} intrekken` : "Mijn stem intrekken"}
              className="hit-area shrink-0 text-[13px] font-semibold text-brand-text hover:underline"
            >
              Intrekken
            </button>
          )}
        </div>
        {other ? (
          <button type="button" onClick={() => setForName("")} className="hit-area mt-0.5 text-[13px] font-semibold text-brand-text hover:underline">
            Terug naar mijn keuze
          </button>
        ) : info.ticket_sale_start && (
          <p className="mt-0.5 text-[13px] text-ink-2 first-letter:uppercase">{ticketSaleLine(info.ticket_sale_start)}.</p>
        )}
        <SheetRows className="mt-1" label="Tickets">
        {tally.options.map(({ option, people }) => (
          <ChoiceButton
            key={option.id}
            label={option.label}
            detail={option.price > 0 ? formatAmount(option.price) : undefined}
            chosen={shownChoice === option.id}
            people={peopleOf(people)}
            disabled={!canVote}
            onClick={() => pick(option.id)}
          />
        ))}
        <ChoiceButton label="Weet ik nog niet" chosen={shownChoice === VOTE_UNSURE} people={peopleOf(tally.unsure)} disabled={!canVote} onClick={() => pick(VOTE_UNSURE)} />
        </SheetRows>
        {notGoing.length > 0 && (
          <p className="mt-2 text-[13px] leading-relaxed text-ink-2">Heeft gekozen, maar is niet aangemeld voor dit evenement: {notGoing.join(", ")}.</p>
        )}
      </div>

      {/* All that is not your own choice: one row each, closed until it is needed. */}
      {(missing.length > 0 || canVote || manage) && (
        <SheetRows label="Meer over de poll">
          {missing.length > 0 && (
            <SheetRow title="Nog niet gekozen" right={missing.length} expanded={showMissing} onClick={() => setShowMissing((v) => !v)}>
              {showMissing && (
                <p className="px-5 pb-4 text-[13px] leading-relaxed text-ink-2">
                  {/* You first, so you see at once that you are on it. */}
                  {[...missing.filter((p) => myNames.includes(p.name)).map(() => "jij"), ...missing.filter((p) => !myNames.includes(p.name)).map((p) => p.name)].join(", ")}
                </p>
              )}
              {showMissing && !!me?.is_admin && !closed && toRemind.length > 0 && (
                <div className="px-5 pb-5">
                  <Button variant="soft" className="w-full" loading={remind.isPending} onClick={() => void sendReminder()}>Herinneren</Button>
                </div>
              )}
            </SheetRow>
          )}
          {canVote && (
            <SheetRow title="Kies voor iemand anders" expanded={forOther} onClick={() => setForOther((v) => !v)}>
              {forOther && (
                <div className="px-5 pb-4">
                  <NamePicker
                    options={users.map((u) => u.name).filter((n) => !myNames.includes(n))}
                    value={forName}
                    // The choices above are theirs from now on, so the row has done its work.
                    onChange={(name) => { setForName(name); if (name) setForOther(false); }}
                    placeholder="Kies een lid…"
                  />
                </div>
              )}
            </SheetRow>
          )}
          {manage && <SheetRow title="Poll beheren" onClick={manage} />}
        </SheetRows>
      )}
    </div>
  );
}

/** Admins only, a view of its own behind "Poll beheren": close the vote, say who bought the tickets, or throw it away. */
export function TicketPollManage({ trip, poll, onDone }: { trip: Trip; poll: TicketPoll; /** Something was changed: back to the poll. */ onDone: () => void }) {
  const { data: users = [] } = useUsers();
  const bought = useTicketsBought(trip.id);
  const remove = useDeleteTicketPoll(trip.id);
  const close = useCloseTicketPoll(trip.id);
  const closed = poll.status === "closed";
  const [buyer, setBuyer] = useState("");
  const [optionId, setOptionId] = useState<string>(poll.options[0]?.id ?? "");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [tried, setTried] = useState(false);

  async function submit() {
    if (!buyer) { setTried(true); return; }
    try {
      await bought.mutateAsync({ buyer, optionId });
      toast("success", "De tickets staan als gekocht.");
      onDone();
    } catch (e) {
      toast("error", errorText(e, "Kon de tickets niet als gekocht zetten. Probeer opnieuw."));
    }
  }

  // Awaited here: the poll being gone takes this view away, and a callback given to mutate() would go with it.
  async function throwAway() {
    try {
      await remove.mutateAsync();
      onDone();
    } catch (e) {
      toast("error", errorText(e, "De poll is niet verwijderd. Probeer opnieuw."));
    }
  }

  return (
    <div>
      <SheetRows label="Poll beheren">
        {!closed && (
          <SheetRow title="Tickets en prijzen aanpassen" sub="De stemmen blijven staan" expanded={editing} onClick={() => setEditing((v) => !v)}>
            {editing && <EditTickets trip={trip} poll={poll} onDone={onDone} />}
          </SheetRow>
        )}
        <SheetRow
          title={closed ? "Poll weer openen" : "Poll sluiten"}
          sub={closed ? "Dan kan iedereen weer kiezen" : "Iedereen kan nog kijken, niemand meer kiezen"}
          disabled={close.isPending}
          onClick={() => close.mutate(!closed, {
            onSuccess: () => {
              toast("success", closed ? "De ticket poll is weer open." : "De ticket poll is gesloten.");
              onDone();
            },
            onError: (e) => toast("error", errorText(e, "Dat lukte niet. Probeer het opnieuw.")),
          })}
        />
        <SheetRow title="Tickets zijn gekocht" sub="Zeg wie ze kocht. Daarna kan niemand meer kiezen" expanded={open} onClick={() => setOpen((v) => !v)}>
          {open && (
            <div className="space-y-4 px-5 pb-5 pt-1">
              <div>
                <span className="field-label">Wie heeft ze gekocht?</span>
                <NamePicker options={users.map((u) => u.name)} value={buyer} onChange={setBuyer} placeholder="Kies de koper…" invalid={tried && !buyer} />
                {tried && !buyer && <p className="field-error" role="alert">Kies wie de tickets gekocht heeft.</p>}
              </div>
              <div>
                <span className="field-label">Welk ticket is het?</span>
                <div className="flex flex-wrap gap-2">
                  {poll.options.map((o: TicketPollOption) => (
                    <button key={o.id} type="button" onClick={() => setOptionId(o.id)} aria-pressed={optionId === o.id} className={`chip ${optionId === o.id ? "chip-on" : "chip-off"}`}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
              <Button className="w-full" onClick={submit} loading={bought.isPending}>Opslaan</Button>
            </div>
          )}
        </SheetRow>
      </SheetRows>
      <DeleteVote onDelete={() => void throwAway()} />
    </div>
  );
}

function DeleteVote({ onDelete }: { onDelete: () => void }) {
  return <SheetDanger label="Poll verwijderen" title="Poll verwijderen?" message="Alle stemmen gaan verloren." onConfirm={onDelete} />;
}

/** After the tickets are bought: who bought which ticket, and the vote is out of the way. Admins can still throw it away. */
export function TicketBoughtView({ trip, poll }: { trip: Trip; poll: TicketPoll }) {
  const { me, myNames } = useMyNames();
  const { data: users = [] } = useUsers();
  const remove = useDeleteTicketPoll(trip.id);
  const option = poll.options.find((o) => o.id === poll.chosen_option);
  const mine = choiceLabel(poll, myTicketChoice(poll, myNames));
  const buyer = poll.buyer ? groupPeople([poll.buyer], users)[0]?.name ?? poll.buyer : null;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[15px] font-semibold text-ink">Gekocht door {buyer}</p>
        {option && (
          <p className="mt-0.5 text-[13px] text-ink-2">
            {option.label}
            {option.price > 0 && ` · ${formatAmount(option.price)} per ticket`}
          </p>
        )}
        {mine && <p className="mt-0.5 text-[13px] text-ink-2">Jij koos: {mine}</p>}
      </div>
      <TicketBars tally={tallyTicketPoll(poll, users)} myChoice={myTicketChoice(poll, myNames)} />
      <p className="text-[15px] leading-relaxed text-ink-2">Betalen regel je met {buyer ?? "de koper"} via Financiën.</p>
      {me?.is_admin && <DeleteVote onDelete={() => remove.mutate()} />}
    </div>
  );
}

interface DraftOption {
  key: number;
  /** Of a ticket that is in the vote already. */
  id?: string;
  label: string;
  price: string;
}

/** The tickets of a vote: a name and a price each, to start one with or to change it while people vote. */
function TicketOptionsForm({ initial, submitLabel, loading, onSubmit }: {
  initial: { id?: string; label: string; price: number }[];
  submitLabel: string;
  loading: boolean;
  onSubmit: (options: { id?: string; label: string; price: number }[]) => Promise<void>;
}) {
  const [options, setOptions] = useState<DraftOption[]>(() => initial.map((o, i) => ({ key: i, id: o.id, label: o.label, price: String(o.price).replace(".", ",") })));
  const [counter, setCounter] = useState(options.length);
  const [tried, setTried] = useState(false);

  const update = (key: number, patch: Partial<DraftOption>) => setOptions((all) => all.map((o) => (o.key === key ? { ...o, ...patch } : o)));
  const badPrice = options.some((o) => parsePrice(o.price) === null);
  const ready = options.length > 0 && !badPrice && options.every((o) => o.label.trim());

  async function submit() {
    if (!ready) { setTried(true); return; }
    await onSubmit(options.map((o) => ({ ...(o.id ? { id: o.id } : {}), label: o.label.trim(), price: parsePrice(o.price) ?? 0 })));
  }

  return (
    <div className="space-y-3">
      {options.map((o) => (
        <div key={o.key} className="flex items-center gap-2">
          <input
            className="input-field min-w-0 flex-1"
            value={o.label}
            onChange={(e) => update(o.key, { label: e.target.value })}
            placeholder="Bijvoorbeeld za + zo"
            aria-label="Naam van het ticket"
            maxLength={60}
          />
          <input
            className="input-field w-24 shrink-0"
            value={o.price}
            onChange={(e) => update(o.key, { price: e.target.value })}
            placeholder="€"
            inputMode="decimal"
            aria-label="Prijs in euro"
            aria-invalid={parsePrice(o.price) === null}
          />
          <button type="button" className="icon-btn shrink-0" aria-label="Ticket weghalen" onClick={() => setOptions((all) => all.filter((x) => x.key !== o.key))}>
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      {badPrice && <p role="alert" className="text-[12.5px] text-bad">Vul de prijs in als bedrag, zoals 85 of 85,50.</p>}
      {tried && !badPrice && !ready && <p role="alert" className="field-error">{options.length === 0 ? "Voeg minstens één ticket toe." : "Geef elk ticket een naam."}</p>}
      {options.length < 8 && (
        <button
          type="button"
          className="btn-soft btn-compact w-full px-3.5"
          onClick={() => {
            setOptions((all) => [...all, { key: counter, label: "", price: "" }]);
            setCounter((c) => c + 1);
          }}
        >
          <Plus size={14} /> Nog een ticketsoort
        </button>
      )}
      <Button className="w-full" onClick={submit} loading={loading}>{submitLabel}</Button>
    </div>
  );
}

/** Admins only: start a vote. The tickets of the event are filled in already and can be changed. */
export function StartTicketVote({ trip }: { trip: Trip }) {
  const open = useOpenTicketPoll(trip.id);

  async function start(options: { label: string; price: number }[]) {
    try {
      await open.mutateAsync(options);
      toast("success", "De ticket poll is geopend.");
    } catch (e) {
      toast("error", errorText(e, "Kon de poll niet openen. Probeer opnieuw."));
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-relaxed text-ink-2">
        Laat iedereen stemmen welk ticket ze willen, bijvoorbeeld alleen zaterdag of het hele weekend.
      </p>
      <TicketOptionsForm
        initial={(tripInfo(trip).ticket_types ?? []).map((t) => ({ label: t.title, price: t.price }))}
        submitLabel="Poll openen"
        loading={open.isPending}
        onSubmit={start}
      />
    </div>
  );
}

/** Admins only, while people vote: other names and prices, a ticket more or less. Votes stay with their ticket. */
function EditTickets({ trip, poll, onDone }: { trip: Trip; poll: TicketPoll; onDone: () => void }) {
  const { data: users = [] } = useUsers();
  const edit = useEditTicketOptions(trip.id);

  async function save(options: { id?: string; label: string; price: number }[]) {
    const gone = tallyTicketPoll(poll, users).options.filter((o) => o.people.length > 0 && !options.some((x) => x.id === o.option.id));
    if (gone.length > 0) {
      const people = gone.flatMap((o) => o.people.map((p) => p.name));
      const sure = await askConfirm({
        title: `${joinNames(gone.map((o) => o.option.label))} weghalen?`,
        message: `${joinNames(people)} ${people.length === 1 ? "koos dit en moet" : "kozen dit en moeten"} opnieuw kiezen. Daar gaat een bericht over uit.`,
        confirmLabel: "Weghalen",
        cancelLabel: "Annuleren",
        destructive: true,
      });
      if (!sure) return;
    }
    try {
      await edit.mutateAsync(options);
      toast("success", "De tickets zijn aangepast.");
      onDone();
    } catch (e) {
      toast("error", errorText(e, "De tickets zijn niet aangepast. Probeer opnieuw."));
    }
  }

  return (
    <div className="space-y-3 px-5 pb-5 pt-1">
      <p className="text-[13px] leading-relaxed text-ink-2">Wie al koos, houdt die keuze en krijgt een bericht als dat ticket verandert.</p>
      <TicketOptionsForm initial={poll.options} submitLabel="Opslaan" loading={edit.isPending} onSubmit={save} />
    </div>
  );
}
