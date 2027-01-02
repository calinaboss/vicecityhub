const TILE_PATH_RE = /^(night|day)\/([0-5])\/([0-5]),(\d{1,2}),(\d{1,2})\.webp$/;
const MAX_TILE_BYTES = 1048576;

function isWebpMagic(bytes) {
  return bytes && bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { 'X-Content-Type-Options': 'nosniff' } });
  }

  const reqUrl = new URL(request.url);
  const raw = (reqUrl.searchParams.get('p') || '').trim();
  const match = raw.match(TILE_PATH_RE);
  if (!match || match[2] !== match[3]) {
    return new Response('Invalid tile path', { status: 400, headers: { 'X-Content-Type-Options': 'nosniff' } });
  }

  const upstream = `https://gta6.fbritoferreira.com/tiles/${raw}`;
  try {
    const res = await fetch(upstream, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
      cf: { cacheEverything: true, cacheTtl: 604800 }
    });
    if (res.status >= 300 && res.status < 400) {
      return new Response('Upstream redirect rejected', {
        status: 502,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
      });
    }
    if (!res.ok) {
      return new Response(null, {
        status: res.status === 404 ? 404 : 502,
        headers: { 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' }
      });
    }
    const cl = parseInt(res.headers.get('Content-Length') || '0', 10);
    if (cl > MAX_TILE_BYTES) {
      return new Response('Upstream tile too large', {
        status: 502,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
      });
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > MAX_TILE_BYTES || !isWebpMagic(buf)) {
      return new Response('Invalid upstream tile payload', {
        status: 502,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
      });
    }
    return new Response(request.method === 'HEAD' ? null : buf, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Content-Security-Policy': "default-src 'none'",
        'Cache-Control': 'public, max-age=604800, immutable',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (e) {
    return new Response('Tile fetch failed', { status: 502, headers: { 'X-Content-Type-Options': 'nosniff' } });
  }
}
