import {
  printifyFetch,
  resolveShopId,
  normalizeProduct,
  PLATE_PRICE_CENTS,
  PLATE_CURRENCY
} from './_printify.js';
import { getViStoreUser } from './_auth.js';

const ALLOWED_COUNTRIES = [
  'US', 'CA', 'GB', 'IT', 'DE', 'FR', 'ES', 'NL', 'BE', 'AT',
  'PT', 'IE', 'PL', 'SE', 'DK', 'FI', 'CH', 'NO', 'CZ', 'GR',
  'RO', 'HU', 'AU', 'NZ'
];

const ALLOWED_ORIGINS = new Set([
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu',
  'http://localhost:8788',
  'http://127.0.0.1:8788'
]);

function resolveSafeOrigin(requestUrl) {
  try {
    const parsed = new URL(requestUrl);
    if (ALLOWED_ORIGINS.has(parsed.origin)) return parsed.origin;
  } catch (e) {}
  return 'https://vicecityhub.eu';
}

function splitMetaChunks(str, maxLen = 460) {
  const chunks = [];
  for (let i = 0; i < str.length; i += maxLen) {
    chunks.push(str.slice(i, i + maxLen));
  }
  return chunks;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };

  const storeUser = await getViStoreUser(request, env);
  if (!storeUser || !storeUser.email) {
    return new Response(JSON.stringify({
      ok: false,
      requireAuth: true,
      error: 'Please create an account or sign in before checkout.'
    }), {
      status: 401,
      headers: jsonHeaders
    });
  }

  const stripeKey = (env.STRIPE_SECRET_KEY || '').trim();
  if (!stripeKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Checkout is not configured yet' }), {
      status: 503,
      headers: jsonHeaders
    });
  }

  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return new Response(JSON.stringify({ ok: false, error: 'Unsupported content type' }), {
      status: 415,
      headers: jsonHeaders
    });
  }

  const rawText = await request.text();
  if (!rawText || rawText.length > 32768) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid request size' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  let rawItems = [];
  if (Array.isArray(body?.items) && body.items.length > 0) {
    rawItems = body.items.slice(0, 20);
  } else if (body?.productId) {
    rawItems = [{ productId: body.productId, quantity: body.quantity }];
  }

  const mergedMap = new Map();
  for (const item of rawItems) {
    const pid = String(item?.productId || '').trim();
    const qty = parseInt(item?.quantity, 10);
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(pid) || !Number.isFinite(qty) || qty < 1) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid cart items' }), {
        status: 400,
        headers: jsonHeaders
      });
    }
    const prev = mergedMap.get(pid) || 0;
    mergedMap.set(pid, Math.min(10, prev + Math.min(10, qty)));
  }

  if (mergedMap.size === 0 || mergedMap.size > 20) {
    return new Response(JSON.stringify({ ok: false, error: 'Cart is empty or exceeds 20 distinct plates' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const totalQty = Array.from(mergedMap.values()).reduce((sum, q) => sum + q, 0);
  if (totalQty < 1 || totalQty > 30) {
    return new Response(JSON.stringify({ ok: false, error: 'Maximum 30 plates per order' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const rawIdemKey = String(body?.idempotencyKey || '').trim();
  const safeIdemKey = /^[a-zA-Z0-9_-]{12,64}$/.test(rawIdemKey) ? `vcp_${rawIdemKey}` : '';

  try {
    const shopId = await resolveShopId(env);
    const catalogPayload = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/products.json?limit=50`);
    const rawCatalog = Array.isArray(catalogPayload?.data) ? catalogPayload.data : (Array.isArray(catalogPayload) ? catalogPayload : []);
    const catalogMap = new Map();
    for (const rawP of rawCatalog) {
      const norm = normalizeProduct(rawP);
      if (norm.id) catalogMap.set(norm.id, norm);
    }

    const verifiedItems = [];
    for (const [productId, quantity] of mergedMap.entries()) {
      let product = catalogMap.get(productId);
      if (!product) {
        const rawSingle = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/products/${encodeURIComponent(productId)}.json`);
        product = normalizeProduct(rawSingle);
      }
      if (!product || !product.variantId || !product.visible) {
        return new Response(JSON.stringify({ ok: false, error: 'One or more products are currently unavailable' }), {
          status: 400,
          headers: jsonHeaders
        });
      }
      verifiedItems.push({
        productId: product.id,
        variantId: product.variantId,
        title: product.title,
        image: product.remoteImage || (product.image && product.image.startsWith('/') ? `https://vicecityhub.eu${product.image}` : product.image),
        quantity
      });
    }

    const origin = resolveSafeOrigin(request.url);
    const params = new URLSearchParams();
    params.set('mode', 'payment');
    params.set('success_url', `${origin}/plates/thank-you?session_id={CHECKOUT_SESSION_ID}`);
    params.set('cancel_url', `${origin}/plates?order=cancelled`);
    params.set('phone_number_collection[enabled]', 'true');
    params.set('billing_address_collection', 'auto');
    params.set('customer_email', storeUser.email);

    ALLOWED_COUNTRIES.forEach((c, idx) => {
      params.set(`shipping_address_collection[allowed_countries][${idx}]`, c);
    });

    verifiedItems.forEach((item, idx) => {
      params.set(`line_items[${idx}][quantity]`, String(item.quantity));
      params.set(`line_items[${idx}][price_data][currency]`, PLATE_CURRENCY);
      params.set(`line_items[${idx}][price_data][unit_amount]`, String(PLATE_PRICE_CENTS));
      params.set(`line_items[${idx}][price_data][product_data][name]`, item.title);
      params.set(`line_items[${idx}][price_data][product_data][description]`, '11.8" x 6.1" Matte Aluminum Novelty Plate');
      if (item.image && /^https:\/\//i.test(item.image)) {
        params.set(`line_items[${idx}][price_data][product_data][images][0]`, item.image);
      }
    });

    params.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount');
    params.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', '0');
    params.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', PLATE_CURRENCY);
    params.set('shipping_options[0][shipping_rate_data][display_name]', 'Free Tracked Shipping');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][minimum][unit]', 'business_day');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][minimum][value]', '7');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][maximum][unit]', 'business_day');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][maximum][value]', '15');

    const packedItems = verifiedItems.map(i => `${i.productId}:${i.variantId}:${i.quantity}`).join('|');
    const itemChunks = splitMetaChunks(packedItems, 460);
    params.set('metadata[printify_shop_id]', shopId);
    params.set('metadata[printify_items_chunks]', String(itemChunks.length));
    itemChunks.forEach((chunk, idx) => {
      params.set(`metadata[printify_items_${idx}]`, chunk);
    });

    const packedTitles = verifiedItems.map(i => i.title.replace(/\|/g, ' ').slice(0, 32)).join('|');
    const titleChunks = splitMetaChunks(packedTitles, 460);
    params.set('metadata[plate_titles_chunks]', String(titleChunks.length));
    titleChunks.forEach((chunk, idx) => {
      params.set(`metadata[plate_titles_${idx}]`, chunk);
    });

    const stripeHeaders = {
      'Authorization': `Bearer ${stripeKey}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    };
    if (safeIdemKey) {
      stripeHeaders['Idempotency-Key'] = safeIdemKey;
    }

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: stripeHeaders,
      body: params.toString()
    });

    const stripeData = await stripeRes.json();
    if (!stripeRes.ok || !stripeData?.url) {
      return new Response(JSON.stringify({ ok: false, error: 'Unable to start checkout session' }), {
        status: 502,
        headers: jsonHeaders
      });
    }

    return new Response(JSON.stringify({ ok: true, url: stripeData.url }), {
      status: 200,
      headers: jsonHeaders
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Checkout initialization failed' }), {
      status: 500,
      headers: jsonHeaders
    });
  }
}
