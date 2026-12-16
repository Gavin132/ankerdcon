import { useEffect, useState } from "react";
import { UserMinus, UserPlus } from "lucide-react";
import { TripSheet } from "../trip/TripSheet";
import { Button } from "./Button";
import { NamePicker } from "./NamePicker";
import { Segmented } from "./Segmented";

export interface PickAction {
  options: string[];
  /** Resolves false when it failed: the sheet then stays open with the names still picked. */
  run: (names: string[]) => Promise<boolean>;
  /** The button's text once names are picked: "Sam stapt in". */
  label: (names: string[]) => string;
  /** Segment title when the sheet offers both directions. */
  title: string;
  max?: number;
}

interface SomeoneElseSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  add?: PickAction;
  remove?: PickAction;
  pending?: boolean;
}

/**
 * Signing other people up or off. Your own sign-up is one tap on the button itself, so this is only for
 * someone else (members may act for anyone, see docs/acting-for-others.md).
 */
export function SomeoneElseSheet({ open, onClose, title, subtitle, add, remove, pending }: SomeoneElseSheetProps) {
  const [mode, setMode] = useState<"add" | "remove">("add");
  const [names, setNames] = useState<string[]>([]);

  const canAdd = !!add && add.options.length > 0;
  const canRemove = !!remove && remove.options.length > 0;
  const current = mode === "remove" ? remove : add;

  useEffect(() => {
    if (!open) return;
    setNames([]);
    setMode(canAdd ? "add" : "remove");
    // Only on open: the lists change once the pick has been saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit() {
    if (!current || names.length === 0) return;
    if (await current.run(names)) onClose();
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      footer={
        <Button
          className="w-full"
          variant={mode === "remove" ? "danger" : "primary"}
          loading={pending}
          disabled={names.length === 0}
          onClick={submit}
        >
          {mode === "remove" ? <UserMinus size={16} /> : <UserPlus size={16} />}
          {names.length === 0 ? current?.title : current?.label(names)}
        </Button>
      }
    >
      <div className="space-y-3">
        {canAdd && canRemove && (
          <Segmented
            fill
            label="Wat wil je doen?"
            value={mode}
            onChange={(next) => { setMode(next); setNames([]); }}
            options={[{ value: "add", label: add.title }, { value: "remove", label: remove.title }]}
          />
        )}
        {current && <p className="field-label !mb-0">Kies wie</p>}
        {current && (
          <NamePicker
            key={mode}
            multiple
            options={current.options}
            value={names}
            onChange={setNames}
            maxSelect={current.max}
            color={mode === "remove" ? "rose" : "sky"}
          />
        )}
      </div>
    </TripSheet>
  );
}
