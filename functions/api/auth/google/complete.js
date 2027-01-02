import {
  getClientIp,
  sha256Hex,
  generateUuid,
  parseCookies,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  ensureTursoSchema,
  checkRateLimit,
  isAllowedMutationOrigin
} from '../../_turso.js';
import {
  getGoogleCredentials,
  verifyOauthPayload,
  sanitizeOauthPictureUrl
} from '../_oauth.js';

function generateRandomSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    if (!isAllowedMutationOrigin(request)) {
      return jsonResponse({ error: 'Forbidden origin' }, 403);
    }
    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return jsonResponse({ error: 'Content-Type must be application/json' }, 415);
    }

    const ip = getClientIp(request);
    const ipHash = await sha256Hex(ip);

    const allowed = await checkRateLimit(env, `oauth_comp_${ipHash}`, 10, 900000, true, true);
    if (!allowed) {
      return jsonResponse({ error: 'Too many attempts. Please wait before trying again.' }, 429);
    }

    const cookies = parseCookies(request.headers.get('Cookie'));
    const pendingToken = cookies.vch_oauth_pending;

    if (!pendingToken) {
      return jsonResponse({
        error: 'Google authentication session expired or not found. Please restart Google Sign-In.'
      }, 401);
    }

    const { clientSecret } = getGoogleCredentials(env);
    const oauthData = await verifyOauthPayload(pendingToken, clientSecret);

    if (!oauthData || !oauthData.googleId || !oauthData.email) {
      return jsonResponse({
        error: 'Invalid or expired Google authorization token. Please log in with Google again.'
      }, 401);
    }

    let body;
    try {
      const rawText = await request.text();
      if (!rawText || rawText.length > 4096) {
        return jsonResponse({ error: 'Invalid payload size' }, 400);
      }
      body = JSON.parse(rawText);
    } catch (e) {
      return jsonResponse({ error: 'Invalid JSON request payload' }, 400);
    }

    const rawUsername = (body && typeof body.username === 'string') ? body.username.trim() : '';
    const usernameRegex = /^[a-zA-Z0-9_]{3,20}$/;
    if (!usernameRegex.test(rawUsername)) {
      return jsonResponse({
        error: 'Username must be between 3 and 20 alphanumeric characters or underscore (no spaces or special symbols).'
      }, 400);
    }

    const RESERVED_USERNAMES = new Set([
      'admin', 'administrator', 'root', 'sysadmin', 'superuser', 'wp-admin',
      'webmaster', 'moderator', 'mod', 'owner', 'staff', 'system', 'official',
      'support', 'help', 'security', 'vicecityhub', 'vistore', 'rockstar',
      'rockstargames', 'whatscr'
    ]);
    if (RESERVED_USERNAMES.has(rawUsername.toLowerCase())) {
      return jsonResponse({
        error: 'This username is reserved. Please choose a different one.'
      }, 403);
    }

    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Database temporarily unavailable. Please try again later.' }, 500);
    }

    await ensureTursoSchema(env);

    const { rows: takenUsers } = await runTursoSql(
      env,
      'SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1',
      [rawUsername]
    );

    if (takenUsers && takenUsers.length > 0) {
      return jsonResponse({
        error: 'This username is already taken. Please choose a different one.'
      }, 409);
    }

    const googleId = String(oauthData.googleId).trim();
    const email = String(oauthData.email).trim().toLowerCase();
    const avatarUrl = sanitizeOauthPictureUrl(oauthData.picture) || '/assets/brand/favicon-192x192.png';

    const { rows: existingAccount } = await runTursoSql(
      env,
      'SELECT id, username, email, role, avatar_url, banner_color, google_id, is_banned FROM users WHERE google_id = ? OR LOWER(email) = LOWER(?) LIMIT 1',
      [googleId, email]
    );

    let user;
    if (existingAccount && existingAccount.length > 0) {
      user = existingAccount[0];
      if (Number(user.is_banned) === 1) {
        return jsonResponse({ error: 'This account has been suspended.' }, 403);
      }
      if (user.google_id && String(user.google_id) !== String(googleId)) {
        return jsonResponse({ error: 'This email is already linked to a different Google account.', code: 'google_account_mismatch' }, 409);
      }
      if (!user.google_id) {
        const oauthPlaceholder = `oauth:google:${await sha256Hex(googleId + ':' + Date.now())}`;
        await runTursoSql(env, 'DELETE FROM sessions WHERE user_id = ?', [user.id]);
        await runTursoSql(
          env,
          'UPDATE users SET google_id = ?, password_hash = ? WHERE id = ?',
          [googleId, oauthPlaceholder, user.id]
        );
      }
    } else {
      const newUserId = generateUuid();
      const role = (env.ADMIN_EMAIL && email === env.ADMIN_EMAIL.trim().toLowerCase()) ? 'admin' : 'user';
      const dummyPwHash = `oauth:google:${await sha256Hex(googleId + Date.now())}`;

      await runTursoSql(
        env,
        'INSERT INTO users (id, email, username, password_hash, role, avatar_url, banner_color, google_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [newUserId, email, rawUsername, dummyPwHash, role, avatarUrl, '#ff2a85', googleId]
      );

      user = {
        id: newUserId,
        username: rawUsername,
        email,
        role,
        avatar_url: avatarUrl,
        banner_color: '#ff2a85'
      };
    }

    if (cookies.vicecityhub_session && cookies.vicecityhub_session.length >= 32) {
      const prevHash = await sha256Hex(cookies.vicecityhub_session);
      await runTursoSql(env, 'DELETE FROM sessions WHERE token_hash = ?', [prevHash]).catch(() => {});
    }

    const rawToken = generateRandomSessionToken();
    const tokenHash = await sha256Hex(rawToken);
    const sessionId = generateUuid();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);

    await runTursoSql(
      env,
      'INSERT INTO sessions (id, user_id, token_hash, ip_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
      [sessionId, user.id, tokenHash, ipHash, expiresAt]
    );

    const headers = new Headers();
    headers.set('Content-Type', 'application/json');
    headers.set('Cache-Control', 'no-store, private');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.append('Set-Cookie', `vicecityhub_session=${rawToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
    headers.append('Set-Cookie', 'vch_auth=1; Path=/; Secure; SameSite=Lax; Max-Age=2592000');
    headers.append('Set-Cookie', 'vch_oauth_pending=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    headers.append('Set-Cookie', 'vch_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    headers.append('Set-Cookie', 'vch_oauth_app=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');

    return new Response(JSON.stringify({
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        avatar_url: user.avatar_url || avatarUrl,
        banner_color: user.banner_color || '#ff2a85'
      }
    }), {
      status: 201,
      headers
    });
  } catch (err) {
    return jsonResponse({
      error: 'Unexpected error during account setup.'
    }, 500);
  }
}
