import { useState } from "react";
import { Layers } from "lucide-react";
import {
  useAdminMealCategories,
  useAdminCreateMealCategory,
  useAdminUpdateMealCategory,
  useAdminDeleteMealCategory,
} from "../../hooks/useAdmin";
import { ToggleRow } from "../../components/common/ToggleRow";
import { ApiError } from "../../lib/api/client";
import { showMissing } from "../../utils/missingField";
import { toast } from "../../store/toast.store";
import type { MealCategory } from "../../types";
import { AdminDrawer } from "./AdminDrawer";
import { AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { DrawerFooter } from "./components/DrawerFooter";
import { F, L } from "./styles";

type Flag = "has_signup" | "has_cost" | "has_transport" | "is_meal";

/** What each switch means, in the words an admin thinks in. */
const FLAGS: { key: Flag; label: string; short: string; hint: string }[] = [
  { key: "has_signup", label: "Aanmelden", short: "aanmelden", hint: "Mensen kunnen zich aanmelden." },
  { key: "has_cost", label: "Prijs", short: "prijs", hint: "Een bedrag per persoon." },
  { key: "has_transport", label: "Vervoer", short: "vervoer", hint: "Er kan een rit naartoe geregeld worden." },
  { key: "is_meal", label: "Telt als eten", short: "telt als eten", hint: "Menu en dieetwensen, en het telt mee bij “nergens bij”." },
];

const summary = (c: MealCategory) => {
  const on = FLAGS.filter((f) => c[f.key]).map((f) => f.short).join(", ");
  return on ? on[0].toUpperCase() + on.slice(1) : "Alleen een tijd en plek";
};

const apiMessage = (err: unknown, fallback: string) => (err instanceof ApiError && err.message ? err.message : fallback);

function CategoryDrawer({ category, onClose }: { category: MealCategory | "new" | null; onClose: () => void }) {
  const create = useAdminCreateMealCategory();
  const update = useAdminUpdateMealCategory();
  const remove = useAdminDeleteMealCategory();
  const existing = category !== null && category !== "new" ? category : null;
  const [start] = useState(() => ({
    name: existing?.name ?? "",
    has_signup: existing?.has_signup ?? true,
    has_cost: existing?.has_cost ?? true,
    has_transport: existing?.has_transport ?? true,
    is_meal: existing?.is_meal ?? false,
  }));
  const [form, setForm] = useState(start);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const payload = { ...form, name: form.name.trim() };
    if (showMissing(e.currentTarget as HTMLElement)) return;
    try {
      if (existing) await update.mutateAsync({ id: existing.id, payload });
      else await create.mutateAsync(payload);
      toast("success", `Categorie "${payload.name}" ${existing ? "bijgewerkt" : "aangemaakt"}.`);
      onClose();
    } catch (err) {
      toast("error", apiMessage(err, "Kon de categorie niet opslaan. Probeer het opnieuw."));
    }
  }

  async function destroy() {
    if (!existing) return;
    try {
      await remove.mutateAsync(existing.id);
      toast("success", `Categorie "${existing.name}" verwijderd.`);
      onClose();
    } catch (err) {
      toast("error", apiMessage(err, "Kon de categorie niet verwijderen. Probeer het opnieuw."));
    }
  }

  return (
    <AdminDrawer
      open={category !== null}
      onClose={onClose}
      dirty={JSON.stringify(form) !== JSON.stringify(start)}
      title={existing ? "Categorie wijzigen" : "Nieuwe categorie"}
      footer={<DrawerFooter formId="category-form" isPending={create.isPending || update.isPending} isEdit={!!existing} />}
      remove={existing ? { label: "Categorie verwijderen", title: `Categorie "${existing.name}" verwijderen?`, onConfirm: () => void destroy(), disabled: remove.isPending } : undefined}
    >
      <form id="category-form" onSubmit={(e) => void save(e)} className="space-y-6">
        <div>
          <label className={L} htmlFor="category-name">Naam</label>
          <input id="category-name" aria-required className={F} maxLength={40} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Bijvoorbeeld: Groepsfoto" />
        </div>
        <div className="space-y-4">
          {FLAGS.map((f) => (
            <ToggleRow key={f.key} plain label={f.label} hint={f.hint} checked={form[f.key]} onChange={() => setForm({ ...form, [f.key]: !form[f.key] })} />
          ))}
        </div>
      </form>
    </AdminDrawer>
  );
}

/** Beheer › Categorieën: the kinds of activity members can pick, and what each one has. */
export function AdminMealCategoriesPage() {
  const { data: categories = [], isLoading } = useAdminMealCategories();
  const update = useAdminUpdateMealCategory();
  const [drawer, setDrawer] = useState<MealCategory | "new" | null>(null);

  async function move(index: number, by: -1 | 1) {
    if (update.isPending) return;
    const order = [...categories];
    const [moved] = order.splice(index, 1);
    order.splice(index + by, 0, moved);
    try {
      // Number them by position, so ties or gaps from earlier edits cannot leave the order unclear.
      await Promise.all(
        order.flatMap((c, i) => (c.sort_order === i ? [] : [update.mutateAsync({ id: c.id, payload: { sort_order: i } })])),
      );
    } catch (err) {
      toast("error", apiMessage(err, "Kon de volgorde niet opslaan. Probeer het opnieuw."));
    }
  }

  return (
    <AdminPage>
      <AdminList
        title="Categorieën"
        items={categories}
        noun={["categorie", "categorieën"]}
        isLoading={isLoading}
        idOf={(c) => c.id}
        row={(c) => ({ title: c.name, sub: summary(c) })}
        onOpen={setDrawer}
        matches={(c, q) => c.name.toLowerCase().includes(q)}
        onNew={() => setDrawer("new")}
        newLabel="Nieuwe categorie"
        onMove={(i, by) => void move(i, by)}
        moveHint="De bovenste staat voorgeselecteerd bij een nieuwe activiteit."
        emptyIcon={<Layers size={22} />}
      />
      <CategoryDrawer key={drawer === null ? "none" : drawer === "new" ? "new" : drawer.id} category={drawer} onClose={() => setDrawer(null)} />
    </AdminPage>
  );
}
