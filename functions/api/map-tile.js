const TILE_PATH_RE = /^(night|day)\/([0-5])\/([0-5]),(\d{1,2}),(\d{1,2})\.webp$/;

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const reqUrl = new URL(request.url);
  const raw = (reqUrl.searchParams.get('p') || '').trim();
  if (!TILE_PATH_RE.test(raw)) {
    return new Response('Invalid tile path', { status: 400 });
  }

  const upstream = `https://gta6.fbritoferreira.com/tiles/${raw}`;
  try {
    const res = await fetch(upstream, {
      cf: { cacheEverything: true, cacheTtl: 604800 }
    });
    if (!res.ok) {
      return new Response(null, {
        status: res.status === 404 ? 404 : 502,
        headers: { 'Cache-Control': 'public, max-age=300' }
      });
    }
    return new Response(res.body, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=604800, immutable',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (e) {
    return new Response('Tile fetch failed', { status: 502 });
  }
}
