import { Check } from "lucide-react";
import { SheetRows } from "../../../components/trip/SheetRow";
import { useAdminUsers } from "../../../hooks/useAdmin";
import { useAdminBadges, useAssignBadge, useUnassignBadge } from "../../../hooks/useBadges";
import { toast } from "../../../store/toast.store";
import { errorText } from "../../../utils/errorText";
import type { Badge } from "../../../types";

/** Every badge with a tick for the ones this member has. A tap gives or takes it, and is saved at once. */
export function BadgeToggles({ userId }: { userId: string }) {
  const { data: badges = [] } = useAdminBadges();
  // From the live list, so the ticks follow what was just changed.
  const { data: users = [] } = useAdminUsers();
  const user = users.find((u) => u.id === userId);
  const assign = useAssignBadge();
  const unassign = useUnassignBadge();
  const mine = user?.badge_ids ?? [];

  function toggle(badge: Badge) {
    const ids = { userId, badgeId: badge.id };
    if (mine.includes(badge.id)) unassign.mutate(ids, { onError: (e) => toast("error", errorText(e, "Kon de badge niet weghalen. Probeer het opnieuw.")) });
    else assign.mutate(ids, { onError: (e) => toast("error", errorText(e, "Kon de badge niet toekennen. Probeer het opnieuw.")) });
  }

  if (badges.length === 0) return <p className="text-[13px] text-ink-2">Er zijn nog geen badges. Maak er een onder Badges.</p>;
  return (
    <SheetRows label={`Badges van ${user?.name ?? "dit lid"}`}>
      {badges.map((b) => {
        const has = mine.includes(b.id);
        return (
          <li key={b.id}>
            <button type="button" aria-pressed={has} onClick={() => toggle(b)} className={`flex min-h-[52px] w-full items-center gap-3 px-5 py-2.5 text-left transition-colors ${has ? "bg-brand-soft" : "hover:bg-sunken"}`}>
              <img loading="lazy" decoding="async" src={b.image_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
              <span className="min-w-0 flex-1 break-words text-[15px] font-semibold text-ink">{b.name}</span>
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${has ? "bg-selected text-selected-on" : "border-1.5 border-line"}`} aria-hidden>
                {has && <Check size={12} />}
              </span>
            </button>
          </li>
        );
      })}
    </SheetRows>
  );
}
