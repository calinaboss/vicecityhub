import {
  printifyFetch,
  resolveShopId,
  normalizeProduct,
  PLATE_PRICE_CENTS,
  PLATE_SHIPPING_CENTS,
  PLATE_CURRENCY
} from './_printify.js';

export async function onRequestGet(context) {
  const { env } = context;
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=180'
  };

  try {
    const shopId = await resolveShopId(env);
    const payload = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/products.json?limit=50`);
    const rawList = Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload) ? payload : []);
    const products = rawList
      .map(normalizeProduct)
      .filter(p => p.visible && p.variantId && p.image);

    return new Response(JSON.stringify({
      ok: true,
      currency: PLATE_CURRENCY,
      priceCents: PLATE_PRICE_CENTS,
      shippingCents: PLATE_SHIPPING_CENTS,
      count: products.length,
      products
    }), { status: 200, headers });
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

