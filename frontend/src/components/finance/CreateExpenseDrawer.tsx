import { errorText } from "../../utils/errorText";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SharedDetails } from "./SharedLinkSheet";
import { ShareTip } from "./ShareTip";
import { TicketImport } from "./TicketImport";
import { addOrderCosts } from "../../utils/ticketShares";
import type { TicketBill } from "../../utils/ticketShares";
import { buildTrip, tripPeople, type Trip } from "../../utils/trips";
import { ParticipantsField } from "./ParticipantsField";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { X, Plus } from "lucide-react";
import { TripSheet } from "../trip/TripSheet";
import { joinNames } from "../../utils/rooms";
import { ClosedRow } from "../trip/ClosedRow";
import { Segmented } from "../common/Segmented";
import { SheetRows } from "../trip/SheetRow";
import { Button } from "../common/Button";
import { CurrencySelect } from "../common/CurrencySelect";
import { NamePicker } from "../common/NamePicker";
import { EventPicker } from "../common/EventPicker";
import { useCalendar } from "../../hooks/useCalendar";
import { ReceiptEditor, filledRows, rowAmount, type ReceiptRow } from "./ReceiptEditor";
import { UserAvatar } from "../common/UserAvatar";
import { useCreateExpense, useUpdateExpense } from "../../hooks/useExpenses";
import { useUsers, useActingPermissions } from "../../hooks/useUsers";
import { todayKey } from "../../utils/date";
import { BAD_PRICE, parsePrice, priceText } from "../../utils/price";
import { formatAmount, formatDayShort } from "../../utils/format";
import { closestEventId } from "../../utils/closestEvent";
import { toast } from "../../store/toast.store";
import { fullLink, paymentLinkProblem } from "../../utils/paymentLink";
import { clearExpenseDraft, loadExpenseDraft, saveExpenseDraft } from "../../utils/expenseDraft";
import type { CreateExpenseShareInput, Expense, User } from "../../types";

// ── Form schema ───────────────────────────────────────────────────────────────
const schema = z.object({
  paid_by:     z.string().min(1, "Verplicht"),
  // Typed text, or a number that was filled in for you.
  amount:      z.preprocess((v) => (typeof v === "string" ? parsePrice(v) ?? NaN : v), z.number({ invalid_type_error: BAD_PRICE, required_error: BAD_PRICE }).positive("Vul dit nog in.")),
  currency:    z.string().min(1),
  description: z.string().min(1, "Verplicht"),
  date:        z.string().min(1, "Verplicht"),
  linked_event_id: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

/** An amount in the form is what is in its field: text ("22,50"). It is a number once it is checked. */
const asField = (amount: number) => priceText(amount) as unknown as number;

const ERR = "field-error";

type SplitMode = "gelijk" | "vast" | "handmatig" | "zelf";

/** Four ways to split, each with the one line that says what it does: four bare words meant nothing to anybody. */
const SPLIT_MODES: { id: SplitMode; label: string; hint: string }[] = [
  { id: "gelijk",    label: "Gelijk verdelen",         hint: "Iedereen betaalt hetzelfde deel van het totaal" },
  { id: "vast",      label: "Vast bedrag per persoon", hint: "Bijv. € 15 per kaartje" },
  { id: "handmatig", label: "Per persoon invullen",    hint: "Jij vult in wie hoeveel betaalt" },
  { id: "zelf",      label: "Iedereen kiest zelf",     hint: "Ieder vult later in wat van hen was, bijv. van een bon" },
];

const SL = "field-label";

// ── Main component ────────────────────────────────────────────────────────────
interface Props {
  open: boolean;
  onClose: () => void;
  me: string | undefined;
  /** Preselected event day — e.g. the first day of the trip Financiën is filtered to. */
  defaultEventId?: string;
  /** The expense to change; without it the form adds a new one. */
  expense?: Expense;
  /** A payment link shared into the app, to start the new expense with. */
  initialPaymentUrl?: string;
  /** The amount and reason that came with that link. */
  initialDetails?: SharedDetails;
  /** The delete row of an existing expense, last in the form. */
  danger?: ReactNode;
}

export function CreateExpenseDrawer({ open, onClose, me, defaultEventId, expense, initialPaymentUrl, initialDetails, danger }: Props) {
  const { data: users = [] } = useUsers();
  const { actable } = useActingPermissions();
  const { data: events = [] } = useCalendar();
  const userNames = users.map((u: User) => u.name);
  // What a new expense most likely belongs to, when the page isn't already filtered to a trip.
  const closestEvent = useMemo(() => closestEventId(events), [events]);

  const createMutation = useCreateExpense();
  const updateMutation = useUpdateExpense();
  // Once someone else has paid (or said so), the backend only takes a change of the text, date and event.
  const moneyFixed = !!expense?.shares.some((s) => s.participant !== expense.paid_by && s.status !== "pending");

  // The amounts of a bill people fill in themselves follow their own rules, which the backend checks.
  const locked = moneyFixed && !expense?.open_split;

  // ── Split state ───────────────────────────────────────────────
  const [splitMode, setSplitMode]             = useState<SplitMode>("gelijk");
  // gelijk / vast
  const [splitParticipants, setSplitParticipants] = useState<string[]>([]);
  const [fixedAmountStr, setFixedAmountStr]       = useState("");
  // handmatig
  const [manualRows, setManualRows]           = useState<{ participant: string; amount: number }[]>([]);
  const [manualName, setManualName]           = useState("");
  const [manualAmountStr, setManualAmountStr] = useState("");
  // Set by the ticket import: the rows are then ticket prices, and the order costs come on top.
  const [fromTickets, setFromTickets]         = useState(false);
  const [orderCostsStr, setOrderCostsStr]     = useState("");
  const [paymentUrl, setPaymentUrl]           = useState("");
  const [receiptUrl, setReceiptUrl]           = useState("");
  const [receiptRows, setReceiptRows]         = useState<ReceiptRow[]>([]);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  /** What the receipt filled in: another photo may replace that, never what somebody typed. */
  const fromReceipt = useRef<{ amount?: number; description?: string; date?: string }>({});
  /** The camera is in front: the phone may throw the page away behind it, so the form is kept although nothing is in it yet. */
  const [cameraOpen, setCameraOpen]           = useState(false);
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") setCameraOpen(false); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);
  /** Picked by hand or brought back: the event is no longer ours to fill in. */
  const eventFixed = useRef(false);
  /** A closed form's photo may still be on its way: the next form starts with a fresh editor. */
  const [formNo, setFormNo]                   = useState(0);
  /** The row that is open; the others show their answer. */
  const [row, setRow]                         = useState<string | null>(null);
  const toggleRow = (key: string) => setRow((now) => (now === key ? null : key));
  /** "Uitgave opslaan" was pressed too early: from then on the footer says what is missing. */
  const [tried, setTried]                     = useState(false);
  const [eventChosen, setEventChosen]         = useState(false);
  /** Brought back after a reload: typed before, so closing asks first although nothing was typed since. */
  const [fromDraft, setFromDraft]             = useState(false);
  // The people are filled in from the event until somebody picks them by hand.
  const participantsTouched = useRef(false);
  const pickParticipants = (names: string[]) => {
    participantsTouched.current = true;
    setSplitParticipants(names);
  };

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      date:     todayKey(),
      currency: "EUR",
      paid_by:  me ?? "",
      linked_event_id: defaultEventId ?? "",
    },
  });

  // The drawer stays mounted, so pick up the trip filter (or else the nearest event) each time it opens.
  useEffect(() => {
    if (open && !expense && !eventFixed.current) setValue("linked_event_id", defaultEventId ?? closestEvent ?? "");
  }, [open, expense, defaultEventId, closestEvent, setValue]);

  // A form that was open when the page was thrown away (the camera was in front) comes back as it was.
  const restored = useRef(false);
  useEffect(() => {
    if (!open || expense || restored.current) return;
    restored.current = true;
    const draft = loadExpenseDraft();
    if (!draft) return;
    setFromDraft(true);
    eventFixed.current = !!draft.form.linked_event_id;
    if (draft.cameraOpen && !draft.receiptUrl) toast("info", "Je telefoon heeft de app opnieuw geladen, dus de foto is er niet bij. Maak hem opnieuw, of kies hem uit je galerij.");
    reset(draft.form as FormValues);
    setSplitMode(draft.splitMode as SplitMode);
    setSplitParticipants(draft.splitParticipants);
    participantsTouched.current = draft.splitParticipants.length > 0;
    setFixedAmountStr(draft.fixedAmountStr);
    setManualRows(draft.manualRows);
    setFromTickets(!!draft.fromTickets);
    setOrderCostsStr(draft.orderCostsStr ?? "");
    setPaymentUrl(draft.paymentUrl);
    setReceiptUrl(draft.receiptUrl);
    setReceiptRows(draft.receiptRows.map((r) => ({ ...r, id: r.id ?? "" })) as ReceiptRow[]);
  }, [open, expense, reset]);

  // After the draft, so what was just shared wins over what was left in the form.
  useEffect(() => {
    if (!open) return;
    if (initialPaymentUrl) {
      setPaymentUrl(initialPaymentUrl);
    }
    if (initialDetails?.amount) {
      setValue("amount", asField(initialDetails.amount));
      setValue("currency", "EUR");
    }
    if (initialDetails?.description) setValue("description", initialDetails.description);
  }, [open, initialPaymentUrl, initialDetails, setValue]);

  // Editing starts from the expense as it is; the split as typed amounts, which is what it is stored as.
  useEffect(() => {
    if (!open || !expense) return;
    reset({
      description: expense.description,
      amount: asField(expense.amount),
      currency: expense.currency,
      date: expense.date.slice(0, 10),
      paid_by: expense.paid_by,
      linked_event_id: expense.linked_event_id ?? "",
    });
    // Stored as amounts. All the same, but for the odd cent, it was an equal split and opens as one.
    const cents = expense.shares.map((x) => Math.round(x.amount * 100));
    const even = cents.length > 1 && Math.max(...cents) - Math.min(...cents) <= 1 && expense.shares.every((x) => users.some((u) => u.name === x.participant));
    setSplitMode(expense.open_split ? "zelf" : even ? "gelijk" : "handmatig");
    participantsTouched.current = true;
    setSplitParticipants(expense.shares.map((x) => x.participant));
    setPaymentUrl(expense.payment_url ?? "");
    setReceiptUrl(expense.receipt_url ?? "");
    setReceiptRows((expense.receipt_items ?? []).map((i) => ({ id: i.id, label: i.label, amount: priceText(i.amount) })));
    setManualRows(expense.shares.map((s) => ({ participant: s.participant, amount: s.amount })));
    // Only when it opens: a refetch of the list must not throw away what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expense?.id, reset]);

  // An expense for an event somebody chose is almost always shared by the people who went: start with them. When the
  // event is only our guess (the nearest one), start with whoever fills it in, so nobody is billed without being picked.
  const linkedEventId = watch("linked_event_id");
  const linkedTrip = useMemo(() => {
    const day = events.find((e) => e.id === linkedEventId);
    return day ? buildTrip(events, day.multi_day_id || day.id) : null;
  }, [events, linkedEventId]);
  const guessedEvent = !eventChosen && !defaultEventId;
  const tripNames = useMemo(
    () => (linkedTrip ? tripPeople(linkedTrip, users).map((p) => p.name).filter((n) => userNames.includes(n)) : []),
    // userNames is rebuilt every render; users is what it comes from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linkedTrip, users],
  );
  useEffect(() => {
    if (!open || expense || participantsTouched.current) return;
    setSplitParticipants(guessedEvent ? (me ? [me] : []) : tripNames);
  }, [open, expense, tripNames, guessedEvent, me]);

  const totalAmount = parsePrice(String(watch("amount") ?? "")) ?? 0;
  const currency    = watch("currency") || "EUR";
  const totalRef    = useRef(totalAmount);
  totalRef.current  = totalAmount;

  // Kept on every change while a new expense is open (the form's own values are read here, so a typed letter counts).
  const formValues = watch();
  useEffect(() => {
    if (!open || expense) return;
    saveExpenseDraft({
      form: formValues, splitMode, splitParticipants, fixedAmountStr, manualRows, fromTickets, orderCostsStr, paymentUrl, receiptUrl,
      receiptRows, cameraOpen,
    });
  });

  // ── Computed shares ───────────────────────────────────────────
  const orderCosts = fromTickets ? parsePrice(orderCostsStr) ?? 0 : 0;
  // With ticket prices the total follows from them: a person taken off or added, or order costs typed, moves it.
  const ticketTotal = Math.round((manualRows.reduce((s, r) => s + r.amount, 0) + orderCosts) * 100) / 100;
  useEffect(() => {
    if (open && fromTickets && splitMode === "handmatig") setValue("amount", asField(ticketTotal), { shouldValidate: true });
  }, [open, fromTickets, splitMode, ticketTotal, setValue]);

  function buildShares(): CreateExpenseShareInput[] {
    if (splitMode === "gelijk") {
      if (splitParticipants.length === 0) return [];
      // Nothing about the money changed: then the odd cent stays with who had it, or a partly paid bill is refused.
      if (expense && !expense.open_split && watch("paid_by") === expense.paid_by && Math.round(totalAmount * 100) === Math.round(expense.amount * 100)
        && splitParticipants.length === expense.shares.length && expense.shares.every((s) => splitParticipants.includes(s.participant))) {
        return expense.shares.map((s) => ({ participant: s.participant, amount: s.amount }));
      }
      // Split in whole cents so the shares add up to the total exactly; any
      // leftover cents go to the payer first, so everyone else pays the even amount.
      const cents = Math.round(totalAmount * 100);
      const base  = Math.floor(cents / splitParticipants.length);
      let extra   = cents - base * splitParticipants.length;
      const payer = watch("paid_by");
      const order = [...splitParticipants].sort((a, b) => Number(b === payer) - Number(a === payer));
      const amountOf = new Map(order.map((p) => [p, base + (extra-- > 0 ? 1 : 0)]));
      return splitParticipants.map((p) => ({ participant: p, amount: amountOf.get(p)! / 100 }));
    }
    if (splitMode === "vast") {
      const fixed = parsePrice(fixedAmountStr);
      if (splitParticipants.length === 0 || !fixed) return [];
      return splitParticipants.map((p) => ({ participant: p, amount: fixed }));
    }
    return splitMode === "zelf" ? [] : addOrderCosts(manualRows, orderCosts, watch("paid_by"));
  }

  const shares     = buildShares();
  const sharesSum  = shares.reduce((s, r) => s + r.amount, 0);
  const remaining  = Math.round((totalAmount - sharesSum) * 100) / 100;
  // The shares have to be the whole bill, to the cent — settling up works from them.
  const splitMatches = Math.round(sharesSum * 100) === Math.round(totalAmount * 100);
  const open_split   = splitMode === "zelf";
  // People already typed what was theirs: the backend takes a photo then, but no lines.
  const amountsTyped = !!expense?.open_split && !expense.receipt_items?.length && expense.shares.length > 0;
  const linkProblem  = paymentLinkProblem(paymentUrl);
  const receiptSum   = open_split ? filledRows(receiptRows).reduce((s, r) => s + Math.round(rowAmount(r) * 100), 0) : 0;
  const receiptOver  = receiptSum > Math.round(totalAmount * 100);
  // A new bill shared with nobody is one where the others were forgotten.
  const nobodyElse   = !expense && splitMode === "gelijk" && splitParticipants.length === 1 && splitParticipants[0] === watch("paid_by");
  const splitValid   = !nobodyElse && totalAmount > 0 && (open_split || (shares.length > 0 && splitMatches)) && !linkProblem && !receiptOver;
  const splitHint =
    linkProblem ? linkProblem :
    open_split ? (totalAmount <= 0 ? "Vul eerst het bedrag in." : receiptOver ? "De onderdelen zijn samen meer dan het totaal." : null) :
    totalAmount <= 0     ? "Vul eerst het bedrag in." :
    splitMode === "vast" && splitParticipants.length > 0 && shares.length === 0 ? "Vul in hoeveel iedereen betaalt." :
    shares.length === 0  ? "Kies wie er meebetalen." :
    nobodyElse           ? "Kies wie er nog meer meebetalen." :
    !splitMatches        ? `De verdeling (${formatAmount(sharesSum, currency)}) moet precies ${formatAmount(totalAmount, currency)} zijn.` :
    null;

  // Said under the people; the footer only says what has no field of its own.
  const peopleProblem = (splitMode !== "gelijk" && splitMode !== "vast") || !tried ? null
    : splitParticipants.length === 0 ? "Kies wie er meebetalen." : nobodyElse ? "Kies wie er nog meer meebetalen." : null;

  const day = watch("date") ?? "";

  // ── Actions ───────────────────────────────────────────────────
  function addManualRow() {
    const amt = parsePrice(manualAmountStr);
    if (!manualName || !amt) {
      toast("error", !manualName ? "Kies eerst een naam uit de lijst." : BAD_PRICE);
      return;
    }
    setManualRows((prev) => [...prev, { participant: manualName, amount: amt }]);
    setManualName("");
    setManualAmountStr("");
  }

  /** Another way to split keeps the people, and the amounts there were. */
  function changeSplit(to: SplitMode) {
    if (to === "handmatig" && manualRows.length === 0) setManualRows(shares.map((x) => ({ participant: x.participant, amount: x.amount })));
    if (splitMode === "handmatig" && manualRows.length > 0 && (to === "gelijk" || to === "vast")) {
      pickParticipants(manualRows.map((x) => x.participant).filter((n) => userNames.includes(n)));
      setManualRows([]);
      setFromTickets(false);
    }
    setSplitMode(to);
  }

  function removeManualRow(i: number) {
    setManualRows((prev) => prev.filter((_, idx) => idx !== i));
  }

  /** The ticket vote as this bill: everyone their own ticket's price, typed in as amounts so they can be changed. */
  function importTickets(trip: Trip, bill: TicketBill, buyer: string | null) {
    setSplitMode("handmatig");
    setRow(null);
    setFromTickets(true);
    setOrderCostsStr("");
    setManualRows(bill.shares);
    setValue("amount", asField(bill.total), { shouldValidate: true });
    setValue("currency", "EUR");
    setValue("linked_event_id", trip.days[0].ev.id);
    // Not over a description somebody typed; one filled in for another trip's tickets does change.
    const typed = watch("description");
    if (!typed || typed.startsWith("Tickets ")) setValue("description", `Tickets ${trip.title}`, { shouldValidate: true });
    if (buyer && actable(userNames).includes(buyer)) setValue("paid_by", buyer, { shouldValidate: true });
    else if (buyer && buyer !== watch("paid_by")) toast("error", `${buyer} heeft de tickets gekocht. Alleen ${buyer} of een admin kan deze uitgave goed toevoegen.`);
  }

  function handleClose() {
    clearExpenseDraft();
    restored.current = false;
    onClose();
    reset({ date: todayKey(), currency: "EUR", paid_by: me ?? "", linked_event_id: "" });
    setSplitMode("gelijk");
    setSplitParticipants([]);
    setFixedAmountStr("");
    setManualRows([]);
    setManualName("");
    setManualAmountStr("");
    setFromTickets(false);
    setOrderCostsStr("");
    setPaymentUrl("");
    setReceiptUrl("");
    setReceiptRows([]);
    setUploadingReceipt(false);
    setCameraOpen(false);
    eventFixed.current = false;
    fromReceipt.current = {};
    setFormNo((n) => n + 1);
    setRow(null);
    setTried(false);
    setEventChosen(false);
    setFromDraft(false);
    participantsTouched.current = false;
  }

  async function onSubmit(values: FormValues) {
    try {
      const payload = {
        ...values,
        linked_event_id: values.linked_event_id || undefined,
        shares: buildShares(),
        open_split,
        payment_url: fullLink(paymentUrl) || undefined,
        receipt_url: receiptUrl || undefined,
        // On a change always sent, so that removing every line removes them.
        receipt_items: open_split && (receiptRows.length > 0 || expense?.receipt_items)
          ? filledRows(receiptRows).map((r) => ({ id: r.id, label: r.label.trim(), amount: rowAmount(r) }))
          : undefined,
      };
      if (expense) await updateMutation.mutateAsync({ id: expense.id, payload });
      else await createMutation.mutateAsync(payload);
      toast("success", expense ? `"${values.description}" aangepast.` : `"${values.description}" toegevoegd!`);
      handleClose();
    } catch (e) {
      toast("error", errorText(e, "Kon de uitgave niet opslaan. Probeer opnieuw."));
    }
  }

  // ── Helpers ───────────────────────────────────────────────────
  function resolveUser(name: string) {
    return users.find((u: User) => u.name === name || u.discord_username === name || u.aliases?.includes(name));
  }

  const manualUsedNames = new Set(manualRows.map((r) => r.participant));
  const manualAvailable = userNames.filter((n) => !manualUsedNames.has(n));

  const footer = (
    <div className="space-y-2">
      {splitHint && !peopleProblem && totalAmount > 0 && (tried || (totalAmount > 0 && shares.length > 0 && !splitMatches)) && <p role="status" className="text-center text-[13px] font-semibold text-warn">{splitHint}</p>}
      {/* The people sit above the fold's end: say who gets a bill next to the button that sends it. */}
      {!splitHint && splitMode === "gelijk" && (
        <p className="line-clamp-2 text-center text-[13px] text-ink-2">Verdeeld over {joinNames(splitParticipants.map((n) => (n === me ? "jou" : n)))}</p>
      )}
      <Button type="submit" form="create-expense-form" loading={isSubmitting} disabled={uploadingReceipt} className="w-full">
        {uploadingReceipt ? "Foto wordt geüpload…" : expense ? "Opslaan" : "Uitgave opslaan"}
      </Button>
    </div>
  );

  return (
    <TripSheet
      open={open}
      onClose={handleClose}
      guard
      dirty={fromDraft}
      stacked={!!expense}
      title={expense ? "Uitgave wijzigen" : "Uitgave toevoegen"}
      footer={footer}
    >
      <form
        id="create-expense-form"
        onSubmit={handleSubmit(
          (values) => {
            if (splitValid) return onSubmit(values);
            setTried(true);
            if (linkProblem) setRow("link");
            else document.getElementById("expense-people")?.scrollIntoView({ block: "center" });
          },
          (wrong) => { setTried(true); if (wrong.paid_by) setRow("payer"); else if (wrong.date) setRow("date"); },
        )}
        // Enter (Go on a phone) in a field closes the keyboard; only the button saves, as people are still to be picked.
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.defaultPrevented || !(e.target instanceof HTMLInputElement)) return;
          e.preventDefault();
          e.target.blur();
        }}
      >

        {/* ── What is needed, in the order you know it: how much, what for, who shares. ── */}
        <div className="space-y-4">
          {moneyFixed && <p className="text-[13px] text-ink-2">Er is al betaald: alleen omschrijving, datum, evenement en betaallink kunnen nog anders.</p>}
          {/* First, because it fills in the rest. */}
          <ReceiptEditor
            key={formNo}
            lines={splitMode === "zelf" && !amountsTyped}
            readable={!expense || (!!expense.open_split && !amountsTyped)}
            onPick={() => setCameraOpen(true)}
            onUploading={setUploadingReceipt}
            url={receiptUrl}
            onUrl={setReceiptUrl}
            rows={receiptRows}
            onRows={setReceiptRows}
            currency={currency}
            total={totalAmount}
            onUseSum={(sum) => setValue("amount", asField(sum), { shouldValidate: true })}
            onRead={({ total, date, shop }) => {
              // An existing expense keeps what it says.
              if (expense) return;
              const typed = getValues("description");
              if (shop && (!typed || typed === fromReceipt.current.description)) {
                fromReceipt.current.description = shop;
                setValue("description", shop, { shouldValidate: true, shouldDirty: true });
              }
              if (date && [todayKey(), fromReceipt.current.date].includes(getValues("date"))) {
                fromReceipt.current.date = date;
                setValue("date", date);
              }
              if (totalRef.current > 0 && totalRef.current !== fromReceipt.current.amount) return;
              if (!total && totalRef.current > 0) setValue("amount", "" as unknown as number, { shouldDirty: true });
              if (total) {
                fromReceipt.current.amount = total;
                setValue("amount", asField(total), { shouldValidate: true, shouldDirty: true });
                toast("success", `Totaal ${formatAmount(total, currency)} ingevuld van de bon.`);
              }
            }}
          >
            {/* The one question a receipt leaves, without looking for it under "Verdeling". */}
            {receiptUrl && !expense && (splitMode === "gelijk" || splitMode === "zelf") && (
              <Segmented
                fill
                label="Hoe verdelen jullie de bon"
                value={splitMode}
                onChange={changeSplit}
                options={[{ value: "gelijk", label: "Samen delen" }, { value: "zelf", label: "Ieder kiest zelf" }]}
              />
            )}
          </ReceiptEditor>

          <div>
            <label className={SL} htmlFor="expense-amount">Bedrag</label>
            <div className="flex gap-2">
              <input
                id="expense-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                readOnly={locked}
                className={`input-field flex-1 ${errors.amount ? "input-invalid" : ""} ${locked ? "bg-sunken" : ""}`}
                placeholder="0,00"
                {...register("amount")}
              />
              {/* The group pays in euros; another currency is under "Meer", and shows here once it is picked. */}
              {currency !== "EUR" && (
                <span className="flex shrink-0 items-center rounded-xl bg-sunken px-3 font-mono text-sm font-semibold text-ink-2">{currency}</span>
              )}
            </div>
            {errors.amount && <p className={ERR}>{errors.amount.message}</p>}
            {/* A payment request often asks for one person's part, and this field is the whole bill. */}
            {!!initialDetails?.amount && totalAmount === initialDetails.amount && (
              <p className="field-hint">Uit de gedeelde link. Is dit het hele bedrag, en niet het deel van één persoon?</p>
            )}
          </div>

          <div>
            <label className={SL} htmlFor="expense-description">Wat was het voor?</label>
            <input
              id="expense-description"
              className={`input-field ${errors.description ? "input-invalid" : ""}`}
              placeholder="Bijv. Parkeerkosten Jaarbeurs"
              maxLength={120} {...register("description")}
            />
            {errors.description && <p className={ERR}>Vul dit nog in.</p>}
          </div>

          {splitMode === "gelijk" && (
            <div className="space-y-3">
              <ParticipantsField options={userNames} value={splitParticipants} onChange={pickParticipants} trip={linkedTrip} tripNames={tripNames} problem={peopleProblem} />
              {splitParticipants.length > 0 && totalAmount > 0 && (
                  <p className="text-[13px] tabular-nums text-ink-2">
                    {formatAmount(totalAmount, currency)} ÷ {splitParticipants.length} = {" "}
                    <span className="font-semibold text-ink">
                      {formatAmount(Math.floor(Math.round(totalAmount * 100) / splitParticipants.length) / 100, currency)}
                      {Math.round(totalAmount * 100) % splitParticipants.length !== 0 &&
                        ` of ${formatAmount((Math.floor(Math.round(totalAmount * 100) / splitParticipants.length) + 1) / 100, currency)}`}
                      {" "}per persoon
                    </span>
                  </p>
              )}
            </div>
          )}

          {splitMode === "vast" && (
            <div className="space-y-3">
              <ParticipantsField options={userNames} value={splitParticipants} onChange={pickParticipants} trip={linkedTrip} tripNames={tripNames} problem={peopleProblem} />
              <div>
                <label className={SL}>Bedrag per persoon</label>
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  className="input-field"
                  placeholder="0,00"
                  value={fixedAmountStr}
                  onChange={(e) => setFixedAmountStr(e.target.value)}
                />
              </div>
              {splitParticipants.length > 0 && (parsePrice(fixedAmountStr) ?? 0) > 0 && (
                <p className={`text-[13px] tabular-nums ${Math.abs(remaining) < 0.01 ? "text-ok" : "text-warn"}`}>
                    {splitParticipants.length} × {formatAmount(parsePrice(fixedAmountStr) ?? 0, currency)} = {formatAmount(sharesSum, currency)}
                    {Math.abs(remaining) >= 0.01 && ` · verschil: ${formatAmount(Math.abs(remaining), currency)}`}
                  </p>
              )}
            </div>
          )}

          {splitMode === "handmatig" && (
            <div className="space-y-3">
              {fromTickets && (
                <div>
                  <label className={SL} htmlFor="expense-order-costs">Bestelkosten, alle bestellingen samen</label>
                  <input
                    id="expense-order-costs"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    className="input-field"
                    placeholder="0,00"
                    value={orderCostsStr}
                    onChange={(e) => setOrderCostsStr(e.target.value)}
                  />
                  <p className="field-hint">
                    {orderCosts > 0 && manualRows.length > 0
                      ? `${formatAmount(Math.floor(Math.round(orderCosts * 100) / manualRows.length) / 100, currency)} per persoon, al bij de bedragen hieronder opgeteld.`
                      : "Servicekosten en dergelijke. Iedereen betaalt er evenveel van."}
                  </p>
                </div>
              )}
              {/* Existing rows */}
              {manualRows.length > 0 && (
                <div className="divide-y divide-line">
                  {manualRows.map((row, i) => (
                    <div key={i} className="flex min-h-11 items-center gap-3">
                      <UserAvatar
                        name={row.participant}
                        user={resolveUser(row.participant)}
                        className="h-8 w-8 text-[10px] shrink-0"
                      />
                      <span className="flex-1 truncate text-[15px] font-semibold text-ink">
                        {row.participant}
                      </span>
                      <span className="shrink-0 text-[15px] tabular-nums text-ink">
                        {formatAmount(shares[i]?.amount ?? row.amount, currency)}
                      </span>
                      {!locked && <button type="button" onClick={() => removeManualRow(i)} aria-label={`${row.participant} verwijderen`} className="hit-area ml-1 flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-bad-soft hover:text-bad">
                        <X size={14} />
                      </button>}
                    </div>
                  ))}
                  {/* Running total */}
                  <p className={`text-[13px] tabular-nums ${Math.abs(remaining) < 0.01 ? "text-ok" : "text-ink-2"}`}>
                      Totaal: {formatAmount(sharesSum, currency)}
                      {totalAmount > 0 && Math.abs(remaining) >= 0.01 && ` · restant: ${formatAmount(remaining, currency)}`}
                      {Math.abs(remaining) < 0.01 && " · volledig verdeeld"}
                    </p>
                </div>
              )}

              {/* Add row */}
              {!locked && <div>
                <label className={SL}>Persoon toevoegen</label>
                <div className="space-y-2">
                  <NamePicker
                    options={manualAvailable}
                    value={manualName}
                    onChange={setManualName}
                    color="sky"
                    placeholder="Kies naam…"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      className="input-field flex-1"
                      placeholder={`Bedrag (${currency})`}
                      value={manualAmountStr}
                      onChange={(e) => setManualAmountStr(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addManualRow())}
                    />
                    <button
                      type="button"
                      onClick={addManualRow}
                      aria-label="Persoon toevoegen"
                      className="btn-soft w-12 shrink-0 px-0"
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                </div>
              </div>}
            </div>
          )}
        </div>

        {/* The rest is filled in for you: a row with its answer, that opens to change it. */}
        <SheetRows className="mt-5" label="Gegevens">
          {!locked && <ClosedRow label="Verdeling" answer={SPLIT_MODES.find((m) => m.id === splitMode)?.label} open={row === "split"} onToggle={() => toggleRow("split")}>
          {!expense && <TicketImport events={events} users={users} eventId={watch("linked_event_id")} onImport={importTickets} />}
          <div role="radiogroup" aria-label="Verdeling" className="overflow-hidden rounded-xl border-1.5 border-line">
            {/* An existing expense cannot move between "everyone fills in their own" and a split made up front. */}
            {SPLIT_MODES.filter((m) => !expense || (m.id === "zelf") === !!expense.open_split).map((m) => {
              const on = splitMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  onClick={() => changeSplit(m.id)}
                  onKeyDown={(e) => {
                    // A radio group is one Tab stop and moves with the arrow keys.
                    if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(e.key)) return;
                    e.preventDefault();
                    const modes = SPLIT_MODES.filter((x) => !expense || (x.id === "zelf") === !!expense.open_split);
                    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
                    const next = modes[(modes.findIndex((x) => x.id === m.id) + step + modes.length) % modes.length];
                    changeSplit(next.id);
                    (e.currentTarget.parentElement?.querySelector(`[data-split="${next.id}"]`) as HTMLElement | null)?.focus();
                  }}
                  data-split={m.id}
                  className={`flex w-full items-center gap-3 border-b border-line px-3 py-2.5 text-left last:border-0 ${on ? "bg-brand-soft" : "bg-surface hover:bg-sunken"}`}
                >
                  <span
                    aria-hidden
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-brand" : "border-ink-3"}`}
                  >
                    {on && <span className="h-2 w-2 rounded-full bg-brand" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{m.label}</span>
                    <span className="block text-[13px] text-ink-2">{m.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
          </ClosedRow>}
          {!locked && <ClosedRow label="Betaald door" answer={watch("paid_by") === me ? "Jij" : watch("paid_by")} emptyLabel="Kiezen" open={row === "payer"} onToggle={() => toggleRow("payer")}>
            <NamePicker
              options={actable(userNames)}
              value={watch("paid_by") ?? ""}
              onChange={(name) => setValue("paid_by", name, { shouldValidate: true })}
              color="sky"
              placeholder="Zoek naam…"
              invalid={!!errors.paid_by}
            />
            {actable(userNames).length < userNames.length && (
              <p className="field-hint">Je kunt alleen invullen wat je zelf betaald hebt. Betaalde iemand anders, dan voegt die persoon het toe, of een admin.</p>
            )}
          </ClosedRow>}
          <ClosedRow label="Evenement" answer={events.find((e) => e.id === linkedEventId)?.event_name} emptyLabel="Geen" open={row === "event"} onToggle={() => toggleRow("event")}>
            <EventPicker
              events={events}
              value={watch("linked_event_id") || undefined}
              onChange={(id) => {
                setEventChosen(true);
                eventFixed.current = true;
                setValue("linked_event_id", id ?? "", { shouldDirty: true });
              }}
              placeholder="Zoek een evenement…"
            />
          </ClosedRow>
          <ClosedRow label="Datum" answer={day === todayKey() ? "Vandaag" : formatDayShort(day)} open={row === "date"} onToggle={() => toggleRow("date")}>
            <input id="expense-date" type="date" className={`input-field ${errors.date ? "input-invalid" : ""}`} {...register("date")} />
          </ClosedRow>
          <ClosedRow label="Betaallink" answer={paymentUrl && (linkProblem ? "Klopt niet" : "Ingevuld")} open={row === "link"} onToggle={() => toggleRow("link")}>
          <input
            id="expense-link"
            aria-label="Betaallink"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            className="input-field"
            placeholder="https://…"
            maxLength={500}
            value={paymentUrl}
            onChange={(e) => setPaymentUrl(e.target.value)}
          />
          {linkProblem ? (
            <p className={ERR}>{linkProblem}</p>
          ) : (
            <p className="field-hint">Bijv. een Tikkie. Wie meebetaalt ziet de link bij de uitgave.</p>
          )}
          {!expense && !paymentUrl && <ShareTip />}
          </ClosedRow>
          {!locked && <ClosedRow label="Valuta" answer={currency} open={row === "currency"} onToggle={() => toggleRow("currency")}>
            <CurrencySelect id="expense-currency" code={currency} {...register("currency")} />
          </ClosedRow>}
        </SheetRows>
        {danger && <div className="mt-8">{danger}</div>}
      </form>
    </TripSheet>
  );
}
