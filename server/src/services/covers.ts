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

  await fs.promises.mkdir(coversDir, { recursive: true });
  const ext = ALLOWED_IMAGE_MIME_TO_EXT[detectedMime];
  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = resolveSafeCoverPath(coversDir, filename);
  if (!targetPath) {
    throw new Error('Failed to resolve generated cover path');
  }

  await fs.promises.writeFile(targetPath, bytes);
  return { filename, url: `/api/covers/${filename}` };
}

async function readResponseBytesWithinLimit(
  response: Response,
  maxBytes: number,
  onOversize?: () => void
): Promise<Uint8Array | null> {
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.byteLength > 0 && bytes.byteLength <= maxBytes ? bytes : null;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        onOversize?.();
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes <= 0) {
    return null;
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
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
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);
  let tempPath: string | null = null;

  try {
    const parsedUrl = new URL(remoteUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return null;
    }

    const hash = crypto.createHash('sha256').update(remoteUrl).digest('hex');

    for (const ext of CACHED_EXTENSIONS) {
      const existingFilename = `${hash}.${ext}`;
      const existingPath = resolveSafeCoverPath(coversDir, existingFilename);
      if (existingPath) {
        try {
          await fs.promises.access(existingPath);
          return `/api/covers/${existingFilename}`;
        } catch {
          // Not yet cached under this extension
        }
      }
    }

    const response = await fetchFn(remoteUrl, {
      signal: controller.signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }

    const headerMime = normalizeMimeType(response.headers.get('content-type'));
    if (headerMime && headerMime !== 'application/octet-stream' && !isSupportedImageMime(headerMime)) {
      await response.body?.cancel().catch(() => {});
      return null;
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_COVER_BYTES) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
    }

    const bytes = await readResponseBytesWithinLimit(response, MAX_COVER_BYTES, () => {
      controller.abort();
    });
    if (!bytes) {
      return null;
    }

    const detectedMime = detectImageMime(bytes);
    if (!detectedMime) {
      return null;
    }

    await fs.promises.mkdir(coversDir, { recursive: true });
    const ext = ALLOWED_IMAGE_MIME_TO_EXT[detectedMime];
    const filename = `${hash}.${ext}`;
    const targetPath = resolveSafeCoverPath(coversDir, filename);
    if (!targetPath) {
      return null;
    }

    tempPath = path.join(path.dirname(targetPath), `.${filename}.${crypto.randomUUID()}.tmp`);
    await fs.promises.writeFile(tempPath, bytes);
    await fs.promises.rename(tempPath, targetPath);
    tempPath = null;
    return `/api/covers/${filename}`;
  } catch {
    if (tempPath) {
      await fs.promises.unlink(tempPath).catch(() => {});
    }
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}
