import { runTursoSql, generateUuid, getClientIp, getAuthenticatedUser, sanitizePlainText } from '../_turso.js';
import { checkAuthRateLimit, hmacIpHash } from './_auth.js';
import { sendAdminAlert } from './_notify.js';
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

const ALLOWED_CATEGORIES = new Set(['merch', 'design', 'feedback']);

let feedbackTableReady = false;

async function ensureFeedbackTable(env) {
  if (feedbackTableReady) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS vistore_feedback (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      message TEXT NOT NULL,
      email TEXT,
      ip_hash TEXT,
      source TEXT,
      created_at TEXT NOT NULL
    )`
  );
  feedbackTableReady = true;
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

function isValidOptionalEmail(email) {
  if (!email) return true;
  if (typeof email !== 'string' || email.length < 5 || email.length > 120) return false;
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
      action: 'plates_feedback_get',
      identifier: 'unauthorized'
    });
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403, headers: NO_CACHE_HEADERS });
  }
  const admAllowed = await checkAuthRateLimit(request, env, 'fb_admin_get', 60, admin.id, 5 * 60 * 1000);
  if (!admAllowed) {
    return new Response(JSON.stringify({ ok: false, error: 'Too many requests' }), { status: 429, headers: NO_CACHE_HEADERS });
  }
  try {
    await ensureFeedbackTable(env);
    const { rows } = await runTursoSql(
      env,
      `SELECT id, category, message, email, source, created_at FROM vistore_feedback ORDER BY created_at DESC LIMIT 500`
    );
    const entries = (rows || []).map(r => ({
      id: r.id,
      category: r.category || 'merch',
      message: r.message || '',
      email: r.email || '',
      source: r.source || 'vistore',
      createdAt: r.created_at || ''
    }));
    return new Response(JSON.stringify({ ok: true, count: entries.length, entries }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Unable to load feedback' }), { status: 500, headers: NO_CACHE_HEADERS });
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
  if (!rawText || rawText.length > 3072) {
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
        action: 'plates_feedback_delete',
        identifier: 'unauthorized'
      });
      return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403, headers: NO_CACHE_HEADERS });
    }
    const admDelAllowed = await checkAuthRateLimit(request, env, 'fb_admin_del', 60, admin.id, 5 * 60 * 1000);
    if (!admDelAllowed) {
      return new Response(JSON.stringify({ ok: false, error: 'Too many requests' }), { status: 429, headers: NO_CACHE_HEADERS });
    }
    const targetId = String(body?.id || '').trim();
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(targetId)) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid entry ID' }), { status: 400, headers: NO_CACHE_HEADERS });
    }
    try {
      await ensureFeedbackTable(env);
      await runTursoSql(env, `DELETE FROM vistore_feedback WHERE id = ?`, [targetId]);
      return new Response(JSON.stringify({ ok: true, deleted: true }), { status: 200, headers: NO_CACHE_HEADERS });
    } catch (err) {
      return new Response(JSON.stringify({ ok: false, error: 'Delete failed' }), { status: 500, headers: NO_CACHE_HEADERS });
    }
  }

  if (csrfHeader !== 'ViStoreFeedback') {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid request header' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const botCheck = detectFormBot(body, ['website', 'website_url_hp']);
  if (botCheck.isBot) {
    recordHoneypotHit(context, {
      eventType: 'HONEYPOT_FORM_BOT',
      action: 'vistore_feedback',
      identifier: botCheck.reason
    });
    return new Response(JSON.stringify({ ok: true, message: 'Thanks for your feedback!' }), { status: 200, headers: NO_CACHE_HEADERS });
  }

  const category = String(body?.category || 'merch').trim().toLowerCase();
  if (!ALLOWED_CATEGORIES.has(category)) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid category.' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const message = sanitizePlainText(body?.message || '', 600);
  if (message.length < 4 || message.length > 600) {
    return new Response(JSON.stringify({ ok: false, error: 'Please write between 4 and 600 characters.' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const email = String(body?.email || '').trim().toLowerCase();
  if (!isValidOptionalEmail(email)) {
    return new Response(JSON.stringify({ ok: false, error: 'Please enter a valid email or leave it blank.' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const source = String(body?.source || 'vistore').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) || 'vistore';

  try {
    const ipHash = await hmacIpHash(env, getClientIp(request));
    const allowed = await checkAuthRateLimit(request, env, 'feedback_submit', 5);
    if (!allowed) {
      return new Response(JSON.stringify({ ok: false, error: 'Too many submissions. Please try again later.' }), { status: 429, headers: NO_CACHE_HEADERS });
    }

    await ensureFeedbackTable(env);
    const id = generateUuid();
    const nowIso = new Date().toISOString();
    await runTursoSql(
      env,
      `INSERT INTO vistore_feedback (id, category, message, email, ip_hash, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, category, message, email || null, ipHash.slice(0, 24), source, nowIso]
    );

    let canAlert = false;
    try {
      canAlert = await checkAuthRateLimit(request, env, 'fb_alert_global', 1, 'fb_alert_global', 5 * 60 * 1000);
    } catch (e) {}
    if (canAlert) {
      const catLabel = category === 'merch' ? 'Merch Idea' : (category === 'design' ? 'Design Request' : 'Store Feedback');
      const alertPromise = sendAdminAlert(env, {
        title: `New ${catLabel}`,
        body: message.slice(0, 220) + (email ? ` (${email})` : ''),
        priority: 'default'
      });
      if (typeof context.waitUntil === 'function') {
        context.waitUntil(alertPromise);
      } else {
        await alertPromise;
      }
    }

    return new Response(JSON.stringify({ ok: true, message: 'Thank you! Your suggestion has been sent.' }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Unable to send feedback right now.' }), { status: 500, headers: NO_CACHE_HEADERS });
  }
}
