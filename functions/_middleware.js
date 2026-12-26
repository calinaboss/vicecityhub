import { onRequest as serveDynamicSitemap } from './api/sitemap.js';
import { getAuthenticatedUser } from './api/_turso.js';

const ALLOWED_ORIGINS = [
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu',
  'https://map.vicecityhub.eu',
  'https://shop.vicecityhub.eu'
];

const STORE_PRELAUNCH_LOCK = true;
const SECRET_SHOP_PATH = '/vc-preview-94k7m';
const PREVIEW_COOKIE_TOKEN = '94k7m';

function hasPreviewAccess(request) {
  const cookieHeader = request.headers.get('Cookie') || '';
  return cookieHeader.split(';').some(part => part.trim() === `vistore_preview=${PREVIEW_COOKIE_TOKEN}`);
}

const STRICT_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://cmp.gatekeeperconsent.com https://the.gatekeeperconsent.com https://*.gatekeeperconsent.com https://www.ezojs.com https://*.ezojs.com https://*.ezoic.net https://*.ezoic.com https://ezoicanalytics.com https://*.ezoicanalytics.com https://cdnjs.cloudflare.com https://*.googletagmanager.com https://challenges.cloudflare.com https://*.googlesyndication.com https://*.googletagservices.com https://*.doubleclick.net https://static.cloudflareinsights.com https://*.adtrafficquality.google https://*.google.com https://*.gstatic.com https://*.adnxs.com https://*.amazon-adsystem.com https://*.criteo.com https://*.criteo.net https://*.pubmatic.com https://*.rubiconproject.com https://*.openx.net https://*.casalemedia.com https://*.id5-sync.com https://*.indexww.com; style-src 'self' 'unsafe-inline' https://*.gatekeeperconsent.com https://*.ezojs.com https://*.ezoic.net https://cdnjs.cloudflare.com; font-src 'self' data: https://cdnjs.cloudflare.com https://*.gatekeeperconsent.com; img-src 'self' data: blob: https://*.gatekeeperconsent.com https://*.ezojs.com https://*.ezoic.net https://*.ezoic.com https://*.ezoicanalytics.com https://*.google-analytics.com https://*.googletagmanager.com https://*.googlesyndication.com https://*.googletagservices.com https://*.adtrafficquality.google https://*.doubleclick.net https://*.google.com https://*.google.it https://*.googleusercontent.com https://*.gstatic.com https://*.adnxs.com https://*.amazon-adsystem.com https://*.criteo.com https://*.criteo.net https://*.pubmatic.com https://*.rubiconproject.com https://*.openx.net https://*.casalemedia.com https://images-api.printify.com https://images.printify.com https://gta6.fbritoferreira.com https://fbritoferreira.github.io https://images.unsplash.com https://i.pravatar.cc https://ui-avatars.com https://*.githubusercontent.com https://*.tile.openstreetmap.org https://img.youtube.com https://*.ytimg.com https://*.tiktokcdn.com https://*.tiktokcdn-eu.com https://*.tiktok.com https://*.cdninstagram.com https://*.fbcdn.net https://*.instagram.com; media-src 'self' data: blob: https://*.tiktokcdn.com https://*.tiktokcdn-eu.com https://*.tiktok.com https://*.googlevideo.com; connect-src 'self' data: blob: https://*.gatekeeperconsent.com https://*.ezojs.com https://*.ezoic.net https://*.ezoic.com https://ezoicanalytics.com https://*.ezoicanalytics.com https://challenges.cloudflare.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.googlesyndication.com https://*.googletagservices.com https://*.doubleclick.net https://*.google.com https://*.adtrafficquality.google https://cloudflareinsights.com https://*.adnxs.com https://*.amazon-adsystem.com https://*.criteo.com https://*.criteo.net https://*.pubmatic.com https://*.rubiconproject.com https://*.openx.net https://*.casalemedia.com https://*.id5-sync.com https://*.indexww.com; worker-src 'self' blob:; frame-src 'self' https://*.gatekeeperconsent.com https://*.ezojs.com https://*.ezoic.net https://*.ezoic.com https://map.vicecityhub.eu https://challenges.cloudflare.com https://*.googletagmanager.com https://*.doubleclick.net https://*.googlesyndication.com https://*.googletagservices.com https://*.adtrafficquality.google https://*.google.com https://*.adnxs.com https://*.amazon-adsystem.com https://*.criteo.com https://*.criteo.net https://*.pubmatic.com https://*.rubiconproject.com https://*.openx.net https://*.casalemedia.com https://*.tiktok.com https://www.youtube.com https://www.youtube-nocookie.com https://*.instagram.com; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; upgrade-insecure-requests;";

const STRICT_PERMISSIONS = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), autoplay=(self), accelerometer=(), gyroscope=(), magnetometer=(), fullscreen=(self)';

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

  let decodedPathname = reqUrl.pathname;
  try {
    decodedPathname = decodeURIComponent(reqUrl.pathname);
  } catch (e) {
    return new Response('Bad Request', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  const cleanPathname = decodedPathname.replace(/\/{2,}/g, '/');
  const normPath = cleanPathname.toLowerCase().replace(/\/+$/, '');

  if (/^\/(\.git|\.env)/i.test(cleanPathname)) {
    return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  const origin = request.headers.get('Origin') || '';
  const isAllowedOrigin = checkAllowedOrigin(origin);

  const contentLength = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (contentLength > 2097152 && (normPath === '/api' || normPath.startsWith('/api/'))) {
    return new Response(JSON.stringify({ error: 'Payload too large (max 2MB per chunk)' }), {
      status: 413,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  const isExternalWebhook = normPath === '/api/discord-bot' || normPath === '/api/plates/webhook';
  if (!isExternalWebhook && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method)) {
    const hasExplicitAllowedOrigin = Boolean(origin && checkAllowedOrigin(origin));
    if ((origin && !hasExplicitAllowedOrigin) || (secFetchSite === 'cross-site' && !hasExplicitAllowedOrigin)) {
      return new Response(JSON.stringify({ error: 'Forbidden cross-origin request' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    }
  }

  if (request.method === 'OPTIONS') {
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
  const isSecretPreviewEntry = !isShopSubdomain && normPath === SECRET_SHOP_PATH;
  const isViStoreOAuthStart = normPath === '/api/auth/google/login' && (reqUrl.searchParams.get('app') || '').toLowerCase() === 'vistore';
  const needsAdminCheck =
    normPath === '/admin' ||
    normPath === '/admin.html' ||
    normPath === '/guesser-admin' ||
    normPath === '/guesser-admin.html' ||
    normPath === '/plates/admin' ||
    normPath === '/plates/admin.html' ||
    isSecretPreviewEntry ||
    (STORE_PRELAUNCH_LOCK && isViStoreOAuthStart) ||
    (STORE_PRELAUNCH_LOCK && hasPreviewAccess(request) && (normPath === '/plates' || normPath === '/plates.html' || normPath.startsWith('/plates/') || normPath.startsWith('/api/plates/')));

  let isAdmin = false;
  if (needsAdminCheck) {
    const authUser = await getAuthenticatedUser(request, context.env);
    const isAdminEmail = Boolean(
      authUser &&
      authUser.google_id &&
      context.env?.ADMIN_EMAIL &&
      authUser.email &&
      authUser.email.toLowerCase() === context.env.ADMIN_EMAIL.trim().toLowerCase()
    );
    isAdmin = Boolean(authUser && (authUser.role === 'admin' || isAdminEmail));
  }

  if (
    normPath === '/admin' ||
    normPath === '/admin.html' ||
    normPath === '/guesser-admin' ||
    normPath === '/guesser-admin.html' ||
    normPath === '/plates/admin' ||
    normPath === '/plates/admin.html'
  ) {
    if (!isAdmin) {
      if (normPath.startsWith('/plates/')) {
        if (context.env && context.env.ASSETS) {
          const nf = await context.env.ASSETS.fetch(new Request(new URL('/404.html', reqUrl.origin), { method: 'GET' }));
          const nfHeaders = new Headers(nf.headers);
          nfHeaders.set('Cache-Control', 'no-store');
          nfHeaders.set('X-Robots-Tag', 'noindex, nofollow');
          nfHeaders.set('X-Content-Type-Options', 'nosniff');
          nfHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
          return new Response(nf.body, { status: 404, headers: nfHeaders });
        }
        return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      return Response.redirect(`${reqUrl.origin}/hp`, 302);
    }
  }

  if (isSecretPreviewEntry && !isAdmin) {
    return Response.redirect('https://shop.vicecityhub.eu/', 302);
  }

  const previewUnlocked = isAdmin && (isSecretPreviewEntry || hasPreviewAccess(request));

  if (STORE_PRELAUNCH_LOCK && !previewUnlocked) {
    if (isViStoreOAuthStart) {
      return Response.redirect('https://shop.vicecityhub.eu/', 302);
    }
    const isPlatesAdminPath = normPath === '/plates/admin' || normPath === '/plates/admin.html';
    const isPublicPlatesPage = !isShopSubdomain && (normPath === '/plates' || normPath === '/plates.html' || (normPath.startsWith('/plates/') && !isPlatesAdminPath));
    if (isPublicPlatesPage) {
      const legalMatch = normPath.match(/^\/plates\/(contact|terms|privacy|cookies)(?:\.html)?$/);
      if (legalMatch) {
        return Response.redirect(`https://shop.vicecityhub.eu/${legalMatch[1]}`, 301);
      }
      return Response.redirect('https://shop.vicecityhub.eu/', 302);
    }
    const isAllowedPrelaunchApi =
      normPath === '/api/plates/waitlist' ||
      normPath === '/api/plates/feedback' ||
      normPath === '/api/plates/admin' ||
      normPath === '/api/plates/webhook';
    if (normPath.startsWith('/api/plates/') && !isAllowedPrelaunchApi) {
      return new Response(JSON.stringify({ ok: false, error: 'Store is launching soon. Join the waitlist at https://shop.vicecityhub.eu/' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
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
      '  <url><loc>https://shop.vicecityhub.eu/</loc><lastmod>2026-12-26</lastmod></url>',
      '  <url><loc>https://shop.vicecityhub.eu/contact</loc><lastmod>2026-12-26</lastmod></url>',
      '  <url><loc>https://shop.vicecityhub.eu/terms</loc><lastmod>2026-12-26</lastmod></url>',
      '  <url><loc>https://shop.vicecityhub.eu/privacy</loc><lastmod>2026-12-26</lastmod></url>',
      '  <url><loc>https://shop.vicecityhub.eu/cookies</loc><lastmod>2026-12-26</lastmod></url>',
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

  const isEmbeddableWidget = (normPath === '/can-i-run-it' || normPath === '/can-i-run-it.html') && reqUrl.searchParams.get('embed') === '1';

  newHeaders.set('X-Content-Type-Options', 'nosniff');
  newHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  if (!isEmbeddableWidget && !isDiscordActivity) {
    newHeaders.set('X-Frame-Options', 'SAMEORIGIN');
  } else {
    newHeaders.delete('X-Frame-Options');
  }
  newHeaders.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  newHeaders.set('Cross-Origin-Resource-Policy', (normPath === '/api' || normPath.startsWith('/api/')) ? 'same-origin' : 'cross-origin');
  newHeaders.set('X-Permitted-Cross-Domain-Policies', 'none');
  newHeaders.set('X-DNS-Prefetch-Control', 'on');
  newHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  newHeaders.set('Permissions-Policy', STRICT_PERMISSIONS);
  if (normPath !== '/api/media' && !normPath.startsWith('/api/media/')) {
    let cspValue = STRICT_CSP;
    if (isEmbeddableWidget) {
      cspValue = STRICT_CSP.replace("frame-ancestors 'self';", "frame-ancestors https:;");
    } else if (isDiscordActivity) {
      cspValue = STRICT_CSP.replace(
        "frame-ancestors 'self';",
        "frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com;"
      );
    }
    newHeaders.set('Content-Security-Policy', cspValue);
  }

  const isSensitiveNoStorePath =
    normPath === '/plates/admin' ||
    normPath === '/plates/admin.html' ||
    normPath === '/login' ||
    normPath === '/login.html' ||
    normPath === '/admin' ||
    normPath === '/admin.html' ||
    normPath === '/guesser-admin' ||
    normPath === '/guesser-admin.html';

  if (isSecretPreviewEntry) {
    newHeaders.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    newHeaders.set('Cache-Control', 'no-store');
    newHeaders.append('Set-Cookie', `vistore_preview=${PREVIEW_COOKIE_TOKEN}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`);
  } else if (isSensitiveNoStorePath) {
    newHeaders.set('Cache-Control', 'no-store');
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
