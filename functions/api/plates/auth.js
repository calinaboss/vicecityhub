import { runTursoSql, generateUuid, parseCookies, sha256Hex } from '../_turso.js';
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

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 120;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const user = await getViStoreUser(request, env);
  return new Response(JSON.stringify({ ok: true, user }), { status: 200, headers: NO_CACHE_HEADERS });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const csrfHeader = (request.headers.get('X-Requested-With') || '').trim();
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (csrfHeader !== 'ViStoreAuth' || !contentType.includes('application/json')) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid request' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const action = String(body?.action || '').trim();

  try {
    await ensureViStoreAuthTables(env);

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
      const user = await getViStoreUser(request, env);
      if (!user) {
        return new Response(JSON.stringify({ ok: false, error: 'Not signed in' }), { status: 401, headers: NO_CACHE_HEADERS });
      }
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

      const { rows } = await runTursoSql(
        env,
        `SELECT id, email, full_name, password_hash, avatar_url, google_id, created_at
         FROM vistore_users WHERE LOWER(email) = LOWER(?) LIMIT 1`,
        [email]
      );
      if (!rows || rows.length === 0) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid email or password.' }), { status: 401, headers: NO_CACHE_HEADERS });
      }

      const user = rows[0];
      if (!user.password_hash) {
        return new Response(JSON.stringify({ ok: false, error: 'This account uses Google Sign-In. Please click Continue with Google.' }), { status: 401, headers: NO_CACHE_HEADERS });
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
