import { onRequest as serveDynamicSitemap } from './api/sitemap.js';
import { getAuthenticatedUser } from './api/_turso.js';
import { classifyHoneypotPath, buildHoneypotBlockResponse, recordHoneypotHit } from './api/_honeypot.js';

const ALLOWED_ORIGINS = [
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu',
  'https://map.vicecityhub.eu',
  'https://shop.vicecityhub.eu'
];

const STORE_PRELAUNCH_LOCK = true;

const STRICT_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://*.googletagmanager.com https://challenges.cloudflare.com https://*.googlesyndication.com https://*.googletagservices.com https://*.doubleclick.net https://*.2mdn.net https://static.cloudflareinsights.com https://*.adtrafficquality.google https://*.google.com https://*.gstatic.com; style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://*.google.com https://*.gstatic.com https://fonts.googleapis.com; font-src 'self' data: https://cdnjs.cloudflare.com https://*.gstatic.com https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https://*.tiktokcdn.com https://*.tiktokcdn-eu.com https://*.tiktok.com https://*.googlevideo.com; connect-src 'self' data: blob: https://challenges.cloudflare.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.googlesyndication.com https://*.googletagservices.com https://*.doubleclick.net https://*.2mdn.net https://*.google.com https://*.adtrafficquality.google https://cloudflareinsights.com; worker-src 'self' blob:; frame-src 'self' https://map.vicecityhub.eu https://challenges.cloudflare.com https://*.googletagmanager.com https://*.doubleclick.net https://*.googlesyndication.com https://*.googletagservices.com https://*.adtrafficquality.google https://*.google.com https://*.2mdn.net https://*.tiktok.com https://www.youtube.com https://www.youtube-nocookie.com https://*.instagram.com; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; upgrade-insecure-requests;";

const STRICT_PERMISSIONS = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), autoplay=(self), accelerometer=(), gyroscope=(), magnetometer=(), fullscreen=(self)';

const BLOCKED_DIR_PREFIXES = [
  '/scripts',
  '/clean',
  '/functions',
  '/node_modules',
  '/schema',
  '/docs',
  '/.git',
  '/.github',
  '/.vscode',
  '/.svn',
  '/.aws'
];

const BLOCKED_EXACT_PATHS = new Set([
  '/plate-generator',
  '/plate-generator.html',
  '/assets/js/plate-generator.js',
  '/assets/css/plate-generator.css',
  '/assets/data/plates.json',
  '/package.json',
  '/package-lock.json',
  '/pnpm-lock.yaml',
  '/yarn.lock',
  '/wrangler.toml',
  '/wrangler.json',
  '/wrangler.jsonc',
  '/tsconfig.json',
  '/jsconfig.json',
  '/_headers',
  '/_redirects',
  '/_routes.json',
  '/.dev.vars',
  '/.gitignore',
  '/.gitattributes',
  '/.npmrc',
  '/.editorconfig',
  '/.ds_store',
  '/readme.md',
  '/readme',
  '/dockerfile',
  '/docker-compose.yml',
  '/docker-compose.yaml'
]);

const ADMIN_STATIC_ASSET_PATHS = new Set([
  '/admin-assets/admin.js',
  '/admin-assets/guesser-admin.js',
  '/admin-assets/guesser-admin.css'
]);

function timingSafeEqualStr(a, b) {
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

function getPreviewConfig(env) {
  const rawPath = typeof env?.SECRET_SHOP_PATH === 'string' ? env.SECRET_SHOP_PATH.trim() : '';
  const rawToken = typeof env?.PREVIEW_COOKIE_TOKEN === 'string' ? env.PREVIEW_COOKIE_TOKEN.trim() : '';
  if (!rawPath || !rawToken) return { path: '', token: '' };
  if (!rawPath.startsWith('/') || rawPath.length < 4 || /[\s\r\n]/.test(rawPath)) {
    return { path: '', token: '' };
  }
  if (/[\s;,\r\n]/.test(rawToken)) {
    return { path: '', token: '' };
  }
  const normSecretPath = rawPath.replace(/\/{2,}/g, '/').toLowerCase().replace(/\/+$/, '');
  if (!normSecretPath || normSecretPath === '/') {
    return { path: '', token: '' };
  }
  return { path: normSecretPath, token: rawToken };
}

function hasPreviewAccess(request, previewToken) {
  if (!previewToken) return false;
  const cookieHeader = request.headers.get('Cookie') || '';
  if (!cookieHeader) return false;
  const parts = cookieHeader.split(';');
  for (let i = 0; i < parts.length; i++) {
    const trimmed = parts[i].trim();
    if (!trimmed.startsWith('vistore_preview=')) continue;
    const val = trimmed.slice('vistore_preview='.length);
    if (timingSafeEqualStr(val, previewToken)) return true;
  }
  return false;
}

function normalizeRequestPath(rawPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch (e) {
    return null;
  }
  if (/[\u0000-\u001f\u007f]/.test(decoded)) {
    return null;
  }
  const unified = decoded.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  const parts = unified.split('/');
  const stack = [];
  let hasTraversal = false;
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      hasTraversal = true;
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(seg);
  }
  const normPath = ('/' + stack.join('/')).toLowerCase().replace(/\/+$/, '');
  return { normPath, hasTraversal };
}

function isBlockedSensitivePath(normPath) {
  if (!normPath) return false;
  if (BLOCKED_EXACT_PATHS.has(normPath)) return true;
  for (let i = 0; i < BLOCKED_DIR_PREFIXES.length; i++) {
    const dir = BLOCKED_DIR_PREFIXES[i];
    if (normPath === dir || normPath.startsWith(dir + '/')) return true;
  }
  if (normPath.startsWith('/plate-generator/')) return true;
  if (normPath.startsWith('/backup')) return true;
  if (normPath.startsWith('/.dev.vars.')) return true;
  if (normPath.endsWith('/.dev.vars') || /\/\.dev\.vars\./.test(normPath)) return true;
  if (normPath.endsWith('/.env') || /\/\.env\./.test(normPath)) return true;
  if (normPath.endsWith('/.gitignore') || normPath.endsWith('/.ds_store')) return true;
  if (
    normPath.endsWith('.bak') ||
    normPath.endsWith('.sql') ||
    normPath.endsWith('.log') ||
    normPath.endsWith('.sqlite') ||
    normPath.endsWith('.sqlite3')
  ) {
    return true;
  }
  return false;
}

function buildSecureBlockResponse(isJson = false) {
  const base = buildHoneypotBlockResponse(isJson);
  const headers = new Headers(base.headers);
  headers.set('Cache-Control', 'no-store, private');
  headers.set('Pragma', 'no-cache');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', STRICT_PERMISSIONS);
  headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  return new Response(base.body, { status: base.status, headers });
}

function buildSecureRedirectResponse(location, status = 302) {
  return new Response(null, {
    status,
    headers: {
      'Location': location,
      'Cache-Control': 'no-store, private',
      'Pragma': 'no-cache',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Permitted-Cross-Domain-Policies': 'none',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': STRICT_PERMISSIONS,
      'Content-Security-Policy': STRICT_CSP
    }
  });
}

function buildLegacyHostPrefixRedirect(rawPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch (e) {
    return 'https://vicecityhub.eu/';
  }
  const strippedLeading = decoded.replace(/^(?:[/\\]|\.(?=[/\\]))+/, '');
  if (!/^vicecityhub\.eu(?:$|[/\\])/i.test(strippedLeading)) {
    return 'https://vicecityhub.eu/';
  }
  let remainder = strippedLeading.slice('vicecityhub.eu'.length);
  remainder = remainder.replace(/^[/\\]+/, '');
  if (!remainder) {
    return 'https://vicecityhub.eu/';
  }
  const trimmed = remainder.trim();
  if (
    !trimmed ||
    trimmed !== remainder ||
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ||
    trimmed.includes('\\') ||
    trimmed.includes('://') ||
    trimmed.includes('?') ||
    trimmed.includes('#') ||
    trimmed.includes('..') ||
    trimmed.startsWith('@') ||
    /^[/\\]/.test(trimmed)
  ) {
    return 'https://vicecityhub.eu/';
  }
  const cleaned = trimmed.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  if (!cleaned) {
    return 'https://vicecityhub.eu/';
  }
  try {
    const relativeCheck = new URL(cleaned, 'https://vicecityhub.eu/');
    if (
      relativeCheck.protocol !== 'https:' ||
      relativeCheck.hostname.toLowerCase() !== 'vicecityhub.eu' ||
      relativeCheck.username ||
      relativeCheck.password
    ) {
      return 'https://vicecityhub.eu/';
    }
    const candidate = new URL(`https://vicecityhub.eu/${cleaned}`);
    if (
      candidate.protocol !== 'https:' ||
      candidate.hostname.toLowerCase() !== 'vicecityhub.eu' ||
      candidate.username ||
      candidate.password
    ) {
      return 'https://vicecityhub.eu/';
    }
    return candidate.href;
  } catch (e) {
    return 'https://vicecityhub.eu/';
  }
}

function checkAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'https:' && (host === 'vicecityhub.eu' || host === 'www.vicecityhub.eu' || host === 'map.vicecityhub.eu' || host === 'shop.vicecityhub.eu')) {
      return true;
    }
  } catch (e) {
    return false;
  }
  return false;
}

export async function onRequest(context) {
  const { request } = context;
  const reqUrl = new URL(request.url);

  const parsedPath = normalizeRequestPath(reqUrl.pathname);
  if (!parsedPath) {
    return new Response('Bad Request', {
      status: 400,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store, private',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer'
      }
    });
  }
  const { normPath, hasTraversal } = parsedPath;

  const honeypotEvent = classifyHoneypotPath(normPath);
  if (honeypotEvent) {
    recordHoneypotHit(context, {
      eventType: honeypotEvent,
      action: request.method.toLowerCase(),
      identifier: normPath
    });
    return buildSecureBlockResponse(honeypotEvent === 'HONEYPOT_API_TRAP');
  }

  if (isBlockedSensitivePath(normPath)) {
    recordHoneypotHit(context, {
      eventType: 'HONEYPOT_SCANNER_PROBE',
      action: request.method.toLowerCase(),
      identifier: normPath
    });
    return buildSecureBlockResponse(false);
  }

  const origin = request.headers.get('Origin') || '';
  const isAllowedOrigin = checkAllowedOrigin(origin);

  const contentLength = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (contentLength > 2097152 && (normPath === '/api' || normPath.startsWith('/api/'))) {
    return new Response(JSON.stringify({ error: 'Payload too large (max 2MB per chunk)' }), {
      status: 413,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, private',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload'
      }
    });
  }

  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  const isExternalWebhook = normPath === '/api/discord-bot' || normPath === '/api/plates/webhook';
  if (!isExternalWebhook && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method)) {
    const hasExplicitAllowedOrigin = Boolean(origin && checkAllowedOrigin(origin));
    if ((origin && !hasExplicitAllowedOrigin) || (secFetchSite === 'cross-site' && !hasExplicitAllowedOrigin)) {
      return new Response(JSON.stringify({ error: 'Forbidden cross-origin request' }), {
        status: 403,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, private',
          'X-Robots-Tag': 'noindex, nofollow',
          'X-Content-Type-Options': 'nosniff',
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload'
        }
      });
    }
  }

  const isMainAdminHtml =
    normPath === '/admin' ||
    normPath === '/admin.html' ||
    normPath.startsWith('/admin/') ||
    normPath === '/guesser-admin' ||
    normPath === '/guesser-admin.html' ||
    normPath.startsWith('/guesser-admin/');
  const isPlatesAdminHtml =
    normPath === '/plates/admin' ||
    normPath === '/plates/admin.html' ||
    normPath.startsWith('/plates/admin/') ||
    normPath === '/plates/admin-sw.js' ||
    normPath === '/plates/admin-manifest.webmanifest';
  const isAdminStaticAsset =
    ADMIN_STATIC_ASSET_PATHS.has(normPath) ||
    normPath === '/admin-assets' ||
    normPath.startsWith('/admin-assets/');

  if (request.method === 'OPTIONS' && !isMainAdminHtml && !isPlatesAdminHtml && !isAdminStaticAsset) {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': isAllowedOrigin && origin ? origin : 'https://vicecityhub.eu',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-CSRF-Token, X-Requested-With',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin',
        'X-Content-Type-Options': 'nosniff',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
        'X-Frame-Options': 'SAMEORIGIN',
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': STRICT_PERMISSIONS,
        'Content-Security-Policy': STRICT_CSP
      }
    });
  }

  const isShopSubdomain = reqUrl.hostname.toLowerCase() === 'shop.vicecityhub.eu';
  const previewConfig = getPreviewConfig(context.env);
  const isSecretPreviewEntry = Boolean(
    previewConfig.path &&
    previewConfig.token &&
    !isShopSubdomain &&
    timingSafeEqualStr(normPath, previewConfig.path)
  );
  const hasPreviewCookie = hasPreviewAccess(request, previewConfig.token);
  const isViStoreOAuthStart = normPath === '/api/auth/google/login' && (reqUrl.searchParams.get('app') || '').toLowerCase() === 'vistore';
  const needsAdminCheck =
    isMainAdminHtml ||
    isPlatesAdminHtml ||
    isAdminStaticAsset ||
    isSecretPreviewEntry ||
    (STORE_PRELAUNCH_LOCK && isViStoreOAuthStart) ||
    (STORE_PRELAUNCH_LOCK && hasPreviewCookie && (normPath === '/plates' || normPath === '/plates.html' || normPath.startsWith('/plates/') || normPath.startsWith('/api/plates/')));

  let authUser = null;
  let isAdmin = false;
  if (needsAdminCheck) {
    try {
      authUser = await getAuthenticatedUser(request, context.env);
    } catch (e) {
      authUser = null;
    }
    const adminEmail = (context.env?.ADMIN_EMAIL || '').trim().toLowerCase();
    const isAdminEmail = Boolean(
      authUser &&
      authUser.google_id &&
      adminEmail &&
      authUser.email &&
      authUser.email.toLowerCase() === adminEmail
    );
    isAdmin = Boolean(authUser && !authUser.is_banned && (authUser.role === 'admin' || isAdminEmail));
  }

  if (isMainAdminHtml && !isAdmin) {
    recordHoneypotHit(context, {
      eventType: 'HONEYPOT_ADMIN_PANEL',
      action: request.method.toLowerCase(),
      identifier: normPath,
      actorId: authUser ? authUser.id : null
    });
    return buildSecureRedirectResponse(`${reqUrl.origin}/hp`, 302);
  }

  if (isAdminStaticAsset && !isAdmin) {
    recordHoneypotHit(context, {
      eventType: 'HONEYPOT_ADMIN_PANEL',
      action: request.method.toLowerCase(),
      identifier: normPath,
      actorId: authUser ? authUser.id : null
    });
    return buildSecureBlockResponse(false);
  }

  if (isPlatesAdminHtml && !isAdmin) {
    recordHoneypotHit(context, {
      eventType: 'HONEYPOT_ADMIN_PANEL',
      action: request.method.toLowerCase(),
      identifier: normPath,
      actorId: authUser ? authUser.id : null
    });
    if (context.env && context.env.ASSETS) {
      const nf = await context.env.ASSETS.fetch(new Request(new URL('/404.html', reqUrl.origin), { method: 'GET' }));
      const nfHeaders = new Headers(nf.headers);
      nfHeaders.set('Cache-Control', 'no-store, private');
      nfHeaders.set('Pragma', 'no-cache');
      nfHeaders.set('X-Robots-Tag', 'noindex, nofollow');
      nfHeaders.set('X-Content-Type-Options', 'nosniff');
      nfHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
      nfHeaders.set('X-Frame-Options', 'DENY');
      nfHeaders.set('Cross-Origin-Opener-Policy', 'same-origin');
      nfHeaders.set('Cross-Origin-Resource-Policy', 'same-origin');
      nfHeaders.set('X-Permitted-Cross-Domain-Policies', 'none');
      nfHeaders.set('Referrer-Policy', 'no-referrer');
      nfHeaders.set('Permissions-Policy', STRICT_PERMISSIONS);
      nfHeaders.set('Content-Security-Policy', STRICT_CSP);
      return new Response(nf.body, { status: 404, headers: nfHeaders });
    }
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store, private',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer'
      }
    });
  }

  if (hasTraversal) {
    recordHoneypotHit(context, {
      eventType: 'HONEYPOT_SCANNER_PROBE',
      action: request.method.toLowerCase(),
      identifier: normPath || '/'
    });
    return buildSecureBlockResponse(false);
  }

  if (normPath === '/vicecityhub.eu' || normPath.startsWith('/vicecityhub.eu/')) {
    const safeRedirectTarget = buildLegacyHostPrefixRedirect(reqUrl.pathname);
    return buildSecureRedirectResponse(safeRedirectTarget, 301);
  }

  if (isSecretPreviewEntry && !isAdmin) {
    return buildSecureRedirectResponse('https://shop.vicecityhub.eu/', 302);
  }

  const previewUnlocked = Boolean(isAdmin && previewConfig.token && (isSecretPreviewEntry || hasPreviewCookie));

  if (STORE_PRELAUNCH_LOCK && !previewUnlocked) {
    if (isViStoreOAuthStart) {
      return buildSecureRedirectResponse('https://shop.vicecityhub.eu/', 302);
    }
    const isPublicPlatesPage = !isShopSubdomain && (normPath === '/plates' || normPath === '/plates.html' || (normPath.startsWith('/plates/') && !isPlatesAdminHtml));
    if (isPublicPlatesPage) {
      const legalMatch = normPath.match(/^\/plates\/(contact|terms|privacy|cookies)(?:\.html)?$/);
      if (legalMatch) {
        return buildSecureRedirectResponse(`https://shop.vicecityhub.eu/${legalMatch[1]}`, 301);
      }
      return buildSecureRedirectResponse('https://shop.vicecityhub.eu/', 302);
    }
    const isAllowedPrelaunchApi =
      normPath === '/api/plates/waitlist' ||
      normPath === '/api/plates/feedback' ||
      normPath === '/api/plates/admin' ||
      normPath === '/api/plates/webhook';
    if (normPath.startsWith('/api/plates/') && !isAllowedPrelaunchApi) {
      return new Response(JSON.stringify({ ok: false, error: 'Store is launching soon. Join the waitlist at https://shop.vicecityhub.eu/' }), {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, private',
          'X-Robots-Tag': 'noindex, nofollow',
          'X-Content-Type-Options': 'nosniff',
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload'
        }
      });
    }
  }

  const isShopAsset = normPath === '/api' || normPath.startsWith('/api/') || normPath.startsWith('/assets/') || normPath.startsWith('/fonts/') || normPath === '/favicon.ico';
  const isDiscordActivityRoot = !isShopSubdomain && (normPath === '' || normPath === '/index.html') && reqUrl.searchParams.has('frame_id');
  const isDiscordActivity = isDiscordActivityRoot || normPath === '/discord-activity' || normPath === '/discord-activity.html';

  if (isShopSubdomain && normPath === '/robots.txt') {
    return new Response('User-agent: *\nAllow: /\nSitemap: https://shop.vicecityhub.eu/sitemap.xml\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload'
      }
    });
  }
  if (isShopSubdomain && normPath === '/sitemap.xml') {
    const shopXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      '  <url><loc>https://shop.vicecityhub.eu/</loc><lastmod>2026-12-31</lastmod></url>',
      '  <url><loc>https://shop.vicecityhub.eu/terms</loc><lastmod>2026-12-31</lastmod></url>',
      '  <url><loc>https://shop.vicecityhub.eu/privacy</loc><lastmod>2026-12-31</lastmod></url>',
      '  <url><loc>https://shop.vicecityhub.eu/cookies</loc><lastmod>2026-12-31</lastmod></url>',
      '</urlset>'
    ].join('\n');
    return new Response(shopXml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload'
      }
    });
  }
  if (!isShopSubdomain && normPath === '/sitemap.xml') {
    const smRes = await serveDynamicSitemap(context);
    const smHeaders = new Headers(smRes.headers);
    smHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    return new Response(smRes.body, { status: smRes.status, headers: smHeaders });
  }

  let response;
  if (isSecretPreviewEntry && context.env && context.env.ASSETS) {
    response = await context.env.ASSETS.fetch(new Request(new URL('/plates.html', reqUrl.origin), request));
  } else if (isShopSubdomain && !isShopAsset && context.env && context.env.ASSETS) {
    const shopLegalMatch = normPath.match(/^\/(contact|terms|privacy|cookies)(?:\.html)?$/);
    const targetAsset = shopLegalMatch ? `/plates/${shopLegalMatch[1]}.html` : '/plates/waitlist';
    response = await context.env.ASSETS.fetch(new Request(new URL(targetAsset, reqUrl.origin), request));
  } else if (isDiscordActivityRoot && context.env && context.env.ASSETS) {
    response = await context.env.ASSETS.fetch(new Request(new URL('/discord-activity.html', reqUrl.origin), request));
  } else {
    response = await context.next();
  }
  const newHeaders = new Headers(response.headers);

  const isAdminResource = isMainAdminHtml || isPlatesAdminHtml || isAdminStaticAsset;

  newHeaders.set('X-Content-Type-Options', 'nosniff');
  newHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  if (!isDiscordActivity) {
    newHeaders.set('X-Frame-Options', 'SAMEORIGIN');
  } else {
    newHeaders.delete('X-Frame-Options');
  }
  newHeaders.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  newHeaders.set('Cross-Origin-Resource-Policy', (normPath === '/api' || normPath.startsWith('/api/') || isAdminResource) ? 'same-origin' : 'cross-origin');
  newHeaders.set('X-Permitted-Cross-Domain-Policies', 'none');
  newHeaders.set('X-DNS-Prefetch-Control', 'on');
  newHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  newHeaders.set('Permissions-Policy', STRICT_PERMISSIONS);
  if (normPath !== '/api/media' && !normPath.startsWith('/api/media/')) {
    let cspValue = STRICT_CSP;
    if (isDiscordActivity) {
      cspValue = STRICT_CSP.replace(
        "frame-ancestors 'self';",
        "frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com;"
      );
    }
    newHeaders.set('Content-Security-Policy', cspValue);
  }

  const isSensitiveNoStorePath =
    isAdminResource ||
    normPath === '/login' ||
    normPath === '/login.html' ||
    normPath === '/api/admin' ||
    normPath === '/api/plates/admin';

  if (isSecretPreviewEntry && previewConfig.token) {
    newHeaders.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    newHeaders.set('Cache-Control', 'no-store, private');
    newHeaders.set('Pragma', 'no-cache');
    newHeaders.append('Set-Cookie', `vistore_preview=${previewConfig.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`);
  } else if (isSensitiveNoStorePath) {
    newHeaders.set('Cache-Control', 'no-store, private');
    newHeaders.set('Pragma', 'no-cache');
    newHeaders.set('X-Robots-Tag', 'noindex, nofollow');
  } else if (!isShopSubdomain && (normPath === '/plates' || normPath === '/plates.html' || normPath.startsWith('/plates/'))) {
    newHeaders.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  } else if (
    (normPath === '/api' || normPath.startsWith('/api/')) &&
    normPath !== '/api/sitemap' &&
    normPath !== '/api/feed'
  ) {
    newHeaders.set('X-Robots-Tag', 'noindex, nofollow');
  }

  if (normPath === '/api' || normPath.startsWith('/api/')) {
    if (origin && isAllowedOrigin) {
      newHeaders.set('Access-Control-Allow-Origin', origin);
      newHeaders.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      newHeaders.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token, X-Requested-With');
      newHeaders.set('Vary', 'Origin');
    } else if (!origin) {
      newHeaders.set('Access-Control-Allow-Origin', 'https://vicecityhub.eu');
      newHeaders.set('Vary', 'Origin');
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders
  });
}
