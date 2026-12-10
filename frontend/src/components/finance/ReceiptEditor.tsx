import { useRef, useState } from "react";
import { Camera, Plus, X } from "lucide-react";
import { uploadReceipt } from "../../services/expenses.service";
import { preparePhoto } from "../../utils/imageCompression";
import { formatAmount } from "../../utils/format";
import { toast } from "../../store/toast.store";

export interface ReceiptRow {
  id: string;
  label: string;
  /** As typed. */
  amount: string;
}

export const rowAmount = (row: ReceiptRow) => Number(row.amount.replace(",", ".")) || 0;
export const filledRows = (rows: ReceiptRow[]) => rows.filter((r) => r.label.trim() && rowAmount(r) > 0);
const newRow = (): ReceiptRow => ({ id: Math.random().toString(36).slice(2, 10), label: "", amount: "" });

interface Props {
  url: string;
  onUrl: (url: string) => void;
  rows: ReceiptRow[];
  onRows: (rows: ReceiptRow[]) => void;
  currency: string;
  total: number;
  onUseSum: (sum: number) => void;
}

/** The photo of a receipt and its lines, typed over by the payer for the others to pick from. */
export function ReceiptEditor({ url, onUrl, rows, onRows, currency, total, onUseSum }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const sum = filledRows(rows).reduce((s, r) => s + Math.round(rowAmount(r) * 100), 0) / 100;
  const change = (id: string, patch: Partial<ReceiptRow>) => onRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  async function pick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      onUrl(await uploadReceipt(await preparePhoto(file)));
    } catch (e) {
      toast("error", e instanceof Error && e.message ? e.message : "Uploaden mislukt. Probeer het opnieuw.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-line pt-3">
      <p className="field-label">Bon (optioneel)</p>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      {url && <img src={url} alt="De bon" className="max-h-64 w-full rounded-xl border-1.5 border-line object-contain" />}
      <button type="button" className="btn-secondary w-full" disabled={uploading} onClick={() => input.current?.click()}>
        <Camera size={16} />
        {uploading ? "Bezig met uploaden…" : url ? "Andere foto" : "Foto van de bon"}
      </button>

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
            className="input-field w-24 shrink-0"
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
        <p className="text-xs text-ink-3">Elk onderdeel kan door één persoon gekozen worden. Zet meerdere dezelfde apart.</p>
      )}
    </div>
  );
}
