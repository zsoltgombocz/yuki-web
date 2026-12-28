import {
  CONTENT_IMAGE_MAX_BYTES,
  CONTENT_IMAGE_TYPES,
  imageTypeProblem,
  type ContentImageType,
} from './content';

/*
 * Getting the owner's picture ready to attach to a content item: as it is when it fits, else made
 * smaller in the browser (WebP, or JPEG where the browser cannot write WebP) until it fits the
 * core's limit. The picture the owner posts on X is their own file; this copy is for the hub.
 */

/** A picture ready to send. */
export interface FittedImage {
  mime: ContentImageType;
  /** The bytes as base64 (no `data:` prefix). */
  data: string;
  bytes: number;
  /** True when it was made smaller to fit. */
  resized: boolean;
}

/** Bytes as base64, in chunks (a large picture would overflow one `fromCharCode` call). */
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK)
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

const isType = (t: string): t is ContentImageType =>
  (CONTENT_IMAGE_TYPES as readonly string[]).includes(t);

/** One encoding of the picture at a scale and quality, or null when the browser cannot. */
async function encode(
  bitmap: ImageBitmap,
  scale: number,
  type: 'image/webp' | 'image/jpeg',
  quality: number,
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (ctx === null) return null;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });
}

/**
 * The picture as it is when it is a PNG, JPEG or WebP within the limit; else smaller (fewer
 * pixels, lower quality) until it fits. Throws with a sentence for the owner when it cannot.
 */
export async function fitImage(file: File): Promise<FittedImage> {
  const problem = imageTypeProblem(file.type);
  if (problem !== null) throw new Error(problem);
  if (file.size <= CONTENT_IMAGE_MAX_BYTES && isType(file.type))
    return {
      mime: file.type,
      data: toBase64(new Uint8Array(await file.arrayBuffer())),
      bytes: file.size,
      resized: false,
    };
  const bitmap = await createImageBitmap(file);
  try {
    for (const scale of [1, 0.85, 0.7, 0.55, 0.45, 0.35])
      for (const quality of [0.9, 0.8, 0.7])
        for (const type of ['image/webp', 'image/jpeg'] as const) {
          const blob = await encode(bitmap, scale, type, quality);
          // A browser that cannot write the type gives a PNG instead: try the next type.
          if (blob?.type !== type) continue;
          if (blob.size <= CONTENT_IMAGE_MAX_BYTES)
            return {
              mime: type,
              data: toBase64(new Uint8Array(await blob.arrayBuffer())),
              bytes: blob.size,
              resized: true,
            };
          break;
        }
  } finally {
    bitmap.close();
  }
  throw new Error('The picture could not be made small enough to attach (at most 1.4 MB).');
}
