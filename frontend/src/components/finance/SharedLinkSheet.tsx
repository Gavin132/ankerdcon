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
  onClose: () => void;
  /** Who still owes the member money and can be asked for it. */
  owesMe: SettleUpItem[];
  onNewExpense: () => void;
  onRequest: (item: SettleUpItem) => void;
}

/** A link shared into the app from the phone's share menu: what is it for? */
export function SharedLinkSheet({ link, onClose, owesMe, onNewExpense, onRequest }: Props) {
  const problem = link ? paymentLinkProblem(link) : null;
  return (
    <TripSheet open={!!link} onClose={onClose} title="Betaallink delen" subtitle={link ? linkInfo(link)?.host : undefined}>
      {problem ? (
        <p className="text-sm text-ink-2">{problem}</p>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-ink-2">Waar hoort deze link bij?</p>
          <Button className="w-full" onClick={onNewExpense}>
            Nieuwe uitgave
          </Button>
          {owesMe.map((item) => (
            <Button key={`${item.counterparty_id}-${item.currency}`} variant="secondary" className="w-full" onClick={() => onRequest(item)}>
              Geld vragen aan {item.counterparty} · {formatAmount(item.amount, item.currency)}
            </Button>
          ))}
        </div>
      )}
    </TripSheet>
  );
}
