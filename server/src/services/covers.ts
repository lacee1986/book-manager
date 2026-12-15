import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_COVER_BYTES = 5 * 1024 * 1024;

type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

const ALLOWED_IMAGE_MIME_TO_EXT: Record<SupportedImageMime, 'jpg' | 'png' | 'webp'> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const EXT_TO_MIME: Record<string, SupportedImageMime> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9._-]+$/;
const CACHED_EXTENSIONS = ['jpg', 'png', 'webp'] as const;

export class CoverValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CoverValidationError';
  }
}

function normalizeMimeType(rawMime: string | null | undefined): string {
  return (rawMime ?? '').split(';')[0].trim().toLowerCase();
}

function isSupportedImageMime(mime: string): mime is SupportedImageMime {
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
}

function detectImageMime(bytes: Uint8Array): SupportedImageMime | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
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
    return 'image/webp';
  }

  return null;
}

/**
 * Maps a validated cover filename extension to its Content-Type, or null if unsupported.
 */
export function getCoverContentType(filename: string): string | null {
  const ext = path.extname(filename).toLowerCase();
  return EXT_TO_MIME[ext] ?? null;
}

/**
 * Resolves a cover filename inside `coversDir`, blocking path traversal and invalid characters.
 */
export function resolveSafeCoverPath(coversDir: string, filename: string): string | null {
  if (!filename || filename === '.' || filename === '..' || filename.includes('..')) {
    return null;
  }

  if (!SAFE_FILENAME_REGEX.test(filename)) {
    return null;
  }

  const resolvedDir = path.resolve(coversDir);
  const resolvedTarget = path.resolve(resolvedDir, filename);
  const requiredPrefix = resolvedDir.endsWith(path.sep) ? resolvedDir : resolvedDir + path.sep;

  if (!resolvedTarget.startsWith(requiredPrefix)) {
    return null;
  }

  return resolvedTarget;
}

/**
 * Validates and persists an uploaded cover image under `coversDir` using a UUID filename.
 */
export async function saveUploadedCover(
  coversDir: string,
  file: File
): Promise<{ filename: string; url: string }> {
  if (file.size <= 0 || file.size > MAX_COVER_BYTES) {
    throw new CoverValidationError('Cover file must be between 1 byte and 5 MB');
  }

  const declaredMime = normalizeMimeType(file.type);
  if (!isSupportedImageMime(declaredMime)) {
    throw new CoverValidationError('Unsupported cover MIME type; allowed: JPEG, PNG, WebP');
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength <= 0 || bytes.byteLength > MAX_COVER_BYTES) {
    throw new CoverValidationError('Cover file must be between 1 byte and 5 MB');
  }

  const detectedMime = detectImageMime(bytes);
  if (detectedMime !== declaredMime) {
    throw new CoverValidationError('Cover file content does not match declared image type');
  }

  fs.mkdirSync(coversDir, { recursive: true });
  const ext = ALLOWED_IMAGE_MIME_TO_EXT[detectedMime];
  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = resolveSafeCoverPath(coversDir, filename);
  if (!targetPath) {
    throw new Error('Failed to resolve generated cover path');
  }

  await fs.promises.writeFile(targetPath, bytes);
  return { filename, url: `/api/covers/${filename}` };
}

/**
 * Downloads and caches a remote cover image locally under `coversDir`.
 * Returns `/api/covers/<hash>.<ext>` on success or `null` on any failure.
 */
export async function cacheRemoteCover(
  coversDir: string,
  remoteUrl: string,
  fetchFn: typeof fetch = fetch
): Promise<string | null> {
  try {
    const parsedUrl = new URL(remoteUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return null;
    }

    const hash = crypto.createHash('sha256').update(remoteUrl).digest('hex');

    for (const ext of CACHED_EXTENSIONS) {
      const existingFilename = `${hash}.${ext}`;
      const existingPath = resolveSafeCoverPath(coversDir, existingFilename);
      if (existingPath && fs.existsSync(existingPath)) {
        return `/api/covers/${existingFilename}`;
      }
    }

    const response = await fetchFn(remoteUrl, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return null;
    }

    const headerMime = normalizeMimeType(response.headers.get('content-type'));
    if (headerMime && headerMime !== 'application/octet-stream' && !isSupportedImageMime(headerMime)) {
      return null;
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_COVER_BYTES) {
        return null;
      }
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength <= 0 || bytes.byteLength > MAX_COVER_BYTES) {
      return null;
    }

    const detectedMime = detectImageMime(bytes);
    if (!detectedMime) {
      return null;
    }

    fs.mkdirSync(coversDir, { recursive: true });
    const ext = ALLOWED_IMAGE_MIME_TO_EXT[detectedMime];
    const filename = `${hash}.${ext}`;
    const targetPath = resolveSafeCoverPath(coversDir, filename);
    if (!targetPath) {
      return null;
    }

    await fs.promises.writeFile(targetPath, bytes);
    return `/api/covers/${filename}`;
  } catch {
    return null;
  }
}
