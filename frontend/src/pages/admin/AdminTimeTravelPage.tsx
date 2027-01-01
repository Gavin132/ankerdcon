import { useTimeStore } from "../../store/time.store";
import { AdminPage } from "./components/AdminPage";
import { AdminHead } from "./components/AdminHead";
import { TimeTravelControl } from "../../components/common/TimeTravelWidget";
import { ToggleRow } from "../../components/common/ToggleRow";

export function AdminTimeTravelPage() {
  const widgetEnabled = useTimeStore((s) => s.widgetEnabled);
  const setWidgetEnabled = useTimeStore((s) => s.setWidgetEnabled);
  const override = useTimeStore((s) => s.override);
  const setOverride = useTimeStore((s) => s.setOverride);

  return (
    <AdminPage width="narrow">
      <AdminHead title="Tijdreis" />
      <p className="text-[15px] text-ink-2">Laat de app denken dat het een ander moment is, om iets te testen. Alleen in deze browser.</p>
      <TimeTravelControl variant="button" />

      <ToggleRow
        label="Klokje in de app tonen"
        hint="Om de tijd ook buiten Beheer te veranderen."
        checked={widgetEnabled}
        onChange={() => setWidgetEnabled(!widgetEnabled)}
      />

      {override && (
        <div className="notice-warn flex flex-wrap items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-warn">Tijd staat nog overschreven</p>
            <p className="mt-0.5 text-sm text-ink-2">
              De app denkt nog steeds dat het een andere tijd is, ook met het klokje verborgen.
            </p>
          </div>
          <button type="button" onClick={() => setOverride(null)} className="btn-primary shrink-0 px-4">
            Terug naar echte tijd
          </button>
        </div>
      )}
    </AdminPage>
  );
}
