import { askConfirm } from "../../store/confirm.store";

interface Props {
  /** What the row says: "Rit verwijderen". */
  label: string;
  /** The question that comes first. */
  title: string;
  message: string;
  onConfirm: () => void;
  confirmLabel?: string;
  disabled?: boolean;
  /** What comes next asks by itself (a car with people in it): no question here. */
  direct?: boolean;
}

/** Deleting what a sheet is about: always the last row of the sheet, in red, and it always asks first. */
export function SheetDanger({ label, title, message, onConfirm, confirmLabel = "Verwijderen", disabled, direct }: Props) {
  async function ask() {
    if (direct || await askConfirm({ title, message, confirmLabel, cancelLabel: "Annuleren", destructive: true })) onConfirm();
  }
  return (
    <button type="button" onClick={() => void ask()} disabled={disabled} className="-mx-5 flex min-h-[52px] w-[calc(100%+2.5rem)] items-center px-5 text-left text-[15px] font-semibold text-bad transition-colors hover:bg-bad-soft disabled:opacity-50">
      {label}
    </button>
  );
}
