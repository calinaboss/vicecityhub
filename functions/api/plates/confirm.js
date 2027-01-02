import { runTursoSql } from '../_turso.js';
import { printifyFetch } from './_printify.js';
import { ensurePlateOrdersTable, normalizePrintifyAddress } from './_orders-db.js';
import { sendAdminAlert } from './_notify.js';
import { getViStoreUser, checkAuthRateLimit } from './_auth.js';

const ALLOWED_COUNTRIES = new Set([
  'US', 'CA', 'GB', 'IT', 'DE', 'FR', 'ES', 'NL', 'BE', 'AT',
  'PT', 'IE', 'PL', 'SE', 'DK', 'FI', 'CH', 'NO', 'CZ', 'GR',
  'RO', 'HU', 'AU', 'NZ'
]);

const REGION_REQUIRED_COUNTRIES = new Set(['US', 'CA', 'AU']);

function isSameOrigin(request) {
  const origin = (request.headers.get('Origin') || '').trim();
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (!origin) return secFetchSite !== 'cross-site';
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch (e) {
    return false;
  }
}

function cleanStr(val, maxLen = 120) {
  return String(val || '').trim().slice(0, maxLen);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow'
  };

  if (!isSameOrigin(request)) {
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden origin' }), { status: 403, headers: jsonHeaders });
  }

  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return new Response(JSON.stringify({ ok: false, error: 'Unsupported content type' }), { status: 415, headers: jsonHeaders });
  }

  const storeUser = await getViStoreUser(request, env);
  if (!storeUser || !storeUser.email) {
    return new Response(JSON.stringify({ ok: false, error: 'Please sign in to confirm or edit your order' }), { status: 401, headers: jsonHeaders });
  }

  const allowed = await checkAuthRateLimit(request, env, 'confirm_order');
  if (!allowed) {
    return new Response(JSON.stringify({ ok: false, error: 'Too many requests. Please wait a few minutes.' }), { status: 429, headers: jsonHeaders });
  }

  let body;
  try {
    const rawText = await request.text();
    if (!rawText || rawText.length > 8192) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid request size' }), { status: 413, headers: jsonHeaders });
    }
    body = JSON.parse(rawText);
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), { status: 400, headers: jsonHeaders });
  }

  const sessionId = cleanStr(body?.sessionId, 140);
  const action = cleanStr(body?.action || 'confirm', 32);
  if (action !== 'confirm' && action !== 'update_and_confirm') {
    return new Response(JSON.stringify({ ok: false, error: 'Unsupported action' }), { status: 400, headers: jsonHeaders });
  }

  if (!/^cs_(test|live)_[a-zA-Z0-9]{10,120}$/.test(sessionId)) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid session ID' }), { status: 400, headers: jsonHeaders });
  }

  const printifyLiveEnabled = String(env.PRINTIFY_FULFILLMENT_ENABLED || '').toLowerCase() === 'true';
  const isTestSession = sessionId.startsWith('cs_test_');
  let lockedOrder = false;
  let orderCodeForAlert = sessionId;

  try {
    await ensurePlateOrdersTable(env);
    const { rows } = await runTursoSql(env, `SELECT * FROM plate_orders WHERE stripe_session_id = ? LIMIT 1`, [sessionId]);
    if (!rows || rows.length === 0) {
      return new Response(JSON.stringify({ ok: false, error: 'Order not ready yet' }), { status: 404, headers: jsonHeaders });
    }

    const row = rows[0];
    orderCodeForAlert = row.order_code || sessionId;
    const isGoogleVerified = Boolean(storeUser.hasGoogle || storeUser.google_id);
    const isOwner = (row.user_id && row.user_id === storeUser.id) ||
      (!row.user_id && row.customer_email && row.customer_email.toLowerCase() === storeUser.email.toLowerCase() && isGoogleVerified);
    if (!isOwner) {
      return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403, headers: jsonHeaders });
    }

    const currentStatus = String(row.printify_status || '').toLowerCase();
    const hasPrintifyOrderId = Boolean(cleanStr(row.printify_order_id, 64));
    if (printifyLiveEnabled) {
      if (currentStatus !== 'on-hold' || !hasPrintifyOrderId) {
        return new Response(JSON.stringify({ ok: false, error: 'Order is not ready for confirmation or is already locked' }), { status: 409, headers: jsonHeaders });
      }
    } else if (currentStatus !== 'on-hold' && currentStatus !== 'held-manual-only') {
      return new Response(JSON.stringify({ ok: false, error: 'Order is not eligible for confirmation or address update' }), { status: 409, headers: jsonHeaders });
    }

    const createdMs = row.created_at ? new Date(row.created_at).getTime() : Date.now();
    if (Number.isFinite(createdMs) && (Date.now() - createdMs) > 30 * 60 * 1000) {
      return new Response(JSON.stringify({ ok: false, error: 'Edit window expired' }), { status: 409, headers: jsonHeaders });
    }

    const shopId = cleanStr(row.printify_shop_id, 32);
    let activeOrderId = cleanStr(row.printify_order_id, 64);
    let finalAddress = null;
    try {
      finalAddress = row.shipping_address_json ? JSON.parse(row.shipping_address_json) : null;
    } catch (e) {}

    let storedItems = [];
    try {
      storedItems = row.items_json ? JSON.parse(row.items_json) : [];
    } catch (e) {}
    const lineItems = storedItems
      .filter(i => i && i.productId && i.variantId)
      .map(i => ({
        product_id: String(i.productId),
        variant_id: Number(i.variantId),
        quantity: Math.max(1, Math.min(10, parseInt(i.quantity, 10) || 1))
      }));

    if (lineItems.length === 0) {
      return new Response(JSON.stringify({ ok: false, error: 'Order items are incomplete; please contact support' }), { status: 400, headers: jsonHeaders });
    }

    let validatedUpdatedAddr = null;
    if (action === 'update_and_confirm' && body?.address) {
      const a = body.address;
      const updatedAddr = normalizePrintifyAddress({
        first_name: a.first_name || finalAddress?.first_name || '',
        last_name: a.last_name || finalAddress?.last_name || '',
        email: finalAddress?.email || row.customer_email || '',
        phone: a.phone || finalAddress?.phone || '',
        country: a.country || finalAddress?.country || '',
        region: a.region ?? '',
        address1: a.address1 || '',
        address2: a.address2 || '',
        city: a.city || '',
        zip: a.zip ?? ''
      });

      if (!updatedAddr.first_name || !updatedAddr.address1 || !updatedAddr.city || !updatedAddr.country) {
        return new Response(JSON.stringify({ ok: false, error: 'Please complete all required shipping fields' }), { status: 400, headers: jsonHeaders });
      }
      if (!ALLOWED_COUNTRIES.has(updatedAddr.country)) {
        return new Response(JSON.stringify({ ok: false, error: 'Selected shipping country is not supported' }), { status: 400, headers: jsonHeaders });
      }
      if (REGION_REQUIRED_COUNTRIES.has(updatedAddr.country) && !updatedAddr.region) {
        return new Response(JSON.stringify({ ok: false, error: 'State or province is required for US, Canada, and Australia' }), { status: 400, headers: jsonHeaders });
      }
      const origCountry = cleanStr(finalAddress?.country || row.shipping_country, 4).toUpperCase();
      if (origCountry && updatedAddr.country !== origCountry) {
        return new Response(JSON.stringify({ ok: false, error: 'Shipping country cannot be changed after checkout. You can still update your street, city, or ZIP code.' }), { status: 400, headers: jsonHeaders });
      }
      validatedUpdatedAddr = updatedAddr;
    }

    const lockSql = printifyLiveEnabled
      ? `UPDATE plate_orders SET printify_status = 'updating', updated_at = ? WHERE stripe_session_id = ? AND LOWER(COALESCE(printify_status, '')) = 'on-hold' AND printify_order_id IS NOT NULL AND printify_order_id != ''`
      : `UPDATE plate_orders SET printify_status = 'updating', updated_at = ? WHERE stripe_session_id = ? AND LOWER(COALESCE(printify_status, '')) IN ('on-hold', 'held-manual-only')`;
    const lockRes = await runTursoSql(env, lockSql, [new Date().toISOString(), sessionId]);
    if (!lockRes || Number(lockRes.affectedRowCount || 0) !== 1) {
      return new Response(JSON.stringify({ ok: false, error: 'Order is already being processed or confirmed' }), { status: 409, headers: jsonHeaders });
    }
    lockedOrder = true;

    if (validatedUpdatedAddr) {
      const updatedAddr = validatedUpdatedAddr;

      if (printifyLiveEnabled && !isTestSession && shopId && activeOrderId) {
        const oldOrderId = activeOrderId;
        const recreated = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders.json`, {
          method: 'POST',
          body: JSON.stringify({
            external_id: `${sessionId}-rev-1`,
            label: row.order_code,
            line_items: lineItems,
            shipping_method: 1,
            is_printify_express: false,
            is_economy_shipping: false,
            send_shipping_notification: true,
            address_to: updatedAddr
          })
        });
        if (!recreated || !recreated.id) {
          throw new Error('Printify replacement order response missing ID');
        }
        const newOrderId = String(recreated.id);
        activeOrderId = newOrderId;
        finalAddress = updatedAddr;

        await runTursoSql(
          env,
          `UPDATE plate_orders SET
            customer_name = ?,
            shipping_city = ?,
            shipping_country = ?,
            shipping_address_json = ?,
            printify_order_id = ?,
            updated_at = ?
          WHERE stripe_session_id = ?`,
          [
            `${finalAddress.first_name} ${finalAddress.last_name}`.trim(),
            finalAddress.city,
            finalAddress.country,
            JSON.stringify(finalAddress),
            newOrderId,
            new Date().toISOString(),
            sessionId
          ]
        );

        try {
          await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(oldOrderId)}/cancel.json`, {
            method: 'POST'
          });
        } catch (cancelErr) {
          let alreadyCanceled = false;
          try {
            const existingP = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(oldOrderId)}.json`);
            alreadyCanceled = String(existingP?.status || '').toLowerCase() === 'canceled';
          } catch (fetchErr) {}
          if (!alreadyCanceled) {
            let rollbackCanceled = false;
            try {
              await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(newOrderId)}/cancel.json`, {
                method: 'POST'
              });
              rollbackCanceled = true;
            } catch (rbErr) {}
            const rollbackErr = `Original order ${oldOrderId} could not be canceled; replacement ${newOrderId} rollback ${rollbackCanceled ? 'succeeded' : 'FAILED'}`.slice(0, 400);
            await runTursoSql(
              env,
              `UPDATE plate_orders SET
                customer_name = ?,
                shipping_city = ?,
                shipping_country = ?,
                shipping_address_json = ?,
                printify_order_id = ?,
                printify_status = 'pending-review',
                printify_error = ?,
                updated_at = ?
              WHERE stripe_session_id = ?`,
              [
                row.customer_name,
                row.shipping_city,
                row.shipping_country,
                row.shipping_address_json || null,
                oldOrderId,
                rollbackErr,
                new Date().toISOString(),
                sessionId
              ]
            ).catch(() => {});
            lockedOrder = false;
            await sendAdminAlert(env, {
              title: `Address edit failed ${row.order_code}`,
              body: rollbackErr,
              isError: true
            });
            return new Response(JSON.stringify({ ok: false, error: 'Order is already locked for fulfillment. Please contact support to adjust the address.' }), { status: 409, headers: jsonHeaders });
          }
        }
      } else {
        finalAddress = updatedAddr;
      }
    }

    let nextStatus = printifyLiveEnabled ? 'confirmed' : 'held-manual-only';
    if (
      printifyLiveEnabled &&
      !isTestSession &&
      String(env.PRINTIFY_AUTO_SUBMIT || '').toLowerCase() === 'true' &&
      shopId &&
      activeOrderId
    ) {
      await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(activeOrderId)}/send_to_production.json`, {
        method: 'POST'
      });
      nextStatus = 'in-production';
    }

    await runTursoSql(
      env,
      `UPDATE plate_orders SET
        customer_name = ?,
        shipping_city = ?,
        shipping_country = ?,
        shipping_address_json = ?,
        printify_order_id = ?,
        printify_status = ?,
        printify_error = NULL,
        updated_at = ?
      WHERE stripe_session_id = ?`,
      [
        finalAddress ? `${finalAddress.first_name} ${finalAddress.last_name}`.trim() : row.customer_name,
        finalAddress ? finalAddress.city : row.shipping_city,
        finalAddress ? finalAddress.country : row.shipping_country,
        finalAddress ? JSON.stringify(finalAddress) : row.shipping_address_json,
        activeOrderId || row.printify_order_id,
        nextStatus,
        new Date().toISOString(),
        sessionId
      ]
    );
    lockedOrder = false;

    if (action === 'update_and_confirm' && finalAddress) {
      const alertPromise = sendAdminAlert(env, {
        title: `Indirizzo modificato ${row.order_code}`,
        body: `Nuova destinazione: ${finalAddress.first_name} ${finalAddress.last_name}, ${finalAddress.address1}, ${finalAddress.city} (${finalAddress.country}) | Stato: ${nextStatus}`
      });
      if (typeof context.waitUntil === 'function') {
        context.waitUntil(alertPromise);
      } else {
        await alertPromise;
      }
    }

    return new Response(JSON.stringify({
      ok: true,
      status: nextStatus,
      orderId: activeOrderId || null,
      shippingAddress: finalAddress
    }), { status: 200, headers: jsonHeaders });
  } catch (err) {
    const errMsg = String(err?.details ? JSON.stringify(err.details) : err?.message || 'Confirmation failed').slice(0, 400);
    if (lockedOrder) {
      try {
        await runTursoSql(
          env,
          `UPDATE plate_orders SET printify_status = 'pending-review', printify_error = ?, updated_at = ? WHERE stripe_session_id = ? AND LOWER(COALESCE(printify_status, '')) = 'updating'`,
          [errMsg, new Date().toISOString(), sessionId]
        );
      } catch (e) {}
      try {
        await sendAdminAlert(env, {
          title: `Order confirmation failed ${orderCodeForAlert}`,
          body: `Order ${orderCodeForAlert} hit an error during confirmation and was moved to pending-review: ${errMsg.slice(0, 220)}`,
          isError: true
        });
      } catch (e) {}
    }
    return new Response(JSON.stringify({ ok: false, error: 'Unable to confirm order right now' }), { status: 500, headers: jsonHeaders });
  }
}
