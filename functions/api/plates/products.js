import {
  printifyFetch,
  resolveShopId,
  normalizeProduct,
  PLATE_PRICE_CENTS,
  FLAT_SHIPPING_CENTS,
  FREE_SHIPPING_THRESHOLD_CENTS,
  PLATE_CURRENCY
} from './_printify.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const cacheUrl = new URL(request.url);
  const bypassCache = cacheUrl.searchParams.get('fresh') === '1';
  cacheUrl.search = '?v=35';
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });
  const cache = caches.default;

  if (!bypassCache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=120'
  };

  try {
    const shopId = await resolveShopId(env);
    const payload = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/products.json?limit=50`);
    const rawList = Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload) ? payload : []);
    const products = rawList
      .map(normalizeProduct)
      .filter(p => p.visible && (p.variantId || p.inStock === false) && p.image);

    const response = new Response(JSON.stringify({
      ok: true,
      currency: PLATE_CURRENCY,
      priceCents: PLATE_PRICE_CENTS,
      shippingCents: FLAT_SHIPPING_CENTS,
      freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
      count: products.length,
      products
    }), { status: 200, headers });

    context.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  } catch (err) {
    return new Response(JSON.stringify({
      ok: false,
      error: 'Unable to load products right now'
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
}
