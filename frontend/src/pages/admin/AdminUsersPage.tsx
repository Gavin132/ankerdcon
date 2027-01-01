import { errorText } from "../../utils/errorText";
import { useState, useRef } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Users } from "lucide-react";
import {
  useAdminUsers,
  useAdminCreateUser,
  useAdminUpdateUser,
  useAdminDeleteUser,
  useAdminBulkDeleteUsers,
  useAdminBulkDeactivateUsers,
} from "../../hooks/useAdmin";
import { UserAvatar } from "../../components/common/UserAvatar";
import { AliasInput } from "../../components/common/AliasInput";
import { withTypedAlias } from "../../utils/aliases";
import { AdminDrawer } from "./AdminDrawer";
import { toast } from "../../store/toast.store";
import type { User } from "../../types";
import { F, L, SECTION } from "./styles";
import { AdminFilter, AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { BadgeToggles } from "./components/BadgeToggles";
import { DrawerFooter } from "./components/DrawerFooter";
import { ToggleRow } from "../../components/common/ToggleRow";
import { OptionalMark } from "../../components/common/OptionalMark";
import { useAdminBadges } from "../../hooks/useBadges";
import { useCurrentUser } from "../../hooks/useUsers";
import { askConfirm } from "../../store/confirm.store";
import { UserGrowth } from "./components/UserGrowth";
import { ImpersonationLog } from "./components/ImpersonationLog";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { useImpersonate } from "../../hooks/useImpersonate";
import { UserMergeSheet } from "./components/UserMergeSheet";
import { countOf } from "../../utils/format";

// ── Create drawer ─────────────────────────────────────────────────────────────

const createSchema = z.object({
  name: z.string().min(2, "Min 2 tekens").max(30, "Max 30 tekens"),
  discord_id: z.string().optional(),
  is_admin: z.boolean().optional(),
  is_viewer: z.boolean().optional(),
});
type CreateForm = z.infer<typeof createSchema>;

function UserCreateDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const createMutation = useAdminCreateUser();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
    watch,
    setValue,
  } = useForm<CreateForm>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: "", discord_id: "", is_admin: false, is_viewer: false },
  });
  const isAdmin = watch("is_admin");
  const isViewer = watch("is_viewer");
  const [aliases, setAliases] = useState<string[]>([]);
  const [aliasInput, setAliasInput] = useState("");
  const dirty = isDirty || aliases.length > 0 || !!aliasInput.trim();
  function close() {
    reset();
    setAliases([]);
    setAliasInput("");
    onClose();
  }

  async function onSubmit(values: CreateForm) {
    try {
      await createMutation.mutateAsync({
        name: values.name,
        discord_id: values.discord_id || undefined,
        aliases: withTypedAlias(aliases, aliasInput),
        is_admin: values.is_admin,
        // Only sent when it is on: a database without the column yet must still be able to add anyone.
        ...(values.is_viewer ? { is_viewer: true } : {}),
      });
      toast("success", `${values.name} toegevoegd.`);
      close();
    } catch (e) {
      toast("error", errorText(e, "Kon gebruiker niet aanmaken."));
    }
  }

  return (
    <AdminDrawer
      open={open}
      onClose={close}
      dirty={dirty}
      title="Nieuw lid"
      footer={
        <DrawerFooter
          formId="user-create-form"
          isPending={createMutation.isPending}
          isEdit={false}
        />
      }
    >
      <form id="user-create-form" onSubmit={handleSubmit(onSubmit)}>
        <div className={`${SECTION} space-y-4`}>
        <div>
          <label className={L}>Naam</label>
          <input
            {...register("name")}
            className={F}
            placeholder="Discord weergavenaam"
            autoFocus
          />
          {errors.name && (
            <p className="field-error">{errors.name.message}</p>
          )}
          <p className="field-hint">
            Zo staat dit lid overal in de app.
          </p>
        </div>

        <div>
          <label className={L}>Discord ID <OptionalMark /></label>
          <input
            {...register("discord_id")}
            className={`${F} font-mono`}
            placeholder="123456789012345678"
          />
          <p className="field-hint">
            Alleen voor wie zelf met Discord gaat inloggen. Zonder kun je iemand ook overal aan toevoegen.
          </p>
        </div>

        <div>
          <label className={L} htmlFor="create-alias">Aliassen <OptionalMark /></label>
          <AliasInput id="create-alias" aliases={aliases} onChange={setAliases} typed={aliasInput} onTyped={setAliasInput} />
        </div>
        </div>

        <div className={`${SECTION} space-y-3`}>
        <ToggleRow
          plain
          label="Admin-rechten"
          checked={!!isAdmin}
          onChange={() => setValue("is_admin", !isAdmin, { shouldDirty: true })}
        />
        <ToggleRow
          plain
          label="Alleen kijken"
          hint="Kan alles bekijken, maar niets aanpassen of zich ergens voor aanmelden."
          checked={!!isViewer}
          onChange={() => setValue("is_viewer", !isViewer, { shouldDirty: true })}
        />
        </div>
      </form>
    </AdminDrawer>
  );
}

// ── Edit drawer ───────────────────────────────────────────────────────────────

const editSchema = z.object({
  discord_id: z.string().trim().regex(/^(\d{15,22})?$/, "Een nummer van 17 tot 19 cijfers, geen gebruikersnaam").optional(),
  phone_number: z.string().optional(),
  pronouns: z.string().max(40, "Max 40 tekens").optional(),
  bio: z.string().max(200, "Max 200 tekens").optional(),
  color: z
    .string()
    .regex(/^(#[0-9a-fA-F]{3,6})?$/, "Gebruik hex kleur (#rrggbb)")
    .optional(),
  is_admin: z.boolean().optional(),
  is_viewer: z.boolean().optional(),
  is_active: z.boolean().optional(),
});
type EditForm = z.infer<typeof editSchema>;

function UserEditDrawer({
  user,
  badgeIds,
  onClose,
  onRemove,
  onMerge,
}: {
  user: User | null;
  /** The badges this member has now: they are saved at once, so the opened `user` can be behind. */
  badgeIds: string[];
  onClose: () => void;
  onRemove: (user: User) => void;
  onMerge: (user: User) => void;
}) {
  const updateMutation = useAdminUpdateUser();
  const { data: me } = useCurrentUser();
  const { impersonate, pending: impersonating } = useImpersonate();
  const { data: badges = [] } = useAdminBadges();
  const [showBadges, setShowBadges] = useState(false);
  const badgeNames = badges.filter((b) => badgeIds.includes(b.id)).map((b) => b.name).join(", ");
  const initialAliases = useRef<string[]>(user?.aliases ?? []);
  const [aliases, setAliases] = useState<string[]>(initialAliases.current);
  const [aliasInput, setAliasInput] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
    watch,
    setValue,
  } = useForm<EditForm>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      discord_id: user?.discord_id ?? "",
      phone_number: user?.phone_number ?? "",
      pronouns: user?.pronouns ?? "",
      bio: user?.bio ?? "",
      color: user?.color ?? "",
      is_admin: user?.is_admin ?? false,
      is_viewer: user?.is_viewer ?? false,
      is_active: user?.is_active !== false,
    },
  });
  const isAdmin = watch("is_admin");
  const isViewer = watch("is_viewer");
  const isActive = watch("is_active");

  async function onSubmit(values: EditForm) {
    // Deactivating takes the member off every event and sends a Discord message, so it asks first.
    if (user?.is_active !== false && values.is_active === false) {
      const ok = await askConfirm({
        title: `${user!.name} deactiveren?`,
        message: "Deze persoon kan niet meer inloggen, gaat van alles af wat nog komt en krijgt een bericht op Discord. Auto's die deze persoon zou rijden vervallen, en wie daarin zat krijgt bericht.",
        confirmLabel: "Deactiveren",
        cancelLabel: "Annuleren",
        destructive: true,
      });
      if (!ok) return;
    }
    try {
      // is_viewer only when it was changed: a database without the column yet must still save everything else.
      const { is_viewer, is_active, discord_id, ...rest } = values;
      await updateMutation.mutateAsync({
        id: user!.id!,
        ...rest,
        aliases: withTypedAlias(aliases, aliasInput),
        ...((discord_id ?? "") !== (user?.discord_id ?? "") ? { discord_id } : {}),
        ...((is_viewer ?? false) !== (user?.is_viewer ?? false) ? { is_viewer } : {}),
        ...((is_active ?? true) !== (user?.is_active !== false) ? { is_active } : {}),
      });
      toast("success", `${user!.name} bijgewerkt.`);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon gebruiker niet bijwerken."));
    }
  }

  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      toast("success", "Discord ID gekopieerd.");
    } catch (e) {
      toast("error", errorText(e, "Kopiëren lukte niet. Probeer het opnieuw."));
    }
  }

  const aliasesDirty = JSON.stringify(aliases) !== JSON.stringify(initialAliases.current);
  // The server refuses to sign in as another admin, or as somebody who is switched off.
  const canSignInAs = !!user && !user.is_admin && user.is_active !== false && user.name !== me?.name;
  const dirty = isDirty || aliasesDirty || !!aliasInput.trim();
  /** Merging is another sheet: what was typed here would be gone. */
  async function merge() {
    if (!user) return;
    if (dirty && !(await askConfirm({ title: "Wijzigingen weggooien?", message: "Je hebt hier iets aangepast dat nog niet is opgeslagen.", confirmLabel: "Weggooien", cancelLabel: "Terug", destructive: true }))) return;
    onMerge(user);
  }

  return (
    <AdminDrawer
      open={!!user}
      onClose={onClose}
      dirty={dirty}
      title={user?.name ?? ""}
      subtitle={
        user?.discord_username
          ? `@${user.discord_username}`
          : undefined
      }
      footer={
        <DrawerFooter
          formId="user-edit-form"
          isPending={updateMutation.isPending}
          isEdit
        />
      }
      remove={user ? { label: "Lid verwijderen", title: `${user.name} verwijderen?`, message: "Deze persoon gaat van alle ritten, activiteiten, dagen en kamers af, en auto's die deze persoon zou rijden vervallen. Dit kan niet ongedaan worden gemaakt. Alleen de toegang blokkeren? Zet dan Account actief uit.", onConfirm: () => onRemove(user) } : undefined}
    >
      {user && (
        <form
          id="user-edit-form"
          onSubmit={handleSubmit(onSubmit)}
        >
          <SheetRows>
            <SheetRow title="Badges" sub={badgeNames || "Nog geen, tik om er een te geven"} expanded={showBadges} onClick={() => setShowBadges((v) => !v)}>
              {showBadges && <div className="px-5 pb-3"><BadgeToggles userId={user.id!} /></div>}
            </SheetRow>
            {canSignInAs && (
              <SheetRow title={`Inloggen als ${user.name}`} sub="De app gebruiken op hun naam" onClick={() => void impersonate(user)} disabled={impersonating} />
            )}
            {user.is_placeholder && <SheetRow title="Samenvoegen met een lid" sub="Nog niemand logde in met dit tijdelijke profiel" onClick={() => void merge()} />}
            {user.discord_id && <SheetRow title="Discord ID" sub={user.discord_id} onClick={() => void copyId(user.discord_id!)} right="Kopiëren" />}
          </SheetRows>

          <div className={`${SECTION} space-y-4`}>
          {user.is_placeholder && (
            <div>
              <label className={L} htmlFor="edit-discord-id">Discord ID <OptionalMark /></label>
              <input
                id="edit-discord-id"
                inputMode="numeric"
                className={`input-field font-mono ${errors.discord_id ? "input-invalid" : ""}`}
                placeholder="123456789012345678"
                {...register("discord_id")}
              />
              {errors.discord_id ? (
                <p className="field-error">{errors.discord_id.message}</p>
              ) : (
                <p className="field-hint">Logt deze persoon daarna met Discord in, dan komt die op dit profiel. Samenvoegen is dan niet nodig.</p>
              )}
            </div>
          )}
          <div>
            <label className={L}>Telefoonnummer <OptionalMark /></label>
            <input
              {...register("phone_number")}
              className={F}
              placeholder="+31 6…"
            />
          </div>

          <div>
            <label className={L}>Voornaamwoorden <OptionalMark /></label>
            <input
              {...register("pronouns")}
              className={F}
              placeholder="hij/hem"
            />
            {errors.pronouns && (
              <p className="field-error">
                {errors.pronouns.message}
              </p>
            )}
          </div>

          <div>
            <label className={L}>Bio</label>
            <textarea
              {...register("bio")}
              rows={3}
              className={`${F} resize-none`}
              placeholder="Over mij…"
            />
            {errors.bio && (
              <p className="field-error">{errors.bio.message}</p>
            )}
          </div>

          <div>
            <label className={L}>Kleur</label>
            <input
              {...register("color")}
              className={`${F} font-mono`}
              placeholder="#3b82f6"
            />
            {errors.color && (
              <p className="field-error">
                {errors.color.message}
              </p>
            )}
          </div>

          {/* Aliases */}
          <div>
            <label className={L} htmlFor="edit-alias">Aliassen <OptionalMark /></label>
            <AliasInput id="edit-alias" aliases={aliases} onChange={setAliases} typed={aliasInput} onTyped={setAliasInput} />
            <p className="field-hint">
              Zo vinden mensen dit lid ook als ze een van deze namen typen.
            </p>
          </div>
          </div>

          <div className={`${SECTION} space-y-3`}>
          <ToggleRow
          plain
            label="Admin-rechten"
            checked={!!isAdmin}
            onChange={() => setValue("is_admin", !isAdmin, { shouldDirty: true })}
          />
          <ToggleRow
          plain
            label="Alleen kijken"
            hint="Kan alles bekijken, maar niets aanpassen of zich ergens voor aanmelden."
            checked={!!isViewer}
            onChange={() => setValue("is_viewer", !isViewer, { shouldDirty: true })}
          />
          <ToggleRow
          plain
            label="Account actief"
            hint="Uitzetten blokkeert inloggen en haalt de persoon van alle evenementen af."
            checked={isActive !== false}
            onChange={() => setValue("is_active", isActive === false, { shouldDirty: true })}
          />
          </div>
        </form>
      )}
    </AdminDrawer>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function AdminUsersPage() {
  const { data: users = [], isLoading } = useAdminUsers();
  const deleteMutation = useAdminDeleteUser();
  const bulkDeleteMutation = useAdminBulkDeleteUsers();
  const bulkDeactivateMutation = useAdminBulkDeactivateUsers();
  const [editing, setEditing] = useState<User | null>(null);
  const [merging, setMerging] = useState<User | null>(null);
  const [onlyPlaceholders, setOnlyPlaceholders] = useState(false);
  const [creating, setCreating] = useState(false);
  const [extra, setExtra] = useState<"growth" | "log" | null>(null);

  const placeholderCount = users.filter((u) => u.is_placeholder).length;
  // Switched on and the last placeholder merged away: back to everyone, not to an empty list with no way out.
  const placeholdersOnly = onlyPlaceholders && placeholderCount > 0;
  const shown = placeholdersOnly ? users.filter((u) => u.is_placeholder) : users;

  async function remove(user: User) {
    try {
      await deleteMutation.mutateAsync(user.id!);
      toast("success", `${user.name} verwijderd.`);
      setEditing(null);
    } catch (e) {
      toast("error", errorText(e, "Kon dit lid niet verwijderen. Probeer het opnieuw."));
    }
  }

  async function deleteMany(ids: string[]) {
    try {
      await bulkDeleteMutation.mutateAsync(ids);
      toast("success", `${countOf(ids.length, "lid", "leden")} verwijderd.`);
    } catch (e) {
      toast("error", "Kon de leden niet verwijderen. Probeer het opnieuw.");
      throw e;
    }
  }

  async function deactivateMany(ids: string[], done: () => void) {
    const ok = await askConfirm({
      title: `${countOf(ids.length, "lid", "leden")} deactiveren?`,
      message: "Zij kunnen niet meer inloggen, gaan van alles af wat nog komt en krijgen een bericht op Discord. Auto's die zij zouden rijden vervallen, en wie daarin zat krijgt bericht.",
      confirmLabel: "Deactiveren",
      cancelLabel: "Annuleren",
      destructive: true,
    });
    if (!ok) return;
    try {
      await bulkDeactivateMutation.mutateAsync(ids);
      toast("success", `${countOf(ids.length, "lid", "leden")} gedeactiveerd.`);
      done();
    } catch (e) {
      toast("error", errorText(e, "Kon de leden niet deactiveren. Probeer het opnieuw."));
    }
  }

  return (
    <AdminPage>
      <AdminList
        title="Leden"
        items={shown}
        noun={["lid", "leden"]}
        isLoading={isLoading}
        idOf={(u) => u.id!}
        row={(u) => ({
          lead: <UserAvatar name={u.name} user={u} className="h-9 w-9 text-xs" />,
          title: u.name,
          sub: u.discord_username ? `@${u.discord_username}` : undefined,
          // Only what is not the normal case.
          right: u.is_active === false ? "Inactief" : u.is_admin ? "Admin" : u.is_viewer ? "Kijker" : u.is_placeholder ? "Tijdelijk" : undefined,
          faded: u.is_active === false,
        })}
        onOpen={setEditing}
        matches={(u, q) => [u.name, u.discord_username, u.discord_id, ...(u.aliases ?? [])].join(" ").toLowerCase().includes(q)}
        onNew={() => setCreating(true)}
        newLabel="Nieuw lid"
        filters={placeholderCount > 0 && (
          <AdminFilter
            label="Wie"
            value={placeholdersOnly ? "placeholders" : "all"}
            onChange={(v) => setOnlyPlaceholders(v === "placeholders")}
            options={[{ value: "all", label: "Iedereen" }, { value: "placeholders", label: `Tijdelijke leden (${placeholderCount})` }]}
          />
        )}
        filterText={placeholdersOnly ? "Alleen tijdelijke leden: nog niemand logde ermee in." : null}
        onClearFilter={() => setOnlyPlaceholders(false)}
        options={[
          { label: "Groei per maand", onClick: () => setExtra("growth") },
          { label: "Logboek van inloggen als", hint: "Wie deed wat op naam van een ander", onClick: () => setExtra("log") },
        ]}
        onDeleteMany={deleteMany}
        bulkActions={(ids, done) => (
          <button type="button" className="btn-soft flex-1 px-3" disabled={bulkDeactivateMutation.isPending} onClick={() => void deactivateMany(ids, done)}>Deactiveren</button>
        )}
        emptyIcon={<Users size={22} />}
      />

      <UserCreateDrawer open={creating} onClose={() => setCreating(false)} />
      <UserMergeSheet key={merging?.id ?? "none-merge"} source={merging} users={users} onClose={() => setMerging(null)} />
      <UserEditDrawer
        key={editing?.id ?? "none"}
        user={editing}
        badgeIds={users.find((u) => u.id === editing?.id)?.badge_ids ?? []}
        onClose={() => setEditing(null)}
        onRemove={(u) => void remove(u)}
        onMerge={(u) => { setEditing(null); setMerging(u); }}
      />
      <AdminDrawer open={extra === "growth"} onClose={() => setExtra(null)} title="Groei per maand">
        <UserGrowth users={users} />
      </AdminDrawer>
      <AdminDrawer open={extra === "log"} onClose={() => setExtra(null)} title="Logboek" subtitle="Inloggen als een ander">
        <ImpersonationLog />
      </AdminDrawer>
    </AdminPage>
  );
}
