import { errorText } from "../../utils/errorText";
import { useState, useRef } from "react";
import { Megaphone } from "lucide-react";
import {
  useAdminAnnouncements,
  useCreateAnnouncement,
  useUpdateAnnouncement,
  useDeleteAnnouncement,
} from "../../hooks/useAnnouncements";
import { AdminDrawer } from "./AdminDrawer";
import { SheetSection } from "../../components/trip/SheetSection";
import { AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { DrawerFooter } from "./components/DrawerFooter";
import { ToggleRow } from "../../components/common/ToggleRow";
import { Switch } from "../../components/common/Switch";
import { F, FS, L } from "./styles";
import { showMissing } from "../../utils/missingField";
import { toast } from "../../store/toast.store";
import type { Announcement, AnnouncementSeverity } from "../../types";

const SEVERITY_LABEL: Record<AnnouncementSeverity, string> = {
  info: "Info",
  warning: "Waarschuwing",
  urgent: "Urgent",
};

// ── Drawer (create / edit) ──────────────────────────────────────────────────────

interface FormState {
  message: string;
  severity: AnnouncementSeverity;
  dismissible: boolean;
  active: boolean;
  notify_discord: boolean;
}

const EMPTY: FormState = { message: "", severity: "info", dismissible: true, active: true, notify_discord: false };

function AnnouncementDrawer({
  announcement,
  onClose,
  onRemove,
}: {
  announcement: Announcement | "new" | null;
  onClose: () => void;
  onRemove: (a: Announcement) => void;
}) {
  const isEdit = announcement !== null && announcement !== "new";
  const open = announcement !== null;

  const createAnnouncement = useCreateAnnouncement();
  const updateAnnouncement = useUpdateAnnouncement();

  const initialForm = useRef<FormState>(
    isEdit
      ? {
          message: announcement.message,
          severity: announcement.severity,
          dismissible: announcement.dismissible,
          active: announcement.active,
          notify_discord: announcement.notify_discord,
        }
      : EMPTY,
  );
  const [form, setForm] = useState<FormState>(initialForm.current);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (showMissing(e.currentTarget as HTMLElement)) return;
    try {
      if (isEdit) {
        await updateAnnouncement.mutateAsync({ id: announcement.id, ...form });
        toast("success", "Aankondiging bijgewerkt.");
      } else {
        await createAnnouncement.mutateAsync({
          message: form.message,
          severity: form.severity,
          dismissible: form.dismissible,
          notify_discord: form.notify_discord,
        });
        toast("success", "Aankondiging geplaatst.");
      }
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon de aankondiging niet opslaan. Probeer het opnieuw."));
    }
  }

  const isSaving = createAnnouncement.isPending || updateAnnouncement.isPending;
  const isDirty = JSON.stringify(form) !== JSON.stringify(initialForm.current);

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      dirty={isDirty}
      title={isEdit ? "Aankondiging wijzigen" : "Nieuwe aankondiging"}
      footer={
        <DrawerFooter
          formId="announcement-form"
          isPending={isSaving}
          isEdit={isEdit}
          submitLabel={isEdit ? undefined : "Plaatsen"}
        />
      }
      remove={isEdit ? { label: "Aankondiging verwijderen", title: `Aankondiging verwijderen?`, onConfirm: () => onRemove(announcement) } : undefined}
    >
      <form id="announcement-form" onSubmit={handleSave}>
        <SheetSection className="space-y-4">
        <div>
          <label className={L}>Bericht</label>
          <textarea
            className={F}
            aria-required
            aria-label="Bericht"
            rows={3}
            value={form.message}
            onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
            placeholder="Bijvoorbeeld: de parkeerplaats bij de locatie is vanaf 10:00 open."
          />
        </div>
        <div>
          <label className={L}>Type</label>
          <select
            className={FS}
            value={form.severity}
            onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value as AnnouncementSeverity }))}
          >
            <option value="info">Info (blauw)</option>
            <option value="warning">Waarschuwing (amber)</option>
            <option value="urgent">Urgent (rood)</option>
          </select>
        </div>
        </SheetSection>
        <SheetSection className="space-y-3">
        <ToggleRow
          plain
          label="Gebruikers kunnen dit sluiten"
          checked={form.dismissible}
          onChange={() => setForm((f) => ({ ...f, dismissible: !f.dismissible }))}
        />
        <ToggleRow
          plain
          label="Ook naar het Discord-kanaal sturen"
          checked={form.notify_discord}
          onChange={() => setForm((f) => ({ ...f, notify_discord: !f.notify_discord }))}
        />
        {isEdit && (
          <ToggleRow
          plain
            label="Actief"
            hint="Zichtbaar voor iedereen."
            checked={form.active}
            onChange={() => setForm((f) => ({ ...f, active: !f.active }))}
          />
        )}
        </SheetSection>
      </form>
    </AdminDrawer>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────────

export function AdminAnnouncementsPage() {
  const { data: announcements = [], isLoading } = useAdminAnnouncements();
  const updateAnnouncement = useUpdateAnnouncement();
  const deleteAnnouncement = useDeleteAnnouncement();
  const [drawer, setDrawer] = useState<Announcement | "new" | null>(null);

  async function remove(a: Announcement) {
    try {
      await deleteAnnouncement.mutateAsync(a.id);
      toast("success", "Aankondiging verwijderd.");
      setDrawer(null);
    } catch (e) {
      toast("error", errorText(e, "Kon de aankondiging niet verwijderen. Probeer het opnieuw."));
    }
  }

  function toggleActive(a: Announcement) {
    updateAnnouncement.mutate(
      { id: a.id, active: !a.active },
      { onError: (e) => toast("error", errorText(e, "Kon de status niet wijzigen. Probeer het opnieuw.")) },
    );
  }

  return (
    <AdminPage>
      <AdminList
        title="Aankondigingen"
        items={announcements}
        noun={["aankondiging", "aankondigingen"]}
        isLoading={isLoading}
        idOf={(a) => a.id}
        row={(a) => ({
          title: a.message,
          sub: [SEVERITY_LABEL[a.severity], a.created_by].filter(Boolean).join(" · "),
          control: <Switch checked={a.active} onChange={() => toggleActive(a)} label={a.active ? "Actief, tik om uit te zetten" : "Uit, tik om aan te zetten"} />,
          faded: !a.active,
        })}
        onOpen={setDrawer}
        onNew={() => setDrawer("new")}
        newLabel="Nieuwe aankondiging"
        emptyIcon={<Megaphone size={22} />}
      />

      <AnnouncementDrawer
        key={typeof drawer === "object" && drawer !== null ? drawer.id : (drawer ?? "none")}
        announcement={drawer}
        onClose={() => setDrawer(null)}
        onRemove={(a) => void remove(a)}
      />
    </AdminPage>
  );
}
