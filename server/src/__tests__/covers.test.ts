import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/database.js';
import { createApp } from '../app.js';
import { cacheRemoteCover, resolveSafeCoverPath } from '../services/covers.js';

// Minimal valid 1x1 PNG (67 bytes)
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

// Minimal JPEG header bytes
const TINY_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

// Minimal WebP header bytes (RIFF + size + WEBP)
const TINY_WEBP = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x0c, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

describe('Cover Upload, Caching & Safe Serving', () => {
  let tempRoot: string;
  let coversDir: string;
  let db: DatabaseSync;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-covers-test-'));
    const config = loadConfig({ DATA_DIR: tempRoot });
    coversDir = config.coversDir;
    db = openDatabase(':memory:');
    app = createApp({ db, config });
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('uploads a valid small PNG via POST /api/covers and serves it via GET /api/covers/:filename', async () => {
    const formData = new FormData();
    formData.append('file', new File([TINY_PNG], 'cover.png', { type: 'image/png' }));

    const uploadRes = await app.request('/api/covers', {
      method: 'POST',
      body: formData,
    });

    expect(uploadRes.status).toBe(201);
    const body = (await uploadRes.json()) as { filename: string; url: string };
    expect(body.filename).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/
    );
    expect(body.url).toBe(`/api/covers/${body.filename}`);

    const getRes = await app.request(body.url);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('content-type')).toBe('image/png');
    expect(getRes.headers.get('cache-control')).toBe('public, max-age=86400');

    const servedBytes = Buffer.from(await getRes.arrayBuffer());
    expect(servedBytes.equals(TINY_PNG)).toBe(true);
  });

  it('accepts valid JPEG and WebP uploads', async () => {
    const jpgForm = new FormData();
    jpgForm.append('file', new File([TINY_JPEG], 'cover.jpg', { type: 'image/jpeg' }));
    const jpgRes = await app.request('/api/covers', { method: 'POST', body: jpgForm });
    expect(jpgRes.status).toBe(201);
    const jpgBody = (await jpgRes.json()) as { filename: string; url: string };
    expect(jpgBody.filename.endsWith('.jpg')).toBe(true);

    const webpForm = new FormData();
    webpForm.append('file', new File([TINY_WEBP], 'cover.webp', { type: 'image/webp' }));
    const webpRes = await app.request('/api/covers', { method: 'POST', body: webpForm });
    expect(webpRes.status).toBe(201);
    const webpBody = (await webpRes.json()) as { filename: string; url: string };
    expect(webpBody.filename.endsWith('.webp')).toBe(true);
  });

  it('rejects text/plain MIME, spoofed magic bytes, missing file, and files > 5 MB with 400', async () => {
    const textForm = new FormData();
    textForm.append('file', new File(['not an image'], 'notes.txt', { type: 'text/plain' }));
    const textRes = await app.request('/api/covers', { method: 'POST', body: textForm });
    expect(textRes.status).toBe(400);

    const spoofForm = new FormData();
    spoofForm.append('file', new File(['not a png'], 'fake.png', { type: 'image/png' }));
    const spoofRes = await app.request('/api/covers', { method: 'POST', body: spoofForm });
    expect(spoofRes.status).toBe(400);

    const emptyForm = new FormData();
    const missingRes = await app.request('/api/covers', { method: 'POST', body: emptyForm });
    expect(missingRes.status).toBe(400);

    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1, 0);
    TINY_PNG.copy(oversized, 0);
    const bigForm = new FormData();
    bigForm.append('file', new File([oversized], 'huge.png', { type: 'image/png' }));
    const bigRes = await app.request('/api/covers', { method: 'POST', body: bigForm });
    expect(bigRes.status).toBe(400);
  });

  it('blocks path traversal in resolveSafeCoverPath and GET /api/covers/:filename', async () => {
    fs.mkdirSync(coversDir, { recursive: true });
    fs.writeFileSync(path.join(tempRoot, 'books.db'), 'secret-db-contents');

    expect(resolveSafeCoverPath(coversDir, '../books.db')).toBeNull();
    expect(resolveSafeCoverPath(coversDir, '..')).toBeNull();
    expect(resolveSafeCoverPath(coversDir, '.')).toBeNull();
    expect(resolveSafeCoverPath(coversDir, 'foo..bar.png')).toBeNull();
    expect(resolveSafeCoverPath(coversDir, 'sub/cover.png')).toBeNull();
    expect(resolveSafeCoverPath(coversDir, 'valid-cover_1.png')).toBe(
      path.resolve(coversDir, 'valid-cover_1.png')
    );

    const traversalRes = await app.request('/api/covers/..%2Fbooks.db');
    expect([400, 404]).toContain(traversalRes.status);
    expect(await traversalRes.text()).not.toContain('secret-db-contents');

    const missingRes = await app.request('/api/covers/does-not-exist.png');
    expect(missingRes.status).toBe(404);
  });

  it('caches remote cover on 200 and returns null without throwing when fetch fails or returns 404', async () => {
    const fetchOk = vi.fn<typeof fetch>(async () => {
      return new Response(TINY_JPEG, {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });

    const cachedUrl = await cacheRemoteCover(
      coversDir,
      'https://covers.openlibrary.org/b/id/12345-L.jpg',
      fetchOk
    );
    expect(cachedUrl).toMatch(/^\/api\/covers\/[a-f0-9]+\.jpg$/);
    expect(fetchOk).toHaveBeenCalledTimes(1);

    const getCachedRes = await app.request(cachedUrl!);
    expect(getCachedRes.status).toBe(200);
    expect(getCachedRes.headers.get('content-type')).toBe('image/jpeg');

    // Second call uses cached file without calling fetch again
    const secondUrl = await cacheRemoteCover(
      coversDir,
      'https://covers.openlibrary.org/b/id/12345-L.jpg',
      fetchOk
    );
    expect(secondUrl).toBe(cachedUrl);
    expect(fetchOk).toHaveBeenCalledTimes(1);

    const fetch404 = vi.fn<typeof fetch>(async () => new Response('Not Found', { status: 404 }));
    await expect(
      cacheRemoteCover(coversDir, 'https://example.com/missing.jpg', fetch404)
    ).resolves.toBeNull();

    const fetchReject = vi.fn<typeof fetch>(async () => {
      throw new Error('Network failure');
    });
    await expect(
      cacheRemoteCover(coversDir, 'https://example.com/offline.jpg', fetchReject)
    ).resolves.toBeNull();

    const fetchHtml = vi.fn<typeof fetch>(async () => {
      return new Response('<html>error</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    });
    await expect(
      cacheRemoteCover(coversDir, 'https://example.com/error.html', fetchHtml)
    ).resolves.toBeNull();
  });

  it('aborts and returns null when chunked stream without Content-Length exceeds 5 MB', async () => {
    let chunksPulled = 0;
    let streamCancelled = false;
    const oneMbChunk = Buffer.alloc(1024 * 1024, 0xaa);
    TINY_JPEG.copy(oneMbChunk, 0);

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        if (chunksPulled > 20) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(oneMbChunk));
      },
      cancel() {
        streamCancelled = true;
      },
    });

    const fetchChunkedOversize = vi.fn<typeof fetch>(async () => {
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });

    const result = await cacheRemoteCover(
      coversDir,
      'https://example.com/oversized-stream.jpg',
      fetchChunkedOversize
    );

    expect(result).toBeNull();
    expect(streamCancelled).toBe(true);
    expect(chunksPulled).toBeLessThanOrEqual(7);
    expect(fs.existsSync(coversDir) ? fs.readdirSync(coversDir) : []).toEqual([]);
  });

  it('proxies allowlisted cover URLs via GET /api/covers/proxy, caches on disk, and blocks disallowed hosts', async () => {
    const mockFetch = vi.fn<typeof fetch>(async () => {
      return new Response(TINY_JPEG, {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });

    const proxyApp = createApp({
      db,
      config: loadConfig({ DATA_DIR: tempRoot }),
      fetchFn: mockFetch,
    });

    // Reject missing or non-allowlisted hosts (SSRF guard)
    expect((await proxyApp.request('/api/covers/proxy')).status).toBe(400);
    expect(
      (await proxyApp.request('/api/covers/proxy?url=https%3A%2F%2F127.0.0.1%2Fsecret.jpg')).status
    ).toBe(400);
    expect(
      (await proxyApp.request('/api/covers/proxy?url=https%3A%2F%2Fexample.com%2Fcover.jpg')).status
    ).toBe(400);
    expect(mockFetch).not.toHaveBeenCalled();

    // Allowlisted host fetches once and serves cached bytes on repeat requests
    const olUrl = encodeURIComponent('https://covers.openlibrary.org/b/id/98765-M.jpg?default=false');
    const first = await proxyApp.request(`/api/covers/proxy?url=${olUrl}`);
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/jpeg');
    expect(first.headers.get('cache-control')).toContain('max-age=604800');
    expect(Buffer.from(await first.arrayBuffer()).equals(TINY_JPEG)).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const second = await proxyApp.request(`/api/covers/proxy?url=${olUrl}`);
    expect(second.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Non-image / 404 upstream returns 404
    const missFetch = vi.fn<typeof fetch>(async () => new Response('Not Found', { status: 404 }));
    const missApp = createApp({
      db,
      config: loadConfig({ DATA_DIR: tempRoot }),
      fetchFn: missFetch,
    });
    const missing = await missApp.request(
      `/api/covers/proxy?url=${encodeURIComponent('https://covers.openlibrary.org/b/id/404-M.jpg?default=false')}`
    );
    expect(missing.status).toBe(404);
  });
});
