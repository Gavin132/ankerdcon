import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { Layers } from "lucide-react";
import {
  useAdminEventGroups,
  useAdminCreateEventGroup,
  useAdminUpdateEventGroup,
  useAdminDeleteEventGroup,
  useAdminBulkDeleteEventGroups,
} from "../../hooks/useAdmin";
import { showMissing } from "../../utils/missingField";
import { toast } from "../../store/toast.store";
import { countOf } from "../../utils/format";
import { AdminDrawer } from "./AdminDrawer";
import { AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { DrawerFooter } from "./components/DrawerFooter";
import { F, L } from "./styles";

type Group = { id: string; name: string };

function GroupDrawer({ group, onClose }: { group: Group | "new" | null; onClose: () => void }) {
  const create = useAdminCreateEventGroup();
  const update = useAdminUpdateEventGroup();
  const remove = useAdminDeleteEventGroup();
  const existing = group !== null && group !== "new" ? group : null;
  const [name, setName] = useState(existing?.name ?? "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (showMissing(e.currentTarget as HTMLElement)) return;
    try {
      if (existing) await update.mutateAsync({ id: existing.id, name: trimmed });
      else await create.mutateAsync(trimmed);
      toast("success", `Groep "${trimmed}" ${existing ? "bijgewerkt" : "aangemaakt"}.`);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon de groep niet opslaan. Probeer het opnieuw."));
    }
  }

  async function destroy() {
    if (!existing) return;
    try {
      await remove.mutateAsync(existing.id);
      toast("success", `Groep "${existing.name}" verwijderd.`);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon de groep niet verwijderen. Probeer het opnieuw."));
    }
  }

  return (
    <AdminDrawer
      open={group !== null}
      onClose={onClose}
      dirty={name !== (existing?.name ?? "")}
      title={existing ? "Groep wijzigen" : "Nieuwe groep"}
      footer={<DrawerFooter formId="group-form" isPending={create.isPending || update.isPending} isEdit={!!existing} />}
      remove={existing ? { label: "Groep verwijderen", title: `Groep "${existing.name}" verwijderen?`, message: "De evenementen zelf blijven bestaan.", onConfirm: () => void destroy(), disabled: remove.isPending } : undefined}
    >
      <form id="group-form" onSubmit={(e) => void save(e)}>
        <label className={L} htmlFor="group-name">Naam</label>
        <input id="group-name" aria-required className={F} value={name} onChange={(e) => setName(e.target.value)} placeholder="Bijvoorbeeld: Dokomi" />
        <p className="field-hint">Een groep houdt edities van hetzelfde evenement bij elkaar.</p>
      </form>
    </AdminDrawer>
  );
}

export function AdminEventGroupsPage() {
  const { data: groups = [], isLoading } = useAdminEventGroups();
  const bulkDelete = useAdminBulkDeleteEventGroups();
  const [drawer, setDrawer] = useState<Group | "new" | null>(null);

  async function deleteMany(ids: string[]) {
    try {
      await bulkDelete.mutateAsync(ids);
      toast("success", `${countOf(ids.length, "groep", "groepen")} verwijderd.`);
    } catch (e) {
      toast("error", "Kon de groepen niet verwijderen. Probeer het opnieuw.");
      throw e;
    }
  }

  return (
    <AdminPage>
      <AdminList
        title="Groepen"
        items={groups}
        noun={["groep", "groepen"]}
        isLoading={isLoading}
        idOf={(g) => g.id}
        row={(g) => ({ title: g.name })}
        onOpen={setDrawer}
        matches={(g, q) => g.name.toLowerCase().includes(q)}
        onNew={() => setDrawer("new")}
        newLabel="Nieuwe groep"
        onDeleteMany={deleteMany}
        emptyIcon={<Layers size={22} />}
      />
      <GroupDrawer key={drawer === null ? "none" : drawer === "new" ? "new" : drawer.id} group={drawer} onClose={() => setDrawer(null)} />
    </AdminPage>
  );
}
