import {
  getClientIp,
  sha256Hex,
  checkRateLimit,
  isTursoConfigured,
  runTursoSql,
  ensureTursoSchema
} from './_turso.js';

const DEFAULT_AVATAR = '/assets/brand/favicon-64x64.webp';
const MAX_AVATAR_B64_CHARS = 140000;

function redirectDefault() {
  return new Response(null, {
    status: 302,
    headers: {
      'Location': DEFAULT_AVATAR,
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function hasValidImageMagic(subtype, bytes) {
  if (!bytes || bytes.length < 12) return false;
  if (subtype === 'webp') {
    return bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
           bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  }
  if (subtype === 'jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (subtype === 'png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
           bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  }
  return false;
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { 'X-Content-Type-Options': 'nosniff' } });
  }

  try {
    const ipHash = await sha256Hex(getClientIp(request));
    const allowed = await checkRateLimit(env, `avatar_get_${ipHash}`, 90, 60000, false);
    if (!allowed) {
      return new Response('Too many requests', { status: 429, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
    }

    const url = new URL(request.url);
    const username = (url.searchParams.get('u') || '').trim();
    if (!username || !/^[a-zA-Z0-9._-]{1,40}$/.test(username)) {
      return redirectDefault();
    }

    if (!isTursoConfigured(env)) {
      return redirectDefault();
    }

    await ensureTursoSchema(env);
    const { rows } = await runTursoSql(
      env,
      `SELECT avatar_url FROM users WHERE LOWER(username) = LOWER(?) AND is_banned = 0 LIMIT 1`,
      [username]
    );

    const raw = rows && rows[0] ? String(rows[0].avatar_url || '').trim() : '';
    const m = raw.match(/^data:image\/(webp|jpeg|jpg|png);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!m) {
      return redirectDefault();
    }

    const subtype = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase();
    const b64 = m[2].replace(/\s+/g, '');
    if (b64.length > MAX_AVATAR_B64_CHARS) {
      return redirectDefault();
    }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }

    if (!hasValidImageMagic(subtype, bytes)) {
      return redirectDefault();
    }

    return new Response(request.method === 'HEAD' ? null : bytes, {
      status: 200,
      headers: {
        'Content-Type': `image/${subtype}`,
        'Content-Disposition': 'inline',
        'Content-Security-Policy': "default-src 'none'",
        'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (e) {
    return redirectDefault();
  }
}
