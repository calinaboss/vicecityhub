import { runTursoSql, runTursoPipeline, generateUuid, parseCookies, sha256Hex, getAuthenticatedUser } from '../_turso.js';
import { ensurePlateOrdersTable } from './_orders-db.js';
import {
  ensureViStoreAuthTables,
  hashPassword,
  verifyPassword,
  checkAuthRateLimit,
  createViStoreSession,
  buildSessionCookie,
  buildClearSessionCookie,
  getViStoreUser
} from './_auth.js';

const NO_CACHE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, private',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow'
};

const MAX_AUTH_BODY_CHARS = 8192;

function scrubShippingAddressJson(rawJson, fallbackCountry) {
  let country = String(fallbackCountry || '').trim().toUpperCase().slice(0, 4);
  let region = '';
  if (rawJson && typeof rawJson === 'string') {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object') {
        if (!country && typeof parsed.country === 'string') {
          country = parsed.country.trim().toUpperCase().slice(0, 4);
        }
        if (typeof parsed.region === 'string') {
          region = parsed.region.trim().slice(0, 40);
        } else if (typeof parsed.state === 'string') {
          region = parsed.state.trim().slice(0, 40);
        }
      }
    } catch (e) {}
  }
  return JSON.stringify({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    address1: '',
    address2: '',
    city: '',
    zip: '',
    region,
    country,
    scrubbed: true
  });
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 120;
}

function sanitizeAvatarUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const val = raw.trim();
  if (!val) return '';
  if (/^\/?assets\/[a-zA-Z0-9/_.-]+\.(png|webp|jpg|jpeg)$/i.test(val) && !val.includes('..')) {
    return val.startsWith('/') ? val : '/' + val;
  }
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length <= 140000) {
    return val;
  }
  if (/^https:\/\//i.test(val) && val.length <= 400) {
    try {
      const u = new URL(val);
      const h = u.hostname.toLowerCase();
      if (u.protocol === 'https:' && h.includes('.') && h !== 'localhost' && !/^(\d{1,3}\.){3}\d{1,3}$/.test(h)) {
        return u.href;
      }
    } catch (e) {}
  }
  return '';
}

function isSameOrigin(request) {
  const origin = (request.headers.get('Origin') || '').trim();
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (!origin) return secFetchSite !== 'cross-site';
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch (e) {
    return false;
  }
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const user = await getViStoreUser(request, env);
  let vchSuggestion = null;
  if (!user) {
    try {
      const vchUser = await getAuthenticatedUser(request, env);
      if (vchUser && vchUser.email) {
        const cleanEmail = String(vchUser.email).trim().toLowerCase();
        if (isValidEmail(cleanEmail)) {
          vchSuggestion = {
            name: String(vchUser.username || '').trim().slice(0, 60) || cleanEmail.split('@')[0],
            email: cleanEmail,
            avatarUrl: sanitizeAvatarUrl(vchUser.avatar_url)
          };
        }
      }
    } catch (e) {}
  }
  return new Response(JSON.stringify({ ok: true, user, vchSuggestion }), { status: 200, headers: NO_CACHE_HEADERS });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!isSameOrigin(request)) {
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden origin' }), { status: 403, headers: NO_CACHE_HEADERS });
  }

  const csrfHeader = (request.headers.get('X-Requested-With') || '').trim();
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (csrfHeader !== 'ViStoreAuth' || !contentType.includes('application/json')) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid request' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const contentLength = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_AUTH_BODY_CHARS) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid request size' }), { status: 413, headers: NO_CACHE_HEADERS });
  }

  let body;
  try {
    const rawText = await request.text();
    if (!rawText || rawText.length > MAX_AUTH_BODY_CHARS) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid request size' }), { status: 413, headers: NO_CACHE_HEADERS });
    }
    body = JSON.parse(rawText);
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON' }), { status: 400, headers: NO_CACHE_HEADERS });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const action = String(body?.action || '').trim();

  try {
    await ensureViStoreAuthTables(env);

    if (action === 'link_vch') {
      const allowed = await checkAuthRateLimit(request, env, 'link_vch');
      if (!allowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many attempts. Please wait 15 minutes.' }), { status: 429, headers: NO_CACHE_HEADERS });
      }

      if (!body?.acceptedTerms) {
        return new Response(JSON.stringify({ ok: false, error: 'Consent to Terms of Service and Privacy Policy is required.' }), { status: 400, headers: NO_CACHE_HEADERS });
      }

      const vchUser = await getAuthenticatedUser(request, env);
      if (!vchUser || !vchUser.email) {
        return new Response(JSON.stringify({ ok: false, error: 'No active ViceCityHub session found.' }), { status: 401, headers: NO_CACHE_HEADERS });
      }

      const email = String(vchUser.email).trim().toLowerCase();
      if (!isValidEmail(email)) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid account email.' }), { status: 400, headers: NO_CACHE_HEADERS });
      }

      const { rows: vchRows } = await runTursoSql(
        env,
        `SELECT google_id, role FROM users WHERE id = ? LIMIT 1`,
        [vchUser.id]
      );
      const vchRow = vchRows && vchRows[0];
      const vchGoogleId = String((vchRow && vchRow.google_id) || vchUser.google_id || '').trim() || null;
      const vchVerified = Boolean(
        vchGoogleId ||
        (vchRow && vchRow.role === 'admin') ||
        vchUser.role === 'admin'
      );
      if (!vchVerified) {
        return new Response(JSON.stringify({
          ok: false,
          error: 'Please sign in with Google or create a ViStore password account.'
        }), { status: 403, headers: NO_CACHE_HEADERS });
      }

      const fullName = String(vchUser.username || '').trim().slice(0, 80) || email.split('@')[0];
      const avatarUrl = sanitizeAvatarUrl(vchUser.avatar_url);
      const now = new Date().toISOString();

      const { rows: existing } = await runTursoSql(
        env,
        `SELECT id, email, full_name, password_hash, avatar_url, google_id, created_at
         FROM vistore_users WHERE LOWER(email) = LOWER(?) LIMIT 1`,
        [email]
      );

      let safeGoogleId = vchGoogleId;
      if (safeGoogleId) {
        const { rows: gConflict } = await runTursoSql(
          env,
          `SELECT id FROM vistore_users WHERE google_id = ? LIMIT 1`,
          [safeGoogleId]
        );
        const targetId = existing && existing[0] ? existing[0].id : '';
        if (gConflict && gConflict.length > 0 && gConflict[0].id !== targetId) {
          safeGoogleId = null;
        }
      }

      let userId;
      let finalName = fullName;
      let finalAvatar = avatarUrl;
      let hasGoogle = false;
      let createdAt = now;

      if (existing && existing.length > 0) {
        const row = existing[0];
        if (row.password_hash || row.google_id) {
          return new Response(JSON.stringify({
            ok: false,
            error: 'A ViStore account already exists for this email. Please sign in directly with Google or your ViStore password.'
          }), { status: 409, headers: NO_CACHE_HEADERS });
        }
        userId = row.id;
        finalName = row.full_name || fullName;
        finalAvatar = row.avatar_url || avatarUrl;
        hasGoogle = Boolean(row.google_id || safeGoogleId);
        createdAt = row.created_at || now;
        if (safeGoogleId) {
          await runTursoSql(
            env,
            `UPDATE vistore_users SET full_name = ?, avatar_url = ?, google_id = COALESCE(google_id, ?), last_login_at = ? WHERE id = ?`,
            [finalName, finalAvatar, safeGoogleId, now, userId]
          );
        } else {
          await runTursoSql(
            env,
            `UPDATE vistore_users SET full_name = ?, avatar_url = ?, last_login_at = ? WHERE id = ?`,
            [finalName, finalAvatar, now, userId]
          );
        }
      } else {
        userId = generateUuid();
        hasGoogle = Boolean(safeGoogleId);
        await runTursoSql(
          env,
          `INSERT INTO vistore_users (id, email, full_name, google_id, avatar_url, created_at, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [userId, email, finalName, safeGoogleId, finalAvatar, now, now]
        );
      }

      const rawToken = await createViStoreSession(request, env, userId);
      const headers = new Headers(NO_CACHE_HEADERS);
      headers.append('Set-Cookie', buildSessionCookie(rawToken, request.url));

      return new Response(JSON.stringify({
        ok: true,
        user: {
          id: userId,
          email,
          fullName: finalName,
          avatarUrl: finalAvatar,
          hasGoogle,
          createdAt
        }
      }), { status: 200, headers });
    }

    if (action === 'logout') {
      const cookies = parseCookies(request.headers.get('Cookie'));
      const rawToken = (cookies.vistore_session || '').trim();
      if (rawToken && /^[a-f0-9]{64}$/i.test(rawToken)) {
        const tokenHash = await sha256Hex(rawToken);
        await runTursoSql(env, `DELETE FROM vistore_sessions WHERE token_hash = ?`, [tokenHash]);
      }
      const headers = new Headers(NO_CACHE_HEADERS);
      headers.append('Set-Cookie', buildClearSessionCookie(request.url));
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    if (action === 'delete_account') {
      const delAllowed = await checkAuthRateLimit(request, env, 'delete_account', 5);
      if (!delAllowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many attempts. Please wait 15 minutes.' }), { status: 429, headers: NO_CACHE_HEADERS });
      }
      const user = await getViStoreUser(request, env);
      if (!user) {
        return new Response(JSON.stringify({ ok: false, error: 'Not signed in' }), { status: 401, headers: NO_CACHE_HEADERS });
      }
      await ensurePlateOrdersTable(env);
      const delHash = (await sha256Hex(`${user.id}:del`)).slice(0, 16);
      const anonEmail = `deleted-${delHash}@deleted.local`;
      const nowIso = new Date().toISOString();
      const { rows: userOrders } = await runTursoSql(
        env,
        `SELECT order_code, shipping_country, shipping_address_json
         FROM plate_orders
         WHERE user_id = ? OR LOWER(customer_email) = LOWER(?)`,
        [user.id, user.email]
      );
      const scrubStatements = (userOrders || []).map(ord => ({
        sql: `UPDATE plate_orders
              SET user_id = NULL,
                  customer_email = ?,
                  customer_name = 'Deleted User',
                  shipping_city = '',
                  shipping_address_json = ?,
                  updated_at = ?
              WHERE order_code = ?`,
        args: [
          anonEmail,
          scrubShippingAddressJson(ord.shipping_address_json, ord.shipping_country),
          nowIso,
          ord.order_code
        ]
      }));
      scrubStatements.push({
        sql: `UPDATE plate_orders
              SET user_id = NULL,
                  customer_email = ?,
                  customer_name = 'Deleted User',
                  shipping_city = '',
                  shipping_address_json = ?,
                  updated_at = ?
              WHERE user_id = ? OR LOWER(customer_email) = LOWER(?)`,
        args: [
          anonEmail,
          scrubShippingAddressJson('', ''),
          nowIso,
          user.id,
          user.email
        ]
      });
      await runTursoPipeline(env, scrubStatements);
      await runTursoSql(env, `DELETE FROM vistore_sessions WHERE user_id = ?`, [user.id]);
      await runTursoSql(env, `DELETE FROM vistore_users WHERE id = ?`, [user.id]);
      const headers = new Headers(NO_CACHE_HEADERS);
      headers.append('Set-Cookie', buildClearSessionCookie(request.url));
      return new Response(JSON.stringify({ ok: true, deleted: true }), { status: 200, headers });
    }

    if (action === 'register') {
      const allowed = await checkAuthRateLimit(request, env, 'register');
      if (!allowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many attempts. Please wait 15 minutes.' }), { status: 429, headers: NO_CACHE_HEADERS });
      }

      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      const fullName = String(body?.fullName || '').trim().slice(0, 80);
      const acceptedTerms = Boolean(body?.acceptedTerms);

      if (!isValidEmail(email)) {
        return new Response(JSON.stringify({ ok: false, error: 'Please enter a valid email address.' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      const emailAllowed = await checkAuthRateLimit(request, env, 'register_email', 3, email);
      if (!emailAllowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many attempts. Please wait 15 minutes.' }), { status: 429, headers: NO_CACHE_HEADERS });
      }
      if (password.length < 8 || password.length > 128) {
        return new Response(JSON.stringify({ ok: false, error: 'Password must be between 8 and 128 characters.' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      if (!fullName || fullName.length < 2) {
        return new Response(JSON.stringify({ ok: false, error: 'Please enter your name.' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      if (!acceptedTerms) {
        return new Response(JSON.stringify({ ok: false, error: 'You must accept the Terms of Service and Privacy Policy.' }), { status: 400, headers: NO_CACHE_HEADERS });
      }

      const { rows: existing } = await runTursoSql(
        env,
        `SELECT id FROM vistore_users WHERE LOWER(email) = LOWER(?) LIMIT 1`,
        [email]
      );
      if (existing && existing.length > 0) {
        return new Response(JSON.stringify({ ok: false, error: 'An account with this email already exists. Please sign in.' }), { status: 409, headers: NO_CACHE_HEADERS });
      }

      const userId = generateUuid();
      const passwordHash = await hashPassword(password);
      const now = new Date().toISOString();

      await runTursoSql(
        env,
        `INSERT INTO vistore_users (id, email, full_name, password_hash, created_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, email, fullName, passwordHash, now, now]
      );

      const rawToken = await createViStoreSession(request, env, userId);
      const headers = new Headers(NO_CACHE_HEADERS);
      headers.append('Set-Cookie', buildSessionCookie(rawToken, request.url));

      return new Response(JSON.stringify({
        ok: true,
        user: { id: userId, email, fullName, avatarUrl: '', hasGoogle: false, createdAt: now }
      }), { status: 201, headers });
    }

    if (action === 'login') {
      const allowed = await checkAuthRateLimit(request, env, 'login');
      if (!allowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many login attempts. Please wait 15 minutes.' }), { status: 429, headers: NO_CACHE_HEADERS });
      }

      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      if (!isValidEmail(email) || !password || password.length > 128) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid email or password.' }), { status: 401, headers: NO_CACHE_HEADERS });
      }

      const acctAllowed = await checkAuthRateLimit(request, env, 'login_acct', 8, email);
      if (!acctAllowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many login attempts. Please wait 15 minutes.' }), { status: 429, headers: NO_CACHE_HEADERS });
      }

      const DUMMY_HASH = 'pbkdf2$100000$0123456789abcdef0123456789abcdef$0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const { rows } = await runTursoSql(
        env,
        `SELECT id, email, full_name, password_hash, avatar_url, google_id, created_at
         FROM vistore_users WHERE LOWER(email) = LOWER(?) LIMIT 1`,
        [email]
      );
      if (!rows || rows.length === 0) {
        await verifyPassword(password, DUMMY_HASH);
        return new Response(JSON.stringify({ ok: false, error: 'Invalid email or password.' }), { status: 401, headers: NO_CACHE_HEADERS });
      }

      const user = rows[0];
      if (!user.password_hash) {
        await verifyPassword(password, DUMMY_HASH);
        return new Response(JSON.stringify({ ok: false, error: 'Invalid email or password.' }), { status: 401, headers: NO_CACHE_HEADERS });
      }

      const valid = await verifyPassword(password, user.password_hash);
      if (!valid) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid email or password.' }), { status: 401, headers: NO_CACHE_HEADERS });
      }

      const rawToken = await createViStoreSession(request, env, user.id);
      const headers = new Headers(NO_CACHE_HEADERS);
      headers.append('Set-Cookie', buildSessionCookie(rawToken, request.url));

      return new Response(JSON.stringify({
        ok: true,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name || '',
          avatarUrl: user.avatar_url || '',
          hasGoogle: Boolean(user.google_id),
          createdAt: user.created_at || ''
        }
      }), { status: 200, headers });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Unsupported action' }), { status: 400, headers: NO_CACHE_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Authentication service error' }), { status: 500, headers: NO_CACHE_HEADERS });
  }
}
