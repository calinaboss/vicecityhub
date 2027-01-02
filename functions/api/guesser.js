import {
  getClientIp,
  sha256Hex,
  generateUuid,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  ensureTursoSchema,
  checkRateLimit,
  getAuthenticatedUser,
  sanitizePlainText,
  sanitizeExternalUrl
} from './_turso.js';
import { detectFormBot, recordHoneypotHit } from './_honeypot.js';

const ALLOWED_REGIONS = new Set([
  'Vice City',
  'Vice Beach',
  'Leonida Keys',
  'Grassrivers',
  'Port Gellhorn',
  'Ambrosia',
  'Mount Kalaga',
  'Kelly County',
  'Hamlet',
  'Leonida',
  'Other Leonida'
]);

const ALLOWED_ORIGINS = new Set([
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu'
]);

const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY'
};

const NO_STORE_HEADERS = {
  ...SEC_HEADERS,
  'Cache-Control': 'no-store'
};

function getUtcDayKey() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeAvatar(url) {
  const raw = (url || '').trim();
  if (!raw || /favicon-(?:192x192|512x512)\.png$/i.test(raw)) {
    return '/assets/brand/favicon-64x64.webp';
  }
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/i.test(raw) && raw.length <= 140000) return raw;
  if (/^\/(?!\/)[a-zA-Z0-9/_.?=&%-]+$/.test(raw) && !raw.includes('..')) return raw;
  if (/^assets\/[a-zA-Z0-9/_.-]+$/i.test(raw) && !raw.includes('..')) return `/${raw}`;
  const safeHttps = sanitizeExternalUrl(raw);
  if (safeHttps) return safeHttps;
  return '/assets/brand/favicon-64x64.webp';
}

function sanitizeSpotMediaUrl(rawVal, allowStaticAsset = false) {
  const val = String(rawVal || '').trim();
  if (/^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(val)) return val;
  if (allowStaticAsset && /^\/?assets\/images\/guesser\/[a-zA-Z0-9._/-]+\.(?:webp|jpg|jpeg|png|mp4)$/i.test(val)) {
    if (val.includes('..')) return '';
    return val.startsWith('/') ? val : `/${val}`;
  }
  return '';
}

async function verifyOwnedSpotMedia(env, rawUrl, userId, allowedMimes) {
  const match = String(rawUrl || '').match(/^\/api\/media\?id=([0-9a-fA-F-]{20,40})$/);
  if (!match) return false;
  const { rows } = await runTursoSql(
    env,
    'SELECT user_id, mime_type FROM media_uploads WHERE id = ? LIMIT 1',
    [match[1]]
  );
  if (!rows || rows.length === 0) return false;
  if (String(rows[0].user_id) !== String(userId)) return false;
  if (allowedMimes && !allowedMimes.has(String(rows[0].mime_type || '').toLowerCase())) return false;
  return true;
}

function isOriginAllowed(request) {
  const origin = request.headers.get('Origin');
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (!origin) return secFetchSite !== 'cross-site';
  return ALLOWED_ORIGINS.has(origin);
}

async function readSafeJson(request, maxBytes = 16384) {
  const cl = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (cl > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
  const text = await request.text();
  if (text.length > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
  return JSON.parse(text || '{}');
}

let guesserSchemaReady = false;

async function ensureGuesserSchema(env) {
  if (guesserSchemaReady) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS guesser_spots (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      author TEXT NOT NULL DEFAULT 'ViceCityHub',
      username TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT 'Leonida Spot',
      region TEXT NOT NULL DEFAULT 'Leonida',
      hint TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL,
      map_screenshot_url TEXT NOT NULL DEFAULT '',
      x REAL NOT NULL,
      y REAL NOT NULL,
      difficulty TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'pending',
      plays_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS guesser_scores (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '/assets/brand/favicon-64x64.webp',
      mode TEXT NOT NULL DEFAULT 'daily',
      day_key TEXT NOT NULL,
      score INTEGER NOT NULL,
      rounds INTEGER NOT NULL DEFAULT 5,
      avg_distance_m INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS guesser_feedback (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      username TEXT NOT NULL DEFAULT 'Guest',
      rating INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      ip_hash TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  );
  try {
    await runTursoSql(env, `ALTER TABLE guesser_spots ADD COLUMN map_screenshot_url TEXT NOT NULL DEFAULT ''`);
  } catch (e) {}
  try {
    await runTursoSql(env, `CREATE INDEX IF NOT EXISTS idx_guesser_spots_status ON guesser_spots(status, created_at DESC)`);
    await runTursoSql(env, `CREATE INDEX IF NOT EXISTS idx_guesser_scores_daily ON guesser_scores(mode, day_key, score DESC)`);
  } catch (e) {}
  guesserSchemaReady = true;
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    const url = new URL(request.url);
    const action = (url.searchParams.get('action') || 'spots').toLowerCase().trim();

    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Database not configured' }, 500, SEC_HEADERS);
    }

    await ensureTursoSchema(env);
    await ensureGuesserSchema(env);

    if (request.method === 'GET') {
      const getIpHash = await sha256Hex(getClientIp(request));
      const getAllowed = await checkRateLimit(env, `geo_get_${getIpHash}`, 120, 60000, false);
      if (!getAllowed) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429, NO_STORE_HEADERS);
      }

      if (action === 'spots') {
        const { rows } = await runTursoSql(
          env,
          `SELECT id, author, username, title, region, image_url as imageUrl, x, y, plays_count as plays, created_at
           FROM guesser_spots
           WHERE status = 'approved' AND x IS NOT NULL AND y IS NOT NULL
           ORDER BY created_at DESC
           LIMIT 500`
        );
        const normalized = (rows || []).map(r => {
          const media = r.imageUrl || '';
          const isVid = /\.mp4|\.webm|\/api\/media/i.test(media);
          return {
            ...r,
            videoUrl: isVid ? media : '',
            imageUrl: isVid ? '' : media
          };
        });
        return jsonResponse({ spots: normalized }, 200, {
          ...SEC_HEADERS,
          'Cache-Control': 'public, max-age=600, s-maxage=3600, stale-while-revalidate=7200'
        });
      }

      if (action === 'leaderboard') {
        const dayKey = getUtcDayKey();

        const { rows: dailyRows } = await runTursoSql(
          env,
          `SELECT s.username, s.score, s.avg_distance_m as avgDistanceM, s.created_at,
                  COALESCE(u.avatar_url, s.avatar_url) as avatarUrl
           FROM guesser_scores s
           LEFT JOIN users u ON u.id = s.user_id
           WHERE s.mode = 'daily' AND s.day_key = ?
           ORDER BY s.score DESC, s.avg_distance_m ASC, s.created_at ASC
           LIMIT 1000`,
          [dayKey]
        );

        const { rows: endlessRows } = await runTursoSql(
          env,
          `WITH ranked AS (
             SELECT s.user_id, s.username, s.score, s.rounds, s.avg_distance_m as avgDistanceM, s.avatar_url,
                    ROW_NUMBER() OVER (PARTITION BY s.user_id ORDER BY s.score DESC, s.rounds DESC, s.avg_distance_m ASC, s.created_at ASC) as rn
             FROM guesser_scores s
             WHERE s.mode = 'endless' AND s.score > 0
           )
           SELECT r.username, r.score, r.rounds, r.avgDistanceM,
                  COALESCE(u.avatar_url, r.avatar_url) as avatarUrl
           FROM ranked r
           LEFT JOIN users u ON u.id = r.user_id
           WHERE r.rn = 1
           ORDER BY r.score DESC, r.rounds DESC, r.avgDistanceM ASC
           LIMIT 1000`
        );

        const { rows: allTimeRows } = await runTursoSql(
          env,
          `SELECT s.username,
                  MAX(s.score) as bestScore,
                  SUM(s.score) as totalScore,
                  SUM(s.rounds) as totalRounds,
                  COUNT(*) as gamesPlayed,
                  COALESCE(u.avatar_url, MAX(s.avatar_url)) as avatarUrl
           FROM guesser_scores s
           LEFT JOIN users u ON u.id = s.user_id
           GROUP BY s.user_id, s.username
           ORDER BY totalScore DESC, totalRounds DESC, bestScore DESC
           LIMIT 1000`
        );

        const { rows: contributorRows } = await runTursoSql(
          env,
          `SELECT g.username,
                  COUNT(*) as spotsCount,
                  COALESCE(u.avatar_url, '/assets/brand/favicon-64x64.webp') as avatarUrl
           FROM guesser_spots g
           LEFT JOIN users u ON u.id = g.user_id
           WHERE g.status = 'approved' AND g.username != ''
           GROUP BY g.username
           ORDER BY spotsCount DESC
           LIMIT 500`
        );

        const safeLbAvatar = (u, username) => {
          const v = normalizeAvatar(u);
          if (v.startsWith('data:')) {
            return username ? `/api/avatar?u=${encodeURIComponent(username)}` : '/assets/brand/favicon-64x64.webp';
          }
          return v;
        };

        return jsonResponse({
          dayKey,
          daily: (dailyRows || []).map(r => ({
            username: r.username,
            score: Number(r.score) || 0,
            avgDistanceM: Number(r.avgDistanceM) || 0,
            avatarUrl: safeLbAvatar(r.avatarUrl, r.username)
          })),
          endless: (endlessRows || []).map(r => ({
            username: r.username,
            score: Number(r.score) || 0,
            rounds: Number(r.rounds) || 0,
            avgDistanceM: Number(r.avgDistanceM) || 0,
            avatarUrl: safeLbAvatar(r.avatarUrl, r.username)
          })),
          allTime: (allTimeRows || []).map(r => ({
            username: r.username,
            bestScore: Number(r.bestScore) || 0,
            totalScore: Number(r.totalScore) || 0,
            totalRounds: Number(r.totalRounds) || 0,
            gamesPlayed: Number(r.gamesPlayed) || 0,
            avatarUrl: safeLbAvatar(r.avatarUrl, r.username)
          })),
          contributors: (contributorRows || []).map(r => ({
            username: r.username,
            spotsCount: Number(r.spotsCount) || 0,
            avatarUrl: safeLbAvatar(r.avatarUrl, r.username)
          }))
        }, 200, {
          ...SEC_HEADERS,
          'Cache-Control': 'public, max-age=60, s-maxage=180, stale-while-revalidate=300'
        });
      }

      if (action === 'admin_spots') {
        const authUser = await getAuthenticatedUser(request, env);
        if (!authUser || authUser.role !== 'admin') {
          recordHoneypotHit(context, {
            eventType: 'HONEYPOT_ADMIN_PANEL',
            action: 'guesser_admin_spots',
            identifier: authUser ? `@${authUser.username}` : 'guest',
            actorId: authUser ? authUser.id : null
          });
          return jsonResponse({ error: 'Admin access required' }, 403, NO_STORE_HEADERS);
        }
        const adminAllowed = await checkRateLimit(env, `geo_adm_${authUser.id}`, 60, 60000, false);
        if (!adminAllowed) {
          return jsonResponse({ error: 'Rate limit exceeded' }, 429, NO_STORE_HEADERS);
        }
        const { rows } = await runTursoSql(
          env,
          `SELECT id, user_id, author, username, title, region, image_url as imageUrl, map_screenshot_url as mapScreenshotUrl, x, y, status, created_at
           FROM guesser_spots
           ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC
           LIMIT 300`
        );
        return jsonResponse({ spots: rows || [] }, 200, NO_STORE_HEADERS);
      }

      if (action === 'admin_feedback') {
        const authUser = await getAuthenticatedUser(request, env);
        if (!authUser || authUser.role !== 'admin') {
          recordHoneypotHit(context, {
            eventType: 'HONEYPOT_ADMIN_PANEL',
            action: 'guesser_admin_feedback',
            identifier: authUser ? `@${authUser.username}` : 'guest',
            actorId: authUser ? authUser.id : null
          });
          return jsonResponse({ error: 'Admin access required' }, 403, NO_STORE_HEADERS);
        }
        const adminAllowed = await checkRateLimit(env, `geo_adm_${authUser.id}`, 60, 60000, false);
        if (!adminAllowed) {
          return jsonResponse({ error: 'Rate limit exceeded' }, 429, NO_STORE_HEADERS);
        }
        const { rows } = await runTursoSql(
          env,
          `SELECT id, username, rating, note, created_at
           FROM guesser_feedback
           ORDER BY created_at DESC
           LIMIT 5000`
        );
        return jsonResponse({ feedback: rows || [] }, 200, NO_STORE_HEADERS);
      }

      return jsonResponse({ error: 'Unknown action' }, 400, SEC_HEADERS);
    }

    if (request.method === 'POST') {
      if (!isOriginAllowed(request)) {
        return jsonResponse({ error: 'Invalid request origin' }, 403, SEC_HEADERS);
      }

      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonResponse({ error: 'Content-Type must be application/json' }, 415, SEC_HEADERS);
      }

      const authUser = await getAuthenticatedUser(request, env);
      if (action === 'submit_feedback') {
        let fbBody;
        try {
          fbBody = await readSafeJson(request, 4096);
        } catch (e) {
          const code = e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
          return jsonResponse({ error: code === 413 ? 'Payload too large' : 'Invalid JSON body' }, code, SEC_HEADERS);
        }
        const fbBot = detectFormBot(fbBody, ['website_url_hp', 'website_url'], 800);
        if (fbBot.isBot) {
          recordHoneypotHit(context, {
            eventType: 'HONEYPOT_FORM_BOT',
            action: 'guesser_feedback',
            identifier: fbBot.reason,
            actorId: authUser ? authUser.id : null
          });
          return jsonResponse({ ok: true, id: generateUuid() }, 201, SEC_HEADERS);
        }
        const fbIpHash = await sha256Hex(getClientIp(request));
        const fbKey = authUser ? `geo_fb_${authUser.id}` : `geo_fb_${fbIpHash}`;
        const fbAllowed = await checkRateLimit(env, fbKey, 5, 3600000);
        if (!fbAllowed) {
          return jsonResponse({ error: 'Too many feedback submissions. Please try again later.' }, 429, SEC_HEADERS);
        }
        const rating = parseInt(fbBody.rating, 10);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          return jsonResponse({ error: 'Rating must be between 1 and 5 stars.' }, 400, SEC_HEADERS);
        }
        const note = sanitizePlainText(fbBody.note || '', 400);
        const fbId = generateUuid();
        await runTursoSql(
          env,
          `INSERT INTO guesser_feedback (id, user_id, username, rating, note, ip_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
          [
            fbId,
            authUser ? authUser.id : null,
            authUser ? authUser.username : 'Guest',
            rating,
            note,
            fbIpHash
          ]
        );
        return jsonResponse({ ok: true, id: fbId }, 201, SEC_HEADERS);
      }

      if (!authUser) {
        return jsonResponse({ error: 'Authentication required' }, 401, SEC_HEADERS);
      }
      if (authUser.is_banned) {
        return jsonResponse({ error: 'Account suspended' }, 403, SEC_HEADERS);
      }

      let body;
      try {
        body = await readSafeJson(request, 16384);
      } catch (e) {
        const code = e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return jsonResponse({ error: code === 413 ? 'Payload too large' : 'Invalid JSON body' }, code, SEC_HEADERS);
      }

      const ip = getClientIp(request);
      const ipHash = await sha256Hex(ip);

      if (action === 'submit_spot') {
        const spotBot = detectFormBot(body, ['website_url_hp', 'website_url'], 1200);
        if (spotBot.isBot) {
          recordHoneypotHit(context, {
            eventType: 'HONEYPOT_FORM_BOT',
            action: 'guesser_spot',
            identifier: spotBot.reason,
            actorId: authUser.id
          });
          return jsonResponse({
            ok: true,
            id: generateUuid(),
            status: 'pending',
            message: 'Spot submitted for admin review. Once approved you earn +1 on Top Contributors.'
          }, 201, SEC_HEADERS);
        }
        const isAdmin = authUser.role === 'admin';
        if (!isAdmin) {
          const allowed = await checkRateLimit(env, `geo_spot_${authUser.id}_${ipHash}`, 10, 3600000);
          if (!allowed) {
            return jsonResponse({ error: 'Too many submissions. Please try again later.' }, 429, SEC_HEADERS);
          }
        }

        const regionRaw = sanitizePlainText(body.region || 'Leonida', 40);
        const region = ALLOWED_REGIONS.has(regionRaw) ? regionRaw : 'Leonida';
        const imageUrl = sanitizeSpotMediaUrl(body.imageUrl, isAdmin);
        const mapScreenshotUrl = sanitizeSpotMediaUrl(body.mapScreenshotUrl || '', isAdmin);
        const x = Number(body.x);
        const y = Number(body.y);

        if (!imageUrl) {
          return jsonResponse({ error: 'A valid uploaded media file is required.' }, 400, SEC_HEADERS);
        }
        if (!isAdmin && !mapScreenshotUrl) {
          return jsonResponse({ error: 'A pause-map location screenshot is required.' }, 400, SEC_HEADERS);
        }
        if (!isAdmin) {
          const spotMediaMimes = new Set(['video/mp4', 'video/webm', 'image/webp', 'image/jpeg', 'image/png']);
          const refImgMimes = new Set(['image/webp', 'image/jpeg', 'image/png']);
          const ownsSpotMedia = await verifyOwnedSpotMedia(env, imageUrl, authUser.id, spotMediaMimes);
          if (!ownsSpotMedia) {
            return jsonResponse({ error: 'Uploaded clip was not found or belongs to another account.' }, 403, SEC_HEADERS);
          }
          const ownsRefMedia = await verifyOwnedSpotMedia(env, mapScreenshotUrl, authUser.id, refImgMimes);
          if (!ownsRefMedia) {
            return jsonResponse({ error: 'Uploaded pause-map screenshot was not found or is not a valid image.' }, 403, SEC_HEADERS);
          }
        }
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) {
          return jsonResponse({ error: 'Please drop a valid pin on the Leonida map.' }, 400, SEC_HEADERS);
        }

        const spotId = generateUuid();
        const status = isAdmin ? 'approved' : 'pending';

        await runTursoSql(
          env,
          `INSERT INTO guesser_spots (id, user_id, author, username, title, region, hint, image_url, map_screenshot_url, x, y, difficulty, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 'medium', ?, datetime('now'))`,
          [
            spotId,
            authUser.id,
            authUser.username,
            authUser.username.toLowerCase(),
            'Leonida Spot',
            region,
            imageUrl,
            mapScreenshotUrl,
            Math.round(x * 100) / 100,
            Math.round(y * 100) / 100,
            status
          ]
        );

        return jsonResponse({
          ok: true,
          id: spotId,
          status,
          message: isAdmin
            ? 'Spot published live.'
            : 'Spot submitted for admin review. Once approved you earn +1 on Top Contributors.'
        }, 201, SEC_HEADERS);
      }

      if (action === 'submit_score') {
        const allowed = await checkRateLimit(env, `geo_score_${authUser.id}_${ipHash}`, 8, 300000);
        if (!allowed) {
          return jsonResponse({ error: 'Rate limit exceeded.' }, 429, SEC_HEADERS);
        }

        const mode = body.mode === 'endless' ? 'endless' : 'daily';
        const maxRounds = mode === 'daily' ? 5 : 100;
        const rounds = Math.max(1, Math.min(maxRounds, parseInt(body.rounds, 10) || (mode === 'daily' ? 5 : 1)));
        const elapsedSec = Math.max(3, Math.min(86400, Math.round(Number(body.elapsedSec) || 0)));
        const maxPossible = rounds * 10000;
        const score = Math.max(0, Math.min(maxPossible, Math.round(Number(body.score) || 0)));
        const avgDistanceM = Math.max(0, Math.min(25000, Math.round(Number(body.avgDistanceM) || 0)));

        if (score > 0 && elapsedSec < rounds * 1) {
          return jsonResponse({ error: 'Invalid session timing.' }, 400, SEC_HEADERS);
        }

        const dayKey = getUtcDayKey();

        if (mode === 'daily') {
          const { rows: existing } = await runTursoSql(
            env,
            `SELECT id, score FROM guesser_scores WHERE user_id = ? AND mode = 'daily' AND day_key = ? LIMIT 1`,
            [authUser.id, dayKey]
          );
          if (existing && existing.length > 0) {
            return jsonResponse({
              ok: true,
              alreadySubmitted: true,
              savedScore: Number(existing[0].score) || 0,
              dayKey
            }, 200, SEC_HEADERS);
          }
        }

        const scoreId = generateUuid();
        await runTursoSql(
          env,
          `INSERT INTO guesser_scores (id, user_id, username, avatar_url, mode, day_key, score, rounds, avg_distance_m, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
          [
            scoreId,
            authUser.id,
            authUser.username,
            normalizeAvatar(authUser.avatar_url),
            mode,
            dayKey,
            score,
            rounds,
            avgDistanceM
          ]
        );

        return jsonResponse({
          ok: true,
          id: scoreId,
          savedScore: score,
          dayKey
        }, 201, SEC_HEADERS);
      }

      if (action === 'approve_spot' || action === 'reject_spot' || action === 'delete_spot' || action === 'update_spot_pin') {
        if (authUser.role !== 'admin') {
          recordHoneypotHit(context, {
            eventType: 'HONEYPOT_ADMIN_PANEL',
            action: `guesser_${action}`,
            identifier: `@${authUser.username}`,
            actorId: authUser.id
          });
          return jsonResponse({ error: 'Admin access required' }, 403, NO_STORE_HEADERS);
        }
        const adminPostAllowed = await checkRateLimit(env, `geo_adm_mut_${authUser.id}`, 60, 60000, false);
        if (!adminPostAllowed) {
          return jsonResponse({ error: 'Rate limit exceeded' }, 429, NO_STORE_HEADERS);
        }
        const spotId = sanitizePlainText(body.spotId, 64);
        if (!spotId || !/^[a-zA-Z0-9_-]{4,64}$/.test(spotId)) {
          return jsonResponse({ error: 'Invalid spotId' }, 400, SEC_HEADERS);
        }

        if (action === 'delete_spot' || action === 'reject_spot') {
          await runTursoSql(env, 'DELETE FROM guesser_spots WHERE id = ?', [spotId]);
          return jsonResponse({ ok: true, deleted: true }, 200, SEC_HEADERS);
        }

        const hasCoords = body.x !== undefined && body.y !== undefined && body.x !== null && body.y !== null;
        if (hasCoords) {
          const nx = Number(body.x);
          const ny = Number(body.y);
          if (!Number.isFinite(nx) || !Number.isFinite(ny) || nx < 0 || nx > 100 || ny < 0 || ny > 100) {
            return jsonResponse({ error: 'Invalid coordinates' }, 400, SEC_HEADERS);
          }
          const rx = Math.round(nx * 100) / 100;
          const ry = Math.round(ny * 100) / 100;
          if (action === 'update_spot_pin') {
            await runTursoSql(env, 'UPDATE guesser_spots SET x = ?, y = ? WHERE id = ?', [rx, ry, spotId]);
            return jsonResponse({ ok: true, updated: true, x: rx, y: ry }, 200, SEC_HEADERS);
          }
          await runTursoSql(env, "UPDATE guesser_spots SET x = ?, y = ?, status = 'approved' WHERE id = ?", [rx, ry, spotId]);
          return jsonResponse({ ok: true, approved: true, x: rx, y: ry }, 200, SEC_HEADERS);
        }

        await runTursoSql(env, "UPDATE guesser_spots SET status = 'approved' WHERE id = ?", [spotId]);
        return jsonResponse({ ok: true, approved: true }, 200, SEC_HEADERS);
      }

      if (action === 'delete_feedback') {
        if (authUser.role !== 'admin') {
          recordHoneypotHit(context, {
            eventType: 'HONEYPOT_ADMIN_PANEL',
            action: 'guesser_delete_feedback',
            identifier: `@${authUser.username}`,
            actorId: authUser.id
          });
          return jsonResponse({ error: 'Admin access required' }, 403, NO_STORE_HEADERS);
        }
        const adminPostAllowed = await checkRateLimit(env, `geo_adm_mut_${authUser.id}`, 60, 60000, false);
        if (!adminPostAllowed) {
          return jsonResponse({ error: 'Rate limit exceeded' }, 429, NO_STORE_HEADERS);
        }
        const fbId = sanitizePlainText(body.feedbackId, 64);
        if (!fbId || !/^[a-zA-Z0-9_-]{4,64}$/.test(fbId)) {
          return jsonResponse({ error: 'Invalid feedbackId' }, 400, SEC_HEADERS);
        }
        await runTursoSql(env, 'DELETE FROM guesser_feedback WHERE id = ?', [fbId]);
        return jsonResponse({ ok: true, deleted: true }, 200, SEC_HEADERS);
      }

      return jsonResponse({ error: 'Unknown action' }, 400, SEC_HEADERS);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405, SEC_HEADERS);
  } catch (err) {
    return jsonResponse({ error: 'Server error' }, 500, SEC_HEADERS);
  }
}
