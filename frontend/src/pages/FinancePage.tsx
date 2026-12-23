import { Segmented } from "../components/common/Segmented";
import { LoadFailed } from "../components/common/LoadFailed";
import { useEffect, useState, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { Wallet, Plus, ArrowDownLeft, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { Button } from "../components/common/Button";
import { EmptyState } from "../components/common/EmptyState";
import { ExpenseCard } from "../components/finance/ExpenseCard";
import { CreateExpenseDrawer } from "../components/finance/CreateExpenseDrawer";
import { clearExpenseDraft, loadExpenseDraft } from "../utils/expenseDraft";
import { SharedLinkSheet, sharedPaymentDetails, sharedPaymentLink, type SharedDetails } from "../components/finance/SharedLinkSheet";
import { ExpenseDetailDrawer } from "../components/finance/ExpenseDetailDrawer";
import { SettleUpCard, type SettleTarget } from "../components/finance/SettleUpCard";
import { SettlementDrawer } from "../components/finance/SettlementDrawer";
import { RideCostsCard } from "../components/finance/RideCostsCard";
import { useIsViewer } from "../hooks/useIsViewer";
import { useSettleUp } from "../hooks/useSettlements";
import { useExpenses } from "../hooks/useExpenses";
import { useMyNames, useUsers } from "../hooks/useUsers";
import { useCalendar } from "../hooks/useCalendar";
import { concernsMember } from "../utils/expenses";
import { buildTrip, tripIdOf, type Trip } from "../utils/trips";
import { formatAmount } from "../utils/format";
import { personalBalance, settleTotals } from "../utils/finance";
import { listContainer } from "../utils/motion";
import type { Expense } from "../types";

export function FinancePage() {
  const viewer = useIsViewer();
  // A new expense that was being filled in when the page was thrown away (the camera was in front) opens again.
  const [createOpen, setCreateOpen]           = useState(() => loadExpenseDraft() !== null);
  const [detailExpenseId, setDetailExpenseId] = useState<string | null>(null);
  // Leaving the page on purpose throws the draft away; only a reload brings it back.
  useEffect(() => clearExpenseDraft, []);
  // Hub › Voor jou links here with `?expense=<id>` to open that expense directly.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedExpenseId = searchParams.get("expense");
  // `?trip=<tripId>` limits everything below to one trip; `?trip=none` to unlinked expenses.
  const tripFilter = searchParams.get("trip");
  // `?settle=<id>` (from a Discord DM or the Hub) opens that settlement.
  const linkedSettlementId = searchParams.get("settle");
  const [settleTarget, setSettleTarget] = useState<SettleTarget | null>(null);

  // A link shared into the app from the phone's share menu (see `share_target` in the manifest).
  const incomingLink = sharedPaymentLink(searchParams);
  /** The shared link on its way into one of the two forms. */
  const [linkToUse, setLinkToUse] = useState<string | undefined>();
  const incomingDetails = sharedPaymentDetails(searchParams);
  /** The amount and reason shared with that link, for a new expense. */
  const [detailsToUse, setDetailsToUse] = useState<SharedDetails>();

  function dismissShared() {
    const params = new URLSearchParams(searchParams);
    for (const key of ["share_url", "share_text", "share_title"]) params.delete(key);
    setSearchParams(params, { replace: true });
  }

  const { data: allExpenses = [], isLoading, isError, refetch } = useExpenses();
  const { data: events = [] } = useCalendar();

  // Trips that have at least one expense, newest trip first.
  const { tripOptions, tripOfExpense } = useMemo(() => {
    const tripOfExpense = new Map<string, Trip>();
    const trips = new Map<string, Trip>();
    for (const exp of allExpenses) {
      const ev = exp.linked_event_id ? events.find((e) => e.id === exp.linked_event_id) : undefined;
      if (!ev) continue;
      const id = tripIdOf(ev);
      const trip = trips.get(id) ?? buildTrip(events, id);
      if (!trip) continue;
      trips.set(id, trip);
      tripOfExpense.set(exp.id, trip);
    }
    const tripOptions = [...trips.values()].sort((a, b) => b.days[0].date.getTime() - a.days[0].date.getTime());
    return { tripOptions, tripOfExpense };
  }, [allExpenses, events]);

  const hasUnlinked = allExpenses.some((e) => !tripOfExpense.has(e.id));
  const selectedTrip = tripOptions.find((t) => t.id === tripFilter) ?? (tripFilter ? buildTrip(events, tripFilter) : null);
  const expenses = tripFilter === "none"
    ? allExpenses.filter((e) => !tripOfExpense.has(e.id))
    : selectedTrip
      ? allExpenses.filter((e) => tripOfExpense.get(e.id)?.id === selectedTrip.id)
      : allExpenses;

  function setTripFilter(next: string | null) {
    const params = new URLSearchParams(searchParams);
    if (next) params.set("trip", next);
    else params.delete("trip");
    setSearchParams(params, { replace: true });
  }
  const openExpenseId = detailExpenseId ?? linkedExpenseId;
  const detailExpense: Expense | null = allExpenses.find((e) => e.id === openExpenseId) ?? null;

  function openExpense(id: string) {
    setDetailExpenseId(id);
  }

  function closeExpense() {
    setDetailExpenseId(null);
    if (linkedExpenseId) {
      const params = new URLSearchParams(searchParams);
      params.delete("expense");
      setSearchParams(params, { replace: true });
    }
  }
  const { data: users    = [] }            = useUsers();
  const { me, myNames }                    = useMyNames();
  const { data: settleUp }                 = useSettleUp();

  const linkedSettlement = settleUp?.settlements.find((s) => s.id === linkedSettlementId);
  // `?with=<memberId>` (from the Hub) opens what you still owe that member.
  const linkedMemberId = searchParams.get("with");
  const linkedItem = settleUp?.items.find((i) => i.counterparty_id === linkedMemberId && i.direction === "i_owe");
  const openSettleTarget: SettleTarget | null =
    settleTarget ??
    (linkedSettlement ? { kind: "settlement", settlement: linkedSettlement } : linkedItem ? { kind: "item", item: linkedItem } : null);

  function closeSettlement() {
    setSettleTarget(null);
    if (linkedSettlementId || linkedMemberId) {
      const params = new URLSearchParams(searchParams);
      params.delete("settle");
      params.delete("with");
      setSearchParams(params, { replace: true });
    }
  }

  const myName = me?.name;

  // ── Which expenses are listed ─────────────────────────────────
  // The member's own unless they ask for everyone's. The balance is personal and the totals are the group's either way.
  const onlyMine = !viewer && searchParams.get("who") !== "all";
  const showWho = !viewer && allExpenses.length > 0;
  const listed = useMemo(
    () => (onlyMine ? expenses.filter((e) => concernsMember(e, myNames, tripOfExpense.get(e.id)?.participants)) : expenses),
    [onlyMine, expenses, myNames, tripOfExpense],
  );
  function setWho(who: "mine" | "all") {
    const params = new URLSearchParams(searchParams);
    if (who === "all") params.set("who", "all");
    else params.delete("who");
    setSearchParams(params, { replace: true });
  }

  // ── Personal balance ─────────────────────────────────────────
  // By any of the member's own names: after a rename their old expenses and shares still carry the old one.
  // For everything together these are the amounts of Afrekenen below, so the two always agree; for one trip they are
  // that trip's own shares, as a payment covers more than one trip.
  const { iOwe, othersOweMe } = useMemo(() => {
    const totals = tripFilter ? null : settleTotals(settleUp, me?.id);
    return totals ? { iOwe: totals.pay, othersOweMe: totals.get } : personalBalance(expenses, myNames);
  }, [tripFilter, settleUp, me?.id, expenses, myNames]);

  const allSettled = iOwe < 0.01 && othersOweMe < 0.01;

  // ── Loading ───────────────────────────────────────────────────
  if (isError && allExpenses.length === 0) return <LoadFailed onRetry={() => void refetch()} />;
  if (isLoading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card-surface h-24 animate-pulse" />
        ))}
      </div>
    );
  }

  const openTotal = iOwe + othersOweMe;
  // What you have to do comes first: one net amount hid that you still had to pay somebody.
  const mustPay = iOwe >= 0.01;

  return (
    <div className="space-y-5 pb-20 md:pb-0">

      {/* ── Filters: one row. Whose expenses, then which event ─────── */}
      <div className={`items-center gap-3 ${showWho || tripOptions.length > 0 || selectedTrip ? "flex" : "hidden"}`}>
        {(showWho || tripOptions.length > 0 || selectedTrip) && (
          <div
            role="group"
            aria-label="Filters"
            className="-mx-4 flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-4 md:mx-0 md:px-0 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {showWho && (
              <>
                {/* Whose expenses are listed is one choice of two, so it is a switch between two, not a chip that looks like the trip filters. */}
                <Segmented
                  label="Welke uitgaven"
                  value={onlyMine ? "mine" : "all"}
                  onChange={setWho}
                  options={[{ value: "mine", label: "Van mij" }, { value: "all", label: "Van iedereen" }]}
                  className="shrink-0"
                />
                {(tripOptions.length > 0 || selectedTrip) && <span aria-hidden className="mx-1 w-px shrink-0 self-stretch bg-line" />}
              </>
            )}
            {(tripOptions.length > 0 || selectedTrip) && [
              { id: null, label: "Alles" },
              ...(selectedTrip && !tripOptions.some((t) => t.id === selectedTrip.id) ? [selectedTrip] : []),
              ...tripOptions,
              ...(hasUnlinked ? [{ id: "none", label: "Zonder evenement" }] : []),
            ].map((opt) => {
              const id = opt.id;
              const label = "title" in opt ? opt.title : opt.label;
              const active = (tripFilter ?? null) === id || (!!selectedTrip && selectedTrip.id === id);
              return (
                <button
                  key={id ?? "all"}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTripFilter(id)}
                  className={`chip ${active ? "chip-on" : "chip-off"}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Below xl everything is one column: what you owe, then Afrekenen (the thing to do about it), the ride costs,
          the expenses and last the group's totals. From xl the cards sit under the balance, the list beside them. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] xl:items-start xl:gap-[22px]">
        <div className="contents xl:block xl:space-y-5">
          {/* ── Personal balance ─────────────────────────────── */}
          <motion.section initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="card-surface order-1 overflow-hidden xl:order-none">
            <div className="flex items-center gap-2 px-4 pb-2 pt-4">
              <Wallet size={14} className="shrink-0 text-ink-3" />
              <p className="section-label truncate">
                {myName ? "Jouw saldo" : "Groepssaldo"}
                {selectedTrip ? ` · ${selectedTrip.title}` : tripFilter === "none" ? " · zonder evenement" : ""}
              </p>
            </div>

            {allSettled ? (
              <div className="flex items-center gap-3 px-4 pb-[18px] pt-1">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg pill-ok">
                  <CheckCircle2 size={20} />
                </span>
                <div>
                  <p className="font-display text-[24px] font-extrabold uppercase leading-none text-ink">Alles betaald</p>
                  <p className="mt-1 text-[13px] text-ink-2">Geen openstaande bedragen</p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 px-4 pb-[18px]">
                <p className={`font-mono text-[32px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${mustPay ? "text-bad" : "text-ok"}`}>
                  {formatAmount(mustPay ? iOwe : othersOweMe)}
                </p>
                <p className="text-[13px] text-ink-2">{mustPay ? "moet je nog betalen" : "krijg je nog"}</p>

                <div className="mt-2 flex h-2.5 gap-[3px] overflow-hidden rounded-full bg-sunken" aria-hidden>
                  {othersOweMe > 0.01 && (
                    <div className="h-full bg-ok-fill" style={{ width: `${(othersOweMe / openTotal) * 100}%` }} />
                  )}
                  {iOwe > 0.01 && (
                    <div className="h-full bg-bad-fill" style={{ width: `${(iOwe / openTotal) * 100}%` }} />
                  )}
                </div>
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-[12px] tabular-nums text-ink-2">
                  <span className="inline-flex items-center gap-1.5">
                    <ArrowDownLeft size={14} className="text-ok" />
                    Te ontvangen <b className="font-mono font-semibold text-ink">{formatAmount(othersOweMe)}</b>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ArrowUpRight size={14} className="text-bad" />
                    Te betalen <b className="font-mono font-semibold text-ink">{formatAmount(iOwe)}</b>
                  </span>
                </div>
              </div>
            )}
            {/* On a phone the list (and its button) comes after Afrekenen and Ritkosten: adding a cost is here too. */}
            {!viewer && (
              <div className="px-4 pb-4 xl:hidden">
                <Button className="w-full" onClick={() => setCreateOpen(true)}>
                  <Plus size={16} />
                  Uitgave toevoegen
                </Button>
              </div>
            )}
          </motion.section>

          {/* ── Settle up (across all trips) ─────────────────── */}
          <SettleUpCard overview={settleUp} users={users} meId={me?.id} onOpen={setSettleTarget} filtered={!!tripFilter} className="order-2 xl:order-none" />

          {/* ── Ritkosten: what passengers owe the driver ────── */}
          <RideCostsCard tripFilter={tripFilter} className="order-3 xl:order-none" />
        </div>

        {/* ── Expense list ─────────────────────────────────────── */}
        <div className="order-4 space-y-3 xl:order-none">
        <div className="flex items-center justify-between gap-3">
          <p className="section-label flex items-center gap-2">
            Uitgaven
            {listed.length > 0 && <span className="font-mono text-[12px] tabular-nums text-ink-3">{listed.length}</span>}
          </p>
          {!viewer && (
            <Button size="sm" className="max-xl:hidden" onClick={() => setCreateOpen(true)}>
              <Plus size={14} />
              Uitgave toevoegen
            </Button>
          )}
        </div>
        {listed.length === 0 ? (
          <div className="card-surface">
            <EmptyState
              icon={<Wallet size={22} />}
              title={expenses.length > 0 ? "Geen uitgaven van jou" : "Geen uitgaven"}
              description={
                expenses.length > 0
                  ? "Kies \"Van iedereen\" bovenaan om de uitgaven van de groep te zien."
                  : selectedTrip
                  ? `Nog geen uitgaven voor ${selectedTrip.title}.`
                  : viewer ? "Er zijn nog geen uitgaven." : "Voeg de eerste groepsuitgave toe."
              }
            />
          </div>
        ) : (
          <motion.div
            className="card-surface divide-y divide-line overflow-hidden"
            variants={listContainer}
            initial="hidden"
            animate="show"
          >
            {listed.map((expense) => (
              <ExpenseCard
                key={expense.id}
                expense={expense}
                users={users}
                myNames={myNames}
                onClick={() => openExpense(expense.id)}
                tripTitle={selectedTrip ? undefined : tripOfExpense.get(expense.id)?.title}
              />
            ))}
          </motion.div>
        )}
        </div>
      </div>

      {/* ── Drawers ───────────────────────────────────────────── */}
      <SharedLinkSheet
        link={viewer ? null : incomingLink}
        details={incomingDetails}
        onClose={dismissShared}
        owesMe={settleUp?.items.filter((i) => i.direction === "owes_me" && !i.blocked_by_settlement) ?? []}
        onNewExpense={() => { setLinkToUse(incomingLink!); setDetailsToUse(incomingDetails); dismissShared(); setCreateOpen(true); }}
        onRequest={(item) => { setLinkToUse(incomingLink!); dismissShared(); setSettleTarget({ kind: "item", item }); }}
      />
      <CreateExpenseDrawer
        initialPaymentUrl={linkToUse}
        initialDetails={detailsToUse}
        open={createOpen}
        onClose={() => { setCreateOpen(false); setLinkToUse(undefined); setDetailsToUse(undefined); }}
        me={myName}
        defaultEventId={selectedTrip?.days[0].ev.id}
      />
      <ExpenseDetailDrawer
        expense={detailExpense}
        onClose={closeExpense}
        users={users}
        myNames={myNames}
        settlementIds={settleUp?.settlements.map((s) => s.id) ?? []}
        onOpenSettlement={(id) => {
          const settlement = settleUp?.settlements.find((s) => s.id === id);
          if (settlement) setSettleTarget({ kind: "settlement", settlement });
        }}
      />
      <SettlementDrawer
        initialRequestUrl={linkToUse}
        target={openSettleTarget}
        onClose={() => { closeSettlement(); setLinkToUse(undefined); }}
        users={users}
        meId={me?.id}
      />
    </div>
  );
}
