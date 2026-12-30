import { errorText } from "../../utils/errorText";
import { useState, useRef } from "react";
import { ShieldCheck, Upload, Link, Check } from "lucide-react";
import { UserAvatar } from "../../components/common/UserAvatar";
import {
  useAdminBadges,
  useCreateBadge,
  useUpdateBadge,
  useDeleteBadge,
  useReorderBadges,
  useAssignBadge,
  useUnassignBadge,
} from "../../hooks/useBadges";
import { useAdminUsers } from "../../hooks/useAdmin";
import { uploadBadgeImage } from "../../services/badges.service";
import { AdminDrawer } from "./AdminDrawer";
import { AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { DrawerFooter } from "./components/DrawerFooter";
import { F, L, SECTION } from "./styles";
import { countOf } from "../../utils/format";
import { showMissing } from "../../utils/missingField";
import { ParticipantList } from "./components/ParticipantList";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { toast } from "../../store/toast.store";
import type { Badge, User } from "../../types";

// ── Badge drawer (create / edit) ───────────────────────────────────────────────

interface BadgeFormState {
  name: string;
  description: string;
  image_url: string;
  display_order: number;
}

const EMPTY: BadgeFormState = { name: "", description: "", image_url: "", display_order: 0 };

function BadgeDrawer({
  badge,
  users,
  onClose,
  onRemove,
}: {
  badge: Badge | "new" | null;
  users: User[];
  onClose: () => void;
  onRemove: (b: Badge) => void;
}) {
  const isEdit = badge !== null && badge !== "new";
  const open = badge !== null;

  const createBadge = useCreateBadge();
  const updateBadge = useUpdateBadge();
  const unassign = useUnassignBadge();
  const owners = isEdit ? users.filter((u) => (u.badge_ids ?? []).includes(badge.id)) : [];

  function takeAway(name: string) {
    const owner = owners.find((u) => u.name === name);
    if (!isEdit || !owner?.id) return;
    unassign.mutate({ userId: owner.id, badgeId: badge.id }, { onError: (e) => toast("error", errorText(e, "Kon de badge niet weghalen. Probeer het opnieuw.")) });
  }

  const initialForm = useRef<BadgeFormState>(
    isEdit
      ? { name: badge.name, description: badge.description, image_url: badge.image_url, display_order: badge.display_order }
      : EMPTY,
  );
  const [form, setForm] = useState<BadgeFormState>(initialForm.current);
  const [uploading, setUploading] = useState(false);
  const [urlMode, setUrlMode] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = (k: keyof BadgeFormState) => (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) {
      toast("error", "Alleen afbeeldingen zijn toegestaan.");
      return;
    }
    setUploading(true);
    try {
      const url = await uploadBadgeImage(file);
      setForm((f) => ({ ...f, image_url: url }));
    } catch (e) {
      toast("error", errorText(e, "Kon de afbeelding niet uploaden. Probeer het opnieuw."));
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (showMissing(e.currentTarget as HTMLElement)) return;
    if (!form.image_url) {
      toast("error", "Kies nog een afbeelding.");
      return;
    }
    try {
      if (isEdit) {
        await updateBadge.mutateAsync({ id: badge.id, ...form });
        toast("success", `${form.name} bijgewerkt.`);
      } else {
        await createBadge.mutateAsync(form);
        toast("success", `${form.name} aangemaakt.`);
      }
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon de badge niet opslaan. Probeer het opnieuw."));
    }
  }

  const isSaving = createBadge.isPending || updateBadge.isPending;
  const isPending = isSaving || uploading;
  const isDirty = JSON.stringify(form) !== JSON.stringify(initialForm.current);

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      dirty={isDirty}
      title={isEdit ? "Badge wijzigen" : "Nieuwe badge"}
      subtitle={isEdit ? badge.name : undefined}
      footer={
        <DrawerFooter
          formId="badge-form"
          isPending={isPending}
          isEdit={isEdit}
        />
      }
      remove={isEdit ? { label: "Badge verwijderen", title: `${badge.name} verwijderen?`, message: owners.length > 0 ? `${countOf(owners.length, "persoon heeft", "mensen hebben")} deze badge en raakt die kwijt.` : undefined, onConfirm: () => onRemove(badge) } : undefined}
    >
      <form id="badge-form" onSubmit={handleSave}>
        <div className={`${SECTION} space-y-4`}>
        <div>
          <label className={L}>Naam</label>
          <input className={F} aria-required aria-label="Naam" value={form.name} onChange={set("name")} placeholder="Bijvoorbeeld: Reisleider" />
        </div>
        <div>
          <label className={L}>Omschrijving</label>
          <input
            className={F}
            aria-required
            aria-label="Omschrijving"
            value={form.description}
            onChange={set("description")}
            placeholder="Bijvoorbeeld: verantwoordelijk voor de reisgroep"
          />
        </div>
        {/* Image input */}
        <div>
          <div className="flex items-center justify-between">
            <label className={`${L} !mb-0`}>Afbeelding</label>
            <button
              type="button"
              onClick={() => setUrlMode((v) => !v)}
              className="hit-area flex items-center gap-1 text-xs text-ink-3 hover:text-brand-text transition-colors"
            >
              {urlMode ? <><Upload size={14} /> Upload</> : <><Link size={14} /> URL invoeren</>}
            </button>
          </div>

          {urlMode ? (
            <input
              className={F}
              value={form.image_url}
              onChange={set("image_url")}
              placeholder="https://…"
            />
          ) : (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files[0];
                  if (file) handleFile(file);
                }}
                disabled={uploading}
                className={`w-full rounded-xl border-1.5 border-dashed px-4 py-5 text-center transition-colors ${
                  dragOver
                    ? "border-brand-text bg-brand-soft"
                    : "border-line bg-paper hover:border-ink-3 hover:bg-sunken"
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {uploading ? (
                  <p className="text-xs text-ink-3">Uploaden…</p>
                ) : (
                  <>
                    <Upload size={16} className="mx-auto mb-1.5 text-ink-3" />
                    <p className="text-xs font-medium text-ink-3">
                      Kies een afbeelding
                    </p>
                    <p className="text-xs text-ink-3 mt-0.5">PNG, JPG, GIF, WebP</p>
                  </>
                )}
              </button>
            </>
          )}

          {form.image_url && (
            <div className="mt-2 flex items-center gap-2">
              <img loading="lazy" decoding="async"
                src={form.image_url}
                alt="Voorbeeld"
                className="h-9 w-9 rounded-full object-cover border border-line"
              />
              <span className="text-xs text-ink-3">Voorbeeld</span>
            </div>
          )}
        </div>
        </div>
        <ParticipantList participants={owners.map((u) => u.name)} onRemove={takeAway} isPending={unassign.isPending} label="Wie heeft deze badge" />
      </form>
    </AdminDrawer>
  );
}

// ── Badges of one member ───────────────────────────────────────────────────────

/** Pick somebody, then tap the badges they have. */
function AssignDrawer({ open, onClose, users, badges }: { open: boolean; onClose: () => void; users: User[]; badges: Badge[] }) {
  const [search, setSearch] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const assign = useAssignBadge();
  const unassign = useUnassignBadge();
  // From the live list, so the ticks follow what was just changed.
  const user = users.find((u) => u.id === userId) ?? null;
  const q = search.trim().toLowerCase();
  const found = users.filter((u) => !q || [u.name, ...(u.aliases ?? [])].some((n) => n.toLowerCase().includes(q)));

  function toggle(badge: Badge) {
    if (!user?.id) return;
    const ids = { userId: user.id, badgeId: badge.id };
    if ((user.badge_ids ?? []).includes(badge.id)) unassign.mutate(ids, { onError: (e) => toast("error", errorText(e, "Kon de badge niet weghalen. Probeer het opnieuw.")) });
    else assign.mutate(ids, { onError: (e) => toast("error", errorText(e, "Kon de badge niet toekennen. Probeer het opnieuw.")) });
  }

  return (
    <AdminDrawer open={open} onClose={onClose} onBack={user ? () => setUserId(null) : undefined} viewKey={user ? "badges" : "people"} title={user ? user.name : "Badges van een lid"}>
      {user ? (
        <SheetRows label={`Badges van ${user.name}`}>
          {badges.map((b) => {
            const has = (user.badge_ids ?? []).includes(b.id);
            return (
              <li key={b.id}>
                <button type="button" aria-pressed={has} onClick={() => toggle(b)} className="flex min-h-[52px] w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-sunken">
                  <img loading="lazy" decoding="async" src={b.image_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                  <span className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{b.name}</span>
                  {has && <Check size={18} className="shrink-0 text-brand-text" aria-hidden />}
                </button>
              </li>
            );
          })}
        </SheetRows>
      ) : (
        <>
          <input className={F} aria-label="Zoek een lid" placeholder="Zoek op naam of alias…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <SheetRows className="mt-3" label="Leden">
            {found.map((u) => (
              <SheetRow
                key={u.id}
                lead={<UserAvatar name={u.name} user={u} className="h-9 w-9 text-xs" />}
                title={u.name}
                right={(u.badge_ids ?? []).length || undefined}
                onClick={() => setUserId(u.id ?? null)}
              />
            ))}
          </SheetRows>
          {found.length === 0 && <p className="py-4 text-[15px] text-ink-2">Niemand gevonden.</p>}
        </>
      )}
    </AdminDrawer>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────────

export function AdminBadgesPage() {
  const { data: badges = [], isLoading } = useAdminBadges();
  const { data: users = [] } = useAdminUsers();
  const deleteBadge = useDeleteBadge();
  const reorderBadges = useReorderBadges();
  const [drawer, setDrawer] = useState<Badge | "new" | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);

  async function remove(badge: Badge) {
    try {
      await deleteBadge.mutateAsync(badge.id);
      toast("success", `${badge.name} verwijderd.`);
      setDrawer(null);
    } catch (e) {
      toast("error", errorText(e, "Kon de badge niet verwijderen. Probeer het opnieuw."));
    }
  }

  function move(index: number, by: -1 | 1) {
    const next = [...badges];
    const [moved] = next.splice(index, 1);
    next.splice(index + by, 0, moved);
    reorderBadges.mutate(next.map((b, i) => ({ id: b.id, display_order: i })), {
      onError: (e) => toast("error", errorText(e, "Kon de volgorde niet opslaan. Probeer het opnieuw.")),
    });
  }

  return (
    <AdminPage>
      <AdminList
        title="Badges"
        items={badges}
        noun={["badge", "badges"]}
        isLoading={isLoading}
        idOf={(b) => b.id}
        row={(b) => {
          const owners = users.filter((u) => (u.badge_ids ?? []).includes(b.id)).length;
          return {
            lead: <img loading="lazy" decoding="async" src={b.image_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />,
            title: b.name,
            sub: b.description,
            right: owners > 0 ? countOf(owners, "persoon", "mensen") : undefined,
          };
        }}
        onOpen={setDrawer}
        matches={(b, q) => `${b.name} ${b.description}`.toLowerCase().includes(q)}
        onNew={() => setDrawer("new")}
        newLabel="Nieuwe badge"
        options={[{ label: "Badges van een lid", hint: "Kies iemand en geef er meer tegelijk", onClick: () => setAssignOpen(true) }]}
        onMove={move}
        emptyIcon={<ShieldCheck size={22} />}
      />

      <BadgeDrawer
        key={typeof drawer === "object" && drawer !== null ? drawer.id : (drawer ?? "none")}
        badge={drawer}
        users={users}
        onClose={() => setDrawer(null)}
        onRemove={(b) => void remove(b)}
      />
      <AssignDrawer open={assignOpen} onClose={() => setAssignOpen(false)} users={users} badges={badges} />
    </AdminPage>
  );
}
