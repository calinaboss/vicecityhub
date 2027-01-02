import { printifyFetch } from './_printify.js';
import {
  buildOrderCode,
  upsertPlateOrder,
  ensurePlateOrdersTable,
  ensurePromoTable,
  normalizePrintifyAddress
} from './_orders-db.js';
import { sendAdminAlert } from './_notify.js';
import { runTursoSql, generateUuid } from '../_turso.js';
import { canonicalizeEmail } from './_auth.js';

const TERMINAL_ORDER_STATUSES = new Set([
  'test-mode-blocked',
  'held-manual-only',
  'canceled',
  'delivered',
  'shipped',
  'fulfilled',
  'in-production',
  'confirmed'
]);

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

  return signatures.some(sig => /^[0-9a-f]{64}$/i.test(sig) && timingSafeEqual(sig.toLowerCase(), expectedHex));
}

function cleanStr(val, maxLen = 120) {
  return String(val || '').trim().slice(0, maxLen);
}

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

function dispatchAdminAlert(context, env, payload) {
  const promise = sendAdminAlert(env, payload);
  if (typeof context.waitUntil === 'function') {
    context.waitUntil(promise);
    return Promise.resolve();
  }
  return promise;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow'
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

  if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
    const expSession = event.data?.object;
    const expId = cleanStr(expSession?.id, 120);
    if (expId) {
      try {
        await ensurePromoTable(env);
        await runTursoSql(env, `DELETE FROM vistore_promo_redemptions WHERE stripe_session_id = ? AND status = 'pending'`, [expId]);
      } catch (e) {}
    }
    return new Response(JSON.stringify({ received: true, released: true }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  if (event.type === 'charge.refunded') {
    const ch = event.data?.object || {};
    const refundedAmt = '$' + (Number(ch.amount_refunded || ch.amount || 0) / 100).toFixed(2);
    const chEmail = cleanStr(ch.billing_details?.email || ch.receipt_email || '', 120);
    await dispatchAdminAlert(context, env, {
      title: `REFUND ALERT ${refundedAmt}`,
      body: `Charge ${cleanStr(ch.id, 64)} refunded (${refundedAmt} ${cleanStr(ch.currency || 'usd', 8).toUpperCase()})${chEmail ? ' | ' + chEmail : ''}`,
      isError: true
    });
    return new Response(JSON.stringify({ received: true, alerted: 'charge.refunded' }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  if (event.type === 'charge.dispute.created') {
    const disp = event.data?.object || {};
    const dispAmt = '$' + (Number(disp.amount || 0) / 100).toFixed(2);
    await dispatchAdminAlert(context, env, {
      title: `DISPUTE ALERT ${dispAmt}`,
      body: `Dispute ${cleanStr(disp.id, 64)} on charge ${cleanStr(disp.charge, 64)} | Reason: ${cleanStr(disp.reason || 'unknown', 60)} | Status: ${cleanStr(disp.status || 'needs_response', 40)}`,
      isError: true
    });
    return new Response(JSON.stringify({ received: true, alerted: 'charge.dispute.created' }), {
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

  const sessionId = cleanStr(session.id, 120);
  const orderCode = buildOrderCode(sessionId);
  const meta = session.metadata || {};
  const shopId = cleanStr(meta.printify_shop_id, 32);
  const hasValidShop = /^\d{1,20}$/.test(shopId);
  const cartHash = cleanStr(meta.cart_hash, 128) || null;
  const vistoreUserId = cleanStr(meta.vistore_user_id, 64) || null;
  const isTestOrder = event.livemode !== true || sessionId.startsWith('cs_test_');
  const printifyLiveEnabled = String(env.PRINTIFY_FULFILLMENT_ENABLED || '').toLowerCase() === 'true';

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

  let displayItems = lineItems.map(i => ({ productId: i.product_id, variantId: i.variant_id, title: 'ViStore Item', quantity: i.quantity }));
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
      title: cleanStr(titlesArr[idx] || 'ViStore Item', 90),
      quantity: li.quantity
    }));
  } else if (meta.plate_titles) {
    try {
      const parsedTitles = JSON.parse(meta.plate_titles);
      if (Array.isArray(parsedTitles) && parsedTitles.length) {
        displayItems = lineItems.map((li, idx) => ({
          productId: li.product_id,
          variantId: li.variant_id,
          title: cleanStr((parsedTitles[idx] && parsedTitles[idx].t) || 'ViStore Item', 90),
          quantity: li.quantity
        }));
      }
    } catch (e) {}
  }

  const shipping = [
    session.collected_information?.shipping_details,
    session.shipping_details,
    session.customer_details
  ].find(s => s && s.address && s.address.line1)
    || session.collected_information?.shipping_details
    || session.shipping_details
    || {};
  const customer = session.customer_details || {};
  const addr = shipping.address || customer.address || {};
  const customerEmail = cleanStr(customer.email || session.customer_email || meta.customer_email || '', 120);

  const addressTo = normalizePrintifyAddress({
    name: shipping.name || customer.name || '',
    email: customerEmail,
    phone: customer.phone || shipping.phone || '',
    country: addr.country || '',
    region: addr.state || '',
    address1: addr.line1 || '',
    address2: addr.line2 || '',
    city: addr.city || '',
    zip: addr.postal_code || ''
  });

  const hasValidAddr = Boolean(addressTo.address1 && addressTo.city && addressTo.country);
  const hasValidItems = lineItems.length > 0;
  const isIncomplete = !hasValidShop || !hasValidItems || !hasValidAddr;

  const initialStatus = isTestOrder
    ? 'test-mode-blocked'
    : (isIncomplete ? 'pending-review' : (printifyLiveEnabled ? 'processing' : 'held-manual-only'));
  const initialError = isTestOrder
    ? 'Stripe Test Mode order blocked from Printify'
    : (isIncomplete ? 'Incomplete Stripe address or items' : null);

  const baseDbOrder = {
    orderCode,
    stripeSessionId: sessionId,
    userId: vistoreUserId,
    customerEmail,
    customerName: `${addressTo.first_name} ${addressTo.last_name}`.trim(),
    shippingCountry: addressTo.country,
    shippingCity: addressTo.city,
    shippingAddress: addressTo,
    items: displayItems,
    totalCents: Number(session.amount_total || 0),
    currency: cleanStr(session.currency || 'usd', 8),
    paymentStatus: 'paid',
    printifyShopId: hasValidShop ? shopId : '',
    printifyOrderId: null,
    printifyStatus: initialStatus,
    printifyError: initialError,
    cartHash
  };

  const nowIso = new Date().toISOString();
  let insertRes;
  try {
    await ensurePlateOrdersTable(env);
    insertRes = await runTursoSql(
      env,
      `INSERT OR IGNORE INTO plate_orders (
        order_code, stripe_session_id, user_id, customer_email, customer_name,
        shipping_country, shipping_city, shipping_address_json, items_json,
        total_cents, currency, payment_status, printify_shop_id, printify_order_id,
        printify_status, printify_error, tracking_number, tracking_url, cart_hash,
        shipments_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        baseDbOrder.orderCode,
        baseDbOrder.stripeSessionId,
        baseDbOrder.userId,
        baseDbOrder.customerEmail,
        baseDbOrder.customerName,
        baseDbOrder.shippingCountry,
        baseDbOrder.shippingCity,
        JSON.stringify(baseDbOrder.shippingAddress),
        JSON.stringify(baseDbOrder.items),
        baseDbOrder.totalCents,
        baseDbOrder.currency,
        baseDbOrder.paymentStatus,
        baseDbOrder.printifyShopId,
        null,
        initialStatus,
        initialError,
        null,
        null,
        cartHash,
        null,
        nowIso,
        nowIso
      ]
    );
  } catch (dbErr) {
    return new Response(JSON.stringify({ error: 'Database write failed' }), {
      status: 500,
      headers: jsonHeaders
    });
  }

  const insertedFresh = Boolean(insertRes && Number(insertRes.affectedRowCount || 0) === 1);
  if (!insertedFresh) {
    let existingRow = null;
    try {
      const { rows } = await runTursoSql(
        env,
        `SELECT printify_order_id, printify_status, updated_at FROM plate_orders WHERE stripe_session_id = ? LIMIT 1`,
        [sessionId]
      );
      existingRow = rows && rows[0] ? rows[0] : null;
    } catch (lookupErr) {
      return new Response(JSON.stringify({ error: 'Database lookup failed' }), {
        status: 500,
        headers: jsonHeaders
      });
    }

    if (!existingRow) {
      return new Response(JSON.stringify({ error: 'Order record unavailable' }), {
        status: 500,
        headers: jsonHeaders
      });
    }

    const existingOrderId = cleanStr(existingRow.printify_order_id, 64);
    const existingStatus = String(existingRow.printify_status || '').toLowerCase();
    if (existingOrderId || TERMINAL_ORDER_STATUSES.has(existingStatus)) {
      return new Response(JSON.stringify({ ok: true, received: true, orderCode, duplicate: true }), {
        status: 200,
        headers: jsonHeaders
      });
    }

    if (isIncomplete || isTestOrder) {
      return new Response(JSON.stringify({ ok: true, received: true, orderCode, duplicate: true }), {
        status: 200,
        headers: jsonHeaders
      });
    }

    if (!printifyLiveEnabled) {
      return new Response(JSON.stringify({ ok: true, received: true, orderCode, heldManualOnly: true }), {
        status: 200,
        headers: jsonHeaders
      });
    }

    const staleCutoffIso = new Date(Date.now() - 30 * 1000).toISOString();
    const retryNowIso = new Date().toISOString();
    const claimRes = await runTursoSql(
      env,
      `UPDATE plate_orders
       SET printify_status = 'processing', updated_at = ?
       WHERE stripe_session_id = ?
         AND (printify_order_id IS NULL OR printify_order_id = '')
         AND (
           LOWER(COALESCE(printify_status, '')) = 'pending-review'
           OR (LOWER(COALESCE(printify_status, '')) = 'processing' AND updated_at < ?)
         )`,
      [retryNowIso, sessionId, staleCutoffIso]
    ).catch(() => null);

    if (!claimRes || Number(claimRes.affectedRowCount || 0) !== 1) {
      return new Response(JSON.stringify({ ok: true, received: true, orderCode, duplicate: true }), {
        status: 200,
        headers: jsonHeaders
      });
    }
  }

  if (isTestOrder) {
    await dispatchAdminAlert(context, env, {
      title: `[TEST MODE] ${orderCode}`,
      body: `Ordine di test Stripe NON inviato a Printify (${baseDbOrder.customerName}, ${addressTo.country || 'N/A'})`
    });
    return new Response(JSON.stringify({ ok: true, received: true, orderCode, testModeBlocked: true }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  const appliedPromo = cleanStr(meta.promo_code, 24).toUpperCase();
  const buyerEmailCanon = cleanStr(meta.promo_email_canon, 120).toLowerCase() || canonicalizeEmail(baseDbOrder.customerEmail);
  if (appliedPromo && buyerEmailCanon) {
    try {
      await ensurePromoTable(env);
      await runTursoSql(
        env,
        `INSERT INTO vistore_promo_redemptions (id, promo_code, email_lower, stripe_session_id, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, 'redeemed', NULL, ?)
         ON CONFLICT(promo_code, email_lower) DO UPDATE SET status = 'redeemed', stripe_session_id = excluded.stripe_session_id, expires_at = NULL`,
        [generateUuid(), appliedPromo, buyerEmailCanon, sessionId, new Date().toISOString()]
      );
    } catch (e) {}
  }

  const amountStr = '+$' + (Number(baseDbOrder.totalCents || 0) / 100).toFixed(2);
  const itemsSummary = summarizeOrderItems(displayItems);

  if (isIncomplete) {
    await dispatchAdminAlert(context, env, {
      title: `[NEEDS REVIEW] ${amountStr} ${orderCode}`,
      body: `Paid order saved with incomplete Stripe address or items (${baseDbOrder.customerName}, ${customerEmail || 'no-email'}). Manual review required.`,
      isError: true
    });
    return new Response(JSON.stringify({ ok: true, received: true, orderCode, pendingReview: true }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  if (!printifyLiveEnabled) {
    await dispatchAdminAlert(context, env, {
      title: `[MANUAL HOLD] ${amountStr} ${orderCode}`,
      body: `${itemsSummary} - ${baseDbOrder.customerName} (${addressTo.country}) | Saved in Turso (Printify disabled)`,
      priority: 'high'
    });
    return new Response(JSON.stringify({ ok: true, received: true, orderCode, heldManualOnly: true }), {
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

    if (!created || !created.id) {
      throw new Error('Printify response missing order ID');
    }

    const createdOrderId = String(created.id);
    let finalPrintifyStatus = String(created.status || 'on-hold');

    if (
      event.type === 'checkout.session.async_payment_succeeded' &&
      printifyLiveEnabled &&
      String(env.PRINTIFY_AUTO_SUBMIT || '').toLowerCase() === 'true'
    ) {
      try {
        await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(createdOrderId)}/send_to_production.json`, {
          method: 'POST'
        });
        finalPrintifyStatus = 'in-production';
      } catch (submitErr) {}
    }

    let dbSynced = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await upsertPlateOrder(env, {
          ...baseDbOrder,
          printifyOrderId: createdOrderId,
          printifyStatus: finalPrintifyStatus,
          printifyError: null
        });
        dbSynced = true;
        break;
      } catch (postDbErr) {
        if (attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
    }

    if (!dbSynced) {
      await dispatchAdminAlert(context, env, {
        title: `DB SYNC FAILED ${orderCode}`,
        body: `Printify order ${createdOrderId} created for ${baseDbOrder.customerName} (${addressTo.country}), but Turso update failed after 3 attempts.`,
        isError: true
      });
    }

    await dispatchAdminAlert(context, env, {
      title: amountStr,
      body: `${itemsSummary} - ${baseDbOrder.customerName} (${addressTo.country})`,
      priority: 'high'
    });

    return new Response(JSON.stringify({ ok: true, received: true, orderCode, orderId: createdOrderId }), {
      status: 200,
      headers: jsonHeaders
    });
  } catch (err) {
    const errText = JSON.stringify(err?.details || err?.message || '').slice(0, 400);
    const errLower = errText.toLowerCase();
    const isDuplicatePrintify =
      err?.status === 409 ||
      errLower.includes('already exists') ||
      errLower.includes('8150') ||
      errLower.includes('external_id');

    if (isDuplicatePrintify) {
      let recoveredId = null;
      let recoveredStatus = 'on-hold';
      try {
        const listPayload = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders.json?limit=50`);
        const pOrders = Array.isArray(listPayload?.data) ? listPayload.data : (Array.isArray(listPayload) ? listPayload : []);
        const found = pOrders.find(o => String(o?.external_id || '') === sessionId);
        if (found && found.id) {
          recoveredId = String(found.id);
          recoveredStatus = String(found.status || 'on-hold');
        }
      } catch (lookupErr) {}

      if (recoveredId) {
        await runTursoSql(
          env,
          `UPDATE plate_orders
           SET printify_order_id = ?, printify_status = ?, printify_error = NULL, updated_at = ?
           WHERE stripe_session_id = ? AND (printify_order_id IS NULL OR printify_order_id = '')`,
          [recoveredId, recoveredStatus, new Date().toISOString(), sessionId]
        ).catch(() => {});
      } else {
        await runTursoSql(
          env,
          `UPDATE plate_orders
           SET printify_status = 'pending-review', printify_error = ?, updated_at = ?
           WHERE stripe_session_id = ? AND (printify_order_id IS NULL OR printify_order_id = '')`,
          [`Printify duplicate reported without order match: ${errText}`.slice(0, 400), new Date().toISOString(), sessionId]
        ).catch(() => {});
        await dispatchAdminAlert(context, env, {
          title: `DUPLICATE BACKFILL NEEDED ${orderCode}`,
          body: `Printify reported external_id exists for ${orderCode} (${baseDbOrder.customerName}), but lookup did not match.`,
          isError: true
        });
      }
      return new Response(JSON.stringify({ ok: true, received: true, orderCode, duplicate: true, orderId: recoveredId }), {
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
    await dispatchAdminAlert(context, env, {
      title: `PROBLEMA ORDINE ${orderCode}`,
      body: `Cliente: ${baseDbOrder.customerName} (${addressTo.country}) | Errore Printify: ${errText.slice(0, 220)}`,
      isError: true
    });
    return new Response(JSON.stringify({ error: 'Failed to forward order to Printify' }), {
      status: 500,
      headers: jsonHeaders
    });
  }
}
