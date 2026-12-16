const enc = encodeURIComponent;

export function buildEmbedUrl(start: string, end?: string): string {
  if (end && end.trim()) {
    return `https://maps.google.com/maps?saddr=${enc(start)}&daddr=${enc(end)}&output=embed`;
  }
  return `https://maps.google.com/maps?q=${enc(start)}&output=embed`;
}

export function buildMapsOpenUrl(mapsLink: string, fallbackQuery: string): string {
  return mapsLink || `https://www.google.com/maps/search/?api=1&query=${enc(fallbackQuery)}`;
}

/**
 * Whether a typed place is specific enough to put on a map: a street address with a number
 * ("Rue Haute 40, Brussel") or a postcode. A bare name ("Hotellobby", "Da Marco") is searched
 * worldwide by Google and landed on a lobby bar in Amsterdam for a Brussels event, so those
 * are shown as text only.
 */
export function looksLikeAddress(place: string | null | undefined): boolean {
  const p = (place ?? "").trim();
  if (!p) return false;
  const postcode = /\b\d{4}\s?[A-Za-z]{2}\b|\b\d{4,5}\b/.test(p);
  const streetNumber = /[A-Za-zÀ-ÿ]{3,}\.?\s+\d{1,4}[a-zA-Z]?\b/.test(p) || /\b\d{1,4}[a-zA-Z]?\s+[A-Za-zÀ-ÿ]{3,}/.test(p);
  return postcode || (streetNumber && p.includes(","));
}
