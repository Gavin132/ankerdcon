import type { ReactNode } from "react";
import { useUsers } from "../../hooks/useUsers";
import type { Trip } from "../../utils/trips";
import type { User } from "../../types";
import { UserAvatar } from "../common/UserAvatar";
import { TripSheet } from "./TripSheet";

const findUser = (users: User[], p: string) => users.find((u) => u.name === p || u.discord_username === p || u.aliases?.includes(p));

/** The names behind a tile's "N zonder …" pill, each with what they still lack (a ride back, a meal). */
export function MissingPeopleSheet({
  open,
  onClose,
  trip,
  title,
  intro,
  people,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  title: string;
  intro: string;
  people: { name: string; detail?: string }[];
  footer?: ReactNode;
}) {
  const { data: users = [] } = useUsers();
  return (
    <TripSheet open={open} onClose={onClose} title={title} subtitle={`${trip.title} · ${people.length} ${people.length === 1 ? "persoon" : "personen"}`} footer={footer}>
      <p className="mb-3 text-[13px] text-ink-2">{intro}</p>
      <ul className="sheet-rows -mx-5">
        {people.map(({ name, detail }) => {
          const u = findUser(users, name);
          return (
            <li key={name} className="flex items-center gap-3 px-5 py-2.5">
              <UserAvatar name={u?.name ?? name} user={u} className="h-9 w-9 shrink-0 text-xs" />
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{u?.name ?? name}</span>
              {detail && <span className="shrink-0 text-[13px] text-ink-2">{detail}</span>}
            </li>
          );
        })}
      </ul>
    </TripSheet>
  );
}
