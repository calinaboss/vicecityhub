import {
  printifyFetch,
  resolveShopId,
  normalizeProduct,
  PLATE_PRICE_CENTS,
  PLATE_SHIPPING_CENTS,
  PLATE_CURRENCY
} from './_printify.js';

const ALLOWED_COUNTRIES = [
  'US', 'CA', 'GB', 'IT', 'DE', 'FR', 'ES', 'NL', 'BE', 'AT',
  'PT', 'IE', 'PL', 'SE', 'DK', 'FI', 'CH', 'NO', 'CZ', 'GR',
  'RO', 'HU', 'AU', 'NZ'
];

export async function onRequestPost(context) {
  const { request, env } = context;
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };

  const stripeKey = (env.STRIPE_SECRET_KEY || '').trim();
  if (!stripeKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Checkout is not configured yet' }), {
      status: 503,
      headers: jsonHeaders
    });
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const productId = String(body?.productId || '').trim();
  const quantity = Math.max(1, Math.min(10, parseInt(body?.quantity, 10) || 1));

  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(productId)) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid product ID' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  try {
    const shopId = await resolveShopId(env);
    const rawProduct = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/products/${encodeURIComponent(productId)}.json`);
    const product = normalizeProduct(rawProduct);
    if (!product.variantId) {
      return new Response(JSON.stringify({ ok: false, error: 'Product variant unavailable' }), {
        status: 400,
        headers: jsonHeaders
      });
    }

    const origin = new URL(request.url).origin;
    const params = new URLSearchParams();
    params.set('mode', 'payment');
    params.set('success_url', `${origin}/plates?order=success&session_id={CHECKOUT_SESSION_ID}`);
    params.set('cancel_url', `${origin}/plates?order=cancelled`);
    params.set('phone_number_collection[enabled]', 'true');

    ALLOWED_COUNTRIES.forEach((c, idx) => {
      params.set(`shipping_address_collection[allowed_countries][${idx}]`, c);
    });

    params.set('line_items[0][quantity]', String(quantity));
    params.set('line_items[0][price_data][currency]', PLATE_CURRENCY);
    params.set('line_items[0][price_data][unit_amount]', String(PLATE_PRICE_CENTS));
    params.set('line_items[0][price_data][product_data][name]', product.title);
    params.set('line_items[0][price_data][product_data][description]', '12" x 6" Aluminum Novelty Wall/Desk Plate');
    if (product.image) {
      params.set('line_items[0][price_data][product_data][images][0]', product.image);
    }

    params.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount');
    params.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', String(PLATE_SHIPPING_CENTS));
    params.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', PLATE_CURRENCY);
    params.set('shipping_options[0][shipping_rate_data][display_name]', 'Standard Tracked Shipping');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][minimum][unit]', 'business_day');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][minimum][value]', '5');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][maximum][unit]', 'business_day');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][maximum][value]', '10');

    params.set('metadata[printify_shop_id]', shopId);
    params.set('metadata[printify_product_id]', product.id);
    params.set('metadata[printify_variant_id]', String(product.variantId));
    params.set('metadata[quantity]', String(quantity));

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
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
