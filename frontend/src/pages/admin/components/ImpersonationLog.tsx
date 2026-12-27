import { ScrollText } from "lucide-react";
import { EmptyState } from "../../../components/common/EmptyState";
import { LoadFailed } from "../../../components/common/LoadFailed";
import { useImpersonationLog } from "../../../hooks/useAdmin";
import { formatDateTime } from "../../../utils/format";

/** What admins did while logged in as somebody else, newest first (the server keeps it, services/impersonation_log.py). */
export function ImpersonationLog() {
  const { data: entries = [], isLoading, isError, refetch } = useImpersonationLog();

  if (isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl bg-sunken" />
        ))}
      </div>
    );
  }
  if (isError) return <LoadFailed onRetry={() => void refetch()} />;
  if (entries.length === 0) {
    return (
      <div className="card-surface">
        <EmptyState compact icon={<ScrollText size={22} />} title="Nog niets in het logboek" />
      </div>
    );
  }
  return (
    <ul className="card-surface divide-y divide-line overflow-hidden">
      {entries.map((e) => (
        <li key={e.id} className="px-4 py-3">
          <p className="text-sm font-semibold text-ink">{e.action}</p>
          <p className="mt-0.5 break-words text-xs text-ink-2">{e.admin_name} als {e.member_name}</p>
          <p className="mt-0.5 font-mono text-xs text-ink-3">{formatDateTime(e.at)}</p>
        </li>
      ))}
    </ul>
  );
}
