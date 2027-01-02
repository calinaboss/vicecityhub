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
const MAX_DETAILS_BYTES = 950;

const dedupeMap = new Map();
let writeWindowStart = 0;
let writeWindowCount = 0;
let totalWritesInIsolate = 0;

const UTF8_ENCODER = new TextEncoder();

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

const SCANNER_CLI_UA_RE = /(curl|python|go-http|nuclei|sqlmap|nikto|wpscan|zgrab|masscan|httpx|dirbuster|ffuf|gobuster|wget|feroxbuster|scrapy|libwww-perl|nmap|httpie|censys|shodan|acunetix|nessus|openvas|dalfox|jaeles)/i;

const HEADLESS_BOT_UA_RE = /(headlesschrome|playwright|puppeteer|selenium|phantomjs|slimerjs|webdriver|cypress)/i;

const VPS_DATACENTER_ASNS = new Set([
  14061,
  16509,
  14618,
  8987,
  24940,
  213230,
  16276,
  15169,
  396982,
  8075,
  8068,
  63949,
  20473,
  45102,
  37963,
  24429,
  132203,
  45090,
  132591,
  51167,
  141995,
  40021,
  31898,
  12876,
  60781,
  28753,
  16265,
  9009,
  47583,
  202053,
  53667,
  62240,
  212238
]);

const VPS_DATACENTER_ORG_RE = /(digitalocean|amazon|aws|hetzner|ovh|google cloud|google llc|microsoft|azure|linode|akamai connected cloud|vultr|choopa|constant company|alibaba|aliyun|tencent|contabo|oracle cloud|scaleway|upcloud|leaseweb|m247|hostinger|ionos|kamatera|rackspace|clouvider|frantech|buyvm|datacamp|stark industries|serverius|datacenter|data center|\bvps\b|hosting)/i;

const SENSITIVE_QUERY_KEY_RE = /(pass(word|wd)?|pwd|secret|token|auth|cookie|session|sess|sid|jwt|key|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|code|state|csrf|xsrf|sig(nature)?|cred(ential)?|bearer|oauth|otp|pin|card|cvv)/i;

const SENSITIVE_VALUE_RE = /(^bearer\s+|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|vicecityhub_session=|vistore_session=)/i;

function cleanLogText(val, maxLen = 120) {
  if (typeof val !== 'string') return '';
  return sanitizePlainText(val, maxLen).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function redactInlineSecrets(val, maxLen = 120) {
  const cleaned = cleanLogText(val, maxLen * 2);
  if (!cleaned) return '';
  return cleaned
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)?/g, '[redacted-jwt]')
    .replace(/\b(cookie|authorization|session|token|password|passwd|pwd|secret)\s*([:=])\s*[^\s;&,]+/gi, '$1$2[redacted]')
    .slice(0, maxLen);
}

function parseIpv4Parts(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = [];
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i])) return null;
    const n = Number(parts[i]);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function expandIpv6Groups(ip) {
  if (!ip || typeof ip !== 'string' || !ip.includes(':')) return null;
  let s = ip.trim().toLowerCase();
  const zoneIdx = s.indexOf('%');
  if (zoneIdx !== -1) s = s.slice(0, zoneIdx);
  if (s.length < 2 || s.length > 45 || !/^[0-9a-f:.]+$/.test(s)) return null;
  if (s.includes(':::')) return null;
  const doubleSplit = s.split('::');
  if (doubleSplit.length > 2) return null;

  function parseSide(part) {
    if (!part) return [];
    const tokens = part.split(':');
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4Parts(tok);
        if (!v4) return null;
        out.push(((v4[0] << 8) | v4[1]).toString(16));
        out.push(((v4[2] << 8) | v4[3]).toString(16));
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16).toString(16));
      }
    }
    return out;
  }

  const left = parseSide(doubleSplit[0]);
  if (!left) return null;
  if (doubleSplit.length === 1) {
    return left.length === 8 ? left : null;
  }
  const right = parseSide(doubleSplit[1]);
  if (!right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array(missing).fill('0'), ...right];
}

export function sanitizeIp(rawIp) {
  if (typeof rawIp !== 'string') return '';
  const trimmed = rawIp.trim();
  if (!trimmed || trimmed.length > 45) return '';
  const v4 = parseIpv4Parts(trimmed);
  if (v4) {
    return `${v4[0]}.${v4[1]}.${v4[2]}.${v4[3]}`;
  }
  const v6 = expandIpv6Groups(trimmed);
  if (v6) {
    return trimmed.toLowerCase().split('%')[0];
  }
  return '';
}

export function computeIpSubnet(ip) {
  const clean = sanitizeIp(ip);
  if (!clean) return '';
  const v4 = parseIpv4Parts(clean);
  if (v4) {
    return `${v4[0]}.${v4[1]}.${v4[2]}.0/24`;
  }
  const v6 = expandIpv6Groups(clean);
  if (!v6) return '';
  if (v6[0] === '0' && v6[1] === '0' && v6[2] === '0' && v6[3] === '0' && v6[4] === '0' && v6[5] === 'ffff') {
    const hi = parseInt(v6[6], 16);
    const lo = parseInt(v6[7], 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.0/24`;
  }
  if (v6[0] === '0' && v6[1] === '0' && v6[2] === '0') {
    return '::/48';
  }
  return `${v6[0]}:${v6[1]}:${v6[2]}::/48`;
}

export function sanitizeQueryString(rawSearch, maxLen = 120) {
  if (typeof rawSearch !== 'string' || !rawSearch) return '';
  const trimmed = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  if (!trimmed) return '';
  const parts = [];
  let totalLen = 0;
  try {
    const params = new URLSearchParams(trimmed);
    for (const [k, v] of params.entries()) {
      const cleanKey = cleanLogText(k, 40);
      if (!cleanKey) continue;
      let entry;
      if (SENSITIVE_QUERY_KEY_RE.test(cleanKey) || SENSITIVE_VALUE_RE.test(v)) {
        entry = `${cleanKey}=[redacted]`;
      } else {
        const cleanVal = redactInlineSecrets(v, 60);
        entry = cleanVal ? `${cleanKey}=${cleanVal}` : cleanKey;
      }
      const nextLen = totalLen + (parts.length > 0 ? 1 : 0) + entry.length;
      if (nextLen > maxLen) {
        const remaining = maxLen - totalLen - (parts.length > 0 ? 1 : 0);
        if (remaining > cleanKey.length + 1) {
          parts.push(entry.slice(0, remaining));
        }
        break;
      }
      parts.push(entry);
      totalLen = nextLen;
    }
    return parts.join('&').slice(0, maxLen);
  } catch (e) {
    return redactInlineSecrets(trimmed, maxLen);
  }
}

export function sanitizeReferer(rawRef, maxLen = 120) {
  if (typeof rawRef !== 'string' || !rawRef.trim()) return '';
  try {
    const u = new URL(rawRef.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return cleanLogText(`${u.origin}${u.pathname}`, maxLen);
  } catch (e) {
    return '';
  }
}

function sanitizeOriginHeader(rawOrigin, maxLen = 80) {
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) return '';
  const trimmed = rawOrigin.trim();
  if (trimmed === 'null') return 'null';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return cleanLogText(u.origin, maxLen);
  } catch (e) {
    return '';
  }
}

export function classifyThreat({ ua, asn, asOrg, acceptLang, httpProtocol } = {}) {
  const uaStr = String(ua || '');
  if (SCANNER_CLI_UA_RE.test(uaStr)) {
    return 'scanner_cli';
  }
  if (HEADLESS_BOT_UA_RE.test(uaStr)) {
    return 'headless_bot';
  }
  const asnNum = Number(asn);
  if (
    (Number.isInteger(asnNum) && VPS_DATACENTER_ASNS.has(asnNum)) ||
    VPS_DATACENTER_ORG_RE.test(String(asOrg || ''))
  ) {
    return 'vps_datacenter';
  }
  if (!String(acceptLang || '').trim() && /^HTTP\/1\.[01]$/i.test(String(httpProtocol || '').trim())) {
    return 'headless_bot';
  }
  return 'real_browser';
}

function utf8ByteLength(str) {
  return UTF8_ENCODER.encode(str).length;
}

export function serializeCompactDetails(rawPayload, maxBytes = MAX_DETAILS_BYTES) {
  const obj = {};
  for (const [key, val] of Object.entries(rawPayload || {})) {
    if (val === undefined || val === null || val === '') continue;
    obj[key] = val;
  }
  if (!obj.country) obj.country = 'XX';
  if (!obj.threatClass) obj.threatClass = 'real_browser';

  let json = JSON.stringify(obj);
  if (utf8ByteLength(json) <= maxBytes) return json;

  const firstTrimLimits = {
    secChUa: 40,
    referer: 60,
    ua: 110,
    query: 60,
    path: 72,
    identifier: 64,
    asOrg: 40
  };
  for (const [k, limit] of Object.entries(firstTrimLimits)) {
    if (typeof obj[k] === 'string' && obj[k].length > limit) {
      obj[k] = obj[k].slice(0, limit);
    }
  }
  json = JSON.stringify(obj);
  if (utf8ByteLength(json) <= maxBytes) return json;

  const dropOrder = [
    'secChUa',
    'secFetchMode',
    'secFetchSite',
    'acceptLang',
    'origin',
    'referer',
    'query',
    'region',
    'city',
    'cfRay'
  ];
  for (let i = 0; i < dropOrder.length; i++) {
    const key = dropOrder[i];
    if (key in obj) {
      delete obj[key];
      json = JSON.stringify(obj);
      if (utf8ByteLength(json) <= maxBytes) return json;
    }
  }

  const secondTrimLimits = {
    ua: 64,
    identifier: 40,
    path: 48,
    asOrg: 32
  };
  for (const [k, limit] of Object.entries(secondTrimLimits)) {
    if (typeof obj[k] === 'string' && obj[k].length > limit) {
      obj[k] = obj[k].slice(0, limit);
    }
  }
  json = JSON.stringify(obj);
  if (utf8ByteLength(json) <= maxBytes) return json;

  delete obj.ua;
  if (typeof obj.identifier === 'string') obj.identifier = obj.identifier.slice(0, 24);
  if (typeof obj.path === 'string') obj.path = obj.path.slice(0, 24);
  if (typeof obj.asOrg === 'string') obj.asOrg = obj.asOrg.slice(0, 24);
  json = JSON.stringify(obj);
  if (utf8ByteLength(json) <= maxBytes) return json;

  const fallback = {
    action: String(obj.action || 'probe').slice(0, 20),
    threatClass: obj.threatClass,
    country: String(obj.country || 'XX').slice(0, 8)
  };
  if (obj.ip) fallback.ip = String(obj.ip).slice(0, 45);
  if (obj.asn) fallback.asn = obj.asn;
  return JSON.stringify(fallback);
}

function captureRequestSnapshot(request) {
  const cf = request.cf || {};
  const headers = request.headers;
  let path = '';
  let search = '';
  try {
    const u = new URL(request.url);
    path = u.pathname || '';
    search = u.search || '';
  } catch (e) {}

  return {
    rawIp: getClientIp(request),
    method: request.method || 'GET',
    path,
    search,
    asn: cf.asn,
    asOrg: cf.asOrganization || '',
    country: cf.country || 'XX',
    region: cf.region || cf.regionCode || '',
    city: cf.city || '',
    colo: cf.colo || '',
    httpProtocol: cf.httpProtocol || '',
    tlsVersion: cf.tlsVersion || '',
    referer: headers.get('Referer') || '',
    origin: headers.get('Origin') || '',
    acceptLang: headers.get('Accept-Language') || '',
    secFetchMode: headers.get('Sec-Fetch-Mode') || '',
    secFetchSite: headers.get('Sec-Fetch-Site') || '',
    secChUa: headers.get('Sec-CH-UA') || '',
    cfRay: headers.get('CF-Ray') || '',
    ua: headers.get('User-Agent') || ''
  };
}

export function buildHoneypotDetails(snapshot, { action = 'probe', identifier = '' } = {}) {
  const ip = sanitizeIp(snapshot.rawIp);
  const ipNet = computeIpSubnet(ip);
  const asnParsed = Number(snapshot.asn);
  const asn = Number.isInteger(asnParsed) && asnParsed > 0 && asnParsed <= 4294967295 ? asnParsed : undefined;
  const asOrg = cleanLogText(String(snapshot.asOrg || ''), 64);
  const country = cleanLogText(String(snapshot.country || 'XX').toUpperCase(), 8) || 'XX';
  const region = cleanLogText(String(snapshot.region || ''), 48);
  const city = cleanLogText(String(snapshot.city || ''), 48);
  const colo = cleanLogText(String(snapshot.colo || '').toUpperCase(), 12);
  const method = cleanLogText(String(snapshot.method || 'GET').toUpperCase(), 12) || 'GET';
  const path = redactInlineSecrets(String(snapshot.path || ''), 120);
  const query = sanitizeQueryString(snapshot.search || '', 120);
  const httpProtocol = cleanLogText(String(snapshot.httpProtocol || ''), 16);
  const tlsVersion = cleanLogText(String(snapshot.tlsVersion || ''), 16);
  const referer = sanitizeReferer(snapshot.referer || '', 120);
  const origin = sanitizeOriginHeader(snapshot.origin || '', 80);
  const acceptLang = cleanLogText(String(snapshot.acceptLang || ''), 48);
  const secFetchMode = cleanLogText(String(snapshot.secFetchMode || ''), 24);
  const secFetchSite = cleanLogText(String(snapshot.secFetchSite || ''), 24);
  const secChUa = cleanLogText(String(snapshot.secChUa || ''), 80);
  const cfRay = cleanLogText(String(snapshot.cfRay || ''), 40);
  const ua = cleanLogText(String(snapshot.ua || 'unknown'), 180) || 'unknown';
  const threatClass = classifyThreat({ ua, asn, asOrg, acceptLang, httpProtocol });

  return serializeCompactDetails({
    action: cleanLogText(String(action || 'probe'), 40) || 'probe',
    identifier: redactInlineSecrets(String(identifier || ''), 100),
    threatClass,
    ip,
    ipNet,
    asn,
    asOrg,
    country,
    region,
    city,
    colo,
    method,
    path,
    query,
    httpProtocol,
    tlsVersion,
    referer,
    origin,
    acceptLang,
    secFetchMode,
    secFetchSite,
    secChUa,
    cfRay,
    ua
  });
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
  const identifier = redactInlineSecrets(String(opts.identifier || ''), 100);
  const actorId = typeof opts.actorId === 'string' && opts.actorId.length <= 64 ? opts.actorId : null;
  const snapshot = captureRequestSnapshot(request);

  const work = (async () => {
    try {
      const ipHash = await hashHoneypotIp(env, snapshot.rawIp);
      if (!ipHash) return;

      const dedupeKey = `${eventType}:${ipHash.slice(0, 24)}`;
      if (!shouldWriteHoneypotLog(dedupeKey)) return;

      const details = buildHoneypotDetails(snapshot, { action, identifier });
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
