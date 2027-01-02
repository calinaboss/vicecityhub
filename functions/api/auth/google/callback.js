import {
  getClientIp,
  sha256Hex,
  generateUuid,
  parseCookies,
  isTursoConfigured,
  runTursoSql,
  ensureTursoSchema,
  checkRateLimit
} from '../../_turso.js';
import {
  getGoogleCredentials,
  getGoogleRedirectUri,
  getSafeAuthOrigin,
  sanitizeOauthPictureUrl,
  signOauthPayload,
  verifyOauthPayload,
  constantTimeEqual
} from '../_oauth.js';
import {
  ensureViStoreAuthTables,
  createViStoreSession,
  buildSessionCookie
} from '../../plates/_auth.js';

const STORE_PRELAUNCH_LOCK = true;

function generateRandomSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function redirectWithCleanup(location) {
  const headers = new Headers();
  headers.set('Cache-Control', 'no-store, private');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Location', location);
  headers.append('Set-Cookie', 'vch_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
  headers.append('Set-Cookie', 'vch_oauth_app=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
  return new Response(null, { status: 302, headers });
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
  const ip = getClientIp(request);
  const ipHash = await sha256Hex(ip);
  const safeOrigin = getSafeAuthOrigin(request);
  const url = new URL(request.url);

  const cbAllowed = await checkRateLimit(env, `oauth_cb_${ipHash}`, 25, 60000, false);
  if (!cbAllowed) {
    return redirectWithCleanup(`${safeOrigin}/login.html?error=rate_limited`);
  }

  const errorParam = url.searchParams.get('error');
  if (errorParam) {
    return redirectWithCleanup(`${safeOrigin}/login.html?error=google_cancelled`);
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookies = parseCookies(request.headers.get('Cookie'));
  const storedStateToken = cookies.vch_oauth_state;
  const { clientId, clientSecret } = getGoogleCredentials(env);
  const verifiedState = storedStateToken && clientSecret
    ? await verifyOauthPayload(storedStateToken, clientSecret)
    : null;

  if (!code || !state || !verifiedState || typeof verifiedState.nonce !== 'string' || !constantTimeEqual(verifiedState.nonce, state)) {
    return redirectWithCleanup(`${safeOrigin}/login.html?error=invalid_state`);
  }

  const isViStoreFlow = verifiedState.app === 'vistore';
  const viStoreNext = verifiedState.next === 'checkout' ? '/plates?checkout=1' : '/plates/orders';
  const failTarget = isViStoreFlow ? `${safeOrigin}/plates/account` : `${safeOrigin}/login.html`;
  const redirectUri = getGoogleRedirectUri(request);

  let tokenData;
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });
    tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return redirectWithCleanup(`${failTarget}?error=token_exchange_failed`);
    }
  } catch (err) {
    return redirectWithCleanup(`${failTarget}?error=token_exchange_failed`);
  }

  let userInfo;
  try {
    const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(8000)
    });
    userInfo = await userRes.json();
    if (!userRes.ok || !userInfo || !userInfo.sub || !userInfo.email || userInfo.email_verified !== true) {
      return redirectWithCleanup(`${failTarget}?error=userinfo_failed`);
    }
  } catch (err) {
    return redirectWithCleanup(`${failTarget}?error=userinfo_failed`);
  }

  const googleId = String(userInfo.sub).trim();
  const email = String(userInfo.email).trim().toLowerCase();
  const name = String(userInfo.name || '').trim();
  const picture = sanitizeOauthPictureUrl(userInfo.picture);

  if (!isTursoConfigured(env)) {
    return redirectWithCleanup(`${failTarget}?error=database_unavailable`);
  }

  if (isViStoreFlow) {
    if (STORE_PRELAUNCH_LOCK) {
      const adminEmail = (env?.ADMIN_EMAIL || '').trim().toLowerCase();
      if (!adminEmail || email !== adminEmail) {
        return redirectWithCleanup('https://shop.vicecityhub.eu/');
      }
    }
    try {
      await ensureViStoreAuthTables(env);
      const { rows: existing } = await runTursoSql(
        env,
        'SELECT id, email, full_name, google_id FROM vistore_users WHERE google_id = ? OR LOWER(email) = LOWER(?) LIMIT 1',
        [googleId, email]
      );
      let userId;
      const now = new Date().toISOString();
      if (existing && existing.length > 0) {
        if (existing[0].google_id && String(existing[0].google_id) !== String(googleId)) {
          return redirectWithCleanup(`${safeOrigin}/plates/account?error=google_account_mismatch`);
        }
        userId = existing[0].id;
        const wasUnlinked = !existing[0].google_id;
        if (wasUnlinked) {
          await runTursoSql(env, 'DELETE FROM vistore_sessions WHERE user_id = ?', [userId]);
          await runTursoSql(
            env,
            'UPDATE vistore_users SET google_id = ?, password_hash = NULL, avatar_url = COALESCE(?, avatar_url), full_name = COALESCE(NULLIF(full_name, \'\'), ?), last_login_at = ? WHERE id = ?',
            [googleId, picture || null, name || email.split('@')[0], now, userId]
          );
        } else {
          await runTursoSql(
            env,
            'UPDATE vistore_users SET avatar_url = COALESCE(?, avatar_url), full_name = COALESCE(NULLIF(full_name, \'\'), ?), last_login_at = ? WHERE id = ?',
            [picture || null, name || email.split('@')[0], now, userId]
          );
        }
      } else {
        userId = generateUuid();
        await runTursoSql(
          env,
          'INSERT INTO vistore_users (id, email, full_name, google_id, avatar_url, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [userId, email, name || email.split('@')[0], googleId, picture || null, now, now]
        );
      }

      const rawToken = await createViStoreSession(request, env, userId);
      const headers = new Headers();
      headers.set('Cache-Control', 'no-store, private');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'no-referrer');
      headers.set('Location', `${safeOrigin}${viStoreNext}`);
      headers.append('Set-Cookie', buildSessionCookie(rawToken, request.url));
      headers.append('Set-Cookie', 'vch_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      headers.append('Set-Cookie', 'vch_oauth_app=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      return new Response(null, { status: 302, headers });
    } catch (err) {
      return redirectWithCleanup(`${safeOrigin}/plates/account?error=google_auth_failed`);
    }
  }

  await ensureTursoSchema(env);

  try {
    const { rows: byGoogleId } = await runTursoSql(
      env,
      'SELECT id, username, email, role, avatar_url, banner_color, is_banned FROM users WHERE google_id = ? LIMIT 1',
      [googleId]
    );

    if (byGoogleId && byGoogleId.length > 0) {
      const user = byGoogleId[0];
      if (Number(user.is_banned) === 1) {
        return redirectWithCleanup(`${safeOrigin}/login.html?error=account_suspended`);
      }
      if (cookies.vicecityhub_session && cookies.vicecityhub_session.length >= 32) {
        const prevHash = await sha256Hex(cookies.vicecityhub_session);
        await runTursoSql(env, 'DELETE FROM sessions WHERE token_hash = ?', [prevHash]).catch(() => {});
      }
      const rawToken = generateRandomSessionToken();
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
      await runTursoSql(
        env,
        'INSERT INTO sessions (id, user_id, token_hash, ip_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
        [generateUuid(), user.id, tokenHash, ipHash, expiresAt]
      );

      const headers = new Headers();
      headers.set('Cache-Control', 'no-store, private');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'no-referrer');
      headers.set('Location', `${safeOrigin}/thank-you.html?oauth_success=1`);
      headers.append('Set-Cookie', `vicecityhub_session=${rawToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
      headers.append('Set-Cookie', 'vch_auth=1; Path=/; Secure; SameSite=Lax; Max-Age=2592000');
      headers.append('Set-Cookie', 'vch_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      headers.append('Set-Cookie', 'vch_oauth_app=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      return new Response(null, { status: 302, headers });
    }

    const { rows: byEmail } = await runTursoSql(
      env,
      'SELECT id, username, email, role, avatar_url, banner_color, google_id, is_banned FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1',
      [email]
    );

    if (byEmail && byEmail.length > 0) {
      const user = byEmail[0];
      if (Number(user.is_banned) === 1) {
        return redirectWithCleanup(`${safeOrigin}/login.html?error=account_suspended`);
      }
      if (user.google_id && String(user.google_id) !== String(googleId)) {
        return redirectWithCleanup(`${safeOrigin}/login.html?error=google_account_mismatch`);
      }
      if (cookies.vicecityhub_session && cookies.vicecityhub_session.length >= 32) {
        const prevHash = await sha256Hex(cookies.vicecityhub_session);
        await runTursoSql(env, 'DELETE FROM sessions WHERE token_hash = ?', [prevHash]).catch(() => {});
      }
      if (!user.google_id) {
        const oauthPlaceholder = `oauth:google:${await sha256Hex(googleId + ':' + Date.now())}`;
        await runTursoSql(env, 'DELETE FROM sessions WHERE user_id = ?', [user.id]);
        await runTursoSql(
          env,
          'UPDATE users SET google_id = ?, password_hash = ?, avatar_url = COALESCE(avatar_url, ?) WHERE id = ?',
          [googleId, oauthPlaceholder, picture || null, user.id]
        );
      } else {
        await runTursoSql(
          env,
          'UPDATE users SET avatar_url = COALESCE(avatar_url, ?) WHERE id = ?',
          [picture || null, user.id]
        );
      }
      const rawToken = generateRandomSessionToken();
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
      await runTursoSql(
        env,
        'INSERT INTO sessions (id, user_id, token_hash, ip_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
        [generateUuid(), user.id, tokenHash, ipHash, expiresAt]
      );

      const headers = new Headers();
      headers.set('Cache-Control', 'no-store, private');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'no-referrer');
      headers.set('Location', `${safeOrigin}/thank-you.html?oauth_success=1`);
      headers.append('Set-Cookie', `vicecityhub_session=${rawToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
      headers.append('Set-Cookie', 'vch_auth=1; Path=/; Secure; SameSite=Lax; Max-Age=2592000');
      headers.append('Set-Cookie', 'vch_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      headers.append('Set-Cookie', 'vch_oauth_app=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      return new Response(null, { status: 302, headers });
    }

    const payload = {
      googleId,
      email,
      name,
      picture,
      exp: Date.now() + 900000
    };
    const pendingToken = await signOauthPayload(payload, clientSecret);

    const targetUrl = new URL(`${safeOrigin}/login.html`);
    targetUrl.searchParams.set('oauth_setup', 'google');

    const headers = new Headers();
    headers.set('Cache-Control', 'no-store, private');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Location', targetUrl.toString());
    headers.append('Set-Cookie', `vch_oauth_pending=${pendingToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=900`);
    headers.append('Set-Cookie', 'vch_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    headers.append('Set-Cookie', 'vch_oauth_app=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    return new Response(null, { status: 302, headers });
  } catch (err) {
    return redirectWithCleanup(`${safeOrigin}/login.html?error=auth_internal_error`);
  }
}
