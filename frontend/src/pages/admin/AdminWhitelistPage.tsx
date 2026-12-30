import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { ListChecks } from "lucide-react";
import { useAdminWhitelist, useCreateWhitelistEntry, useDeleteWhitelistEntry } from "../../hooks/useWhitelist";
import { ToggleRow } from "../../components/common/ToggleRow";
import { askConfirm } from "../../store/confirm.store";
import { toast } from "../../store/toast.store";
import { AdminDrawer } from "./AdminDrawer";
import { AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { DrawerFooter } from "./components/DrawerFooter";
import { F, L } from "./styles";

function AddDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateWhitelistEntry();
  const [discordId, setDiscordId] = useState("");
  const [email, setEmail] = useState("");
  const [viewer, setViewer] = useState(false);
  const ready = !!discordId.trim() || !!email.trim();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) {
      toast("error", "Vul een Discord ID of een e-mailadres in.");
      return;
    }
    try {
      await create.mutateAsync({
        discord_id: discordId.trim() || undefined,
        email: email.trim() || undefined,
        // Only sent when ticked: a database without the column yet must still be able to add anyone.
        ...(viewer ? { viewer: true } : {}),
      });
      toast("success", "Toegevoegd aan de toegangslijst.");
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon niet toevoegen. Staat deze persoon er al op? Controleer het Discord ID of e-mailadres en probeer het opnieuw."));
    }
  }

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      dirty={ready || viewer}
      title="Toegang geven"
      footer={<DrawerFooter formId="whitelist-form" isPending={create.isPending} isEdit={false} />}
    >
      <form id="whitelist-form" onSubmit={(e) => void save(e)} className="space-y-4">
        <div>
          <label htmlFor="whitelist-discord" className={L}>Discord ID</label>
          <input id="whitelist-discord" value={discordId} onChange={(e) => setDiscordId(e.target.value)} className={F} placeholder="123456789012345678" inputMode="numeric" />
        </div>
        <div>
          <label htmlFor="whitelist-email" className={L}>Of een e-mailadres</label>
          <input id="whitelist-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={F} placeholder="naam@voorbeeld.nl" />
          <p className="field-hint">Voor wie met Google inlogt.</p>
        </div>
        <ToggleRow plain label="Alleen kijken" hint="Kan alles bekijken, maar niets aanpassen of zich ergens voor aanmelden." checked={viewer} onChange={() => setViewer((v) => !v)} />
      </form>
    </AdminDrawer>
  );
}

/** Who may make a profile the first time they log in. */
export function AdminWhitelistPage() {
  const { data: entries = [], isLoading } = useAdminWhitelist();
  const remove = useDeleteWhitelistEntry();
  const [adding, setAdding] = useState(false);
  const [round, setRound] = useState(0);

  async function askRemove(id: string, who: string) {
    const ok = await askConfirm({
      title: "Van de toegangslijst halen?",
      message: `${who} kan dan geen nieuw profiel meer aanmaken. Een bestaand profiel houdt toegang.`,
      confirmLabel: "Weghalen",
      cancelLabel: "Annuleren",
      destructive: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(id);
      toast("success", "Van de toegangslijst gehaald.");
    } catch (e) {
      toast("error", errorText(e, "Kon niet verwijderen. Probeer het opnieuw."));
    }
  }

  return (
    <AdminPage>
      <AdminList
        title="Toegang"
        items={entries}
        noun={["persoon", "personen"]}
        isLoading={isLoading}
        idOf={(e) => e.id}
        row={(e) => ({ title: e.discord_id || e.email || "Onbekend", sub: e.discord_id ? "Discord" : "Google", right: e.viewer ? "Kijker" : undefined })}
        onOpen={(e) => void askRemove(e.id, e.discord_id || e.email || "Deze persoon")}
        matches={(e, q) => `${e.discord_id ?? ""} ${e.email ?? ""}`.toLowerCase().includes(q)}
        onNew={() => { setRound((n) => n + 1); setAdding(true); }}
        newLabel="Toegang geven"
        emptyIcon={<ListChecks size={22} />}
        emptyTitle="Nog niemand op de toegangslijst"
        emptyText="Wie erop staat, kan bij de eerste keer inloggen een profiel maken."
      />
      <AddDrawer key={round} open={adding} onClose={() => setAdding(false)} />
    </AdminPage>
  );
}
