import { errorText } from "../../utils/errorText";
import { useState, useRef } from "react";
import { Sparkles } from "lucide-react";
import {
  useAdminChangelog,
  useCreateChangelogEntry,
  useUpdateChangelogEntry,
  useDeleteChangelogEntry,
} from "../../hooks/useChangelog";
import { AdminDrawer } from "./AdminDrawer";
import { SheetSection } from "../../components/trip/SheetSection";
import { OptionalMark } from "../../components/common/OptionalMark";
import { toDateKey } from "../../utils/date";
import { getNow } from "../../store/time.store";
import { countOf, formatDate } from "../../utils/format";
import { AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { DrawerFooter } from "./components/DrawerFooter";
import { F, L } from "./styles";
import { showMissing } from "../../utils/missingField";
import { toast } from "../../store/toast.store";
import type { ChangelogEntry } from "../../types";

function todayIso(): string {
  return toDateKey(getNow());
}

// ── Drawer (create / edit) ──────────────────────────────────────────────────────

interface FormState {
  title: string;
  released_at: string;
  itemsText: string;
}

function toEmpty(): FormState {
  return { title: "", released_at: todayIso(), itemsText: "" };
}

function ChangelogDrawer({
  entry,
  onClose,
  onRemove,
}: {
  entry: ChangelogEntry | "new" | null;
  onClose: () => void;
  onRemove: (entry: ChangelogEntry) => void;
}) {
  const isEdit = entry !== null && entry !== "new";
  const open = entry !== null;

  const createEntry = useCreateChangelogEntry();
  const updateEntry = useUpdateChangelogEntry();

  const initialForm = useRef<FormState>(
    isEdit
      ? { title: entry.title, released_at: entry.released_at, itemsText: entry.items.join("\n") }
      : toEmpty(),
  );
  const [form, setForm] = useState<FormState>(initialForm.current);

  const items = form.itemsText.split("\n").map((s) => s.trim()).filter(Boolean);
  const isValid = !!form.title.trim() && items.length > 0;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (showMissing(e.currentTarget as HTMLElement) || !isValid) return;
    try {
      if (isEdit) {
        await updateEntry.mutateAsync({ id: entry.id, title: form.title, released_at: form.released_at, items });
        toast("success", "Item bijgewerkt.");
      } else {
        await createEntry.mutateAsync({ title: form.title, released_at: form.released_at, items });
        toast("success", "Item geplaatst.");
      }
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon het item niet opslaan. Probeer het opnieuw."));
    }
  }

  const isSaving = createEntry.isPending || updateEntry.isPending;
  const isDirty = JSON.stringify(form) !== JSON.stringify(initialForm.current);

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      dirty={isDirty}
      title={isEdit ? "Item wijzigen" : "Nieuw item"}
      footer={
        <DrawerFooter
          formId="changelog-form"
          isPending={isSaving}
          isEdit={isEdit}
          submitLabel={isEdit ? undefined : "Plaatsen"}
        />
      }
      remove={isEdit ? { label: "Item verwijderen", title: `Item verwijderen?`, onConfirm: () => onRemove(entry) } : undefined}
    >
      <form id="changelog-form" onSubmit={handleSave}>
        <SheetSection className="space-y-4">
        <div>
          <label className={L}>Titel</label>
          <input
            className={F}
            aria-required
            aria-label="Titel"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="Bijvoorbeeld: snellere ritten en meer controle voor admins"
          />
        </div>
        <div>
          <label className={L}>Datum <OptionalMark /></label>
          <input
            type="date"
            className={F}
            value={form.released_at}
            onChange={(e) => setForm((f) => ({ ...f, released_at: e.target.value }))}
          />
        </div>
        <div>
          <label className={L}>Wat is er veranderd?</label>
          <textarea
            className={F}
            aria-required
            aria-label="Wat is er veranderd?"
            rows={6}
            value={form.itemsText}
            onChange={(e) => setForm((f) => ({ ...f, itemsText: e.target.value }))}
            placeholder={"Eén punt per regel, bijvoorbeeld:\nSnel een rit aanbieden vanaf het hoofdscherm\nStandaard aantal plekken staat nu op 5"}
          />
          <p className="field-hint">Eén punt per regel.</p>
        </div>
        </SheetSection>
      </form>
    </AdminDrawer>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────────

export function AdminChangelogPage() {
  const { data: entries = [], isLoading } = useAdminChangelog();
  const deleteEntry = useDeleteChangelogEntry();
  const [drawer, setDrawer] = useState<ChangelogEntry | "new" | null>(null);

  async function remove(entry: ChangelogEntry) {
    try {
      await deleteEntry.mutateAsync(entry.id);
      toast("success", "Item verwijderd.");
      setDrawer(null);
    } catch (e) {
      toast("error", errorText(e, "Kon het item niet verwijderen. Probeer het opnieuw."));
    }
  }

  return (
    <AdminPage>
      <AdminList
        title="Wat is nieuw"
        items={entries}
        noun={["item", "items"]}
        isLoading={isLoading}
        idOf={(e) => e.id}
        row={(e) => ({ title: e.title, sub: `${formatDate(e.released_at)} · ${countOf(e.items.length, "punt", "punten")}` })}
        onOpen={setDrawer}
        matches={(e, q) => [e.title, ...e.items].join(" ").toLowerCase().includes(q)}
        onNew={() => setDrawer("new")}
        newLabel="Nieuw item"
        emptyIcon={<Sparkles size={22} />}
      />

      <ChangelogDrawer
        key={typeof drawer === "object" && drawer !== null ? drawer.id : (drawer ?? "none")}
        entry={drawer}
        onClose={() => setDrawer(null)}
        onRemove={(e) => void remove(e)}
      />
    </AdminPage>
  );
}
