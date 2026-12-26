import {
  printifyFetch,
  resolveShopId,
  normalizeProduct,
  resolveShippingConfig,
  PLATE_PRICE_CENTS,
  PLATE_CURRENCY
} from './_printify.js';
import { getViStoreUser, checkAuthRateLimit, canonicalizeEmail } from './_auth.js';
import { runTursoSql, generateUuid, sha256Hex } from '../_turso.js';

const PROMO_DROP5_CODE = 'DROP5';
const PROMO_DROP5_STRIPE_COUPON = 'VISTORE_DROP5';
const PROMO_DROP5_DISCOUNT_CENTS = 500;
const PROMO_DROP5_MIN_QTY = 2;
const PROMO_DROP5_MIN_SUBTOTAL_CENTS = 4500;

let promoTableReady = false;
async function ensurePromoTable(env) {
  if (promoTableReady) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS vistore_promo_redemptions (
      id TEXT PRIMARY KEY,
      promo_code TEXT NOT NULL,
      email_lower TEXT NOT NULL,
      stripe_session_id TEXT,
      status TEXT DEFAULT 'redeemed',
      expires_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(promo_code, email_lower)
    )`
  );
  try {
    await runTursoSql(env, `ALTER TABLE vistore_promo_redemptions ADD COLUMN status TEXT DEFAULT 'redeemed'`);
  } catch (e) {}
  try {
    await runTursoSql(env, `ALTER TABLE vistore_promo_redemptions ADD COLUMN expires_at TEXT`);
  } catch (e) {}
  promoTableReady = true;
}

async function ensureStripeDrop5Coupon(stripeKey) {
  const cParams = new URLSearchParams();
  cParams.set('id', PROMO_DROP5_STRIPE_COUPON);
  cParams.set('amount_off', String(PROMO_DROP5_DISCOUNT_CENTS));
  cParams.set('currency', PLATE_CURRENCY);
  cParams.set('duration', 'once');
  cParams.set('name', 'DROP5 (-$5 on 2+ Items)');
  const res = await fetch('https://api.stripe.com/v1/coupons', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${stripeKey}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    signal: AbortSignal.timeout(8000),
    body: cParams.toString()
  });
  if (res.ok) return true;
  const errData = await res.json().catch(() => ({}));
  const msg = String(errData?.error?.message || '').toLowerCase();
  if (errData?.error?.code === 'resource_already_exists' || msg.includes('already exists')) {
    return true;
  }
  return false;
}

function isSameOrigin(request) {
  const origin = (request.headers.get('Origin') || '').trim();
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch (e) {
    return false;
  }
}

const ALLOWED_COUNTRIES = [
  'US', 'CA', 'GB', 'IT', 'DE', 'FR', 'ES', 'NL', 'BE', 'AT',
  'PT', 'IE', 'PL', 'SE', 'DK', 'FI', 'CH', 'NO', 'CZ', 'GR',
  'RO', 'HU', 'AU', 'NZ'
];

const ALLOWED_ORIGINS = new Set([
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu'
]);

const LOCAL_ALLOWED_ORIGINS = new Set([
  'http://localhost:8788',
  'http://127.0.0.1:8788'
]);

function resolveSafeOrigin(requestUrl) {
  try {
    const parsed = new URL(requestUrl);
    if (ALLOWED_ORIGINS.has(parsed.origin)) return parsed.origin;
    const host = parsed.hostname.toLowerCase();
    if ((host === 'localhost' || host === '127.0.0.1') && LOCAL_ALLOWED_ORIGINS.has(parsed.origin)) {
      return parsed.origin;
    }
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

  if (!isSameOrigin(request)) {
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden origin' }), {
      status: 403,
      headers: jsonHeaders
    });
  }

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

  const allowed = await checkAuthRateLimit(request, env, 'checkout');
  if (!allowed) {
    return new Response(JSON.stringify({ ok: false, error: 'Too many checkout attempts. Please wait a few minutes.' }), {
      status: 429,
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
    rawItems = [{ productId: body.productId, variantId: body.variantId, quantity: body.quantity }];
  }

  const mergedMap = new Map();
  for (const item of rawItems) {
    const pid = String(item?.productId || '').trim();
    const vid = item?.variantId ? parseInt(item.variantId, 10) : 0;
    const qty = parseInt(item?.quantity, 10);
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(pid) || !Number.isFinite(qty) || qty < 1 || (vid && (!Number.isFinite(vid) || vid < 1))) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid cart items' }), {
        status: 400,
        headers: jsonHeaders
      });
    }
    const key = `${pid}::${vid || 0}`;
    const prev = mergedMap.get(key) || { productId: pid, variantId: vid || 0, quantity: 0 };
    prev.quantity = Math.min(10, prev.quantity + Math.min(10, qty));
    mergedMap.set(key, prev);
  }

  if (mergedMap.size === 0 || mergedMap.size > 20) {
    return new Response(JSON.stringify({ ok: false, error: 'Cart is empty or exceeds 20 distinct items' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const totalQty = Array.from(mergedMap.values()).reduce((sum, entry) => sum + entry.quantity, 0);
  if (totalQty < 1 || totalQty > 30) {
    return new Response(JSON.stringify({ ok: false, error: 'Maximum 30 items per order' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const rawIdemKey = String(body?.idempotencyKey || '').trim();
  const safeIdemKey = /^[a-zA-Z0-9_-]{12,64}$/.test(rawIdemKey)
    ? `vcp_${(await sha256Hex(`${storeUser.id}:${rawIdemKey}`)).slice(0, 48)}`
    : '';

  let reservedPromoId = '';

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
    const TYPE_DESCRIPTIONS = {
      plate: '11.8" x 6.1" Matte Aluminum Novelty Plate',
      tshirt: 'Softstyle 153g 100% Ring-Spun Cotton T-Shirt',
      polo: 'Classic Unisex Pique Knit Polo Shirt',
      sweatshirt: 'Medium-Heavy 271g 50/50 Cotton-Polyester Sweatshirt / Hoodie',
      blanket: '50" x 60" 315gsm Arctic Fleece Blanket',
      tote: '16" x 14.5" Certified Organic Cotton Twill Tote Bag',
      airpods: '3D Full-Wrap Glossy Polycarbonate AirPods Case (Carabiner Included)',
      hat: 'Otto Foam 5-Panel Trucker Hat (One Size Adjustable)',
      beanie: 'OTTO 60% Cotton / 40% Acrylic Embroidered Knit Beanie (One Size)',
      case: 'Protective UV-Printed Phone Case',
      mug: 'Glossy Ceramic Mug',
      other: 'ViStore Collectible Item'
    };
    for (const entry of mergedMap.values()) {
      const { productId, variantId: requestedVid, quantity } = entry;
      let product = catalogMap.get(productId);
      if (!product) {
        const rawSingle = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/products/${encodeURIComponent(productId)}.json`);
        product = normalizeProduct(rawSingle);
      }
      if (!product || !product.variantId || !product.visible || product.inStock === false) {
        return new Response(JSON.stringify({ ok: false, error: 'One or more products are currently out of stock' }), {
          status: 400,
          headers: jsonHeaders
        });
      }
      const matchedVariant = requestedVid
        ? (product.variants || []).find(v => v.id === requestedVid)
        : (product.variants || [])[0];
      if (!matchedVariant || matchedVariant.inStock === false) {
        return new Response(JSON.stringify({ ok: false, error: 'Selected product option is currently out of stock' }), {
          status: 400,
          headers: jsonHeaders
        });
      }
      const displayTitle = matchedVariant.label
        ? `${product.title} (${matchedVariant.label})`
        : product.title;
      const itemImg = matchedVariant.remoteImage || product.remoteImage || (matchedVariant.image && matchedVariant.image.startsWith('/') ? `https://vicecityhub.eu${matchedVariant.image}` : matchedVariant.image);
      verifiedItems.push({
        productId: product.id,
        variantId: matchedVariant.id,
        title: displayTitle,
        description: TYPE_DESCRIPTIONS[product.productType] || TYPE_DESCRIPTIONS.other,
        priceCents: matchedVariant.priceCents || product.priceCents || PLATE_PRICE_CENTS,
        image: itemImg,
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

    const cfCountry = String(request.cf?.country || '').toUpperCase();
    const shipCfg = resolveShippingConfig(cfCountry);
    const checkoutCountries = shipCfg.zone === 'US' ? ['US'] : ALLOWED_COUNTRIES;
    checkoutCountries.forEach((c, idx) => {
      params.set(`shipping_address_collection[allowed_countries][${idx}]`, c);
    });

    verifiedItems.forEach((item, idx) => {
      params.set(`line_items[${idx}][quantity]`, String(item.quantity));
      params.set(`line_items[${idx}][price_data][currency]`, PLATE_CURRENCY);
      params.set(`line_items[${idx}][price_data][unit_amount]`, String(item.priceCents));
      params.set(`line_items[${idx}][price_data][product_data][name]`, item.title);
      params.set(`line_items[${idx}][price_data][product_data][description]`, item.description);
      if (item.image && /^https:\/\//i.test(item.image)) {
        params.set(`line_items[${idx}][price_data][product_data][images][0]`, item.image);
      }
    });

    const subtotalCents = verifiedItems.reduce((sum, item) => sum + (item.priceCents * item.quantity), 0);
    const rawPromo = String(body?.promoCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    let appliedPromo = '';
    let discountCents = 0;
    const canonEmail = canonicalizeEmail(storeUser.email);

    if (rawPromo) {
      if (rawPromo !== PROMO_DROP5_CODE) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid promo code.' }), {
          status: 400,
          headers: jsonHeaders
        });
      }
      if (!storeUser.hasGoogle && !storeUser.google_id) {
        return new Response(JSON.stringify({ ok: false, error: 'Sign in with Google to use launch promo codes' }), {
          status: 403,
          headers: jsonHeaders
        });
      }
      if (totalQty < PROMO_DROP5_MIN_QTY || subtotalCents < PROMO_DROP5_MIN_SUBTOTAL_CENTS) {
        return new Response(JSON.stringify({ ok: false, error: 'Code DROP5 requires at least 2 items and a $45.00+ subtotal.' }), {
          status: 400,
          headers: jsonHeaders
        });
      }
      await ensurePromoTable(env);
      const nowSec = Math.floor(Date.now() / 1000);
      const nowIso = new Date(nowSec * 1000).toISOString();
      await runTursoSql(
        env,
        `DELETE FROM vistore_promo_redemptions WHERE promo_code = ? AND email_lower = ? AND status = 'pending' AND expires_at IS NOT NULL AND expires_at < ?`,
        [PROMO_DROP5_CODE, canonEmail, nowIso]
      );
      const couponReady = await ensureStripeDrop5Coupon(stripeKey);
      if (!couponReady) {
        return new Response(JSON.stringify({ ok: false, error: 'Unable to apply promo code right now.' }), {
          status: 500,
          headers: jsonHeaders
        });
      }
      const reserveId = generateUuid();
      const stripeExpiresAt = nowSec + 1860;
      const expIso = new Date((nowSec + 2760) * 1000).toISOString();
      const reserveRes = await runTursoSql(
        env,
        `INSERT OR IGNORE INTO vistore_promo_redemptions (id, promo_code, email_lower, stripe_session_id, status, expires_at, created_at)
         VALUES (?, ?, ?, NULL, 'pending', ?, ?)`,
        [reserveId, PROMO_DROP5_CODE, canonEmail, expIso, nowIso]
      );
      if (!reserveRes || Number(reserveRes.affectedRowCount || 0) !== 1) {
        return new Response(JSON.stringify({ ok: false, error: 'Code DROP5 has already been used or is active in another checkout session.' }), {
          status: 400,
          headers: jsonHeaders
        });
      }
      reservedPromoId = reserveId;
      appliedPromo = PROMO_DROP5_CODE;
      discountCents = PROMO_DROP5_DISCOUNT_CENTS;
      params.set('discounts[0][coupon]', PROMO_DROP5_STRIPE_COUPON);
      params.set('metadata[promo_code]', PROMO_DROP5_CODE);
      params.set('metadata[promo_email_canon]', canonEmail);
      params.set('expires_at', String(stripeExpiresAt));
    }

    const discountedSubtotal = Math.max(0, subtotalCents - discountCents);
    const shippingCents = discountedSubtotal >= shipCfg.freeThresholdCents ? 0 : shipCfg.shippingCents;

    params.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount');
    params.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', String(shippingCents));
    params.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', PLATE_CURRENCY);
    params.set('shipping_options[0][shipping_rate_data][display_name]', shippingCents === 0 ? shipCfg.freeLabel : shipCfg.paidLabel);
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][minimum][unit]', 'business_day');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][minimum][value]', String(shipCfg.minDays));
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][maximum][unit]', 'business_day');
    params.set('shipping_options[0][shipping_rate_data][delivery_estimate][maximum][value]', String(shipCfg.maxDays));

    const packedItems = verifiedItems.map(i => `${i.productId}:${i.variantId}:${i.quantity}`).join('|');
    const itemChunks = splitMetaChunks(packedItems, 460);
    params.set('metadata[vistore_user_id]', String(storeUser.id));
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
      signal: AbortSignal.timeout(8000),
      body: params.toString()
    });

    const stripeData = await stripeRes.json();
    if (!stripeRes.ok || !stripeData?.url) {
      if (reservedPromoId) {
        await runTursoSql(env, `DELETE FROM vistore_promo_redemptions WHERE id = ? AND status = 'pending'`, [reservedPromoId]).catch(() => {});
        reservedPromoId = '';
      }
      return new Response(JSON.stringify({ ok: false, error: 'Unable to start checkout session' }), {
        status: 502,
        headers: jsonHeaders
      });
    }

    if (reservedPromoId && stripeData?.id) {
      await runTursoSql(env, `UPDATE vistore_promo_redemptions SET stripe_session_id = ? WHERE id = ?`, [String(stripeData.id), reservedPromoId]).catch(() => {});
      reservedPromoId = '';
    }

    return new Response(JSON.stringify({ ok: true, url: stripeData.url }), {
      status: 200,
      headers: jsonHeaders
    });
  } catch (err) {
    if (reservedPromoId) {
      await runTursoSql(env, `DELETE FROM vistore_promo_redemptions WHERE id = ? AND status = 'pending'`, [reservedPromoId]).catch(() => {});
    }
    return new Response(JSON.stringify({ ok: false, error: 'Checkout initialization failed' }), {
      status: 500,
      headers: jsonHeaders
    });
  }
}
