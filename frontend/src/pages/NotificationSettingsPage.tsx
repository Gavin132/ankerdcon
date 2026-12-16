import { useState, useEffect } from "react";
import { DetailTopbar } from "../components/detail/DetailTopbar";
import { motion } from "framer-motion";
import { NotificationCategoryRow } from "../components/notifications/NotificationCategoryRow";
import { LoadingSpinner } from "../components/common/LoadingSpinner";
import { useCurrentUser, useUpdatePreferences } from "../hooks/useUsers";
import { usePush } from "../hooks/usePush";
import { useSmartBack } from "../hooks/useSmartBack";
import { routes } from "../config/routes";
import { activePreset, applyPreset, categoriesFor, categoriesToSave, NOTIFICATION_GROUPS, PRESETS } from "../constants/notifications";
import { NotificationChannelPicker } from "../components/notifications/NotificationChannelPicker";
import { NoDiscordNotice } from "../components/notifications/NoDiscordNotice";
import { toast } from "../store/toast.store";
import { Switch } from "../components/common/Switch";

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;
interface QuietHours { on: boolean; start: number; end: number }

export function NotificationSettingsPage() {
  const goBack = useSmartBack(routes.settings);
  const { data: user, isLoading } = useCurrentUser();
  const updateMutation = useUpdatePreferences();

  const [initialized, setInitialized] = useState(false);
  const [draftAllowDm, setDraftAllowDm] = useState(true);
  const [draftCategories, setDraftCategories] = useState<string[]>([]);
  const [draftOwnTrips, setDraftOwnTrips] = useState(true);
  const [draftQuiet, setDraftQuiet] = useState<QuietHours>({ on: false, start: 23, end: 8 });
  const { state: pushState } = usePush();

  useEffect(() => {
    if (user && !initialized) {
      const allowDm = user.allow_dm ?? true;
      const categories = user.notification_categories ?? [];
      const ownTrips = user.notify_own_trips_only ?? true;
      const quiet: QuietHours = {
        on: user.quiet_hours_start != null && user.quiet_hours_end != null,
        start: user.quiet_hours_start ?? 23,
        end: user.quiet_hours_end ?? 8,
      };
      setDraftAllowDm(allowDm);
      setDraftCategories(categories);
      setDraftOwnTrips(ownTrips);
      setDraftQuiet(quiet);
      setInitialized(true);
    }
  }, [user, initialized]);

  /**
   * Every switch saves the moment it is flipped, like the channel above it and like every other
   * switch in the app: a separate "Opslaan" here was the only place that asked for one. A failed
   * save puts the switch back.
   */
  async function save<T>(apply: (v: T) => void, before: T, after: T, body: Parameters<typeof updateMutation.mutateAsync>[0]) {
    apply(after);
    try {
      await updateMutation.mutateAsync(body);
    } catch {
      apply(before);
      toast("error", "Dit kon niet worden opgeslagen. Probeer het opnieuw.");
    }
  }

  const chooseChannel = (allowDm: boolean) => save(setDraftAllowDm, draftAllowDm, allowDm, { allow_dm: allowDm });

  const isAdmin = !!user?.is_admin;
  const saveCategories = (next: string[]) =>
    save(setDraftCategories, draftCategories, next, { notification_categories: categoriesToSave(next, isAdmin) });

  function toggleCategory(id: string) {
    saveCategories(draftCategories.includes(id) ? draftCategories.filter((c) => c !== id) : [...draftCategories, id]);
  }

  function saveQuiet(next: QuietHours) {
    // Equal hours are refused below; they are kept as a draft until one of them changes.
    if (next.on && next.start === next.end) return setDraftQuiet(next);
    void save(setDraftQuiet, draftQuiet, next, next.on ? { quiet_hours_start: next.start, quiet_hours_end: next.end } : { quiet_hours_off: true });
  }

  // A Google account without Discord on a browser without push has no way to receive anything.
  const noChannel = !user?.discord_id && pushState === "unsupported";

  const chosenPreset = activePreset(draftCategories, isAdmin);

  if (isLoading || !user) {
    return (
      <div className="min-h-[100dvh] bg-paper">
        <DetailTopbar title="Meldingen" onBack={goBack} width="2xl" />
        <div className="flex justify-center py-24">
          <LoadingSpinner />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-paper">
      <DetailTopbar title="Meldingen" onBack={goBack} width="2xl" />

      <div
        className="mx-auto max-w-2xl space-y-5 px-4 py-5 sm:py-8"
        style={{ paddingBottom: "max(3rem, env(safe-area-inset-bottom, 0px))" }}
      >
        {!user.discord_id && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
            <NoDiscordNotice withLink />
          </motion.div>
        )}

        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
          <NotificationChannelPicker
            allowDm={draftAllowDm}
            onAllowDmChange={chooseChannel}
            hasDiscord={!!user.discord_id}
            note="Wat je hier kiest, wordt meteen opgeslagen."
          />
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          className={`space-y-4 ${noChannel ? "pointer-events-none opacity-50" : ""}`}
          aria-disabled={noChannel || undefined}
        >
          {/* A quick way to a sensible set, instead of eight separate choices. */}
          <div>
            <p className="section-label mb-2">Waarvoor</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Snelle keuze">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={chosenPreset === preset.id}
                  onClick={() => saveCategories(applyPreset(preset.id, draftCategories, isAdmin))}
                  className={`chip ${chosenPreset === preset.id ? "chip-on" : "chip-off"}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {NOTIFICATION_GROUPS.map((group) => {
            const inGroup = categoriesFor(isAdmin).filter((c) => c.group === group.id);
            if (inGroup.length === 0) return null;
            return (
              <div key={group.id} className="card-surface overflow-hidden">
                <div className="px-4 pb-2.5 pt-3.5">
                  <p className="section-label">{group.label}</p>
                  {group.hint && <p className="mt-1 text-[12.5px] text-ink-3">{group.hint}</p>}
                </div>

                {group.id === "plans" && (
                  <div className="flex items-center justify-between gap-4 border-t border-line px-4 py-3">
                    <div className="min-w-0">
                      <p id="own-trips-label" className="text-[14px] font-semibold text-ink">Alleen mijn evenementen</p>
                      <p className="mt-0.5 text-[12.5px] text-ink-3">
                        Nieuwe activiteiten en uitgaven alleen van evenementen waar je zelf heen gaat. Over ritten hoor je
                        alleen als je die dag meegaat.
                      </p>
                    </div>
                    <Switch checked={draftOwnTrips} onChange={() => void save(setDraftOwnTrips, draftOwnTrips, !draftOwnTrips, { notify_own_trips_only: !draftOwnTrips })} labelledBy="own-trips-label" />
                  </div>
                )}

                <div className="divide-y divide-line border-t border-line">
                  {inGroup.map((cat) => (
                    <NotificationCategoryRow
                      key={cat.id}
                      label={cat.label}
                      description={cat.description}
                      checked={draftCategories.includes(cat.id)}
                      onChange={() => toggleCategory(cat.id)}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          <div className="card-surface overflow-hidden">
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <p id="quiet-hours-label" className="text-[14px] font-semibold text-ink">Stille uren</p>
                <p className="mt-0.5 text-[12.5px] text-ink-3">
                  Tussen deze uren krijg je geen Discord-bericht of push voor bovenstaande meldingen. Wat je in die tijd mist, wordt
                  niet later nagestuurd.
                </p>
              </div>
              <Switch checked={draftQuiet.on} onChange={() => saveQuiet({ ...draftQuiet, on: !draftQuiet.on })} labelledBy="quiet-hours-label" />
            </div>
            {draftQuiet.on && (
              <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
                <label className="flex items-center gap-2 text-[13px] text-ink-2">
                  Van
                  <select
                    value={draftQuiet.start}
                    onChange={(e) => saveQuiet({ ...draftQuiet, start: Number(e.target.value) })}
                    className="input-field w-auto"
                    aria-label="Stille uren vanaf"
                  >
                    {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-[13px] text-ink-2">
                  tot
                  <select
                    value={draftQuiet.end}
                    onChange={(e) => saveQuiet({ ...draftQuiet, end: Number(e.target.value) })}
                    className="input-field w-auto"
                    aria-label="Stille uren tot"
                  >
                    {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                  </select>
                </label>
                {draftQuiet.start === draftQuiet.end && (
                  <p className="w-full text-[12.5px] text-bad" role="alert">Kies een ander begin- of eindtijd: nu zijn ze gelijk.</p>
                )}
              </div>
            )}
          </div>

          <div className="card-surface px-4 py-3.5">
            <p className="section-label">Altijd aan</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-3">
              Een betaalverzoek aan jou, of de melding dat iemand betaald heeft en jij moet bevestigen, krijg je altijd
              zolang je hierboven een kanaal hebt gekozen.
              Los hiervan blijft het openbare Discord-kanaal alles posten, ook voor mensen die de app niet gebruiken.
              {isAdmin && " Als beheerder krijg je ook altijd een melding als iemand zijn account wil laten verwijderen."}
            </p>
          </div>
        </motion.div>

      </div>

    </div>
  );
}
