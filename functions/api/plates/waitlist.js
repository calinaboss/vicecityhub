import { runTursoSql, generateUuid, getClientIp, getAuthenticatedUser } from '../_turso.js';
import { checkAuthRateLimit, hmacIpHash } from './_auth.js';
import { detectFormBot, recordHoneypotHit } from '../_honeypot.js';

const NO_CACHE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, private',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow'
};

const ALLOWED_ORIGINS = new Set([
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu',
  'https://shop.vicecityhub.eu'
]);

const LOCAL_ALLOWED_ORIGINS = new Set([
  'http://localhost:8788',
  'http://127.0.0.1:8788'
]);

let waitlistTableReady = false;

async function ensureWaitlistTable(env) {
  if (waitlistTableReady) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS vistore_waitlist (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      ip_hash TEXT,
      source TEXT,
      consent_at TEXT,
      consent_version TEXT,
      created_at TEXT NOT NULL
    )`
  );
  try {
    await runTursoSql(env, `ALTER TABLE vistore_waitlist ADD COLUMN consent_at TEXT`);
  } catch (e) {}
  try {
    await runTursoSql(env, `ALTER TABLE vistore_waitlist ADD COLUMN consent_version TEXT`);
  } catch (e) {}
  waitlistTableReady = true;
}

function isAllowedOrigin(request) {
  const origin = (request.headers.get('Origin') || '').trim();
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (!origin) return secFetchSite !== 'cross-site';
  try {
    const parsed = new URL(origin);
    const reqUrl = new URL(request.url);
    if (parsed.origin === reqUrl.origin || ALLOWED_ORIGINS.has(parsed.origin)) {
      return true;
    }
    const reqHost = reqUrl.hostname.toLowerCase();
    return (reqHost === 'localhost' || reqHost === '127.0.0.1') && LOCAL_ALLOWED_ORIGINS.has(parsed.origin);
  } catch (e) {
    return false;
  }
}

function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  if (email.length < 5 || email.length > 120) return false;
  if (/[\r\n\t\x00-\x1F\x7F]/.test(email)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

async function requireAdmin(request, env) {
  const authUser = await getAuthenticatedUser(request, env);
  if (!authUser) return null;
  const adminEmail = (env?.ADMIN_EMAIL || '').trim().toLowerCase();
  const isAdminEmail = Boolean(authUser.google_id && adminEmail && authUser.email && authUser.email.toLowerCase() === adminEmail);
  if (authUser.role === 'admin' || isAdminEmail) {
    return authUser;
  }
  return null;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const admin = await requireAdmin(request, env);
  if (!admin) {
    recordHoneypotHit(context, {
      eventType: 'HONEYPOT_ADMIN_PANEL',
      action: 'plates_waitlist_get',
      identifier: 'unauthorized'
    });
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403, headers: NO_CACHE_HEADERS });
  }
  const admAllowed = await checkAuthRateLimit(request, env, 'wl_admin_get', 60, admin.id, 5 * 60 * 1000);
  if (!admAllowed) {
    return new Response(JSON.stringify({ ok: false, error: 'Too many requests' }), { status: 429, headers: NO_CACHE_HEADERS });
  }
  try {
    await ensureWaitlistTable(env);
    const { rows } = await runTursoSql(
      env,
      `SELECT id, email, source, created_at FROM vistore_waitlist ORDER BY created_at DESC LIMIT 1000`
    );
    const entries = (rows || []).map(r => ({
      id: r.id,
      email: r.email,
      source: r.source || 'shop.vicecityhub.eu',
      createdAt: r.created_at || ''
    }));
    return new Response(JSON.stringify({ ok: true, count: entries.length, entries }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Unable to load waitlist' }), { status: 500, headers: NO_CACHE_HEADERS });
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!isAllowedOrigin(request)) {
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden origin' }), { status: 403, headers: NO_CACHE_HEADERS });
  }

  const csrfHeader = (request.headers.get('X-Requested-With') || '').trim();
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return new Response(JSON.stringify({ ok: false, error: 'Unsupported content type' }), { status: 415, headers: NO_CACHE_HEADERS });
  }

  const rawText = await request.text();
  if (!rawText || rawText.length > 2048) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid request size' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  if (body?.action === 'delete') {
    if (csrfHeader !== 'ViStoreAdmin') {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid request header' }), { status: 400, headers: NO_CACHE_HEADERS });
    }
    const admin = await requireAdmin(request, env);
    if (!admin) {
      recordHoneypotHit(context, {
        eventType: 'HONEYPOT_ADMIN_PANEL',
        action: 'plates_waitlist_delete',
        identifier: 'unauthorized'
      });
      return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403, headers: NO_CACHE_HEADERS });
    }
    const admDelAllowed = await checkAuthRateLimit(request, env, 'wl_admin_del', 60, admin.id, 5 * 60 * 1000);
    if (!admDelAllowed) {
      return new Response(JSON.stringify({ ok: false, error: 'Too many requests' }), { status: 429, headers: NO_CACHE_HEADERS });
    }
    const targetId = String(body?.id || '').trim();
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(targetId)) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid entry ID' }), { status: 400, headers: NO_CACHE_HEADERS });
    }
    try {
      await ensureWaitlistTable(env);
      await runTursoSql(env, `DELETE FROM vistore_waitlist WHERE id = ?`, [targetId]);
      return new Response(JSON.stringify({ ok: true, deleted: true }), { status: 200, headers: NO_CACHE_HEADERS });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: 'Delete failed' }), { status: 500, headers: NO_CACHE_HEADERS });
    }
  }

  if (csrfHeader !== 'ViStoreWaitlist') {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid request header' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const botCheck = detectFormBot(body, ['website', 'website_url_hp']);
  if (botCheck.isBot) {
    recordHoneypotHit(context, {
      eventType: 'HONEYPOT_FORM_BOT',
      action: 'vistore_waitlist',
      identifier: botCheck.reason
    });
    return new Response(JSON.stringify({
      ok: true,
      message: "You're on the list. We will notify you as soon as the collection drops."
    }), { status: 200, headers: NO_CACHE_HEADERS });
  }

  const email = String(body?.email || '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    return new Response(JSON.stringify({ ok: false, error: 'Please enter a valid email address.' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  if (body?.consent !== true) {
    return new Response(JSON.stringify({ ok: false, error: 'Please accept the Privacy Policy to join the waitlist.' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  try {
    const allowed = await checkAuthRateLimit(request, env, 'waitlist');
    if (!allowed) {
      return new Response(JSON.stringify({ ok: false, error: 'Too many requests. Please try again in a few minutes.' }), { status: 429, headers: NO_CACHE_HEADERS });
    }

    await ensureWaitlistTable(env);
    const ipHash = await hmacIpHash(env, getClientIp(request));
    let sourceHost = 'shop.vicecityhub.eu';
    try {
      sourceHost = new URL(request.url).hostname.slice(0, 64);
    } catch (e) {}

    const nowIso = new Date().toISOString();
    await runTursoSql(
      env,
      `INSERT OR IGNORE INTO vistore_waitlist (id, email, ip_hash, source, consent_at, consent_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [generateUuid(), email, ipHash, sourceHost, nowIso, 'gdpr-v1', nowIso]
    );

    return new Response(JSON.stringify({
      ok: true,
      message: "You're on the list! We will send your promo code by email at release."
    }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Unable to save your email right now. Please try again.' }), { status: 500, headers: NO_CACHE_HEADERS });
  }
}
