import { useId, type ReactNode } from "react";
import { Switch } from "./Switch";

interface Props {
  /** Left of the name; leave it out when the row stands alone in a sheet. */
  icon?: ReactNode;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: () => void;
  /** Without its own box, for a row that already sits between two lines (a form sheet's section). */
  plain?: boolean;
}

/** One on/off setting in a sheet: an optional icon, the name, an optional hint and the `Switch`. The whole row switches it. */
export function ToggleRow({ icon, label, hint, checked, onChange, plain }: Props) {
  const labelId = useId();
  return (
    <label className={`flex cursor-pointer items-center justify-between gap-3 ${plain ? "" : "rounded-xl border-1.5 border-line bg-paper px-4 py-3"}`}>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-ink-2">
          {icon}
          <span id={labelId} className="text-sm font-medium text-ink">{label}</span>
        </span>
        {hint && <span className="field-hint block">{hint}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} labelledBy={labelId} />
    </label>
  );
}
