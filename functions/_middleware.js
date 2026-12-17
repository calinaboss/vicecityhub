import { onRequest as serveDynamicSitemap } from './api/sitemap.js';
import { getAuthenticatedUser } from './api/_turso.js';

const ALLOWED_ORIGINS = [
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu',
  'https://map.vicecityhub.eu'
];

const STRICT_CSP = "default-src 'self'; script-src 'self' https://cmp.inmobi.com https://*.inmobi.com https://cdnjs.cloudflare.com https://www.googletagmanager.com https://challenges.cloudflare.com https://pagead2.googlesyndication.com https://tpc.googlesyndication.com https://static.cloudflareinsights.com https://ep2.adtrafficquality.google; style-src 'self' 'unsafe-inline' https://cmp.inmobi.com https://*.inmobi.com https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; img-src 'self' data: blob: https://cmp.inmobi.com https://*.inmobi.com https://www.google-analytics.com https://*.google-analytics.com https://*.googletagmanager.com https://pagead2.googlesyndication.com https://tpc.googlesyndication.com https://ep1.adtrafficquality.google https://*.doubleclick.net https://*.google.com https://*.googleusercontent.com https://gta6.fbritoferreira.com https://fbritoferreira.github.io https://images.unsplash.com https://i.pravatar.cc https://ui-avatars.com https://raw.githubusercontent.com https://*.tile.openstreetmap.org https://*.githubusercontent.com https://img.youtube.com https://*.ytimg.com https://*.tiktokcdn.com https://*.tiktokcdn-eu.com https://*.tiktok.com https://*.cdninstagram.com https://*.fbcdn.net https://*.instagram.com https://instagram.com; media-src 'self' data: blob: https://*.tiktokcdn.com https://*.tiktokcdn-eu.com https://*.tiktok.com https://*.googlevideo.com; connect-src 'self' data: blob: https://cmp.inmobi.com https://*.inmobi.com https://challenges.cloudflare.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://*.googletagmanager.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://stats.g.doubleclick.net https://www.google.com https://ep1.adtrafficquality.google https://cloudflareinsights.com; worker-src 'self' blob:; frame-src 'self' https://cmp.inmobi.com https://*.inmobi.com https://map.vicecityhub.eu https://challenges.cloudflare.com https://www.googletagmanager.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://tpc.googlesyndication.com https://ep2.adtrafficquality.google https://www.google.com https://www.tiktok.com https://*.tiktok.com https://www.youtube.com https://www.youtube-nocookie.com https://*.instagram.com https://instagram.com; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; upgrade-insecure-requests;";

const STRICT_PERMISSIONS = 'camera=(),microphone=(),geolocation=(),payment=(),usb=(),autoplay=*,accelerometer=*,gyroscope=*,magnetometer=(),fullscreen=*';

function checkAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'https:') {
      if (host === 'vicecityhub.eu' || host.endsWith('.vicecityhub.eu')) return true;
      if (host === 'vicecityhub.pages.dev' || host.endsWith('.vicecityhub.pages.dev')) return true;
    }
  } catch (e) {
    return false;
  }
  return false;
}

export async function onRequest(context) {
  const { request } = context;
  const reqUrl = new URL(request.url);

  if (/^\/(\.git|\.env)/i.test(reqUrl.pathname)) {
    return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }

  const origin = request.headers.get('Origin') || '';
  const isAllowedOrigin = checkAllowedOrigin(origin);

  const contentLength = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (contentLength > 2097152 && reqUrl.pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ error: 'Payload too large (max 2MB per chunk)' }), {
      status: 413,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  const secFetchSite = request.headers.get('Sec-Fetch-Site') || '';
  const isDiscordWebhook = reqUrl.pathname === '/api/discord-bot';
  if (!isDiscordWebhook && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method)) {
    if ((origin && !isAllowedOrigin) || (secFetchSite === 'cross-site' && !isAllowedOrigin)) {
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
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-CSRF-Token',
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

  const normPath = reqUrl.pathname.toLowerCase().replace(/\/+$/, '');
  if (
    normPath === '/admin' ||
    normPath === '/admin.html' ||
    normPath === '/guesser-admin' ||
    normPath === '/guesser-admin.html'
  ) {
    const authUser = await getAuthenticatedUser(request, context.env);
    const isAdminEmail = Boolean(
      authUser &&
      context.env?.ADMIN_EMAIL &&
      authUser.email &&
      authUser.email.toLowerCase() === context.env.ADMIN_EMAIL.trim().toLowerCase()
    );
    const isAdmin = Boolean(authUser && (authUser.role === 'admin' || isAdminEmail));
    if (!isAdmin) {
      return Response.redirect(`${reqUrl.origin}/hp`, 302);
    }
  }

  const isDiscordActivityRoot = (reqUrl.pathname === '/' || reqUrl.pathname === '/index.html') && reqUrl.searchParams.has('frame_id');
  const isDiscordActivity = isDiscordActivityRoot || normPath === '/discord-activity' || normPath === '/discord-activity.html';

  let response;
  if (reqUrl.pathname === '/sitemap.xml') {
    response = await serveDynamicSitemap(context);
  } else if (isDiscordActivityRoot && context.env && context.env.ASSETS) {
    response = await context.env.ASSETS.fetch(new Request(new URL('/discord-activity.html', reqUrl.origin), request));
  } else {
    response = await context.next();
  }
  const newHeaders = new Headers(response.headers);

  const isEmbeddableWidget = reqUrl.pathname === '/can-i-run-it.html' && reqUrl.searchParams.get('embed') === '1';

  newHeaders.set('X-Content-Type-Options', 'nosniff');
  newHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  if (!isEmbeddableWidget && !isDiscordActivity) {
    newHeaders.set('X-Frame-Options', 'SAMEORIGIN');
  } else {
    newHeaders.delete('X-Frame-Options');
  }
  newHeaders.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  newHeaders.set('Cross-Origin-Resource-Policy', 'cross-origin');
  newHeaders.set('X-Permitted-Cross-Domain-Policies', 'none');
  newHeaders.set('X-DNS-Prefetch-Control', 'on');
  newHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  newHeaders.set('Permissions-Policy', STRICT_PERMISSIONS);
  if (!reqUrl.pathname.startsWith('/api/media')) {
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

  if (reqUrl.pathname.startsWith('/api/')) {
    if (origin && isAllowedOrigin) {
      newHeaders.set('Access-Control-Allow-Origin', origin);
      newHeaders.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      newHeaders.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token');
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
