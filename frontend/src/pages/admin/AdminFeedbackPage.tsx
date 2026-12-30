import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { MessageSquareText } from "lucide-react";
import { useAdminFeedback, useDeleteFeedback, useUpdateFeedback } from "../../hooks/useFeedback";
import { LoadFailed } from "../../components/common/LoadFailed";
import { Segmented } from "../../components/common/Segmented";
import { FEEDBACK_KINDS } from "../../components/settings/FeedbackSheet";
import { formatDateTime } from "../../utils/format";
import { toast } from "../../store/toast.store";
import type { Feedback, FeedbackStatus } from "../../types";
import { AdminDrawer } from "./AdminDrawer";
import { AdminFilter, AdminList } from "./components/AdminList";
import { AdminHead } from "./components/AdminHead";
import { AdminPage } from "./components/AdminPage";

const STATUS: { value: FeedbackStatus; label: string }[] = [
  { value: "new", label: "Nieuw" },
  { value: "seen", label: "Gezien" },
  { value: "done", label: "Opgelost" },
];
const statusLabel = (s: FeedbackStatus) => STATUS.find((o) => o.value === s)?.label ?? s;
const kindLabel = (f: Feedback) => FEEDBACK_KINDS.find((k) => k.id === f.kind)?.label ?? "Feedback";

/** What members sent through Instellingen › Feedback geven, newest first. */
export function AdminFeedbackPage() {
  const { data: items = [], isLoading, isError, refetch } = useAdminFeedback();
  const update = useUpdateFeedback();
  const remove = useDeleteFeedback();
  const [filter, setFilter] = useState<FeedbackStatus | "all">("new");
  const [openId, setOpenId] = useState<string | null>(null);
  // Kept while the sheet slides away, and followed live while it is open.
  const [last, setLast] = useState<Feedback | null>(null);
  const item = items.find((f) => f.id === openId) ?? last;

  function setStatus(f: Feedback, status: FeedbackStatus) {
    update.mutate({ id: f.id, status }, { onError: (e) => toast("error", errorText(e, "Kon de status niet wijzigen. Probeer het opnieuw.")) });
  }

  async function destroy(id: string) {
    try {
      await remove.mutateAsync(id);
      setOpenId(null);
      toast("success", "Feedback verwijderd.");
    } catch (e) {
      toast("error", errorText(e, "Kon de feedback niet verwijderen. Probeer het opnieuw."));
    }
  }

  return (
    <AdminPage>
      {isError ? <><AdminHead title="Feedback" /><LoadFailed onRetry={() => void refetch()} /></> : (
        <AdminList
          title="Feedback"
          items={filter === "all" ? items : items.filter((f) => f.status === filter)}
          noun={["bericht", "berichten"]}
          isLoading={isLoading}
          idOf={(f) => f.id}
          row={(f) => ({
            title: f.message,
            sub: [kindLabel(f), f.user_name ?? "Anoniem", f.created_at && formatDateTime(f.created_at)].filter(Boolean).join(" · "),
            right: filter === "all" && f.status !== "done" ? statusLabel(f.status) : undefined,
          })}
          onOpen={(f) => { setLast(f); setOpenId(f.id); }}
          matches={(f, q) => `${f.message} ${f.user_name ?? ""}`.toLowerCase().includes(q)}
          filters={
            <AdminFilter
              label="Status"
              value={filter}
              onChange={(v) => setFilter(v as FeedbackStatus | "all")}
              options={[...STATUS, { value: "all" as const, label: "Alles" }].map((o) => ({ value: o.value, label: `${o.label} (${o.value === "all" ? items.length : items.filter((f) => f.status === o.value).length})` }))}
            />
          }
          filterText={filter === "all" || items.length === 0 ? null : `Alleen: ${statusLabel(filter).toLowerCase()}`}
          onClearFilter={() => setFilter("all")}
          emptyIcon={<MessageSquareText size={22} />}
        />
      )}
      <AdminDrawer
        open={openId !== null}
        onClose={() => setOpenId(null)}
        title={item ? kindLabel(item) : ""}
        subtitle={item ? [item.user_name ?? "Anoniem", item.created_at && formatDateTime(item.created_at), item.app_version && `v${item.app_version}`].filter(Boolean).join(" · ") : undefined}
        remove={item ? { label: "Feedback verwijderen", title: "Feedback verwijderen?", onConfirm: () => void destroy(item.id), disabled: remove.isPending } : undefined}
      >
        {item && (
          <div className="space-y-8">
            <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">{item.message}</p>
            <Segmented fill label="Status" value={item.status} onChange={(s) => setStatus(item, s)} options={STATUS} />
          </div>
        )}
      </AdminDrawer>
    </AdminPage>
  );
}
