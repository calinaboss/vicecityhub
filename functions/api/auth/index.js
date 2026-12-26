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
  getAuthenticatedUser,
  verifyTurnstileToken
} from '../_turso.js';
import {
  getGoogleCredentials,
  verifyOauthPayload,
  sanitizeUsernameCandidate
} from './_oauth.js';

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aBuf = new TextEncoder().encode(a);
  const bBuf = new TextEncoder().encode(b);
  if (aBuf.byteLength !== bBuf.byteLength) return false;
  let c = 0;
  for (let i = 0; i < aBuf.byteLength; i++) {
    c |= aBuf[i] ^ bBuf[i];
  }
  return c === 0;
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Array.from(salt).map(b => b.toString(16).padStart(2, '0')).join('');
  const pwBuf = new TextEncoder().encode(password);
  const key = await crypto.subtle.importKey('raw', pwBuf, 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  const hashHex = Array.from(new Uint8Array(derived)).map(b => b.toString(16).padStart(2, '0')).join('');
  return `100000:${saltHex}:${hashHex}`;
}

async function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const parts = stored.split(':');
  if (parts.length !== 3) return false;
  const prefix = parts[0];
  const saltHex = parts[1];
  const originalHashHex = parts[2];
  if (!saltHex || !originalHashHex) return false;

  if (prefix === 'sha256') {
    const derivedHex = await sha256Hex(`${saltHex}:${password}`);
    return constantTimeEqual(derivedHex, originalHashHex);
  }

  try {
    const iterations = Math.min(parseInt(prefix, 10) || 100000, 100000);
    const salt = new Uint8Array(saltHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
    const pwBuf = new TextEncoder().encode(password);
    const key = await crypto.subtle.importKey('raw', pwBuf, 'PBKDF2', false, ['deriveBits']);
    const derived = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      key,
      256
    );
    const derivedHex = Array.from(new Uint8Array(derived)).map(b => b.toString(16).padStart(2, '0')).join('');
    return constantTimeEqual(derivedHex, originalHashHex);
  } catch (e) {
    return false;
  }
}

function generateRandomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

const ADMIN_TRAP_IDENTIFIERS = new Set([
  'admin',
  'administrator',
  'root',
  'sysadmin',
  'superuser',
  'wp-admin',
  'webmaster',
  'moderator',
  'mod',
  'owner',
  'staff',
  'system',
  'official',
  'support',
  'help',
  'security',
  'vicecityhub',
  'vistore',
  'rockstar',
  'rockstargames'
]);

function isDomainTrap(val) {
  if (typeof val !== 'string') return false;
  const v = val.trim().toLowerCase();
  return v.endsWith('@vicecityhub.eu') || v.endsWith('.vicecityhub.eu');
}

function isAdminUsernameTrap(val) {
  if (typeof val !== 'string') return false;
  const v = val.trim().toLowerCase();
  return ADMIN_TRAP_IDENTIFIERS.has(v);
}

function isSqliPayload(val, isPassword = false) {
  if (typeof val !== 'string' || val.length < 3) return false;
  const patterns = [
    /(['"`])\s*(or|and)\s+(['"`]?\w+['"`]?\s*=\s*['"`]?\w+['"`]?|true\b|1\b)/i,
    /\bunion\s+(all\s+)?select\b/i,
    /;\s*(drop|delete|insert|update|select|alter|exec|execute)\b/i,
    /\b(sleep|benchmark|pg_sleep)\s*\(/i,
    /\bwaitfor\s+delay\b/i,
    /\/\*[\s\S]*\*\//,
    /<\s*script\b/i
  ];
  if (!isPassword) {
    patterns.push(/(--|#)\s*$/);
  }
  return patterns.some(re => re.test(val));
}

function sanitizeLogText(val, maxLen = 120) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\t\x00-\x1F\x7F]/g, ' ').trim().slice(0, maxLen);
}

async function logHoneypotEvent(env, request, ipHash, eventType, action, rawIdentifier) {
  if (!isTursoConfigured(env)) return;
  const country = sanitizeLogText(request.cf?.country || 'XX', 8);
  const ua = sanitizeLogText(request.headers.get('User-Agent') || 'unknown', 120);
  const identifier = sanitizeLogText(rawIdentifier || '', 120);
  const details = JSON.stringify({ action, identifier, country, ua });
  await runTursoSql(
    env,
    'INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, ?, NULL, ?, ?)',
    [generateUuid(), eventType, ipHash, details]
  ).catch(() => {});
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    const ip = getClientIp(request);
    const ipHash = await sha256Hex(ip);
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || 'me';

    if (isTursoConfigured(env)) {
      await ensureTursoSchema(env);
    }

    if (request.method === 'GET' && action === 'me') {
      const meAllowed = await checkRateLimit(env, `auth_me_${ipHash}`, 60, 60000, false);
      if (!meAllowed) {
        return jsonResponse({ error: 'Too many requests. Please wait a moment.' }, 429);
      }
      const user = await getAuthenticatedUser(request, env);
      if (!user) {
        return jsonResponse({ authenticated: false });
      }
      let hasPassword = true;
      try {
        const { rows: pwRows } = await runTursoSql(
          env,
          'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
          [user.id]
        );
        if (pwRows && pwRows.length > 0 && typeof pwRows[0].password_hash === 'string') {
          hasPassword = !pwRows[0].password_hash.startsWith('oauth:');
        }
      } catch (e) {}
      const { google_id: _googleId, ...publicUser } = user;
      return jsonResponse({ authenticated: true, user: { ...publicUser, has_password: hasPassword } });
    }

    if (request.method === 'GET' && action === 'oauth_pending') {
      const pendingAllowed = await checkRateLimit(env, `auth_pending_${ipHash}`, 30, 60000, false);
      if (!pendingAllowed) {
        return jsonResponse({ ok: false, error: 'Too many requests.' }, 429, { 'Cache-Control': 'no-store, private' });
      }
      const cookies = parseCookies(request.headers.get('Cookie'));
      const pendingToken = cookies.vch_oauth_pending;
      if (!pendingToken) {
        return jsonResponse({ ok: false }, 401, { 'Cache-Control': 'no-store, private' });
      }
      const { clientSecret } = getGoogleCredentials(env);
      const oauthData = await verifyOauthPayload(pendingToken, clientSecret);
      if (!oauthData || !oauthData.googleId || !oauthData.email) {
        return jsonResponse({ ok: false }, 401, { 'Cache-Control': 'no-store, private' });
      }
      const suggested = sanitizeUsernameCandidate(oauthData.name || oauthData.email.split('@')[0]);
      return jsonResponse(
        { ok: true, email: oauthData.email, suggested },
        200,
        { 'Cache-Control': 'no-store, private' }
      );
    }

    if (request.method === 'POST' && (action === 'login' || action === 'register')) {
      const writeAllowed = await checkRateLimit(env, `auth_write_${ipHash}`, 10, 60000, true, true);
      if (!writeAllowed) {
        return jsonResponse({ error: 'Too many authentication attempts. Please wait 1 minute.' }, 429);
      }

      if (action === 'register') {
        const regAllowed = await checkRateLimit(env, `auth_reg_${ipHash}`, 5, 900000, true, true);
        if (!regAllowed) {
          return jsonResponse({ error: 'Too many registration attempts. Please wait 15 minutes.' }, 429);
        }
      }

      let body;
      try {
        body = await request.json();
      } catch (e) {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400);
      }

      const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
      const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
      const email = rawEmail.toLowerCase();
      const password = body.password || '';
      const username = rawUsername.replace(/[^\w-]/g, '').slice(0, 24);
      const turnstileToken = body.cfTurnstileResponse || body['cf-turnstile-response'] || '';

      const turnstileCheck = await verifyTurnstileToken(env, turnstileToken, ip, '');
      if (!turnstileCheck.valid) {
        return jsonResponse({ error: turnstileCheck.error || 'Turnstile verification failed.' }, 403);
      }

      if (isSqliPayload(rawEmail) || isSqliPayload(rawUsername) || isSqliPayload(password, true)) {
        const hpAllowed = await checkRateLimit(env, `auth_hp_${ipHash}`, 3, 900000, true, true);
        await logHoneypotEvent(env, request, ipHash, 'HONEYPOT_SQLI_ATTEMPT', action, rawEmail || rawUsername || '[payload]');
        if (!hpAllowed) {
          return jsonResponse({ error: 'Too many authentication attempts. Please wait 15 minutes.' }, 429);
        }
        return jsonResponse({ honeypot: true, redirect: '/hp', error: 'Access denied.' }, 403);
      }

      const configuredAdminEmail = (env?.ADMIN_EMAIL || '').trim().toLowerCase();
      const isConfiguredAdminLogin = Boolean(configuredAdminEmail && email === configuredAdminEmail);
      const domainTrapHit = isDomainTrap(email);
      const adminTrapHit = isAdminUsernameTrap(email) || (action === 'register' && isAdminUsernameTrap(username));

      if (action === 'register' && (domainTrapHit || adminTrapHit)) {
        const hpAllowed = await checkRateLimit(env, `auth_hp_${ipHash}`, 3, 900000, true, true);
        await logHoneypotEvent(
          env,
          request,
          ipHash,
          domainTrapHit ? 'HONEYPOT_DOMAIN_TRAP' : 'HONEYPOT_ADMIN_TRAP',
          action,
          rawEmail || rawUsername
        );
        if (!hpAllowed) {
          return jsonResponse({ error: 'Too many authentication attempts. Please wait 15 minutes.' }, 429);
        }
        return jsonResponse({ honeypot: true, redirect: '/hp', error: 'Access denied.' }, 403);
      }

      if (action === 'register' && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120)) {
        return jsonResponse({ error: 'Invalid email address format' }, 400);
      }
      if (action === 'login' && (email.length < 3 || email.length > 120)) {
        return jsonResponse({ error: 'Please enter your email or username' }, 400);
      }
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
        return jsonResponse({ error: 'Password must be between 8 and 128 characters' }, 400);
      }

      if (!isTursoConfigured(env)) {
        return jsonResponse({
          error: 'Authentication service temporarily unavailable.'
        }, 503);
      }

      if (action === 'register') {
        if (username.length < 3) {
          return jsonResponse({ error: 'Username must be at least 3 characters' }, 400);
        }
        const { rows: existing } = await runTursoSql(
          env,
          'SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = LOWER(?) LIMIT 1',
          [email, username]
        );
        if (existing.length > 0) {
          return jsonResponse({ error: 'Email or username is already registered' }, 409);
        }

        const userId = generateUuid();
        const pwHash = await hashPassword(password);
        const role = 'user';

        await runTursoSql(
          env,
          'INSERT INTO users (id, email, username, password_hash, role) VALUES (?, ?, ?, ?, ?)',
          [userId, email, username, pwHash, role]
        );

        const prevCookies = parseCookies(request.headers.get('Cookie'));
        if (prevCookies.vicecityhub_session && prevCookies.vicecityhub_session.length >= 32) {
          const prevHash = await sha256Hex(prevCookies.vicecityhub_session);
          await runTursoSql(env, 'DELETE FROM sessions WHERE token_hash = ?', [prevHash]).catch(() => {});
        }
        const rawToken = generateRandomToken();
        const tokenHash = await sha256Hex(rawToken);
        const sessionId = generateUuid();
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);

        await runTursoSql(
          env,
          'INSERT INTO sessions (id, user_id, token_hash, ip_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
          [sessionId, userId, tokenHash, ipHash, expiresAt]
        );

        const signupHeaders = new Headers({
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store, private',
          'X-Content-Type-Options': 'nosniff'
        });
        signupHeaders.append('Set-Cookie', `vicecityhub_session=${rawToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
        signupHeaders.append('Set-Cookie', 'vch_auth=1; Path=/; Secure; SameSite=Lax; Max-Age=2592000');
        return new Response(JSON.stringify({ ok: true, user: { id: userId, username, email, role } }), { status: 201, headers: signupHeaders });
      }

      if (action === 'login') {
        const acctHash = await sha256Hex(email);
        const acctAllowed = await checkRateLimit(env, `auth_acct_${acctHash}`, 10, 900000, true, true);
        if (!acctAllowed) {
          return jsonResponse({ error: 'Too many login attempts for this account. Please wait 15 minutes.' }, 429);
        }

        let rows = [];
        try {
          const res = await runTursoSql(
            env,
            'SELECT id, username, email, password_hash, role, avatar_url, banner_color, google_id, is_banned FROM users WHERE LOWER(email) = ? OR LOWER(username) = LOWER(?) LIMIT 1',
            [email, email]
          );
          rows = res.rows || [];
        } catch (selErr) {
          const res = await runTursoSql(
            env,
            'SELECT id, username, email, password_hash, role, avatar_url, is_banned FROM users WHERE LOWER(email) = ? OR LOWER(username) = LOWER(?) LIMIT 1',
            [email, email]
          );
          rows = res.rows || [];
        }
        const DUMMY_VCH_HASH = '100000:0123456789abcdef0123456789abcdef:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        const failTrapOrUniform = async () => {
          if (domainTrapHit || adminTrapHit) {
            const hpAllowed = await checkRateLimit(env, `auth_hp_${ipHash}`, 3, 900000, true, true);
            await logHoneypotEvent(
              env,
              request,
              ipHash,
              domainTrapHit ? 'HONEYPOT_DOMAIN_TRAP' : 'HONEYPOT_ADMIN_TRAP',
              action,
              rawEmail
            );
            if (!hpAllowed) {
              return jsonResponse({ error: 'Too many authentication attempts. Please wait 15 minutes.' }, 429);
            }
          }
          return jsonResponse({ error: 'Invalid email or password' }, 401);
        };
        if (rows.length === 0) {
          await verifyPassword(password, DUMMY_VCH_HASH);
          return await failTrapOrUniform();
        }
        const user = rows[0];
        const uidAllowed = await checkRateLimit(env, `auth_uid_${user.id}`, 10, 900000, true, true);
        if (!uidAllowed) {
          return jsonResponse({ error: 'Too many login attempts for this account. Please wait 15 minutes.' }, 429);
        }
        if (typeof user.password_hash !== 'string' || user.password_hash.startsWith('oauth:')) {
          await verifyPassword(password, DUMMY_VCH_HASH);
          return await failTrapOrUniform();
        }
        const valid = await verifyPassword(password, user.password_hash);
        if (!valid) {
          return await failTrapOrUniform();
        }
        if (Number(user.is_banned) === 1) {
          return jsonResponse({ error: 'This account has been suspended.' }, 403);
        }
        if (user.password_hash.startsWith('sha256:')) {
          const upgradedHash = await hashPassword(password);
          await runTursoSql(env, 'UPDATE users SET password_hash = ? WHERE id = ?', [upgradedHash, user.id]).catch(() => {});
        }
        if (isConfiguredAdminLogin && Boolean(user.google_id) && user.role !== 'admin') {
          await runTursoSql(env, "UPDATE users SET role = 'admin' WHERE id = ?", [user.id]).catch(() => {});
          user.role = 'admin';
        }

        const prevCookies = parseCookies(request.headers.get('Cookie'));
        if (prevCookies.vicecityhub_session && prevCookies.vicecityhub_session.length >= 32) {
          const prevHash = await sha256Hex(prevCookies.vicecityhub_session);
          await runTursoSql(env, 'DELETE FROM sessions WHERE token_hash = ?', [prevHash]).catch(() => {});
        }
        const rawToken = generateRandomToken();
        const tokenHash = await sha256Hex(rawToken);
        const sessionId = generateUuid();
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);

        await runTursoSql(
          env,
          'INSERT INTO sessions (id, user_id, token_hash, ip_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
          [sessionId, user.id, tokenHash, ipHash, expiresAt]
        );

        const loginHeaders = new Headers({
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store, private',
          'X-Content-Type-Options': 'nosniff'
        });
        loginHeaders.append('Set-Cookie', `vicecityhub_session=${rawToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
        loginHeaders.append('Set-Cookie', 'vch_auth=1; Path=/; Secure; SameSite=Lax; Max-Age=2592000');
        return new Response(JSON.stringify({
          ok: true,
          user: {
            id: user.id,
            username: user.username,
            email: user.email,
            role: user.role,
            avatar_url: user.avatar_url || '/assets/brand/favicon-192x192.png',
            banner_color: user.banner_color || '#ff2a85'
          }
        }), { status: 200, headers: loginHeaders });
      }
    }

    if (request.method === 'POST' && action === 'logout') {
      try {
        const cookies = parseCookies(request.headers.get('Cookie'));
        if (cookies.vicecityhub_session) {
          const tokenHash = await sha256Hex(cookies.vicecityhub_session);
          await runTursoSql(env, 'DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
        }
      } catch (e) {}
      const logoutHeaders = new Headers({ 'Content-Type': 'application/json' });
      logoutHeaders.append('Set-Cookie', 'vicecityhub_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      logoutHeaders.append('Set-Cookie', 'vch_auth=; Path=/; Secure; SameSite=Lax; Max-Age=0');
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: logoutHeaders });
    }

    return jsonResponse({ error: 'Method or action not allowed' }, 405);
  } catch (err) {
    const rawMsg = String(err && err.message ? err.message : '');
    let code = 'AUTH_INTERNAL';
    if (rawMsg.includes('TURSO_NOT_CONFIGURED')) code = 'DB_UNCONFIGURED';
    else if (rawMsg.includes('Turso HTTP error (401)')) code = 'DB_AUTH_401';
    else if (rawMsg.includes('Turso HTTP error (403)')) code = 'DB_QUOTA_403';
    else if (rawMsg.includes('Turso HTTP error')) code = 'DB_HTTP_ERR';
    else if (rawMsg.includes('Turso SQL error')) code = 'DB_SQL_ERR';
    else if (rawMsg.toLowerCase().includes('abort')) code = 'DB_TIMEOUT';
    return jsonResponse({
      error: `Unexpected server error during authentication (${code}).`,
      code
    }, 500);
  }
}
