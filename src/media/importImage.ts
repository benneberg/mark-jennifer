import type { ImageAsset, ImageAssetSource } from '../types';
import { nowIso } from '../utils/dates';
import { generateId } from '../utils/id';

export const MAX_IMAGE_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_IMAGE_DIMENSION = 3000;

export function validateImageFileMeta(file: {
  type: string;
  size: number;
  name?: string;
}): string | null {
  const lowerType = (file.type || '').toLowerCase();
  const hasImageExt = Boolean(
    file.name && /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp)$/i.test(file.name)
  );
  if (!lowerType.startsWith('image/') && !hasImageExt) {
    return `${file.name ?? 'File'} is not a supported image.`;
  }
  if (lowerType === 'image/svg+xml') {
    return 'SVG files are not supported directly; export as PNG first to avoid embedded scripts.';
  }
  if (file.size <= 0) {
    return `${file.name ?? 'Image'} is empty.`;
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    return `${file.name ?? 'Image'} exceeds the 15 MB limit.`;
  }
  return null;
}

export function computeDownscaleDimensions(
  width: number,
  height: number,
  maxSide = MAX_IMAGE_DIMENSION
): { width: number; height: number; scaled: boolean } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Image dimensions must be positive integers.');
  }
  const safeMax = Math.max(1, Math.round(maxSide));
  const longest = Math.max(width, height);
  if (longest <= safeMax) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
      scaled: false,
    };
  }
  const scale = safeMax / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scaled: true,
  };
}

export function chooseReencodeMime(
  sourceMime: string,
  hasTransparency: boolean,
  sourceKind?: ImageAssetSource
): 'image/jpeg' | 'image/png' {
  if (hasTransparency || sourceKind === 'logo') {
    return 'image/png';
  }
  if (sourceMime.toLowerCase() === 'image/png' && hasTransparency) {
    return 'image/png';
  }
  return 'image/jpeg';
}

export function sanitizeAssetName(name: string): string {
  const trimmed = name.trim().replace(/\.[^.]+$/, '');
  return trimmed.slice(0, 80) || 'untitled-photo';
}

function detectCanvasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const sampleW = Math.min(width, 256);
    const sampleH = Math.min(height, 256);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function importImageFile(
  file: File,
  options?: {
    packageId?: string;
    source?: ImageAssetSource;
    altText?: string;
    maxSide?: number;
  }
): Promise<ImageAsset> {
  const validationError = validateImageFileMeta(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const target = computeDownscaleDimensions(
      bitmap.width,
      bitmap.height,
      options?.maxSide ?? MAX_IMAGE_DIMENSION
    );

    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas to import image.');
    }

    // Re-drawing onto canvas guarantees EXIF/GPS metadata is stripped cleanly.
    ctx.drawImage(bitmap, 0, 0, target.width, target.height);

    const hasAlpha =
      file.type.toLowerCase() === 'image/png' || file.type.toLowerCase() === 'image/webp'
        ? detectCanvasTransparency(ctx, target.width, target.height)
        : false;
    const outputMime = chooseReencodeMime(file.type, hasAlpha, options?.source);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('Canvas failed to encode imported image.'));
        },
        outputMime,
        outputMime === 'image/jpeg' ? 0.9 : undefined
      );
    });

    return {
      id: generateId(),
      ...(options?.packageId ? { packageId: options.packageId } : {}),
      name: sanitizeAssetName(file.name),
      source: options?.source ?? 'owner_photo',
      mime: outputMime,
      width: target.width,
      height: target.height,
      blob,
      ...(options?.altText?.trim() ? { altText: options.altText.trim() } : {}),
      createdAt: nowIso(),
    };
  } finally {
    bitmap.close();
  }
}
