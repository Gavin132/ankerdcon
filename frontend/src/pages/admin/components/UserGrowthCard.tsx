import { lazy, Suspense, useMemo } from "react";
import { TrendingUp } from "lucide-react";
import { EmptyState } from "../../../components/common/EmptyState";
import type { User } from "../../../types";

const MONTHS_NL = ["jan","feb","mrt","apr","mei","jun","jul","aug","sep","okt","nov","dec"];

// recharts is about 400 kB; the page opens without it and the chart follows.
const UserGrowthChart = lazy(() => import("./UserGrowthChart"));

/** New members per month and the running total, under the list of members. */
export function UserGrowthCard({ users }: { users: User[] }) {
  const data = useMemo(() => {
    const withDate = users.filter((u) => u.created_at);
    if (!withDate.length) return [];
    const map = new Map<string, number>();
    for (const u of withDate) {
      const month = u.created_at!.slice(0, 7);
      map.set(month, (map.get(month) ?? 0) + 1);
    }
    const sorted = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    let cum = 0;
    return sorted.map(([month, n]) => {
      cum += n;
      const [y, m] = month.split("-");
      return { label: `${MONTHS_NL[parseInt(m) - 1]} '${y.slice(2)}`, newUsers: n, cumulative: cum };
    });
  }, [users]);

  return (
    <div className="card-surface p-4 sm:p-5">
      <div className="mb-4 flex items-center gap-2">
        <TrendingUp size={14} className="text-ink-3" />
        <p className="section-label">Gebruikersgroei</p>
      </div>
      {data.length === 0 ? (
        <EmptyState compact icon={<TrendingUp size={22} />} title="Geen data beschikbaar" />
      ) : (
        <>
          <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-sunken" />}>
            <UserGrowthChart data={data} />
          </Suspense>
          <div className="mt-2 flex items-center justify-end gap-4">
            <span className="label-quiet flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-brand" /> Nieuw
            </span>
            <span className="label-quiet flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-ink-3" /> Cumulatief
            </span>
          </div>
        </>
      )}
    </div>
  );
}
