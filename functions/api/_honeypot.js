import {
  getClientIp,
  generateUuid,
  isTursoConfigured,
  runTursoSql,
  runTursoPipeline,
  sanitizePlainText
} from './_turso.js';

const DEDUPE_WINDOW_MS = 60 * 60 * 1000;
const DEDUPE_MAX_ENTRIES = 400;
const MAX_WRITES_PER_HOUR = 15;
const PRUNE_EVERY_N_WRITES = 8;

const dedupeMap = new Map();
let writeWindowStart = 0;
let writeWindowCount = 0;
let totalWritesInIsolate = 0;

const ALLOWED_EVENT_TYPES = new Set([
  'HONEYPOT_SCANNER_PROBE',
  'HONEYPOT_API_TRAP',
  'HONEYPOT_FORM_BOT',
  'HONEYPOT_ADMIN_PANEL',
  'HONEYPOT_SQLI_ATTEMPT',
  'HONEYPOT_DOMAIN_TRAP',
  'HONEYPOT_ADMIN_TRAP'
]);

const SCANNER_EXACT_PATHS = new Set([
  '/wp-login.php',
  '/wp-admin',
  '/wp-config.php',
  '/wp-config.php.bak',
  '/wp-cron.php',
  '/xmlrpc.php',
  '/wlwmanifest.xml',
  '/phpmyadmin',
  '/pma',
  '/myadmin',
  '/adminer',
  '/adminer.php',
  '/backup.sql',
  '/db.sql',
  '/dump.sql',
  '/database.sql',
  '/backup.zip',
  '/config.php',
  '/settings.php',
  '/phpinfo.php',
  '/info.php',
  '/shell.php',
  '/cmd.php',
  '/eval-stdin.php',
  '/.env',
  '/.git',
  '/.htaccess',
  '/.htpasswd',
  '/.aws',
  '/actuator/env',
  '/actuator/heapdump',
  '/server-status',
  '/server-info'
]);

const SCANNER_PREFIXES = [
  '/wp-admin/',
  '/wp-content/',
  '/wp-includes/',
  '/phpmyadmin/',
  '/pma/',
  '/cgi-bin/',
  '/.env',
  '/.git',
  '/.aws/',
  '/.svn/',
  '/vendor/phpunit/'
];

const API_TRAP_EXACT_PATHS = new Set([
  '/api/debug/env',
  '/api/debug/config',
  '/api/v1/users/export',
  '/api/internal/db',
  '/api/internal/config',
  '/api/admin/export',
  '/graphql'
]);

function cleanLogText(val, maxLen = 120) {
  if (typeof val !== 'string') return '';
  return sanitizePlainText(val, maxLen).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export async function hashHoneypotIp(env, ip) {
  const secret = String(
    env?.HONEYPOT_SALT ||
    env?.SESSION_SECRET ||
    env?.TURSO_AUTH_TOKEN ||
    env?.ADMIN_EMAIL ||
    ''
  ).trim();
  if (!secret) return '';
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(String(ip || 'anonymous')));
  return Array.from(new Uint8Array(mac)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function classifyHoneypotPath(normPath) {
  if (!normPath || typeof normPath !== 'string') return null;
  if (API_TRAP_EXACT_PATHS.has(normPath)) {
    return 'HONEYPOT_API_TRAP';
  }
  if (SCANNER_EXACT_PATHS.has(normPath)) {
    return 'HONEYPOT_SCANNER_PROBE';
  }
  for (let i = 0; i < SCANNER_PREFIXES.length; i++) {
    if (normPath.startsWith(SCANNER_PREFIXES[i])) {
      return 'HONEYPOT_SCANNER_PROBE';
    }
  }
  return null;
}

export function detectFormBot(body, fieldNames = ['website_url_hp', 'website_url', 'website', 'discord_hp_url', 'company_fax_hp'], minElapsedMs = 1200) {
  if (!body || typeof body !== 'object') return { isBot: false, reason: '' };
  for (let i = 0; i < fieldNames.length; i++) {
    const val = body[fieldNames[i]];
    if (typeof val === 'string' && val.trim().length > 0) {
      return { isBot: true, reason: `field:${fieldNames[i]}` };
    }
  }
  if (minElapsedMs > 0 && body.form_loaded_at !== undefined && body.form_loaded_at !== null) {
    const loadedAt = Number(body.form_loaded_at);
    if (Number.isFinite(loadedAt) && loadedAt > 1700000000000) {
      const elapsed = Date.now() - loadedAt;
      if (elapsed >= 0 && elapsed < minElapsedMs) {
        return { isBot: true, reason: `fast_submit:${Math.round(elapsed)}ms` };
      }
    }
  }
  return { isBot: false, reason: '' };
}

export function buildHoneypotBlockResponse(isJson = false) {
  const headers = {
    'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
  };
  return new Response(isJson ? JSON.stringify({ error: 'Forbidden' }) : 'Forbidden', {
    status: 403,
    headers
  });
}

function shouldWriteHoneypotLog(dedupeKey) {
  const now = Date.now();
  if (now - writeWindowStart >= DEDUPE_WINDOW_MS) {
    writeWindowStart = now;
    writeWindowCount = 0;
  }
  if (writeWindowCount >= MAX_WRITES_PER_HOUR) {
    return false;
  }
  if (dedupeMap.size >= DEDUPE_MAX_ENTRIES) {
    for (const [k, exp] of dedupeMap.entries()) {
      if (exp <= now) dedupeMap.delete(k);
    }
    if (dedupeMap.size >= DEDUPE_MAX_ENTRIES) {
      const oldestKey = dedupeMap.keys().next().value;
      if (oldestKey !== undefined) dedupeMap.delete(oldestKey);
    }
  }
  const existingExp = dedupeMap.get(dedupeKey);
  if (existingExp && existingExp > now) {
    return false;
  }
  dedupeMap.set(dedupeKey, now + DEDUPE_WINDOW_MS);
  writeWindowCount += 1;
  return true;
}

export function recordHoneypotHit(context, opts = {}) {
  const { request, env } = context || {};
  if (!request || !env || !isTursoConfigured(env)) return;

  const eventType = ALLOWED_EVENT_TYPES.has(opts.eventType) ? opts.eventType : 'HONEYPOT_SCANNER_PROBE';
  const action = cleanLogText(String(opts.action || 'probe'), 40);
  const identifier = cleanLogText(String(opts.identifier || ''), 100);
  const actorId = typeof opts.actorId === 'string' && opts.actorId.length <= 64 ? opts.actorId : null;

  const work = (async () => {
    try {
      const ip = getClientIp(request);
      const ipHash = await hashHoneypotIp(env, ip);
      if (!ipHash) return;

      const dedupeKey = `${eventType}:${ipHash.slice(0, 24)}`;
      if (!shouldWriteHoneypotLog(dedupeKey)) return;

      const country = cleanLogText(String(request.cf?.country || 'XX'), 8) || 'XX';
      const ua = cleanLogText(String(request.headers.get('User-Agent') || 'unknown'), 140) || 'unknown';
      const details = JSON.stringify({ action, identifier, country, ua });
      const rowId = generateUuid();

      totalWritesInIsolate += 1;
      const shouldPrune = totalWritesInIsolate % PRUNE_EVERY_N_WRITES === 0;

      if (shouldPrune) {
        await runTursoPipeline(env, [
          {
            sql: 'INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, ?, ?, ?, ?)',
            args: [rowId, eventType, actorId, ipHash, details]
          },
          {
            sql: `DELETE FROM audit_logs
                  WHERE event_type LIKE 'HONEYPOT_%'
                    AND (
                      created_at < datetime('now', '-14 days')
                      OR id NOT IN (
                        SELECT id FROM audit_logs
                        WHERE event_type LIKE 'HONEYPOT_%'
                        ORDER BY created_at DESC
                        LIMIT 200
                      )
                    )`,
            args: []
          }
        ]);
      } else {
        await runTursoSql(
          env,
          'INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, ?, ?, ?, ?)',
          [rowId, eventType, actorId, ipHash, details]
        );
      }
    } catch (e) {}
  })();

  if (typeof context.waitUntil === 'function') {
    context.waitUntil(work);
  }
}
