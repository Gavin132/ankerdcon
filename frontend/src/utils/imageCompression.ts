/** Resize (preserving aspect ratio, never upscaling) and re-encode an image
 * file client-side before upload — same canvas + toBlob technique as
 * BannerCropModal.tsx, generalized for a natural (non-cropped) aspect ratio.
 * Shrinks both the stored file and the upload itself, which matters most on
 * bad convention-hall reception. */
export function compressImage(file: File, maxDimension = 2560, quality = 0.88): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
      const width = Math.round(img.naturalWidth * scale);
      const height = Math.round(img.naturalHeight * scale);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Canvas niet beschikbaar"));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(objectUrl);
          if (blob) resolve(blob);
          else reject(new Error("Comprimeren mislukt"));
        },
        "image/jpeg",
        quality,
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Kon afbeelding niet laden"));
    };

    img.src = objectUrl;
  });
}

export function isHeicFile(file: File): boolean {
  return /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** The blob to send for a story photo: compressed here, except a HEIC this browser cannot read (anything but
 * Safari), which goes as it is for the server to turn into a JPEG. */
export async function preparePhoto(file: File): Promise<Blob> {
  try {
    return await compressImage(file);
  } catch (err) {
    if (!isHeicFile(file)) throw err;
    // Some pickers hand it over without a type, and the server goes by that first.
    return new Blob([file], { type: "image/heic" });
  }
}

/** Mirrors backend/app/routers/users.py's AVATAR_GIF_MAX_BYTES — checked
 * here too so an oversized gif fails fast instead of after a slow upload. */
export const AVATAR_GIF_MAX_BYTES = 2 * 1024 * 1024;

/** The blob to actually upload as an avatar: a gif is sent as-is (cropping
 * would flatten it to one still frame — the backend keeps it "klein"), size-
 * capped client-side first; anything else is centre-cropped to a square and
 * compressed. Throws a Dutch message on anything that stops it. */
export async function prepareAvatarFile(file: File): Promise<Blob | File> {
  if (file.type === "image/gif") {
    if (file.size > AVATAR_GIF_MAX_BYTES) {
      throw new Error(`Gif te groot. Maximaal ${AVATAR_GIF_MAX_BYTES / (1024 * 1024)} MB voor een profielfoto-gif.`);
    }
    return file;
  }
  return cropSquareAndCompress(file);
}

/** Centre-crops a file to a square (the app shows every avatar as a circle,
 * so an arbitrary rectangle would just be cropped unpredictably by the
 * browser anyway) and resizes it down to `size`, never up. No manual crop
 * step — same "just handle it" approach as the story/cosplay upload. */
export function cropSquareAndCompress(file: File, size = 384, quality = 0.85): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - side) / 2;
      const sy = (img.naturalHeight - side) / 2;
      const out = Math.min(size, side);

      const canvas = document.createElement("canvas");
      canvas.width = out;
      canvas.height = out;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Canvas niet beschikbaar"));
        return;
      }
      ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);

      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(objectUrl);
          if (blob) resolve(blob);
          else reject(new Error("Comprimeren mislukt"));
        },
        "image/jpeg",
        quality,
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Kon afbeelding niet laden"));
    };

    img.src = objectUrl;
  });
}
