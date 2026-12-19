import {
  isTursoConfigured,
  runTursoSql,
  ensureTursoSchema
} from './_turso.js';

const DEFAULT_AVATAR = '/assets/brand/favicon-64x64.webp';

function redirectDefault(requestUrl) {
  return Response.redirect(new URL(DEFAULT_AVATAR, requestUrl).toString(), 302);
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 });
  }

  try {
    const url = new URL(request.url);
    const username = (url.searchParams.get('u') || '').trim();
    if (!username || !/^[a-zA-Z0-9._-]{1,40}$/.test(username)) {
      return redirectDefault(request.url);
    }

    if (!isTursoConfigured(env)) {
      return redirectDefault(request.url);
    }

    await ensureTursoSchema(env);
    const { rows } = await runTursoSql(
      env,
      `SELECT avatar_url FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1`,
      [username]
    );

    const raw = rows && rows[0] ? String(rows[0].avatar_url || '').trim() : '';
    const m = raw.match(/^data:image\/(webp|jpeg|jpg|png);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!m) {
      return redirectDefault(request.url);
    }

    const subtype = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase();
    const b64 = m[2].replace(/\s+/g, '');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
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
    return redirectDefault(request.url);
  }
}
