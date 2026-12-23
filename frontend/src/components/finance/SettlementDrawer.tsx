import { useEffect, useState } from "react";
import { Copy, Check, ExternalLink, Info } from "lucide-react";
import { TripSheet } from "../trip/TripSheet";
import { SheetSection } from "../trip/SheetSection";
import { Button } from "../common/Button";
import { UserAvatar } from "../common/UserAvatar";
import {
  useCreateSettlement,
  useMarkSettlementPaid,
  useConfirmSettlement,
  useWithdrawSettlement,
  useAskForPaymentRequest,
} from "../../hooks/useSettlements";
import { formatAmount, formatDate } from "../../utils/format";
import { useExpenses } from "../../hooks/useExpenses";
import { useMyNames } from "../../hooks/useUsers";
import { amountLines, billLink } from "../../utils/finance";
import { ownNames } from "../../utils/people";
import { getNow } from "../../store/time.store";
import { ShareTip } from "./ShareTip";
import { toast } from "../../store/toast.store";
import { linkInfo, paymentLinkProblem } from "../../utils/paymentLink";
import { describeSettlement, type SettleTarget } from "./SettleUpCard";
import type { User } from "../../types";

interface Props {
  target: SettleTarget | null;
  onClose: () => void;
  users: User[];
  meId: string | undefined;
  /** A payment link shared into the app, filled in when asking for money. */
  initialRequestUrl?: string;
}

function formatIban(iban: string) {
  return iban.replace(/(.{4})/g, "$1 ").trim();
}

function errorText(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}

function CopyField({ label, value, display }: { label: string; value: string; display?: string }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[12px] font-semibold text-ink-3">{label}</p>
        <p className="truncate font-mono text-[13.5px] font-semibold tabular-nums text-ink">{display ?? value}</p>
      </div>
      <button
        type="button"
        onClick={copy}
        className="btn-primary btn-compact shrink-0 gap-1 px-3"
        aria-label={`${label} kopiëren`}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
        {copied ? "Gekopieerd" : "Kopiëren"}
      </button>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl bg-sunken px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-2">
      <Info size={14} className="mt-0.5 shrink-0 text-ink-3" />
      <span>{children}</span>
    </p>
  );
}

/** Pay, request, confirm or withdraw one settle-up payment, depending on its state and your side of it. */
export function SettlementDrawer({ target, onClose, users, meId, initialRequestUrl }: Props) {
  const create   = useCreateSettlement();
  const paid     = useMarkSettlementPaid();
  const confirm  = useConfirmSettlement();
  const withdraw = useWithdrawSettlement();
  const ask      = useAskForPaymentRequest();
  const busy = create.isPending || paid.isPending || confirm.isPending || withdraw.isPending || ask.isPending;

  // null until the field is touched: it then shows the link shared into the app, or the one already on the bill.
  const [typedUrl, setTypedUrl]       = useState<string | null>(null);
  const [iban, setIban]               = useState("");
  const [accountName, setAccountName] = useState("");

  const targetKey = target?.kind === "item" ? `${target.item.counterparty_id}-${target.item.currency}` : target?.settlement.id;
  useEffect(() => {
    setTypedUrl(null);
    setIban("");
    setAccountName("");
  }, [targetKey, initialRequestUrl]);

  const { data: expenses = [] } = useExpenses();
  const { myNames } = useMyNames();

  if (!target) return null;

  async function run(action: () => Promise<unknown>, success: string, fallback: string) {
    try {
      await action();
      toast("success", success);
      onClose();
    } catch (err) {
      toast("error", errorText(err, fallback));
    }
  }

  // ── Who, how much ───────────────────────────────────────────────
  const settlement = target.kind === "settlement" ? target.settlement : null;
  const item       = target.kind === "item" ? target.item : null;
  const otherId    = item ? item.counterparty_id : describeSettlement(settlement!, meId).otherId;
  const otherName  = item ? item.counterparty : describeSettlement(settlement!, meId).other;
  const amount     = item ? item.amount : settlement!.amount;
  const currency   = item ? item.currency : settlement!.currency;
  const iPay       = item ? item.direction === "i_owe" : settlement!.from_user_id === meId;
  const otherNames = ownNames(users.find((u) => u.id === otherId), users);
  const bill       = billLink(expenses, myNames, otherNames.length ? otherNames : [otherName], currency, getNow());
  const requestUrl = typedUrl ?? initialRequestUrl ?? bill?.payment_url ?? "";

  const lines = amountLines(expenses, myNames, otherNames.length ? otherNames : [otherName], currency, settlement?.id);
  const adds = lines.length > 0 && Math.abs(Math.abs(lines.reduce((sum, l) => sum + l.amount, 0)) - amount) < 0.01;

  let title = "";
  let subtitle = "";
  let body: React.ReactNode = null;
  let footer: React.ReactNode = null;

  const hero = (
    <div className="flex items-center justify-between card-surface gap-3 px-4 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <UserAvatar name={otherName} user={users.find((u) => u.id === otherId)} className="h-10 w-10 shrink-0 text-sm" />
        <div className="min-w-0">
          <p className="section-label">{iPay ? "Aan" : "Van"}</p>
          <p className="truncate text-sm font-semibold text-ink">{otherName}</p>
        </div>
      </div>
      <p className="shrink-0 font-mono text-[26px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-ink">
        {formatAmount(amount, currency)}
      </p>
    </div>
  );

  // ── Nothing started yet ─────────────────────────────────────────
  if (item) {
    const covers = `${item.share_count} ${item.share_count === 1 ? "uitgave" : "uitgaven"}`;
    if (item.blocked_by_settlement) {
      title = `Afrekenen met ${otherName}`;
      body = <Note>Er loopt al een betaling met {otherName}. Rond die eerst af; dit bedrag komt bij de volgende.</Note>;
    } else if (item.direction === "even") {
      title = `Met ${otherName}: jullie staan gelijk`;
      body = <Note>Wat jullie elkaar schuldig zijn valt precies tegen elkaar weg ({covers}). Streep het weg, dan staat het niet meer open.</Note>;
      footer = (
        <Button className="w-full" loading={busy}
          onClick={() => run(() => create.mutateAsync({ counterparty_id: otherId, currency, action: "received" }), "Afgesloten.", "Kon niet afsluiten. Probeer het opnieuw.")}>
          Wegstrepen
        </Button>
      );
    } else if (item.direction === "i_owe") {
      title = `Betalen aan ${otherName}`;
      subtitle = `${covers} in één betaling`;
      body = (
        <Note>
          Vraag {otherName} om een betaalverzoek; dat komt dan hier te staan. Al betaald, via de bank of contant?
          Meld het, dan bevestigt {otherName} dat het binnen is.
        </Note>
      );
      footer = (
        <div className="space-y-2">
          <Button className="w-full" loading={busy}
            onClick={() => run(() => create.mutateAsync({ counterparty_id: otherId, currency, action: "paid" }), `Gemeld; ${otherName} bevestigt het nog.`, "Kon de betaling niet melden.")}>
            Ik heb betaald
          </Button>
          <Button variant="soft" className="w-full" disabled={busy}
            onClick={() => run(() => ask.mutateAsync({ counterparty_id: otherId, currency }), `${otherName} krijgt een bericht met je vraag.`, "Kon het niet vragen. Probeer het opnieuw.")}>
            Vraag om een betaalverzoek
          </Button>
        </div>
      );
    } else {
      title = `Geld vragen aan ${otherName}`;
      subtitle = `${covers} in één betaling`;
      const linkProblem = paymentLinkProblem(requestUrl);
      const canSend = (requestUrl.trim() !== "" || iban.trim() !== "") && !linkProblem;
      body = (
        <div className="space-y-4">
          <div>
            <label className="field-label" htmlFor="settle-link">Betaallink</label>
            <input
              id="settle-link"
              type="url"
              inputMode="url"
              className="input-field"
              placeholder="https://…"
              value={requestUrl}
              onChange={(e) => setTypedUrl(e.target.value)}
            />
            {linkProblem ? (
              <p className="field-error font-medium">{linkProblem}</p>
            ) : requestUrl && requestUrl === bill?.payment_url ? (
              <p className="field-hint">Overgenomen van “{bill.description}”. Vraagt die link een ander bedrag dan {formatAmount(amount, currency)}, plak dan een andere.</p>
            ) : (
              <p className="field-hint">Maak in je bank-app een betaalverzoek van {formatAmount(amount, currency)} (Tikkie, bunq, PayPal, Revolut, Klarna, ING, Rabo, ABN AMRO, SNS, ASN, RegioBank, Knab) en plak de link hier.</p>
            )}
            {!requestUrl && <ShareTip />}
          </div>
          <div className="flex items-center gap-3 text-xs font-semibold text-ink-3">
            <span className="h-px flex-1 bg-line" /> of <span className="h-px flex-1 bg-line" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="field-label" htmlFor="settle-iban">IBAN</label>
              <input id="settle-iban" className="input-field font-mono" placeholder="NL00 BANK 0123 4567 89" autoComplete="off"
                value={iban} onChange={(e) => setIban(e.target.value)} />
            </div>
            <div>
              <label className="field-label" htmlFor="settle-name">Op naam van</label>
              <input id="settle-name" className="input-field" placeholder="Naam rekeninghouder" maxLength={70}
                value={accountName} onChange={(e) => setAccountName(e.target.value)} />
            </div>
          </div>
          <Note>Alleen {otherName} ziet dit, en het wordt gewist zodra je de betaling bevestigt. Het wordt niet op je profiel bewaard.</Note>
        </div>
      );
      footer = (
        <div className="space-y-2">
          <Button className="w-full" loading={busy} disabled={!canSend}
            onClick={() => run(() => create.mutateAsync({
              counterparty_id: otherId, currency, action: "request",
              request_url: requestUrl.trim() || undefined, iban: iban.trim() || undefined, account_name: accountName.trim() || undefined,
            }), `Verzoek verstuurd naar ${otherName}.`, "Kon het verzoek niet versturen.")}>
            Verzoek sturen
          </Button>
          <Button variant="ghost" className="w-full" disabled={busy}
            onClick={() => run(() => create.mutateAsync({ counterparty_id: otherId, currency, action: "received" }), "Betaald.", "Kon niet bijwerken. Probeer het opnieuw.")}>
            Al ontvangen
          </Button>
        </div>
      );
    }
  }

  // ── A settlement under way (or done) ────────────────────────────
  if (settlement) {
    const s = settlement;
    const link = s.request_url ? linkInfo(s.request_url) : null;
    const d = describeSettlement(s, meId);
    title = d.title;
    // The amount is in the hero and in the Bedrag row; the subtitle says since when.
    subtitle = s.created_at ? `Sinds ${formatDate(s.created_at)}` : "";

    const howToPay = (
      <div className="space-y-3">
        {s.request_url && link && (
          <a
            href={s.request_url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary flex w-full items-center justify-center gap-2 px-4"
          >
            <ExternalLink size={16} />
            Betalen via {link.provider ?? "betaallink"}
            <span className="font-mono text-[12px] font-medium opacity-80">({link.host})</span>
          </a>
        )}
        <div className="card-surface divide-y divide-line overflow-hidden">
          {s.iban && <CopyField label="IBAN" value={s.iban} display={formatIban(s.iban)} />}
          {s.iban && s.account_name && <CopyField label="Op naam van" value={s.account_name} />}
          <CopyField label="Bedrag" value={s.amount.toFixed(2).replace(".", ",")} display={formatAmount(s.amount, s.currency)} />
        </div>
      </div>
    );

    if (s.status === "confirmed") {
      body = <Note>Betaald{s.confirmed_at ? ` op ${formatDate(s.confirmed_at)}` : ""}. Alles tussen jullie tot dat moment is daarmee betaald.</Note>;
    } else if (s.status === "requested" && iPay) {
      body = (
        <div className="space-y-4">
          {howToPay}
          <Note>Controleer het bedrag in je bank-app. Betaald? Meld het hieronder.</Note>
        </div>
      );
      footer = (
        // The payment comes first: with a link, that is the main button and reporting it the quiet one.
        <Button variant={link ? "soft" : "primary"} className="w-full" loading={busy}
          onClick={() => run(() => paid.mutateAsync(s.id), `Gemeld; ${d.other} bevestigt het nog.`, "Kon de betaling niet melden.")}>
          Ik heb betaald
        </Button>
      );
    } else if (s.status === "requested") {
      body = (
        <div className="space-y-4">
          <Note>
            {d.other} heeft je verzoek{link ? ` (${link.provider ?? link.host})` : ""}{s.iban ? `${link ? " en" : ""} je IBAN` : ""} gekregen.
            Zodra het geld binnen is, bevestig je het hier.
          </Note>
        </div>
      );
      footer = (
        <div className="space-y-2">
          <Button className="w-full" loading={busy}
            onClick={() => run(() => confirm.mutateAsync(s.id), "Ontvangen, staat als betaald.", "Kon niet bevestigen. Probeer het opnieuw.")}>
            Ontvangen
          </Button>
          <Button variant="ghost" className="w-full" disabled={busy}
            onClick={() => run(() => withdraw.mutateAsync(s.id), "Verzoek ingetrokken.", "Kon het verzoek niet intrekken.")}>
            Verzoek intrekken
          </Button>
        </div>
      );
    } else if (!iPay) {
      body = (
        <div className="space-y-4">
          <Note>Kijk in je bank-app of het bedrag van {d.other} binnen is, en bevestig het dan.</Note>
        </div>
      );
      footer = (
        <div className="space-y-2">
          <Button className="w-full" loading={busy}
            onClick={() => run(() => confirm.mutateAsync(s.id), "Ontvangen, staat als betaald.", "Kon niet bevestigen. Probeer het opnieuw.")}>
            Ontvangen bevestigen
          </Button>
          <Button variant="ghost" className="w-full" disabled={busy}
            onClick={() => run(() => withdraw.mutateAsync(s.id), `${d.other} krijgt bericht dat het nog niet binnen is.`, "Kon niet bijwerken.")}>
            Niet ontvangen
          </Button>
        </div>
      );
    } else {
      body = <Note>{d.other} moet nog bevestigen dat het bedrag binnen is.</Note>;
      footer = (
        <Button variant="ghost" className="w-full" loading={busy}
          onClick={() => run(() => withdraw.mutateAsync(s.id), "Melding ingetrokken.", "Kon niet intrekken.")}>
          Toch niet betaald — intrekken
        </Button>
      );
    }
  }

  return (
    <TripSheet open={!!target} onClose={onClose} title={title} subtitle={subtitle || undefined} footer={footer ?? undefined}>
      <SheetSection>
        {hero}
        {/* Only when it adds up to the amount above: a list that does not is worse than none. */}
        {adds && (
          <ul className="mt-3 divide-y divide-line">
            {lines.map(({ expense, amount: part }) => {
              const theyPaid = part > 0;
              return (
                <li key={expense.id} className="flex items-baseline justify-between gap-3 py-2 text-[13px]">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink">{expense.description}</span>
                    <span className="block text-[12px] text-ink-3">{formatDate(expense.date)} · {theyPaid ? `${otherName} betaalde` : "jij betaalde"}</span>
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-ink-2">
                    {theyPaid === iPay ? "" : "− "}{formatAmount(Math.abs(part), currency)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </SheetSection>
      <SheetSection>{body}</SheetSection>
    </TripSheet>
  );
}
