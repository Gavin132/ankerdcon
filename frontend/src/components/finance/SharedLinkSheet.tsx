import { TripSheet } from "../trip/TripSheet";
import { Button } from "../common/Button";
import { formatAmount } from "../../utils/format";
import { linkInfo, paymentLinkProblem } from "../../utils/paymentLink";
import type { SettleUpItem } from "../../types";

/** The first https link in what another app shared (Tikkie sends a sentence with the link in it). */
export function sharedPaymentLink(params: URLSearchParams): string | null {
  const text = ["share_url", "share_text", "share_title"].map((k) => params.get(k) ?? "").join(" ");
  return text.match(/https:\/\/\S+/)?.[0] ?? null;
}

interface Props {
  link: string | null;
  details: SharedDetails;
  onClose: () => void;
  /** Who still owes the member money and can be asked for it. */
  owesMe: SettleUpItem[];
  onNewExpense: () => void;
  onRequest: (item: SettleUpItem) => void;
}

export interface SharedDetails {
  amount?: number;
  description?: string;
}

/** What the sentence around a shared link says: "Please could you pay me € 20.00 for 'test' at …". */
export function sharedPaymentDetails(params: URLSearchParams): SharedDetails {
  const text = ["share_text", "share_title"].map((k) => params.get(k) ?? "").join(" ");
  const written = text.match(/€\s?(\d[\d.,]*)/)?.[1].replace(/[.,]+$/, "");
  // "1.250,00" and "1,250.00": a separator with exactly two digits after it is the decimal one, the others group.
  const [, whole = "", cents = "0"] = written?.match(/^(.*?)(?:[.,](\d{2}))?$/) ?? [];
  const amount = Number(`${whole.replace(/[.,]/g, "")}.${cents}`);
  const description = text.match(/(?:\bfor|\bvoor)\s+['‘"“](.+)['’"”]/i)?.[1].trim().slice(0, 120);
  return { ...(written && amount > 0 ? { amount } : {}), ...(description ? { description } : {}) };
}

/** A link shared into the app from the phone's share menu: what is it for? */
export function SharedLinkSheet({ link, details, onClose, owesMe, onNewExpense, onRequest }: Props) {
  const problem = link ? paymentLinkProblem(link) : null;
  return (
    <TripSheet open={!!link} onClose={onClose} title="Betaallink delen" subtitle={link ? [linkInfo(link)?.host, details.amount && formatAmount(details.amount), details.description].filter(Boolean).join(" · ") : undefined}>
      {problem ? (
        <p className="text-sm text-ink-2">{problem}</p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-ink-2">Waar hoort deze link bij?</p>
          <Button className="w-full" onClick={onNewExpense}>
            Nieuwe uitgave
          </Button>
          {owesMe.map((item) => (
            <Button key={`${item.counterparty_id}-${item.currency}`} variant="soft" className="w-full" onClick={() => onRequest(item)}>
              Geld vragen aan {item.counterparty} · {formatAmount(item.amount, item.currency)}
            </Button>
          ))}
        </div>
      )}
    </TripSheet>
  );
}
