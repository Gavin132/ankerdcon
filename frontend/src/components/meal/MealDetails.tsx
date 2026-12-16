import { BookOpen, ExternalLink, Globe, Navigation } from "lucide-react";
import { buildEmbedUrl, buildMapsOpenUrl, looksLikeAddress } from "../../utils/maps";
import { safeHref } from "../../utils/validation";
import { mealCategory } from "../../utils/mealCategory";
import type { Meal } from "../../types";

/** One practical fact: a small label and the text under it (no icon: the label says what it is). */
function PracticalRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="section-label mb-0.5">{label}</p>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{children}</p>
    </div>
  );
}

const LINK =
  "flex min-h-11 items-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-brand-text transition-colors hover:bg-sunken";

/**
 * Everything about an activity beyond the hero, in one card: the way there and the map, parking, dietary wishes and
 * notes, and the website and menu. It used to be up to four small cards, each with a label and little in it.
 */
export function MealDetails({ meal }: { meal: Meal }) {
  const category = mealCategory(meal);
  // Dietary wishes only make sense for a meal.
  const showDietary = category.is_meal && !!meal.dietary_options;
  const hasPractical = !!(meal.parking_info || showDietary || meal.extra_notes);

  // Only a real address goes on a map: a bare name ("Hotellobby") is searched worldwide and
  // pinned the wrong city. Such a place stays text in the hero.
  const hasLocation = looksLikeAddress(meal.location);
  const embedUrl = hasLocation ? buildEmbedUrl(meal.location) : null;
  // The exact Google Maps link the organiser pasted wins over a search for the address.
  const customUrl = safeHref(meal.maps_url);
  const mapsUrl = hasLocation || customUrl ? buildMapsOpenUrl(customUrl ?? "", meal.location) : null;
  const website = safeHref(meal.website);
  const menuUrl = safeHref(meal.menu_url);

  if (!hasPractical && !mapsUrl && !website && !menuUrl) return null;

  return (
    <section className="card-surface divide-y divide-line overflow-hidden" aria-labelledby="meal-details">
      <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
        <h2 id="meal-details" className="section-label">Details</h2>
        {mapsUrl && (
          <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="btn-soft btn-compact shrink-0 px-3">
            <Navigation size={12} />
            Route
            <ExternalLink size={12} />
          </a>
        )}
      </div>

      {embedUrl && (
        <iframe
          title={`Kaart — ${meal.location}`}
          src={embedUrl}
          className="block h-[220px] w-full border-0"
          referrerPolicy="no-referrer-when-downgrade"
          loading="lazy"
        />
      )}

      {hasPractical && (
        <div className="space-y-4 px-4 py-4">
          {meal.parking_info && <PracticalRow label="Parkeren">{meal.parking_info}</PracticalRow>}
          {showDietary && <PracticalRow label="Dieetopties">{meal.dietary_options}</PracticalRow>}
          {meal.extra_notes && <PracticalRow label="Extra info">{meal.extra_notes}</PracticalRow>}
        </div>
      )}

      {/* Each opens in a new tab, hence the arrow. */}
      {website && (
        <a href={website} target="_blank" rel="noopener noreferrer" className={LINK}>
          <Globe size={16} className="shrink-0" />
          <span className="min-w-0 flex-1">Website</span>
          <ExternalLink size={14} className="shrink-0 text-ink-3" />
        </a>
      )}
      {menuUrl && (
        <a href={menuUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
          <BookOpen size={16} className="shrink-0" />
          <span className="min-w-0 flex-1">Menu bekijken</span>
          <ExternalLink size={14} className="shrink-0 text-ink-3" />
        </a>
      )}
    </section>
  );
}
