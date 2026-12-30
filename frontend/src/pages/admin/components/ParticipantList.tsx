import { UserAvatar } from "../../../components/common/UserAvatar";
import { SheetRow, SheetRows } from "../../../components/trip/SheetRow";
import { SheetSection } from "../../../components/trip/SheetSection";
import { SECTION_TITLE } from "../styles";

interface Props {
  participants: string[];
  onRemove: (name: string) => void;
  isPending: boolean;
  label?: string;
  /** The button of a row: "Eruit halen", "Badge weghalen". */
  removeLabel?: string;
}

/** The people on something, each with one button to take them off it. */
export function ParticipantList({ participants, onRemove, isPending, label = "Deelnemers", removeLabel = "Weghalen" }: Props) {
  if (participants.length === 0) return null;
  return (
    <SheetSection>
      <p className={`${SECTION_TITLE} mb-1`}>{label} ({participants.length})</p>
      <SheetRows label={label}>
        {participants.map((p) => (
          <SheetRow
            key={p}
            lead={<UserAvatar name={p} className="h-8 w-8 text-[10px]" />}
            title={p}
            action={
              <button type="button" onClick={() => onRemove(p)} disabled={isPending} aria-label={`${p}: ${removeLabel.toLowerCase()}`} className="hit-area text-[13px] font-semibold text-bad hover:underline disabled:opacity-50">
                {removeLabel}
              </button>
            }
          />
        ))}
      </SheetRows>
    </SheetSection>
  );
}
