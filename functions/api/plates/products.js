import {
  printifyFetch,
  resolveShopId,
  normalizeProduct,
  resolveShippingConfig,
  PLATE_PRICE_CENTS,
  PLATE_CURRENCY
} from './_printify.js';
import { getAuthenticatedUser } from '../_turso.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const cfCountry = String(request.cf?.country || '').toUpperCase();
  const shipCfg = resolveShippingConfig(cfCountry);
  const cacheUrl = new URL(request.url);
  let bypassCache = false;
  if (cacheUrl.searchParams.get('fresh') === '1') {
    const authUser = await getAuthenticatedUser(request, env).catch(() => null);
    const adminEmail = (env?.ADMIN_EMAIL || '').trim().toLowerCase();
    const isAdmin = Boolean(authUser && (authUser.role === 'admin' || (adminEmail && authUser.email && authUser.email.toLowerCase() === adminEmail)));
    bypassCache = isAdmin;
  }
  cacheUrl.search = `?v=43&z=${shipCfg.zone}`;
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
    'Cache-Control': 'public, max-age=60, s-maxage=60',
    'Vary': 'CF-IPCountry'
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
      shippingZone: shipCfg.zone,
      shippingCents: shipCfg.shippingCents,
      freeShippingThresholdCents: shipCfg.freeThresholdCents,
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
