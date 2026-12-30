import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { TripSheet } from "../trip/TripSheet";
import { SheetSection } from "../trip/SheetSection";
import { SheetRows } from "../trip/SheetRow";
import { ClosedRow } from "../trip/ClosedRow";
import { Button } from "../common/Button";
import { OptionalMark } from "../common/OptionalMark";
import { UserAvatar } from "../common/UserAvatar";
import { ShareTip } from "./ShareTip";
import { useAskRideCost, useRideCosts, useSetRideCost } from "../../hooks/useRideCosts";
import { useUsers } from "../../hooks/useUsers";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";
import { formatAmount, formatDate } from "../../utils/format";
import { paymentLinkProblem } from "../../utils/paymentLink";

/** "22,86": how an amount is typed into a payment request. */
const asTyped = (amount: number) => amount.toFixed(2).replace(".", ",");

const parseNumber = (text: string): number | null => {
  const n = Number(text.replace(",", ".").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};

const toText = (n?: number | null) => (n ? String(n).replace(".", ",") : "");

/**
 * Ritkosten for one trip, from the driver's side: what the trip cost them, who went to the trip
 * in their car and so shares it, what each of them owes, and asking them for it. Nothing is booked:
 * who has paid is not kept, so the driver picks who still gets the message.
 */
export function RideCostSheet({ tripId, tripTitle, onClose }: { tripId: string | null; tripTitle: string; onClose: () => void }) {
  const { data } = useRideCosts();
  const { data: users = [] } = useUsers();
  const setCost = useSetRideCost();
  const ask = useAskRideCost();

  const sheet = tripId ? data?.as_driver.find((s) => s.trip_id === tripId) : undefined;
  const open = !!sheet;
  const [text, setText] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [typedLink, setTypedLink] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [explain, setExplain] = useState(false);

  useEffect(() => {
    setText(toText(sheet?.amount));
    setTypedLink(null);
    setSkipped([]);
    // Only when another trip opens, not on every refresh of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, open]);

  if (!sheet || !tripId) {
    return <TripSheet open={false} onClose={onClose} title="Ritkosten">{null}</TripSheet>;
  }

  const amount = parseNumber(text);
  const dirty = (sheet.amount || null) !== amount;
  const resolve = (name: string) => users.find((u) => u.name === name || u.discord_username === name || u.aliases?.includes(name));
  const share = sheet.passengers[0]?.amount;

  async function save() {
    try {
      await setCost.mutateAsync({ tripId: tripId!, amount });
      toast("success", amount ? "Bedrag opgeslagen." : "Bedrag verwijderd.");
    } catch {
      toast("error", "Kon het bedrag niet opslaan. Probeer opnieuw.");
    }
  }

  const link = typedLink ?? sheet.payment_url ?? "";
  const linkProblem = paymentLinkProblem(link);
  const asked = sheet.passengers.map((p) => p.name).filter((n) => !skipped.includes(n));
  const canAsk = !dirty && sheet.passengers.length > 0;

  async function sendAsk() {
    try {
      await ask.mutateAsync({ tripId: tripId!, names: asked, paymentUrl: link.trim() || null });
      toast("success", asked.length === 1 ? `${asked[0]} krijgt een bericht.` : `${asked.length} mensen krijgen een bericht.`);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon het niet vragen. Probeer opnieuw."));
    }
  }

  async function copy(name: string, value: number) {
    try {
      await navigator.clipboard.writeText(asTyped(value));
      setCopied(name);
      window.setTimeout(() => setCopied((c) => (c === name ? null : c)), 1800);
    } catch {
      toast("error", "Kopiëren lukte niet. Het bedrag staat ernaast.");
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      title="Ritkosten"
      subtitle={tripTitle}
      footer={canAsk ? (
        <Button onClick={() => void sendAsk()} loading={ask.isPending} disabled={asked.length === 0 || !!linkProblem} className="w-full">
          Geld vragen aan {asked.length === 1 ? asked[0] : `${asked.length} mensen`}
        </Button>
      ) : (
        <Button onClick={save} loading={setCost.isPending} className="w-full">
          Opslaan
        </Button>
      )}
    >
      <>
        <SheetSection>
          <label htmlFor="ride-cost-amount" className="field-label">Wat kostte het rijden?</label>
          <div className="relative">
            <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3">€</span>
            <input
              id="ride-cost-amount"
              inputMode="decimal"
              placeholder="0,00"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && dirty && void save()}
              className="input-field pl-8"
            />
          </div>
          <p className="field-hint">
            Brandstof, tol en parkeren voor de hele trip. Gedeeld met iedereen die op de heenrit bij jou zat.
          </p>
        </SheetSection>

        <SheetSection className="space-y-2.5">
          <p className="section-label">Wie deelt mee</p>
          {sheet.group.length === 0 ? (
            <p className="text-[13px] leading-snug text-ink-2">
              Niemand zat op de heenrit bij jou in de auto, dus er is niemand om iets te vragen. Je kosten blijven bij jou.
            </p>
          ) : !sheet.amount ? (
            <>
              <SheetRows label="Wie deelt mee">
                {sheet.group.map((name) => (
                  <li key={name} className="flex min-h-[52px] items-center gap-3 px-5 py-2.5">
                    <UserAvatar name={name} user={resolve(name)} className="h-8 w-8 shrink-0 text-[12px]" />
                    <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{name}</p>
                  </li>
                ))}
              </SheetRows>
              <p className="text-[13px] leading-snug text-ink-2">Vul hierboven in wat het rijden kostte om te zien wat je kunt vragen.</p>
            </>
          ) : sheet.passengers.length === 0 ? (
            <p className="text-[13px] leading-snug text-ink-2">Het bedrag is te klein om te delen: het blijft bij jou.</p>
          ) : (
            <>
              <SheetRows label="Wie deelt mee">
                {sheet.passengers.map((p) => (
                  <li key={p.name} className="flex min-h-[52px] items-center gap-3 px-5 py-1">
                    <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        checked={!skipped.includes(p.name)}
                        onChange={() => setSkipped((s) => (s.includes(p.name) ? s.filter((n) => n !== p.name) : [...s, p.name]))}
                        aria-label={`${p.name} om geld vragen`}
                        className="h-5 w-5 shrink-0 accent-brand"
                      />
                      <UserAvatar name={p.name} user={resolve(p.name)} className="h-8 w-8 shrink-0 text-[12px]" />
                      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{p.name}</span>
                    </label>
                    <span className="font-mono text-[15px] font-semibold tabular-nums text-ink">{formatAmount(p.amount)}</span>
                    <button
                      type="button"
                      onClick={() => void copy(p.name, p.amount)}
                      aria-label={`Kopieer ${asTyped(p.amount)} voor ${p.name}`}
                      title="Bedrag kopiëren"
                      className="icon-btn"
                    >
                      {copied === p.name ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </li>
                ))}
              </SheetRows>
              <dl className="space-y-1 text-[15px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-2">Totaal te ontvangen</dt>
                  <dd className="font-mono font-semibold tabular-nums text-ink">{formatAmount(sheet.passengers.reduce((s, p) => s + p.amount, 0))}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-2">Jouw deel</dt>
                  <dd className="font-mono font-semibold tabular-nums text-ink">{formatAmount(sheet.own_share ?? 0)}</dd>
                </div>
              </dl>
              <div className="pt-2">
                <label htmlFor="ride-cost-link" className="field-label">Betaallink <OptionalMark /></label>
                <input
                  id="ride-cost-link"
                  type="url"
                  inputMode="url"
                  placeholder="https://…"
                  value={link}
                  onChange={(e) => setTypedLink(e.target.value)}
                  className="input-field"
                />
                {linkProblem ? (
                  <p className="field-error font-medium">{linkProblem}</p>
                ) : (
                  <p className="field-hint">
                    Eén Tikkie van {formatAmount(share ?? 0)} is genoeg voor iedereen.
                  </p>
                )}
                {!link && <ShareTip />}
              </div>
              <SheetRows label="Uitleg">
                <ClosedRow label="Hoe werkt dit?" emptyLabel="" open={explain} onToggle={() => setExplain((v) => !v)}>
                  <p className="text-[15px] leading-relaxed text-ink-2">
                    {formatAmount(sheet.amount)} gedeeld door {sheet.group.length + 1} personen is {formatAmount(share ?? 0)} per persoon.
                    Wie later in een andere auto zat, betaalt alleen de bestuurder van de eerste heenrit. Het telt niet mee in
                    Afrekenen, en de app houdt niet bij wie betaald heeft: vink uit wie dat al deed.
                  </p>
                </ClosedRow>
              </SheetRows>
              {sheet.asked_at && <p className="text-[13px] text-ink-2">Laatst gevraagd op {formatDate(sheet.asked_at)}.</p>}
            </>
          )}
        </SheetSection>
      </>
    </TripSheet>
  );
}
