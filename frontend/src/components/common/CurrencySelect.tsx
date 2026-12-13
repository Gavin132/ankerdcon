import type { SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { forwardRef } from "react";

const CURRENCIES = [
  { code: "EUR", symbol: "€" },
  { code: "USD", symbol: "$" },
  { code: "GBP", symbol: "£" },
  { code: "JPY", symbol: "¥" },
] as const;

interface Props extends SelectHTMLAttributes<HTMLSelectElement> {
  /** The chosen currency code, to show its symbol. */
  code: string;
}

/**
 * A currency field that shows only the symbol, and the codes once it is opened. The real `<select>` lies invisibly over
 * the symbol, so the phone's own list opens; a select itself can only show the text of the chosen option.
 */
export const CurrencySelect = forwardRef<HTMLSelectElement, Props>(function CurrencySelect({ code, ...select }, ref) {
  const symbol = CURRENCIES.find((c) => c.code === code)?.symbol ?? code;
  return (
    <div className="relative w-16 shrink-0">
      <div aria-hidden className="input-field flex h-full items-center justify-center gap-1">
        <span className="font-semibold">{symbol}</span>
        <ChevronDown size={14} className="text-ink-3" />
      </div>
      <select ref={ref} aria-label="Valuta" className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0" {...select}>
        {CURRENCIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.code} ({c.symbol})
          </option>
        ))}
      </select>
    </div>
  );
});
