import { useState } from "react";
import { UploadCloud, X } from "lucide-react";
import { AdminPage } from "./components/AdminPage";
import { AdminHead } from "./components/AdminHead";
import { AdminRows } from "./components/AdminRows";
import { SheetRow } from "../../components/trip/SheetRow";
import { ErrorFallback } from "../../components/common/ErrorBoundary";
import { ServerUnreachable } from "../../components/common/ServerUnreachable";
import { ForbiddenPage } from "../ForbiddenPage";
import { NotFoundPage } from "../NotFoundPage";
import { routes } from "../../config/routes";

type ScreenKey = "crash" | "unreachable" | "forbidden" | "forbiddenGoogle" | "notFound" | "uploadQueued";

const SCREENS: { key: ScreenKey; label: string; when: string }[] = [
  { key: "crash", label: "Er ging iets mis", when: "De app crasht tijdens het renderen, en de automatische herlaad hielp niet." },
  { key: "unreachable", label: "Kan de server niet bereiken", when: "Je bent ingelogd, maar je profiel kan niet worden geladen (backend offline, 5xx, geen bereik)." },
  { key: "forbidden", label: "Geen toegang", when: "Je Discord-account staat niet op de toegangslijst." },
  { key: "forbiddenGoogle", label: "Geen toegang (Google)", when: "Iemand logt in met Google, maar staat (nog) niet op de lijst, vaak omdat die eerder met Discord inlogde." },
  { key: "notFound", label: "404: pagina niet gevonden", when: "Een link naar een pagina die niet (meer) bestaat." },
  { key: "uploadQueued", label: "Upload wacht op verbinding", when: "Een story- of cosplayfoto kon niet weg door een slechte verbinding, en wordt automatisch opnieuw geprobeerd." },
];

/** A static look-alike of the amber "queued" state — story photos and
 * cosplay images both use this look, so one preview covers both. Not wired
 * to any real upload; just the visual, since actually going offline to
 * trigger it isn't practical from an admin's desk. */
function UploadQueuedPreview() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-paper px-6 py-12">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-warn-soft text-warn">
          <UploadCloud size={22} />
        </span>
        <p className="max-w-[280px] text-sm text-ink-2">
          Zo ziet een foto eruit die niet weg kon door een slechte verbinding, in de story- en cosplay-uploads.
        </p>
      </div>

      <div className="flex w-full max-w-xs items-center gap-2 notice-warn px-3 py-2.5">
        <UploadCloud size={14} className="shrink-0 text-warn" />
        <span className="truncate text-xs font-medium text-warn">Wacht op verbinding…</span>
      </div>

      <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border-1.5 border-line bg-surface text-ink-2">
        <UploadCloud size={16} className="text-warn" />
        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-warn-fill px-1 font-mono text-xs font-bold text-warn-on">1</span>
      </div>
    </div>
  );
}

/** Shows each full-screen state exactly as users see it, without breaking anything. */
export function AdminScreensPage() {
  const [open, setOpen] = useState<ScreenKey | null>(null);

  return (
    <AdminPage width="narrow">
      <AdminHead title="Schermen" />

      <AdminRows label="Zo ziet een lid het">
        {SCREENS.map(({ key, label, when }) => <SheetRow key={key} title={label} sub={when} onClick={() => setOpen(key)} />)}
      </AdminRows>

      {/* The one that is not a preview: it really crashes the page, so it is set apart. */}
      <AdminRows label="Echt testen">
        <SheetRow title="Echte crash veroorzaken" sub="Eerst één automatische herlaad, daarna het crashscherm." to={routes.testError} />
      </AdminRows>

      {open && (
        <div className="fixed inset-0 z-[400] overflow-y-auto bg-paper">
          {open === "crash" && <ErrorFallback />}
          {open === "unreachable" && <ServerUnreachable onRetry={() => {}} />}
          {open === "forbidden" && <ForbiddenPage onSignOut={() => setOpen(null)} />}
          {open === "forbiddenGoogle" && <ForbiddenPage previewProvider="google" onSignOut={() => setOpen(null)} />}
          {open === "notFound" && <NotFoundPage />}
          {open === "uploadQueued" && <UploadQueuedPreview />}
          <button
            type="button"
            onClick={() => setOpen(null)}
            aria-label="Preview sluiten"
            className="fixed right-4 top-4 z-[410] flex h-10 w-10 items-center justify-center rounded-full border-1.5 border-line bg-surface text-ink"
            style={{ marginTop: "env(safe-area-inset-top, 0px)" }}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </AdminPage>
  );
}
