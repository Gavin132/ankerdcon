/** A Dutch name for a colour ("donkerblauw", "grijs"), for screen readers and the tooltip on a colour dot: a hex code
 * says nothing to somebody who cannot see the dot. Rough on purpose: it names the hue, and light or dark. */
export function colorName(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "eigen kleur";
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  if (l < 0.14) return "zwart";
  if (l > 0.94) return "wit";
  if (s < 0.18) return l < 0.35 ? "donkergrijs" : l > 0.75 ? "lichtgrijs" : "grijs";

  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;

  const hue =
    h < 15 ? "rood" :
    h < 40 ? (l < 0.35 ? "bruin" : "oranje") :
    h < 65 ? "geel" :
    h < 160 ? "groen" :
    h < 190 ? "turquoise" :
    h < 250 ? "blauw" :
    h < 290 ? "paars" :
    h < 340 ? "roze" : "rood";
  if (hue === "bruin") return hue;
  return l < 0.3 ? `donker${hue}` : l > 0.75 ? `licht${hue}` : hue;
}
