/** The one "Waar?" field holds either a place (name or address) or a pasted Google Maps link; the API keeps them apart. */
export const isLink = (text: string): boolean => /^https?:\/\//i.test(text.trim());

export function splitWhere(text: string): { location?: string; maps_url?: string } {
  const value = text.trim();
  if (!value) return {};
  return isLink(value) ? { maps_url: value } : { location: value.slice(0, 120) };
}
