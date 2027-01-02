import { runTursoSql, sha256Hex, generateUuid, parseCookies, getClientIp } from '../_turso.js';

let authTablesReady = false;

export async function ensureViStoreAuthTables(env) {
  if (authTablesReady) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS vistore_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT,
      password_hash TEXT,
      google_id TEXT UNIQUE,
      avatar_url TEXT,
      created_at TEXT,
      last_login_at TEXT
    )`
  );
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS vistore_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      ip_hash TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT
    )`
  );
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS vistore_auth_attempts (
      bucket_key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    )`
  );
  authTablesReady = true;
}

export function generateSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  const maxLen = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (bufA[i] || 0) ^ (bufB[i] || 0);
  }
  return diff === 0;
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 256) {
    throw new Error('INVALID_PASSWORD');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 100000;
  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMat,
    256
  );
  return `pbkdf2$${iterations}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 256) return false;
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  if (!/^\d+$/.test(parts[1])) return false;
  const iterations = parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 600000) return false;
  if (!/^[0-9a-f]{32,64}$/i.test(parts[2]) || !/^[0-9a-f]{64}$/i.test(parts[3])) return false;
  const salt = hexToBytes(parts[2]);
  const expectedHex = parts[3].toLowerCase();
  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMat,
    256
  );
  const actualHex = bytesToHex(new Uint8Array(bits));
  return timingSafeEqualStr(actualHex, expectedHex);
}

export function canonicalizeEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return clean;
  let local = clean.slice(0, at);
  let domain = clean.slice(at + 1);
  const plusIdx = local.indexOf('+');
  if (plusIdx > 0) local = local.slice(0, plusIdx);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}

export async function hmacIpHash(env, ip) {
  const secret = String(
    env?.SESSION_SECRET ||
    env?.STRIPE_SECRET_KEY ||
    env?.TURSO_AUTH_TOKEN ||
    ''
  ).trim();
  if (!secret) {
    throw new Error('AUTH_SECRET_NOT_CONFIGURED');
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(String(ip || 'anonymous')));
  return bytesToHex(new Uint8Array(mac));
}

export async function checkAuthRateLimit(request, env, actionName, maxAttempts = 10, extraKey = '', windowMs = 15 * 60 * 1000) {
  await ensureViStoreAuthTables(env);
  const ipHash = await hmacIpHash(env, getClientIp(request));
  const scope = extraKey ? (await hmacIpHash(env, String(extraKey).toLowerCase())).slice(0, 16) : ipHash.slice(0, 24);
  const windowSlot = Math.floor(Date.now() / windowMs);
  const bucketKey = `${actionName}:${scope}:${windowSlot}`;
  const nowIso = new Date().toISOString();
  const { rows } = await runTursoSql(
    env,
    `INSERT INTO vistore_auth_attempts (bucket_key, attempts, updated_at)
     VALUES (?, 1, ?)
     ON CONFLICT(bucket_key) DO UPDATE SET attempts = attempts + 1, updated_at = excluded.updated_at
     RETURNING attempts`,
    [bucketKey, nowIso]
  );
  if (!rows || !rows[0]) return false;
  const count = Number(rows[0].attempts || 0);
  if (!Number.isFinite(count) || count < 1) return false;
  if (Math.random() < 0.05) {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    await runTursoSql(env, `DELETE FROM vistore_auth_attempts WHERE updated_at < ?`, [cutoff]).catch(() => {});
  }
  return count <= maxAttempts;
}

export async function createViStoreSession(request, env, userId) {
  await ensureViStoreAuthTables(env);
  const cookies = parseCookies(request.headers.get('Cookie'));
  const prevToken = (cookies.vistore_session || '').trim();
  if (prevToken && /^[a-f0-9]{64}$/i.test(prevToken)) {
    const prevHash = await sha256Hex(prevToken);
    await runTursoSql(env, `DELETE FROM vistore_sessions WHERE token_hash = ?`, [prevHash]).catch(() => {});
  }
  await runTursoSql(env, `DELETE FROM vistore_sessions WHERE expires_at < ?`, [new Date().toISOString()]).catch(() => {});
  const rawToken = generateSessionToken();
  const tokenHash = await sha256Hex(rawToken);
  const ipHash = await hmacIpHash(env, getClientIp(request));
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await runTursoSql(
    env,
    `INSERT INTO vistore_sessions (id, user_id, token_hash, ip_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [generateUuid(), userId, tokenHash, ipHash, expiresAt, now]
  );
  await runTursoSql(
    env,
    `UPDATE vistore_users SET last_login_at = ? WHERE id = ?`,
    [now, userId]
  );
  return rawToken;
}

function isLocalHttpUrl(requestUrl) {
  try {
    const parsed = new URL(String(requestUrl || ''));
    return parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  } catch (e) {
    return false;
  }
}

export function buildSessionCookie(rawToken, requestUrl) {
  const secureFlag = isLocalHttpUrl(requestUrl) ? '' : '; Secure';
  return `vistore_session=${rawToken}; Path=/; HttpOnly${secureFlag}; SameSite=Lax; Max-Age=2592000`;
}

export function buildClearSessionCookie(requestUrl) {
  const secureFlag = isLocalHttpUrl(requestUrl) ? '' : '; Secure';
  return `vistore_session=; Path=/; HttpOnly${secureFlag}; SameSite=Lax; Max-Age=0`;
}

export async function getViStoreUser(request, env) {
  try {
    const cookies = parseCookies(request.headers.get('Cookie'));
    const rawToken = (cookies.vistore_session || '').trim();
    if (!rawToken || !/^[a-f0-9]{64}$/i.test(rawToken)) return null;
    await ensureViStoreAuthTables(env);
    const tokenHash = await sha256Hex(rawToken);
    const { rows } = await runTursoSql(
      env,
      `SELECT u.id, u.email, u.full_name, u.avatar_url, u.google_id, u.created_at, s.token_hash, s.expires_at
       FROM vistore_sessions s
       JOIN vistore_users u ON u.id = s.user_id
       WHERE s.token_hash = ? LIMIT 1`,
      [tokenHash]
    );
    if (!rows || rows.length === 0) return null;
    const row = rows[0];
    if (!row.token_hash || !timingSafeEqualStr(String(row.token_hash), tokenHash)) {
      return null;
    }
    if (row.expires_at && Date.now() > new Date(row.expires_at).getTime()) {
      await runTursoSql(env, `DELETE FROM vistore_sessions WHERE token_hash = ?`, [tokenHash]);
      return null;
    }
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name || '',
      avatarUrl: row.avatar_url || '',
      hasGoogle: Boolean(row.google_id),
      createdAt: row.created_at || ''
    };
  } catch (e) {
    return null;
  }
}
