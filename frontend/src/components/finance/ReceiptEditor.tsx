import { errorText } from "../../utils/errorText";
import { useRef, useState } from "react";
import { Camera, Plus, ScanText, X } from "lucide-react";
import { scanReceipt, uploadReceipt } from "../../services/expenses.service";
import { preparePhoto } from "../../utils/imageCompression";
import { parsePrice, priceText } from "../../utils/price";
import { formatAmount } from "../../utils/format";
import { toast } from "../../store/toast.store";
import { OptionalMark } from "../common/OptionalMark";
import { parseReceipt, type ParsedReceipt } from "../../utils/receiptParse";

export interface ReceiptRow {
  id: string;
  label: string;
  /** As typed. */
  amount: string;
}

export const rowAmount = (row: ReceiptRow) => parsePrice(row.amount) ?? 0;
export const filledRows = (rows: ReceiptRow[]) => rows.filter((r) => r.label.trim() && rowAmount(r) > 0);
const newRow = (label = "", amount = ""): ReceiptRow => ({ id: Math.random().toString(36).slice(2, 10), label, amount });

interface Props {
  url: string;
  onUrl: (url: string) => void;
  rows: ReceiptRow[];
  onRows: (rows: ReceiptRow[]) => void;
  currency: string;
  total: number;
  onUseSum: (sum: number) => void;
  /** What was read off a new photo, for the form's own fields (total, date). */
  onRead: (receipt: ParsedReceipt) => void;
}

/** The photo of a receipt and its lines, read from the photo and corrected by the payer, for the others to pick from. */
export function ReceiptEditor({ url, onUrl, rows, onRows, currency, total, onUseSum, onRead }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [photo, setPhoto] = useState<Blob>();
  const [reading, setReading] = useState(false);
  // Reading takes seconds; whatever was typed in the meantime must not be overwritten.
  const latestRows = useRef(rows);
  latestRows.current = rows;
  const sum = filledRows(rows).reduce((s, r) => s + Math.round(rowAmount(r) * 100), 0) / 100;
  const change = (id: string, patch: Partial<ReceiptRow>) => onRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  async function pick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const prepared = await preparePhoto(file);
      onUrl(await uploadReceipt(prepared));
      setPhoto(prepared);
      if (filledRows(latestRows.current).length === 0) void read(prepared);
    } catch (e) {
      toast("error", errorText(e, "Uploaden mislukt. Probeer het opnieuw."));
    } finally {
      setUploading(false);
    }
  }

  async function read(blob: Blob) {
    setReading(true);
    try {
      const receipt = parseReceipt(await scanReceipt(blob));
      if (receipt.lines.length === 0) {
        toast("info", "Geen regels gevonden op de foto. Typ ze zelf, of probeer een scherpere foto.");
      } else if (filledRows(latestRows.current).length === 0) {
        onRows(receipt.lines.map((l) => newRow(l.label, priceText(l.amount))));
      }
      onRead(receipt);
    } catch (e) {
      toast("error", errorText(e, "De bon lezen is niet gelukt. Typ de regels zelf."));
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-line pt-3">
      <p className="field-label">Bon <OptionalMark /></p>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      {url && <img loading="lazy" decoding="async" src={url} alt="De bon" className="max-h-64 w-full rounded-xl border-1.5 border-line object-contain" />}
      <button type="button" className="btn-primary w-full" disabled={uploading} onClick={() => input.current?.click()}>
        <Camera size={16} />
        {uploading ? "Bezig met uploaden…" : url ? "Andere foto" : "Foto van de bon"}
      </button>
      {reading && (
        <p role="status" className="flex items-center gap-2 text-[13px] text-ink-2">
          <ScanText size={16} />
          De bon wordt gelezen. Dat duurt een paar seconden.
        </p>
      )}
      {!reading && photo && filledRows(rows).length === 0 && (
        <button type="button" className="btn-ghost btn-compact px-3" onClick={() => void read(photo)}>
          <ScanText size={14} />
          Nog eens lezen
        </button>
      )}

      {rows.map((row, i) => (
        <div key={row.id} className="flex gap-2">
          <input
            className="input-field min-w-0 flex-1"
            aria-label={`Onderdeel ${i + 1}`}
            placeholder="Bijv. Pizza"
            maxLength={80}
            value={row.label}
            onChange={(e) => change(row.id, { label: e.target.value })}
          />
          <input
            className={`input-field w-24 shrink-0 ${parsePrice(row.amount) === null ? "input-invalid" : ""}`}
            aria-label={`Prijs van onderdeel ${i + 1}`}
            type="text"
            inputMode="decimal"
            placeholder="0,00"
            value={row.amount}
            onChange={(e) => change(row.id, { amount: e.target.value })}
          />
          <button type="button" className="icon-btn shrink-0" aria-label={`Onderdeel ${i + 1} weghalen`} onClick={() => onRows(rows.filter((r) => r.id !== row.id))}>
            <X size={16} />
          </button>
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="btn-ghost btn-compact px-3" onClick={() => onRows([...rows, newRow()])}>
          <Plus size={14} />
          Onderdeel
        </button>
        {sum > 0 && Math.round(sum * 100) !== Math.round(total * 100) && (
          <button type="button" className="btn-ghost btn-compact px-3" onClick={() => onUseSum(sum)}>
            {formatAmount(sum, currency)} als totaal
          </button>
        )}
      </div>
      {rows.length > 0 && (
        <p className="text-xs text-ink-3">{sum > 0 && Math.round(sum * 100) < Math.round(total * 100) && `De regels zijn samen ${formatAmount(sum, currency)}: ${formatAmount(total - sum, currency)} van het totaal staat nog nergens. `}Controleer de regels met de bon. Elk onderdeel kan door één persoon gekozen worden.</p>
      )}
    </div>
  );
}
