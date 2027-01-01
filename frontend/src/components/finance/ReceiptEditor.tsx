import { errorText } from "../../utils/errorText";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, ImagePlus, Plus, ScanText, X } from "lucide-react";
import { scanReceipt, uploadReceipt } from "../../services/expenses.service";
import { preparePhoto } from "../../utils/imageCompression";
import { parsePrice, priceText } from "../../utils/price";
import { formatAmount } from "../../utils/format";
import { toast } from "../../store/toast.store";
import { hasTouchCamera } from "../story/StorySource";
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
  /** Everybody takes their own lines, so the lines are shown. Without it the photo only fills in the form. */
  lines: boolean;
  /** Whether the photo is read at all; an expense that is fixed already only keeps it. */
  readable: boolean;
  url: string;
  onUrl: (url: string) => void;
  rows: ReceiptRow[];
  onRows: (rows: ReceiptRow[]) => void;
  currency: string;
  total: number;
  onUseSum: (sum: number) => void;
  /** What was read off a new photo, for the form's own fields (total, shop, date). */
  onRead: (receipt: ParsedReceipt) => void;
  /** The photo is on its way: saving now would leave it out. */
  onUploading: (busy: boolean) => void;
  /** The camera or gallery goes in front of the app now. */
  onPick: () => void;
  /** Between the photo and its lines. */
  children?: ReactNode;
}

/** The photo of a receipt and its lines, read from the photo and corrected by the payer, for the others to pick from. */
export function ReceiptEditor({ lines, readable, url, onUrl, rows, onRows, currency, total, onUseSum, onRead, onUploading, onPick, children }: Props) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [touch] = useState(hasTouchCamera);
  // Uploading and reading go on after the form is closed: then they must not fill in the next one.
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [uploading, setUploading] = useState(false);
  const [photo, setPhoto] = useState<Blob>();
  const [reading, setReading] = useState(false);
  // Reading takes seconds; whatever was typed in the meantime must not be overwritten.
  const latestRows = useRef(rows);
  latestRows.current = rows;
  const latestLines = useRef(lines);
  latestLines.current = lines;
  // Lines as the last photo gave them make place for those of the next one; once somebody changed a line they stay.
  const lastRead = useRef<ReceiptRow[] | null>(null);
  const mayReplace = () => filledRows(latestRows.current).length === 0 || latestRows.current === lastRead.current;
  const sum = filledRows(rows).reduce((s, r) => s + Math.round(rowAmount(r) * 100), 0) / 100;
  const change = (id: string, patch: Partial<ReceiptRow>) => onRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  async function pick(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    onUploading(true);
    try {
      const prepared = await preparePhoto(file);
      const stored = await uploadReceipt(prepared);
      if (!alive.current) return;
      onUrl(stored);
      setPhoto(prepared);
      if (readable) void read(prepared);
    } catch (e) {
      if (alive.current) toast("error", errorText(e, "Uploaden mislukt. Probeer het opnieuw."));
    } finally {
      setUploading(false);
      if (alive.current) onUploading(false);
    }
  }

  async function read(blob: Blob) {
    setReading(true);
    try {
      const receipt = parseReceipt(await scanReceipt(blob));
      if (!alive.current) return;
      if (mayReplace()) {
        lastRead.current = receipt.lines.map((l) => newRow(l.label, priceText(l.amount)));
        onRows(lastRead.current);
      }
      if (receipt.lines.length === 0 && (latestLines.current || !receipt.total)) {
        toast("info", latestLines.current ? "Geen regels gevonden op de foto. Typ ze zelf, of probeer een scherpere foto." : "Het bedrag is niet te lezen op de foto. Vul het zelf in.");
      }
      onRead(receipt);
    } catch (e) {
      if (alive.current) toast("error", errorText(e, latestLines.current ? "De bon lezen is niet gelukt. Typ de regels zelf." : "De bon lezen is niet gelukt. Vul het bedrag zelf in."));
    } finally {
      setReading(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="field-label">Bon <OptionalMark /></p>
      {/* `capture` opens the phone's own camera; without it many phones only offer the gallery. */}
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Foto maken" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={gallery} type="file" accept="image/*" className="hidden" aria-label="Foto kiezen" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      {url && <img loading="lazy" decoding="async" src={url} alt="De bon" className={`${lines ? "max-h-64" : "max-h-28"} w-full rounded-xl border-1.5 border-line object-contain`} />}
      {uploading ? (
        <button type="button" className="btn-primary w-full" disabled>Bezig met uploaden…</button>
      ) : (
        <div className={touch ? "grid grid-cols-2 gap-2" : ""}>
          {touch && (
            <button type="button" className="btn-primary min-w-0 px-2" onClick={() => { onPick(); camera.current?.click(); }}>
              <Camera size={16} />
              {url ? "Nieuwe foto" : "Foto maken"}
            </button>
          )}
          <button type="button" className="btn-primary w-full min-w-0 px-2" onClick={() => { onPick(); gallery.current?.click(); }}>
            <ImagePlus size={16} />
            {url ? "Andere kiezen" : "Foto kiezen"}
          </button>
        </div>
      )}
      {readable && !url && !uploading && <p className="field-hint">Het bedrag, de datum en de winkel worden van de bon gelezen.</p>}
      {children}
      {reading && (
        <p role="status" className="flex items-center gap-2 text-[13px] text-ink-2">
          <ScanText size={16} />
          De bon wordt gelezen. Dat duurt een paar seconden.
        </p>
      )}
      {lines && !reading && photo && filledRows(rows).length === 0 && (
        <button type="button" className="btn-ghost btn-compact px-3" onClick={() => void read(photo)}>
          <ScanText size={14} />
          Nog eens lezen
        </button>
      )}

      {lines && <>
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
      </>}
    </div>
  );
}
