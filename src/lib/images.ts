import { getApiBaseUrl } from './apiBase';

/**
 * Normalizes an image path or URL so that local asset paths,
 * Windows absolute paths, and external image URLs resolve properly.
 */
export function normalizeImagePath(raw: string | null | undefined): string {
  if (!raw) return '';
  let str = String(raw).trim();
  if (!str) return '';

  // Strip raw 32-hex account ID prefix if accidentally prepended in URLs or raw keys
  str = str.replace(/([a-z0-9.-]+)\/[a-f0-9]{32}\/(prime-view\/)/i, '$1/$2');
  str = str.replace(/^[a-f0-9]{32}\//i, '');
  str = str.replace(/^\/[a-f0-9]{32}\//i, '/');

  // Preserve external http/https URLs as-is (after cleaning any accidental account ID in path)
  if (/^https?:\/\//i.test(str)) {
    return str;
  }

  // Replace Windows backslashes with forward slashes
  str = str.replace(/\\/g, '/');

  // Strip public directory prefix if present
  const publicIndex = str.toLowerCase().indexOf('/public/');
  if (publicIndex !== -1) {
    str = str.substring(publicIndex + '/public'.length);
  } else if (str.toLowerCase().startsWith('public/')) {
    str = str.substring('public'.length);
  }

  // Strip Windows drive letters (e.g. E:, C:)
  str = str.replace(/^[a-zA-Z]:/, '');

  // If path is a prime-view storage key or backend file route, resolve to Cloudflare R2 delivery or API base
  const trimmed = str.replace(/^\/+/, '');
  const r2PublicBase = (
    process.env.NEXT_PUBLIC_R2_PUBLIC_URL ||
    process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_BASE_URL ||
    'https://pub-99de2e1c103f4af0834334d09c2584e3.r2.dev'
  ).replace(/\/+$/, '');

  if (trimmed.startsWith('prime-view/')) {
    return `${r2PublicBase}/${trimmed}`;
  }
  if (trimmed.startsWith('storage/file/prime-view/')) {
    const key = trimmed.replace(/^storage\/file\//, '');
    return `${r2PublicBase}/${key}`;
  }
  if (trimmed.startsWith('storage/file/')) {
    const apiBase = getApiBaseUrl();
    return `${apiBase}/${trimmed}`;
  }

  // Rewrite plan cards 1 to 6 (.png, .jpg, .jpeg) to WebP display copies
  const cardMatch = str.match(/(?:.*\/)?card\s*([1-6])\.(?:png|jpe?g|webp)/i);
  if (cardMatch) {
    return `/new assests/our plan assests/card ${cardMatch[1]}.webp`;
  }

  // Handle loose text mentions like "card6 pic for 2 kanal plan"
  if (/card\s*([1-6])/i.test(str) && /plan/i.test(str)) {
    const num = str.match(/card\s*([1-6])/i)?.[1] || '6';
    return `/new assests/our plan assests/card ${num}.webp`;
  }

  // Ensure leading slash for web root relative paths
  if (!str.startsWith('/')) {
    str = '/' + str;
  }

  return str;
}

/**
 * Normalizes a plan card image URL so that cards 1 through 6
 * always point to their optimized WebP display copies.
 * - /new assests/our plan assests/card N.png -> /new assests/our plan assests/card N.webp
 * - the same file as .jpg or .jpeg -> the same .webp
 * - an existing .webp path stays .webp
 */
export function normalizePlanCardImage(raw: string | null | undefined): string {
  if (!raw) return '';
  const str = normalizeImagePath(raw);
  const match = str.match(/card\s*([1-6])(?:\.(?:png|jpe?g|webp))?/i);
  if (match) {
    return `/new assests/our plan assests/card ${match[1]}.webp`;
  }
  return str;
}

/**
 * Resolves full-size WebP and lightweight thumbnail WebP URLs
 * for event photography, ensuring display copies are loaded appropriately.
 */
export function getEventImageUrls(raw: string | null | undefined): { full: string; thumb: string } {
  const normalized = normalizeImagePath(raw);
  if (!normalized) return { full: '', thumb: '' };

  const match = normalized.match(
    /\/new assests\/Events and media\/event1\/(QAS07025\.JPG_202609031129|QAS07031\.JPG_2K_202609031134|QAS07033\.JPG_2K_202609031135|QAS07562_improved|QAS07590_glow|QAS07600\.png_2K_202609031145|QAS07627\.JPG_202609031125|WhatsApp Image 2026-09-06 at 3\.10\.12 PM)(?:_thumb)?\.(?:jpeg|jpg|png|webp)/i
  );

  if (match) {
    const base = match[1];
    return {
      full: `/new assests/Events and media/event1/${base}.webp`,
      thumb: `/new assests/Events and media/event1/${base}_thumb.webp`,
    };
  }

  return { full: normalized, thumb: normalized };
}

export interface ImageCropData {
  x: number; // percentage (0..100) from left edge of source image
  y: number; // percentage (0..100) from top edge of source image
  width: number; // percentage (0..100) of source image width
  height: number; // percentage (0..100) of source image height
  naturalWidth?: number;
  naturalHeight?: number;
  aspectRatio?: '3:2' | '16:9' | string;
}

export interface ImageAdjustmentData {
  zoom?: number;
  x?: number;
  y?: number;
  crop?: ImageCropData;
}

/**
 * Converts a legacy 16:9 crop to a centered 3:2 crop preserving vertical coverage:
 * - newWidth = oldWidth * 0.84375
 * - newX = oldX + (oldWidth - newWidth) / 2
 * - Keep y and height unchanged.
 * - Clamp result to valid source-image boundaries.
 */
export function convert16x9To3x2Crop(crop: ImageCropData): ImageCropData {
  if (crop.aspectRatio !== '16:9') return crop;
  const newWidth = Math.min(Math.max(crop.width * 0.84375, 1), 100);
  const diff = crop.width - newWidth;
  let newX = crop.x + diff / 2;
  newX = Math.min(Math.max(newX, 0), Math.max(0, 100 - newWidth));
  return {
    ...crop,
    x: Number(newX.toFixed(4)),
    width: Number(newWidth.toFixed(4)),
    aspectRatio: '3:2',
  };
}

/**
 * Computes exact CSS properties to render a cropped rectangle within a fixed 3:2 container.
 * If a true source crop is defined, uses normalized percentage positioning.
 * Automatically adapts legacy 16:9 crops to centered 3:2.
 * Otherwise falls back to zoom/pan transforms or undefined (object-contain).
 */
export function getCropImageStyle(
  adjustment?: ImageAdjustmentData | null
): React.CSSProperties | undefined {
  if (!adjustment) return undefined;

  let crop = adjustment.crop;
  if (crop && typeof crop.width === 'number' && typeof crop.height === 'number' && crop.width > 0 && crop.height > 0) {
    if (crop.aspectRatio === '16:9') {
      crop = convert16x9To3x2Crop(crop);
    }
    const leftPercent = -(crop.x / crop.width) * 100;
    const topPercent = -(crop.y / crop.height) * 100;
    const widthPercent = (100 / crop.width) * 100;
    const heightPercent = (100 / crop.height) * 100;

    return {
      position: 'absolute',
      left: `${leftPercent}%`,
      top: `${topPercent}%`,
      width: `${widthPercent}%`,
      height: `${heightPercent}%`,
      maxWidth: 'none',
      maxHeight: 'none',
      objectFit: 'fill',
    };
  }

  // Fallback to transform if legacy zoom/x/y exist and are adjusted
  const zoom = typeof adjustment.zoom === 'number' ? adjustment.zoom : 1;
  const x = typeof adjustment.x === 'number' ? adjustment.x : 0;
  const y = typeof adjustment.y === 'number' ? adjustment.y : 0;

  if (zoom !== 1 || x !== 0 || y !== 0) {
    return {
      transform: `translate(${x}%, ${y}%) scale(${zoom})`,
      transformOrigin: 'center center',
    };
  }

  return undefined;
}
