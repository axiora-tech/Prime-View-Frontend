import { apiPost } from '../api';

export interface ContentImageUploadOptions {
  file: File;
  token: string;
  section: 'plans' | 'events';
  contentId: string;
  purpose: 'cover' | 'gallery' | 'svg';
}

export interface ContentImageUploadResult {
  ok: boolean;
  fileUrl?: string;
  key?: string;
  error?: string;
}

/**
 * Validates image header magic bytes client-side for immediate user feedback.
 */
async function inspectImageMagicBytes(file: File): Promise<{ valid: boolean; detectedMime?: string }> {
  const headerSlice = file.slice(0, 32);
  const buffer = await headerSlice.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return { valid: true, detectedMime: 'image/jpeg' };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4E &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0D &&
    bytes[5] === 0x0A &&
    bytes[6] === 0x1A &&
    bytes[7] === 0x0A
  ) {
    return { valid: true, detectedMime: 'image/png' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { valid: true, detectedMime: 'image/webp' };
  }
  // AVIF (ftypavif)
  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis') {
      return { valid: true, detectedMime: 'image/avif' };
    }
  }

  // SVG (text based vector)
  try {
    const textSlice = await file.slice(0, 512).text();
    const lower = textSlice.toLowerCase();
    if (lower.includes('<svg') || lower.includes('<?xml')) {
      return { valid: true, detectedMime: 'image/svg+xml' };
    }
  } catch {}

  return { valid: false };
}

/**
 * Uploads an image directly to Cloudflare R2 via presigned PUT,
 * followed by protected server-side verification.
 */
export async function uploadContentImage({
  file,
  token,
  section,
  contentId,
  purpose,
}: ContentImageUploadOptions): Promise<ContentImageUploadResult> {
  if (!file) {
    return { ok: false, error: 'No file selected for upload.' };
  }

  // 1. Client-Side Validations
  const maxSizeBytes = 10 * 1024 * 1024; // 10 MB
  if (file.size > maxSizeBytes) {
    return { ok: false, error: 'The selected image exceeds the 10 MB maximum upload limit.' };
  }
  if (file.size === 0) {
    return { ok: false, error: 'The selected file is empty.' };
  }

  const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.svg'];
  const extMatch = file.name.match(/\.[a-zA-Z0-9]+$/);
  const ext = extMatch ? extMatch[0].toLowerCase() : '';
  if (!allowedExtensions.includes(ext)) {
    return {
      ok: false,
      error: `Unsupported file format (${ext || 'unknown'}). Allowed: JPG, PNG, WebP, AVIF, SVG.`,
    };
  }

  const magicCheck = await inspectImageMagicBytes(file);
  if (!magicCheck.valid) {
    return {
      ok: false,
      error: 'Invalid image file signature. Please select a valid JPG, PNG, WebP, AVIF, or SVG image.',
    };
  }

  const normalizedMime = magicCheck.detectedMime || file.type || 'image/jpeg';
  const sizeKb = Math.max(1, Math.ceil(file.size / 1024));

  // 2. Request Presigned Upload Authorization from NestJS Backend
  const presignedRes = await apiPost<{
    uploadUrl: string;
    key: string;
    fileUrl: string;
    method: 'PUT' | 'POST';
    headers?: Record<string, string>;
    fields?: Record<string, string>;
  }>(
    '/storage/presigned-url',
    {
      bucket: 'content-cms',
      fileName: file.name,
      fileType: normalizedMime,
      fileSizeKb: sizeKb,
      section,
      contentId,
      purpose,
    },
    token
  );

  if (!presignedRes.ok || !presignedRes.data?.uploadUrl) {
    return {
      ok: false,
      error: presignedRes.error || presignedRes.message || 'Failed to acquire upload authorization.',
    };
  }

  const { uploadUrl, key, fileUrl, method, headers, fields } = presignedRes.data;

  // 3. Direct Binary Upload to Cloudflare R2 Edge
  try {
    if (method === 'POST' && fields) {
      const formData = new FormData();
      for (const [k, v] of Object.entries(fields)) {
        formData.append(k, v);
      }
      formData.append('file', file, file.name);

      const r2Upload = await fetch(uploadUrl, {
        method: 'POST',
        body: formData,
      });

      if (!r2Upload.ok) {
        return {
          ok: false,
          error: `Storage upload failed with HTTP status ${r2Upload.status}.`,
        };
      }
    } else {
      const r2Upload = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': normalizedMime,
          ...(headers || {}),
        },
        body: file,
      });

      if (!r2Upload.ok) {
        return {
          ok: false,
          error: `Direct R2 upload failed with HTTP status ${r2Upload.status}.`,
        };
      }
    }
  } catch (netErr: any) {
    return {
      ok: false,
      error: `Network error during file upload: ${netErr.message || 'Connection lost'}`,
    };
  }

  // 4. Server-Side Verification of Uploaded Object
  const verifyRes = await apiPost<{
    ok: boolean;
    valid?: boolean;
    error?: string;
  }>(
    '/storage/verify-upload',
    {
      bucket: 'content-cms',
      key,
      expectedMimeType: normalizedMime,
      maxSizeBytes,
      contentId,
      purpose,
    },
    token
  );

  if (!verifyRes.ok || !verifyRes.data?.valid) {
    return {
      ok: false,
      error: `Upload verification failed: ${verifyRes.data?.error || verifyRes.error || 'Object verification rejected'}`,
    };
  }

  return {
    ok: true,
    fileUrl,
    key,
  };
}

