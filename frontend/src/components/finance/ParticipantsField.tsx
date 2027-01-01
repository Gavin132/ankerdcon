import { NamePicker } from "../common/NamePicker";
import { useHotelRooms } from "../../hooks/useCalendar";
import { useRides } from "../../hooks/useRides";
import { useMyNames, useUsers } from "../../hooks/useUsers";
import { groupPeople } from "../../utils/people";
import { splitGroups } from "../../utils/splitGroups";
import type { Trip } from "../../utils/trips";

/**
 * Who shares a cost: the picker, with the groups it is usually about one tap away. A lunch with your car should not
 * mean taking nine names off a list of thirteen.
 */
export function ParticipantsField({ options, value, onChange, trip, tripNames, problem }: {
  options: string[];
  value: string[];
  onChange: (names: string[]) => void;
  trip: Trip | null;
  /** Everyone on the event, as current names. */
  tripNames: string[];
  /** What is wrong with who was picked, once somebody tried to save. */
  problem?: string | null;
}) {
  const { data: users = [] } = useUsers();
  const { data: rides = [] } = useRides();
  const { me, myNames } = useMyNames();
  const hotelDay = trip?.days.find((d) => d.ev.is_hotel)?.ev;
  const { data: rooms = [] } = useHotelRooms(hotelDay?.id ?? "", { enabled: !!hotelDay });

  const resolve = (names: string[]) => groupPeople(names, users).map((p) => p.name).filter((n) => options.includes(n));
  const groups = me ? splitGroups({ me: me.name, myNames, trip, tripNames, rides, rooms, resolve }) : [];
  const same = (names: string[]) => names.length === value.length && names.every((n) => value.includes(n));

  return (
    <div id="expense-people">
      <p className="field-label">Wie betaalt mee</p>
      {groups.length > 1 && (
        <div role="group" aria-label="Snel kiezen" className="mb-2 flex flex-wrap gap-1.5">
          {groups.map((g) => (
            <button key={g.label} type="button" aria-pressed={same(g.names)} onClick={() => onChange(g.names)} className={`chip ${same(g.names) ? "chip-on" : "chip-off"}`}>
              {g.label}
            </button>
          ))}
        </div>
      )}
      <NamePicker multiple options={options} value={value} onChange={onChange} color="sky" placeholder="Kies personen…" invalid={!!problem} />
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </div>
  );
}
