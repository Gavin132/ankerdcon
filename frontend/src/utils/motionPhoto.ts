/**
 * An Android "motion photo" is an ordinary JPEG (or HEIC) with a short MP4 stuck behind it. Preparing the photo for
 * upload keeps only the still, so the clip is cut out of the original first.
 */

// The start of an MP4 is a `ftyp` box naming one of these. HEIC pictures have a `ftyp` box too, with other names.
const VIDEO_BRANDS = ["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "MSNV"];

/** Where the clip starts in `bytes`, or -1 when there is none. */
export function motionStart(bytes: Uint8Array): number {
  for (let i = 16; i + 8 <= bytes.length; i++) {
    if (bytes[i] !== 0x66 || bytes[i + 1] !== 0x74 || bytes[i + 2] !== 0x79 || bytes[i + 3] !== 0x70) continue; // "ftyp"
    const size = ((bytes[i - 4] << 24) | (bytes[i - 3] << 16) | (bytes[i - 2] << 8) | bytes[i - 1]) >>> 0;
    const brand = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    if (size >= 8 && size <= 64 && VIDEO_BRANDS.includes(brand)) return i - 4;
  }
  return -1;
}

/** The clip of a motion photo, or null for an ordinary one (or a file that cannot be read). */
export async function extractMotion(file: File): Promise<Blob | null> {
  try {
    const start = motionStart(new Uint8Array(await file.arrayBuffer()));
    return start < 0 ? null : file.slice(start, file.size, "video/mp4");
  } catch {
    return null;
  }
}
