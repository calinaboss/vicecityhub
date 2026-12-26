import { runTursoSql, getAuthenticatedUser } from '../_turso.js';
import { printifyFetch, fetchAllPrintifyProducts, resolveShopId } from './_printify.js';
import { ensurePlateOrdersTable, normalizePrintifyAddress } from './_orders-db.js';
import { ensureViStoreAuthTables } from './_auth.js';
import { sendAdminAlert } from './_notify.js';

const NO_CACHE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, private',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow'
};

async function requireAdmin(request, env) {
  const authUser = await getAuthenticatedUser(request, env);
  if (!authUser) return null;
  const adminEmail = (env?.ADMIN_EMAIL || '').trim().toLowerCase();
  const isAdminEmail = Boolean(adminEmail && authUser.email && authUser.email.toLowerCase() === adminEmail);
  if (authUser.role === 'admin' || isAdminEmail) {
    return authUser;
  }
  return null;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const admin = await requireAdmin(request, env);
  if (!admin) {
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403, headers: NO_CACHE_HEADERS });
  }

  try {
    await ensurePlateOrdersTable(env);
    await ensureViStoreAuthTables(env);
    const { rows } = await runTursoSql(env, `SELECT * FROM plate_orders ORDER BY created_at DESC LIMIT 200`);
    const orders = (rows || []).map(row => {
      let items = [];
      let shippingAddress = null;
      let shipments = [];
      try { items = row.items_json ? JSON.parse(row.items_json) : []; } catch (e) {}
      try { shippingAddress = row.shipping_address_json ? JSON.parse(row.shipping_address_json) : null; } catch (e) {}
      try { shipments = row.shipments_json ? JSON.parse(row.shipments_json) : []; } catch (e) {}
      return {
        orderCode: row.order_code || '',
        stripeSessionId: row.stripe_session_id || '',
        createdAt: row.created_at || '',
        updatedAt: row.updated_at || '',
        customerName: row.customer_name || '',
        customerEmail: row.customer_email || '',
        shippingCity: row.shipping_city || '',
        shippingCountry: row.shipping_country || '',
        shippingAddress,
        items,
        shipments: Array.isArray(shipments) ? shipments : [],
        totalCents: Number(row.total_cents || 0),
        currency: row.currency || 'usd',
        paymentStatus: row.payment_status || 'paid',
        printifyShopId: row.printify_shop_id || '',
        printifyOrderId: row.printify_order_id || '',
        printifyStatus: row.printify_status || 'processing',
        printifyError: row.printify_error || '',
        trackingNumber: row.tracking_number || '',
        trackingUrl: row.tracking_url || ''
      };
    });

    const { rows: userRows } = await runTursoSql(
      env,
      `SELECT id, email, full_name, google_id,
              CASE WHEN password_hash IS NOT NULL AND password_hash != '' THEN 1 ELSE 0 END AS has_password,
              created_at, last_login_at
       FROM vistore_users ORDER BY created_at DESC LIMIT 300`
    );

    const ordersByEmail = new Map();
    for (const o of orders) {
      const em = String(o.customerEmail || '').toLowerCase();
      if (!em) continue;
      const cur = ordersByEmail.get(em) || { count: 0, spentCents: 0 };
      cur.count += 1;
      if (o.printifyStatus !== 'canceled') cur.spentCents += o.totalCents;
      ordersByEmail.set(em, cur);
    }

    const accounts = (userRows || []).map(u => {
      const em = String(u.email || '').toLowerCase();
      const agg = ordersByEmail.get(em) || { count: 0, spentCents: 0 };
      return {
        id: u.id,
        email: u.email,
        fullName: u.full_name || '',
        provider: u.google_id ? 'Google' : (Number(u.has_password) ? 'Email' : 'ViceCityHub'),
        createdAt: u.created_at || '',
        lastLoginAt: u.last_login_at || '',
        ordersCount: agg.count,
        totalSpentCents: agg.spentCents
      };
    });

    const stats = {
      totalOrders: orders.length,
      totalRevenueCents: orders.filter(o => String(o.printifyStatus || '').toLowerCase() !== 'canceled').reduce((s, o) => s + o.totalCents, 0),
      onHold: orders.filter(o => {
        const st = String(o.printifyStatus || '').toLowerCase();
        return st === 'on-hold' || st === 'processing' || st === 'confirmed' || st === 'held-manual-only';
      }).length,
      heldManualOnly: orders.filter(o => String(o.printifyStatus || '').toLowerCase() === 'held-manual-only').length,
      inProduction: orders.filter(o => String(o.printifyStatus || '').toLowerCase() === 'in-production').length,
      shipped: orders.filter(o => {
        const st = String(o.printifyStatus || '').toLowerCase();
        return st.includes('ship') || st.includes('fulfill') || st === 'delivered';
      }).length,
      errors: orders.filter(o => Boolean(o.printifyError) || String(o.printifyStatus || '').toLowerCase() === 'pending-review').length,
      totalAccounts: accounts.length
    };

    return new Response(JSON.stringify({
      ok: true,
      adminEmail: admin.email || '',
      printifyFulfillmentEnabled: String(env.PRINTIFY_FULFILLMENT_ENABLED || '').toLowerCase() === 'true',
      stats,
      orders,
      accounts
    }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Failed to load admin orders' }), { status: 500, headers: NO_CACHE_HEADERS });
  }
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

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!isSameOrigin(request)) {
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden origin' }), { status: 403, headers: NO_CACHE_HEADERS });
  }
  const admin = await requireAdmin(request, env);
  if (!admin) {
    return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403, headers: NO_CACHE_HEADERS });
  }

  const csrfHeader = (request.headers.get('X-Requested-With') || '').trim();
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (csrfHeader !== 'ViStoreAdmin' || !contentType.includes('application/json')) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid request headers' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON' }), { status: 400, headers: NO_CACHE_HEADERS });
  }

  const action = String(body?.action || '').trim();
  const orderCode = String(body?.orderCode || '').trim().toUpperCase();
  const printifyLiveEnabled = String(env.PRINTIFY_FULFILLMENT_ENABLED || '').toLowerCase() === 'true';

  try {
    await ensurePlateOrdersTable(env);

    if (action === 'test_alert') {
      const hasWebhook = Boolean((env?.ADMIN_ALERT_WEBHOOK_URL || '').trim());
      if (!hasWebhook) {
        return new Response(JSON.stringify({ ok: true, pushSent: false, message: 'ADMIN_ALERT_WEBHOOK_URL not found on server' }), { status: 200, headers: NO_CACHE_HEADERS });
      }
      await sendAdminAlert(env, {
        title: '+$55.98',
        body: '2x Plates, 1x T-Shirt - Test Order (US)',
        priority: 'high'
      });
      return new Response(JSON.stringify({ ok: true, pushSent: true }), { status: 200, headers: NO_CACHE_HEADERS });
    }

    if (action === 'unlock_publishing') {
      const shopId = await resolveShopId(env);
      const list = await fetchAllPrintifyProducts(env, shopId);
      let unlocked = 0;
      for (const p of list) {
        if (p && p.id && p.is_locked) {
          try {
            await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/products/${encodeURIComponent(p.id)}/publishing_succeeded.json`, {
              method: 'POST',
              body: JSON.stringify({
                external: {
                  id: String(p.id),
                  handle: `https://vicecityhub.eu/plates?product=${encodeURIComponent(p.id)}`
                }
              })
            });
            unlocked += 1;
          } catch (e) {}
        }
      }
      return new Response(JSON.stringify({ ok: true, unlocked }), { status: 200, headers: NO_CACHE_HEADERS });
    }

    if (!/^VCH-[A-Z0-9]{6,14}$/.test(orderCode)) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid order code' }), { status: 400, headers: NO_CACHE_HEADERS });
    }

    const { rows } = await runTursoSql(env, `SELECT * FROM plate_orders WHERE order_code = ? LIMIT 1`, [orderCode]);
    if (!rows || rows.length === 0) {
      return new Response(JSON.stringify({ ok: false, error: 'Order not found' }), { status: 404, headers: NO_CACHE_HEADERS });
    }
    const row = rows[0];
    const shopId = String(row.printify_shop_id || '').trim();
    const pOrderId = String(row.printify_order_id || '').trim();
    const sessionId = String(row.stripe_session_id || '').trim();
    const currentStatus = String(row.printify_status || '').toLowerCase();
    const isTestOrder = sessionId.startsWith('cs_test_') || currentStatus === 'test-mode-blocked';

    if (action === 'create_printify_order') {
      if (!printifyLiveEnabled) {
        return new Response(JSON.stringify({
          ok: false,
          error: 'Printify fulfillment is paused (set PRINTIFY_FULFILLMENT_ENABLED=true in Cloudflare env to enable)'
        }), { status: 403, headers: NO_CACHE_HEADERS });
      }
      if (isTestOrder) {
        return new Response(JSON.stringify({ ok: false, error: 'Test orders cannot be sent to Printify' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      if (pOrderId) {
        return new Response(JSON.stringify({ ok: false, error: 'Order already has a Printify order ID' }), { status: 409, headers: NO_CACHE_HEADERS });
      }
      let storedItems = [];
      let rawAddr = null;
      try { storedItems = row.items_json ? JSON.parse(row.items_json) : []; } catch (e) {}
      try { rawAddr = row.shipping_address_json ? JSON.parse(row.shipping_address_json) : null; } catch (e) {}
      const lineItems = storedItems
        .filter(i => i && i.productId && i.variantId)
        .map(i => ({
          product_id: String(i.productId),
          variant_id: Number(i.variantId),
          quantity: Math.max(1, Math.min(10, parseInt(i.quantity, 10) || 1))
        }));
      if (lineItems.length === 0) {
        return new Response(JSON.stringify({ ok: false, error: 'Order has no valid Printify line items' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      const normalizedAddr = normalizePrintifyAddress({
        ...(rawAddr || {}),
        name: rawAddr?.name || row.customer_name || '',
        email: rawAddr?.email || row.customer_email || '',
        city: rawAddr?.city || row.shipping_city || '',
        country: rawAddr?.country || row.shipping_country || ''
      });
      if (!normalizedAddr.address1 || !normalizedAddr.city || !normalizedAddr.country) {
        return new Response(JSON.stringify({ ok: false, error: 'Order shipping address is incomplete' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      const targetShopId = shopId || await resolveShopId(env);
      const prevStatus = row.printify_status || 'pending-review';
      const lockRes = await runTursoSql(
        env,
        `UPDATE plate_orders SET printify_status = 'updating', updated_at = ?
         WHERE order_code = ?
           AND (printify_order_id IS NULL OR printify_order_id = '')
           AND LOWER(COALESCE(printify_status, '')) IN ('pending-review', 'held-manual-only', 'processing')`,
        [new Date().toISOString(), orderCode]
      );
      if (!lockRes || Number(lockRes.affectedRowCount || 0) !== 1) {
        return new Response(JSON.stringify({ ok: false, error: 'Order is already being updated or cannot be created right now' }), { status: 409, headers: NO_CACHE_HEADERS });
      }

      const externalId = sessionId || orderCode;
      try {
        const created = await printifyFetch(env, `/shops/${encodeURIComponent(targetShopId)}/orders.json`, {
          method: 'POST',
          body: JSON.stringify({
            external_id: externalId,
            label: orderCode,
            line_items: lineItems,
            shipping_method: 1,
            is_printify_express: false,
            is_economy_shipping: false,
            send_shipping_notification: true,
            address_to: normalizedAddr
          })
        });
        if (!created || !created.id) {
          throw new Error('Printify response missing order ID');
        }
        const createdId = String(created.id);
        const createdStatus = String(created.status || 'on-hold');
        await runTursoSql(
          env,
          `UPDATE plate_orders
           SET printify_shop_id = ?, printify_order_id = ?, printify_status = ?, printify_error = NULL, updated_at = ?
           WHERE order_code = ?`,
          [targetShopId, createdId, createdStatus, new Date().toISOString(), orderCode]
        );
        return new Response(JSON.stringify({ ok: true, orderId: createdId, status: createdStatus }), { status: 200, headers: NO_CACHE_HEADERS });
      } catch (createErr) {
        const errText = String(createErr?.details ? JSON.stringify(createErr.details) : createErr?.message || 'Printify creation failed').slice(0, 400);
        const errLower = errText.toLowerCase();
        if (createErr?.status === 409 || errLower.includes('already exists') || errLower.includes('8150') || errLower.includes('external_id')) {
          try {
            const listPayload = await printifyFetch(env, `/shops/${encodeURIComponent(targetShopId)}/orders.json?limit=50`);
            const pOrders = Array.isArray(listPayload?.data) ? listPayload.data : (Array.isArray(listPayload) ? listPayload : []);
            const found = pOrders.find(o => String(o?.external_id || '') === externalId);
            if (found && found.id) {
              const recoveredId = String(found.id);
              const recoveredStatus = String(found.status || 'on-hold');
              await runTursoSql(
                env,
                `UPDATE plate_orders
                 SET printify_shop_id = ?, printify_order_id = ?, printify_status = ?, printify_error = NULL, updated_at = ?
                 WHERE order_code = ?`,
                [targetShopId, recoveredId, recoveredStatus, new Date().toISOString(), orderCode]
              );
              return new Response(JSON.stringify({ ok: true, orderId: recoveredId, status: recoveredStatus, recovered: true }), { status: 200, headers: NO_CACHE_HEADERS });
            }
          } catch (lookupErr) {}
        }
        await runTursoSql(
          env,
          `UPDATE plate_orders SET printify_status = ?, printify_error = ?, updated_at = ? WHERE order_code = ? AND LOWER(COALESCE(printify_status, '')) = 'updating'`,
          [prevStatus, errText, new Date().toISOString(), orderCode]
        ).catch(() => {});
        return new Response(JSON.stringify({ ok: false, error: 'Failed to create Printify order' }), { status: 502, headers: NO_CACHE_HEADERS });
      }
    }

    if (action === 'submit_order') {
      if (!printifyLiveEnabled) {
        return new Response(JSON.stringify({
          ok: false,
          error: 'Printify fulfillment is paused (set PRINTIFY_FULFILLMENT_ENABLED=true in Cloudflare env to enable)'
        }), { status: 403, headers: NO_CACHE_HEADERS });
      }
      if (isTestOrder) {
        return new Response(JSON.stringify({ ok: false, error: 'Test orders cannot be submitted to Printify' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      if (!shopId || !pOrderId) {
        return new Response(JSON.stringify({ ok: false, error: 'Missing Printify order ID' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      const prevStatus = row.printify_status || 'on-hold';
      const lockRes = await runTursoSql(
        env,
        `UPDATE plate_orders SET printify_status = 'updating', updated_at = ?
         WHERE order_code = ? AND LOWER(COALESCE(printify_status, '')) IN ('on-hold', 'confirmed', 'pending-review')`,
        [new Date().toISOString(), orderCode]
      );
      if (!lockRes || Number(lockRes.affectedRowCount || 0) !== 1) {
        return new Response(JSON.stringify({ ok: false, error: 'Order is already being updated or cannot be submitted in its current state' }), { status: 409, headers: NO_CACHE_HEADERS });
      }
      try {
        await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(pOrderId)}/send_to_production.json`, {
          method: 'POST'
        });
        await runTursoSql(
          env,
          `UPDATE plate_orders SET printify_status = ?, printify_error = NULL, updated_at = ? WHERE order_code = ?`,
          ['in-production', new Date().toISOString(), orderCode]
        );
        return new Response(JSON.stringify({ ok: true, status: 'in-production' }), { status: 200, headers: NO_CACHE_HEADERS });
      } catch (submitErr) {
        const errText = String(submitErr?.details ? JSON.stringify(submitErr.details) : submitErr?.message || 'Submit failed').slice(0, 400);
        await runTursoSql(
          env,
          `UPDATE plate_orders SET printify_status = ?, printify_error = ?, updated_at = ? WHERE order_code = ? AND LOWER(COALESCE(printify_status, '')) = 'updating'`,
          [prevStatus, errText, new Date().toISOString(), orderCode]
        ).catch(() => {});
        return new Response(JSON.stringify({ ok: false, error: 'Failed to submit order to Printify' }), { status: 502, headers: NO_CACHE_HEADERS });
      }
    }

    if (action === 'cancel_order') {
      if (isTestOrder) {
        return new Response(JSON.stringify({ ok: false, error: 'Test orders cannot be canceled on Printify' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      if (!shopId || !pOrderId) {
        return new Response(JSON.stringify({ ok: false, error: 'Missing Printify order ID' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      const prevStatus = row.printify_status || 'on-hold';
      const lockRes = await runTursoSql(
        env,
        `UPDATE plate_orders SET printify_status = 'updating', updated_at = ?
         WHERE order_code = ? AND LOWER(COALESCE(printify_status, '')) IN ('on-hold', 'confirmed', 'pending-review', 'in-production')`,
        [new Date().toISOString(), orderCode]
      );
      if (!lockRes || Number(lockRes.affectedRowCount || 0) !== 1) {
        return new Response(JSON.stringify({ ok: false, error: 'Order is already being updated or cannot be canceled in its current state' }), { status: 409, headers: NO_CACHE_HEADERS });
      }
      try {
        await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(pOrderId)}/cancel.json`, {
          method: 'POST'
        });
        await runTursoSql(
          env,
          `UPDATE plate_orders SET printify_status = ?, updated_at = ? WHERE order_code = ?`,
          ['canceled', new Date().toISOString(), orderCode]
        );
        return new Response(JSON.stringify({ ok: true, status: 'canceled' }), { status: 200, headers: NO_CACHE_HEADERS });
      } catch (cancelErr) {
        const errText = String(cancelErr?.details ? JSON.stringify(cancelErr.details) : cancelErr?.message || 'Cancel failed').slice(0, 400);
        await runTursoSql(
          env,
          `UPDATE plate_orders SET printify_status = ?, printify_error = ?, updated_at = ? WHERE order_code = ? AND LOWER(COALESCE(printify_status, '')) = 'updating'`,
          [prevStatus, errText, new Date().toISOString(), orderCode]
        ).catch(() => {});
        return new Response(JSON.stringify({ ok: false, error: 'Failed to cancel order on Printify' }), { status: 502, headers: NO_CACHE_HEADERS });
      }
    }

    if (action === 'refresh_order') {
      if (!shopId || !pOrderId) {
        return new Response(JSON.stringify({ ok: false, error: 'Missing Printify order ID' }), { status: 400, headers: NO_CACHE_HEADERS });
      }
      const pOrder = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(pOrderId)}.json`);
      const nextStatus = String(pOrder?.status || row.printify_status || 'on-hold');
      const rawShipments = Array.isArray(pOrder?.shipments) ? pOrder.shipments : [];
      const normalizedShipments = rawShipments
        .filter(s => s && (s.number || s.url))
        .map(s => ({
          carrier: String(s.carrier || '').trim().slice(0, 60),
          number: String(s.number || '').trim().slice(0, 80),
          url: String(s.url || '').trim().slice(0, 300),
          deliveredAt: s.delivered_at ? String(s.delivered_at) : null
        }));
      const shipmentsJson = normalizedShipments.length > 0 ? JSON.stringify(normalizedShipments) : (row.shipments_json || null);
      const firstShip = normalizedShipments[0] || null;
      const trackingNumber = firstShip?.number || row.tracking_number || null;
      const trackingUrl = firstShip?.url || row.tracking_url || null;
      await runTursoSql(
        env,
        `UPDATE plate_orders SET printify_status = ?, tracking_number = ?, tracking_url = ?, shipments_json = ?, updated_at = ? WHERE order_code = ?`,
        [nextStatus, trackingNumber, trackingUrl, shipmentsJson, new Date().toISOString(), orderCode]
      );
      return new Response(JSON.stringify({ ok: true, status: nextStatus, trackingNumber, trackingUrl, shipments: normalizedShipments }), { status: 200, headers: NO_CACHE_HEADERS });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Unsupported action' }), { status: 400, headers: NO_CACHE_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Action failed' }), { status: 500, headers: NO_CACHE_HEADERS });
  }
}
