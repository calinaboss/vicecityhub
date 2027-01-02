import {
  getClientIp,
  sha256Hex,
  generateUuid,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  checkRateLimit,
  getAuthenticatedUser
} from './_turso.js';

const ALLOWED_MEDIA_MIMES = new Set([
  'image/webp',
  'image/jpeg',
  'image/png',
  'image/gif',
  'video/mp4',
  'video/webm'
]);

const ALLOWED_ORIGINS = new Set([
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu'
]);

const MAX_MEDIA_BYTES = 15 * 1024 * 1024;
const MAX_TOTAL_B64_CHARS = Math.ceil(MAX_MEDIA_BYTES * 1.37);
const MAX_POST_BODY_CHARS = 1200000;
const MAX_USER_MEDIA_UPLOADS = 15;
const MAX_USER_MEDIA_BYTES = 50 * 1024 * 1024;

function getEdgeCache() {
  try {
    if (typeof caches !== 'undefined' && caches && caches.default) {
      return caches.default;
    }
  } catch (e) {}
  return null;
}

function isMediaAdmin(user, env) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const adminEmail = (env?.ADMIN_EMAIL || '').trim().toLowerCase();
  return Boolean(
    user.google_id &&
    adminEmail &&
    user.email &&
    String(user.email).trim().toLowerCase() === adminEmail
  );
}

function buildRangeResponse(combined, baseHeaders, rangeHeader) {
  const totalLen = combined.byteLength;
  const parts = rangeHeader.trim().slice(6).split('-');
  let start = parts[0] ? parseInt(parts[0], 10) : 0;
  let end = parts[1] ? parseInt(parts[1], 10) : totalLen - 1;
  if (!Number.isFinite(start) || start < 0) start = 0;
  if (!Number.isFinite(end) || end >= totalLen) end = totalLen - 1;
  if (start >= totalLen || start > end) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${totalLen}` }
    });
  }
  const slice = combined.subarray(start, end + 1);
  return new Response(slice, {
    status: 206,
    headers: {
      ...baseHeaders,
      'Content-Length': String(slice.byteLength),
      'Content-Range': `bytes ${start}-${end}/${totalLen}`
    }
  });
}

function verifyMagicBytes(mime, b64Chunk) {
  let binStr;
  try {
    binStr = atob(b64Chunk.slice(0, 64));
  } catch (e) {
    return false;
  }
  if (binStr.length < 12) return false;
  const b = (i) => binStr.charCodeAt(i) & 0xff;

  if (mime === 'image/webp') {
    return b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 &&
           b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50;
  }
  if (mime === 'image/jpeg') {
    return b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff;
  }
  if (mime === 'image/png') {
    return b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47 &&
           b(4) === 0x0d && b(5) === 0x0a && b(6) === 0x1a && b(7) === 0x0a;
  }
  if (mime === 'image/gif') {
    return b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38 &&
           (b(4) === 0x37 || b(4) === 0x39) && b(5) === 0x61;
  }
  if (mime === 'video/mp4') {

    return b(4) === 0x66 && b(5) === 0x74 && b(6) === 0x79 && b(7) === 0x70;
  }
  if (mime === 'video/webm') {

    return b(0) === 0x1a && b(1) === 0x45 && b(2) === 0xdf && b(3) === 0xa3;
  }
  return false;
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    const url = new URL(request.url);

    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Database not configured' }, 500);
    }

    if (request.method === 'GET') {
      const ip = getClientIp(request);
      const ipHash = await sha256Hex(ip);
      const getAllowed = await checkRateLimit(env, `media_get_${ipHash}`, 60, 60000, false);
      if (!getAllowed) {
        return jsonResponse({ error: 'Rate limit exceeded. Please wait a minute.' }, 429);
      }

      const mediaId = (url.searchParams.get('id') || '').trim();
      if (!/^[0-9a-fA-F-]{20,40}$/.test(mediaId)) {
        return new Response('Not Found', { status: 404 });
      }

      const rangeHeader = request.headers.get('Range');
      const hasValidRange = Boolean(rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim()));
      const edgeCache = getEdgeCache();
      const cacheKey = new Request(`${url.origin}/api/media?id=${encodeURIComponent(mediaId)}`, { method: 'GET' });

      if (edgeCache) {
        try {
          const cached = await edgeCache.match(cacheKey);
          if (cached) {
            if (!hasValidRange) {
              return cached;
            }
            const cachedBytes = new Uint8Array(await cached.arrayBuffer());
            const cachedHeaders = {
              'Content-Type': cached.headers.get('Content-Type') || 'application/octet-stream',
              'X-Content-Type-Options': 'nosniff',
              'Content-Disposition': 'inline',
              'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'; object-src 'none'",
              'Cache-Control': 'public, max-age=31536000, immutable',
              'Accept-Ranges': 'bytes'
            };
            return buildRangeResponse(cachedBytes, cachedHeaders, rangeHeader);
          }
        } catch (e) {}
      }

      const { rows: metaRows } = await runTursoSql(
        env,
        'SELECT m.mime_type, COALESCE(u.is_banned, 0) AS is_banned FROM media_uploads m LEFT JOIN users u ON m.user_id = u.id WHERE m.id = ? LIMIT 1',
        [mediaId]
      );
      if (metaRows.length === 0) {
        return new Response('Media Not Found', { status: 404 });
      }
      if (Number(metaRows[0].is_banned || 0) === 1) {
        return new Response('Media Unavailable', {
          status: 403,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
        });
      }

      const mimeType = metaRows[0].mime_type;
      if (!ALLOWED_MEDIA_MIMES.has(mimeType)) {
        return new Response('Forbidden Media Type', { status: 403 });
      }

      const { rows: chunkRows } = await runTursoSql(
        env,
        'SELECT data_b64 FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC',
        [mediaId]
      );
      if (chunkRows.length === 0) {
        return new Response('Media Empty', { status: 404 });
      }

      const byteArrays = [];
      let totalLen = 0;
      for (const row of chunkRows) {
        let bin;
        try {
          bin = atob(row.data_b64);
        } catch (decodeErr) {
          return new Response('Corrupted Media', { status: 422, headers: { 'X-Content-Type-Options': 'nosniff' } });
        }
        totalLen += bin.length;
        if (totalLen > MAX_MEDIA_BYTES + 4096) {
          return new Response('Media Exceeds Size Limit', { status: 413, headers: { 'X-Content-Type-Options': 'nosniff' } });
        }
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          arr[i] = bin.charCodeAt(i);
        }
        byteArrays.push(arr);
      }

      const combined = new Uint8Array(totalLen);
      let offset = 0;
      for (const arr of byteArrays) {
        combined.set(arr, offset);
        offset += arr.byteLength;
      }

      const baseHeaders = {
        'Content-Type': mimeType,
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'; object-src 'none'",
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Accept-Ranges': 'bytes'
      };

      const fullResponse = new Response(combined, {
        status: 200,
        headers: {
          ...baseHeaders,
          'Content-Length': String(totalLen)
        }
      });

      if (edgeCache) {
        try {
          const putTask = edgeCache.put(cacheKey, fullResponse.clone()).catch(() => {});
          if (typeof context.waitUntil === 'function') {
            context.waitUntil(putTask);
          } else {
            await putTask;
          }
        } catch (e) {}
      }

      if (hasValidRange) {
        return buildRangeResponse(combined, baseHeaders, rangeHeader);
      }

      return fullResponse;
    }

    if (request.method === 'POST') {
      const origin = (request.headers.get('Origin') || '').trim();
      const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
      if (origin ? !ALLOWED_ORIGINS.has(origin) : secFetchSite === 'cross-site') {
        return jsonResponse({ error: 'Invalid request origin.' }, 403);
      }
      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonResponse({ error: 'Content-Type must be application/json.' }, 415);
      }

      const ip = getClientIp(request);
      const ipHash = await sha256Hex(ip);
      const allowed = await checkRateLimit(env, `media_up_${ipHash}`, 45, 60000);
      if (!allowed) {
        return jsonResponse({ error: 'Upload rate limit reached. Please wait a minute.' }, 429);
      }

      const user = await getAuthenticatedUser(request, env);
      if (!user) {
        return jsonResponse({ error: 'Authentication required. Please log in to upload media.' }, 401);
      }
      if (user.is_banned) {
        return jsonResponse({ error: 'Account suspended.' }, 403);
      }

      const contentLength = parseInt(request.headers.get('Content-Length') || '0', 10);
      if (Number.isFinite(contentLength) && contentLength > MAX_POST_BODY_CHARS) {
        return jsonResponse({ error: 'Payload too large.' }, 413);
      }

      let body;
      try {
        const rawText = await request.text();
        if (!rawText || rawText.length > MAX_POST_BODY_CHARS) {
          return jsonResponse({ error: 'Payload too large.' }, 413);
        }
        body = JSON.parse(rawText);
      } catch (e) {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400);
      }

      const action = url.searchParams.get('action') || 'init';

      if (action === 'init') {
        const mimeType = (body.mime_type || '').trim().toLowerCase();
        const totalBytes = Number(body.total_bytes || 0);
        const totalChunks = Number(body.total_chunks || 1);
        const firstChunkB64 = (body.data_b64 || '').trim();

        if (!ALLOWED_MEDIA_MIMES.has(mimeType)) {
          return jsonResponse({ error: 'Unsupported media format. Allowed: JPG, PNG, WebP, GIF, MP4, WebM.' }, 400);
        }
        if (!Number.isInteger(totalBytes) || totalBytes <= 0 || totalBytes > MAX_MEDIA_BYTES) {
          return jsonResponse({ error: 'File exceeds the 15 MB maximum size limit.' }, 400);
        }
        const maxExpectedChunks = Math.min(35, Math.ceil(totalBytes / 400000) + 1);
        if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > maxExpectedChunks) {
          return jsonResponse({ error: 'Invalid chunk count.' }, 400);
        }
        if (!firstChunkB64 || firstChunkB64.length > 1100000 || !/^[A-Za-z0-9+/=]+$/.test(firstChunkB64)) {
          return jsonResponse({ error: 'Invalid base64 media chunk.' }, 400);
        }
        const maxDeclaredB64 = Math.ceil(Math.min(MAX_MEDIA_BYTES, totalBytes) * 1.37) + 1024;
        if (firstChunkB64.length > maxDeclaredB64) {
          return jsonResponse({ error: 'Chunk size exceeds declared file size.' }, 400);
        }

        if (!verifyMagicBytes(mimeType, firstChunkB64)) {
          return jsonResponse({ error: 'Security violation: File binary signature does not match declared media type.' }, 400);
        }

        if (!isMediaAdmin(user, env)) {
          const { rows: quotaRows } = await runTursoSql(
            env,
            'SELECT COUNT(*) AS upload_count, COALESCE(SUM(total_bytes), 0) AS used_bytes FROM media_uploads WHERE user_id = ?',
            [user.id]
          );
          const uploadCount = Number(quotaRows && quotaRows[0] ? quotaRows[0].upload_count : 0);
          const usedBytes = Number(quotaRows && quotaRows[0] ? quotaRows[0].used_bytes : 0);
          if (uploadCount >= MAX_USER_MEDIA_UPLOADS || usedBytes + totalBytes > MAX_USER_MEDIA_BYTES) {
            return jsonResponse({ error: 'Account media storage quota reached (max 15 uploads or 50 MB total).' }, 429);
          }
        }

        const mediaId = generateUuid();
        await runTursoSql(
          env,
          'INSERT INTO media_uploads (id, user_id, mime_type, total_bytes, total_chunks) VALUES (?, ?, ?, ?, ?)',
          [mediaId, user.id, mimeType, totalBytes, totalChunks]
        );
        await runTursoSql(
          env,
          'INSERT INTO media_chunks (media_id, chunk_index, data_b64) VALUES (?, 0, ?)',
          [mediaId, firstChunkB64]
        );

        return jsonResponse({
          ok: true,
          media_id: mediaId,
          media_url: `/api/media?id=${mediaId}`,
          media_type: mimeType.startsWith('video/') ? 'video' : 'image'
        }, 201);
      }

      if (action === 'chunk') {
        const mediaId = (body.media_id || '').trim();
        const chunkIndex = Number(body.chunk_index || 0);
        const chunkB64 = (body.data_b64 || '').trim();

        if (!/^[0-9a-fA-F-]{20,40}$/.test(mediaId) || !Number.isInteger(chunkIndex) || chunkIndex < 1 || chunkIndex > 35) {
          return jsonResponse({ error: 'Invalid media ID or chunk index.' }, 400);
        }
        if (!chunkB64 || chunkB64.length > 1100000 || !/^[A-Za-z0-9+/=]+$/.test(chunkB64)) {
          return jsonResponse({ error: 'Invalid chunk payload.' }, 400);
        }

        const { rows: ownerRows } = await runTursoSql(
          env,
          'SELECT user_id, total_chunks, total_bytes FROM media_uploads WHERE id = ? LIMIT 1',
          [mediaId]
        );
        if (ownerRows.length === 0 || ownerRows[0].user_id !== user.id) {
          return jsonResponse({ error: 'Unauthorized media upload session.' }, 403);
        }
        if (chunkIndex >= Number(ownerRows[0].total_chunks)) {
          return jsonResponse({ error: 'Chunk index out of bounds.' }, 400);
        }

        const { rows: sizeRows } = await runTursoSql(
          env,
          'SELECT COALESCE(SUM(LENGTH(data_b64)), 0) AS total_b64 FROM media_chunks WHERE media_id = ?',
          [mediaId]
        );
        const currentTotalB64 = Number(sizeRows && sizeRows[0] ? sizeRows[0].total_b64 : 0);
        const declaredLimitB64 = Math.min(
          MAX_TOTAL_B64_CHARS,
          Math.ceil(Math.max(1, Number(ownerRows[0].total_bytes || MAX_MEDIA_BYTES)) * 1.37) + 2048
        );
        if (currentTotalB64 + chunkB64.length > declaredLimitB64) {
          return jsonResponse({ error: 'Total uploaded media size exceeds the declared limit.' }, 413);
        }

        const insertRes = await runTursoSql(
          env,
          'INSERT OR IGNORE INTO media_chunks (media_id, chunk_index, data_b64) VALUES (?, ?, ?)',
          [mediaId, chunkIndex, chunkB64]
        );
        if (!insertRes || Number(insertRes.affectedRowCount || 0) !== 1) {
          return jsonResponse({ error: 'Chunk already finalized and cannot be overwritten.' }, 409);
        }

        return jsonResponse({ ok: true, chunk_index: chunkIndex });
      }

      return jsonResponse({ error: 'Unsupported action.' }, 400);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  } catch (err) {
    return jsonResponse({
      error: 'Media upload error.'
    }, 500);
  }
}
