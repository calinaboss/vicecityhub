import { printifyFetch } from './_printify.js';
import { buildOrderCode, upsertPlateOrder, ensurePlateOrdersTable } from './_orders-db.js';
import { sendAdminAlert } from './_notify.js';
import { runTursoSql, generateUuid } from '../_turso.js';
import { canonicalizeEmail } from './_auth.js';

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyStripeSignature(rawBody, sigHeader, secret) {
  if (!sigHeader || !secret) return false;
  const parts = sigHeader.split(',').reduce((acc, part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (!acc[k]) acc[k] = [];
      acc[k].push(v);
    }
    return acc;
  }, {});

  const timestamp = parts.t && parts.t[0];
  const signatures = parts.v1 || [];
  if (!timestamp || signatures.length === 0) return false;

  const tsNum = parseInt(timestamp, 10);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > 300) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${rawBody}`));
  const expectedHex = Array.from(new Uint8Array(mac))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  return signatures.some(sig => timingSafeEqual(sig.toLowerCase(), expectedHex));
}

function splitName(fullName) {
  const clean = String(fullName || 'Customer').trim().replace(/\s+/g, ' ').slice(0, 120);
  const idx = clean.indexOf(' ');
  if (idx === -1) return { first_name: clean, last_name: '-' };
  return {
    first_name: clean.slice(0, idx),
    last_name: clean.slice(idx + 1)
  };
}

function cleanStr(val, maxLen = 120) {
  return String(val || '').trim().slice(0, maxLen);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };

  const webhookSecret = (env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    return new Response(JSON.stringify({ error: 'Webhook not configured' }), {
      status: 503,
      headers: jsonHeaders
    });
  }

  const rawBody = await request.text();
  if (!rawBody || rawBody.length > 262144) {
    return new Response(JSON.stringify({ error: 'Invalid payload size' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const sigHeader = request.headers.get('Stripe-Signature') || '';
  const valid = await verifyStripeSignature(rawBody, sigHeader, webhookSecret);
  if (!valid) {
    return new Response(JSON.stringify({ error: 'Invalid signature' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch (e) {
    return new Response(JSON.stringify({ error: 'Invalid payload' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  if (event.type === 'checkout.session.expired') {
    const expSession = event.data?.object;
    const expId = cleanStr(expSession?.id, 120);
    if (expId) {
      await runTursoSql(env, `DELETE FROM vistore_promo_redemptions WHERE stripe_session_id = ? AND status = 'pending'`, [expId]).catch(() => {});
    }
    return new Response(JSON.stringify({ received: true, released: true }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  const isPaidEvent = event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded';
  if (!isPaidEvent) {
    return new Response(JSON.stringify({ received: true, ignored: event.type }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  const session = event.data?.object;
  if (!session || session.payment_status !== 'paid') {
    return new Response(JSON.stringify({ received: true, ignored: 'unpaid' }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  const meta = session.metadata || {};
  const shopId = cleanStr(meta.printify_shop_id, 32);
  if (!/^\d{1,20}$/.test(shopId)) {
    return new Response(JSON.stringify({ error: 'Invalid shop metadata' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  let lineItems = [];
  const chunkCount = parseInt(meta.printify_items_chunks || '0', 10);
  if (chunkCount > 0 && chunkCount <= 10) {
    let packed = '';
    for (let i = 0; i < chunkCount; i++) {
      packed += String(meta[`printify_items_${i}`] || '');
    }
    lineItems = packed
      .split('|')
      .map(part => part.split(':'))
      .filter(parts => parts.length === 3 && /^[a-zA-Z0-9_-]{6,64}$/.test(parts[0]) && Number.isFinite(Number(parts[1])))
      .slice(0, 20)
      .map(parts => ({
        product_id: parts[0],
        variant_id: Number(parts[1]),
        quantity: Math.max(1, Math.min(10, parseInt(parts[2], 10) || 1))
      }));
  } else if (meta.printify_items) {
    try {
      const parsed = JSON.parse(meta.printify_items);
      if (Array.isArray(parsed)) {
        lineItems = parsed
          .filter(i => i && /^[a-zA-Z0-9_-]{6,64}$/.test(String(i.p || '')) && Number.isFinite(Number(i.v)))
          .slice(0, 20)
          .map(i => ({
            product_id: String(i.p),
            variant_id: Number(i.v),
            quantity: Math.max(1, Math.min(10, parseInt(i.q, 10) || 1))
          }));
      }
    } catch (e) {}
  } else if (meta.printify_product_id && meta.printify_variant_id) {
    lineItems = [{
      product_id: cleanStr(meta.printify_product_id, 64),
      variant_id: Number(meta.printify_variant_id),
      quantity: Math.max(1, Math.min(10, parseInt(meta.quantity, 10) || 1))
    }];
  }

  if (!lineItems.length) {
    return new Response(JSON.stringify({ error: 'Missing Printify line items' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  let displayItems = lineItems.map(i => ({ productId: i.product_id, variantId: i.variant_id, title: 'Aluminum Plate', quantity: i.quantity }));
  const titleChunkCount = parseInt(meta.plate_titles_chunks || '0', 10);
  if (titleChunkCount > 0 && titleChunkCount <= 10) {
    let packedTitles = '';
    for (let i = 0; i < titleChunkCount; i++) {
      packedTitles += String(meta[`plate_titles_${i}`] || '');
    }
    const titlesArr = packedTitles.split('|');
    displayItems = lineItems.map((li, idx) => ({
      productId: li.product_id,
      variantId: li.variant_id,
      title: cleanStr(titlesArr[idx] || 'Aluminum Plate', 60),
      quantity: li.quantity
    }));
  } else if (meta.plate_titles) {
    try {
      const parsedTitles = JSON.parse(meta.plate_titles);
      if (Array.isArray(parsedTitles) && parsedTitles.length) {
        displayItems = lineItems.map((li, idx) => ({
          productId: li.product_id,
          variantId: li.variant_id,
          title: cleanStr((parsedTitles[idx] && parsedTitles[idx].t) || 'Aluminum Plate', 60),
          quantity: li.quantity
        }));
      }
    } catch (e) {}
  }

  const shipping = session.shipping_details || session.collected_information?.shipping_details || {};
  const customer = session.customer_details || {};
  const addr = shipping.address || customer.address || {};
  const { first_name, last_name } = splitName(shipping.name || customer.name);

  const address1 = cleanStr(addr.line1, 150);
  const city = cleanStr(addr.city, 80);
  const country = cleanStr(addr.country, 4).toUpperCase();
  const zip = cleanStr(addr.postal_code, 30);

  if (!address1 || !city || !country) {
    return new Response(JSON.stringify({ error: 'Incomplete shipping address' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const sessionId = cleanStr(session.id, 120);
  const orderCode = buildOrderCode(sessionId);

  const addressTo = {
    first_name,
    last_name,
    email: cleanStr(customer.email, 120),
    phone: cleanStr(customer.phone, 40) || '0000000000',
    country,
    region: cleanStr(addr.state, 80),
    address1,
    address2: cleanStr(addr.line2, 150),
    city,
    zip
  };

  const baseDbOrder = {
    orderCode,
    stripeSessionId: sessionId,
    customerEmail: cleanStr(customer.email, 120),
    customerName: `${first_name} ${last_name}`.trim(),
    shippingCountry: country,
    shippingCity: city,
    shippingAddress: addressTo,
    items: displayItems,
    totalCents: Number(session.amount_total || 0),
    currency: cleanStr(session.currency || 'usd', 8),
    paymentStatus: 'paid',
    printifyShopId: shopId,
    printifyOrderId: null,
    printifyStatus: 'processing',
    printifyError: null
  };

  try {
    await ensurePlateOrdersTable(env);
    const existingCheck = await runTursoSql(
      env,
      `SELECT printify_order_id, printify_status FROM plate_orders WHERE stripe_session_id = ? LIMIT 1`,
      [sessionId]
    );
    if (existingCheck?.rows && existingCheck.rows.length > 0) {
      const ex = existingCheck.rows[0];
      const exStatus = String(ex.printify_status || '').toLowerCase();
      if (ex.printify_order_id || (exStatus && exStatus !== 'processing')) {
        return new Response(JSON.stringify({ received: true, orderCode, duplicate: true }), {
          status: 200,
          headers: jsonHeaders
        });
      }
    }
  } catch (e) {}

  try {
    await upsertPlateOrder(env, baseDbOrder);
  } catch (e) {}

  const appliedPromo = cleanStr(meta.promo_code, 24).toUpperCase();
  const buyerEmailCanon = cleanStr(meta.promo_email_canon, 120).toLowerCase() || canonicalizeEmail(baseDbOrder.customerEmail);
  if (appliedPromo && buyerEmailCanon) {
    try {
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
      await runTursoSql(
        env,
        `INSERT INTO vistore_promo_redemptions (id, promo_code, email_lower, stripe_session_id, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, 'redeemed', NULL, ?)
         ON CONFLICT(promo_code, email_lower) DO UPDATE SET status = 'redeemed', stripe_session_id = excluded.stripe_session_id, expires_at = NULL`,
        [generateUuid(), appliedPromo, buyerEmailCanon, sessionId, new Date().toISOString()]
      );
    } catch (e) {}
  }

  const isTestOrder = event.livemode !== true || sessionId.startsWith('cs_test_');
  if (isTestOrder) {
    try {
      await upsertPlateOrder(env, {
        ...baseDbOrder,
        printifyStatus: 'test-mode-blocked',
        printifyError: 'Stripe Test Mode order blocked from Printify'
      });
    } catch (e) {}
    await sendAdminAlert(env, {
      title: `[TEST MODE] ${orderCode}`,
      body: `Ordine di test Stripe NON inviato a Printify (${baseDbOrder.customerName}, ${country})`
    });
    return new Response(JSON.stringify({ received: true, orderCode, testModeBlocked: true }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  const orderPayload = {
    external_id: sessionId,
    label: orderCode,
    line_items: lineItems,
    shipping_method: 1,
    is_printify_express: false,
    is_economy_shipping: false,
    send_shipping_notification: true,
    address_to: addressTo
  };

  try {
    const created = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders.json`, {
      method: 'POST',
      body: JSON.stringify(orderPayload)
    });

    try {
      await upsertPlateOrder(env, {
        ...baseDbOrder,
        printifyOrderId: created?.id ? String(created.id) : null,
        printifyStatus: 'on-hold',
        printifyError: null
      });
    } catch (e) {}

function summarizeOrderItems(items) {
  const counts = { plate: 0, tshirt: 0, polo: 0, sweatshirt: 0, blanket: 0, tote: 0, airpods: 0, beanie: 0, hat: 0, phonecase: 0, mug: 0, item: 0 };
  (items || []).forEach(i => {
    const qty = Math.max(1, Number(i.quantity || 1));
    const t = String(i.title || '').toLowerCase();
    if (t.includes('airpod')) counts.airpods += qty;
    else if (t.includes('case') || t.includes('iphone') || t.includes('galaxy') || t.includes('samsung')) counts.phonecase += qty;
    else if (t.includes('tote') || t.includes('bag')) counts.tote += qty;
    else if (t.includes('blanket') || t.includes('fleece')) counts.blanket += qty;
    else if (t.includes('beanie') || t.includes('knit')) counts.beanie += qty;
    else if (t.includes('hat') || t.includes('cap') || t.includes('trucker')) counts.hat += qty;
    else if (t.includes('polo')) counts.polo += qty;
    else if (t.includes('sweatshirt') || t.includes('crewneck') || t.includes('hoodie')) counts.sweatshirt += qty;
    else if (t.includes('tee') || t.includes('shirt') || t.includes('wasted') || t.includes('lucia') || t.includes('trust')) counts.tshirt += qty;
    else if (t.includes('mug')) counts.mug += qty;
    else if (t.includes('plate') || t.includes('leonida') || t.includes('vice') || t.includes('gator') || t.includes('flamingo') || t.includes('gloriana') || t.includes('jackal') || t.includes('copperhead')) counts.plate += qty;
    else counts.item += qty;
  });
  const parts = [];
  if (counts.plate) parts.push(`${counts.plate}x ${counts.plate === 1 ? 'Plate' : 'Plates'}`);
  if (counts.sweatshirt) parts.push(`${counts.sweatshirt}x ${counts.sweatshirt === 1 ? 'Sweatshirt' : 'Sweatshirts'}`);
  if (counts.polo) parts.push(`${counts.polo}x ${counts.polo === 1 ? 'Polo' : 'Polos'}`);
  if (counts.tshirt) parts.push(`${counts.tshirt}x ${counts.tshirt === 1 ? 'T-Shirt' : 'T-Shirts'}`);
  if (counts.blanket) parts.push(`${counts.blanket}x ${counts.blanket === 1 ? 'Blanket' : 'Blankets'}`);
  if (counts.tote) parts.push(`${counts.tote}x ${counts.tote === 1 ? 'Tote Bag' : 'Tote Bags'}`);
  if (counts.airpods) parts.push(`${counts.airpods}x ${counts.airpods === 1 ? 'AirPods Case' : 'AirPods Cases'}`);
  if (counts.beanie) parts.push(`${counts.beanie}x ${counts.beanie === 1 ? 'Beanie' : 'Beanies'}`);
  if (counts.hat) parts.push(`${counts.hat}x ${counts.hat === 1 ? 'Hat' : 'Hats'}`);
  if (counts.phonecase) parts.push(`${counts.phonecase}x ${counts.phonecase === 1 ? 'Phone Case' : 'Phone Cases'}`);
  if (counts.mug) parts.push(`${counts.mug}x ${counts.mug === 1 ? 'Mug' : 'Mugs'}`);
  if (counts.item) parts.push(`${counts.item}x ${counts.item === 1 ? 'Item' : 'Items'}`);
  return parts.join(', ') || '1x Item';
}

    const amountStr = '+$' + (Number(baseDbOrder.totalCents || 0) / 100).toFixed(2);
    const itemsSummary = summarizeOrderItems(displayItems);
    await sendAdminAlert(env, {
      title: amountStr,
      body: `${itemsSummary} - ${baseDbOrder.customerName} (${country})`,
      priority: 'high'
    });

    return new Response(JSON.stringify({ received: true, orderCode, orderId: created?.id || null }), {
      status: 200,
      headers: jsonHeaders
    });
  } catch (err) {
    const errText = JSON.stringify(err?.details || err?.message || '').slice(0, 400);
    const errLower = errText.toLowerCase();
    if (errLower.includes('already exists') || errLower.includes('8150') || errLower.includes('external_id')) {
      return new Response(JSON.stringify({ received: true, orderCode, duplicate: true }), {
        status: 200,
        headers: jsonHeaders
      });
    }
    try {
      await upsertPlateOrder(env, {
        ...baseDbOrder,
        printifyStatus: 'pending-review',
        printifyError: errText
      });
    } catch (e) {}
    await sendAdminAlert(env, {
      title: `PROBLEMA ORDINE ${orderCode}`,
      body: `Cliente: ${baseDbOrder.customerName} (${country}) | Errore Printify: ${errText.slice(0, 220)}`,
      isError: true
    });
    return new Response(JSON.stringify({ error: 'Failed to forward order to Printify' }), {
      status: 500,
      headers: jsonHeaders
    });
  }
}
