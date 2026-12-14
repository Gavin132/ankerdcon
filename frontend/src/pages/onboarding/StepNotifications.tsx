import { activePreset, applyPreset, categoriesFor, PRESETS } from "../../constants/notifications";
import { NotificationChannelPicker } from "../../components/notifications/NotificationChannelPicker";
import { NoDiscordNotice } from "../../components/notifications/NoDiscordNotice";
import { NotificationCategoryRow } from "../../components/notifications/NotificationCategoryRow";
import type { ProfileState } from "./types";

interface StepNotificationsProps {
  state: ProfileState;
  onChange: (patch: Partial<ProfileState>) => void;
  hasDiscord: boolean;
}

export function StepNotifications({ state, onChange, hasDiscord }: StepNotificationsProps) {
  function toggleCategory(id: string) {
    onChange({
      notificationCategories: state.notificationCategories.includes(id)
        ? state.notificationCategories.filter((c) => c !== id)
        : [...state.notificationCategories, id],
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="font-display text-[34px] font-extrabold uppercase leading-[0.95] tracking-[0.01em] text-ink">Kies je meldingen</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          De belangrijkste staan al aan. Zet uit wat je niet wilt, of zet meer aan. Je kunt dit later altijd aanpassen.
        </p>
      </div>

      {!hasDiscord && <NoDiscordNotice extra="De keuzes hieronder blijven bewaard voor als je dat doet." />}

      <NotificationChannelPicker
        allowDm={state.allowDm}
        onAllowDmChange={(v) => onChange({ allowDm: v })}
        hasDiscord={hasDiscord}
      />

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Snelle keuze">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={activePreset(state.notificationCategories, false) === preset.id}
            onClick={() => onChange({ notificationCategories: applyPreset(preset.id, state.notificationCategories, false) })}
            className={`chip ${activePreset(state.notificationCategories, false) === preset.id ? "chip-on" : "chip-off"}`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="card-surface divide-y divide-line overflow-hidden">
        {categoriesFor(false).map((cat) => (
          <NotificationCategoryRow
            key={cat.id}
            label={cat.label}
            description={cat.description}
            checked={state.notificationCategories.includes(cat.id)}
            onChange={() => toggleCategory(cat.id)}
          />
        ))}
      </div>
    </div>
  );
}
