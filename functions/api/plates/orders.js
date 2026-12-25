import { runTursoSql, getAuthenticatedUser } from '../_turso.js';
import { printifyFetch } from './_printify.js';
import { ensurePlateOrdersTable, buildOrderCode } from './_orders-db.js';
import { getViStoreUser, checkAuthRateLimit } from './_auth.js';

function maskEmail(email) {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 1) return s ? '***' : '';
  return s[0] + '***' + s.slice(at);
}

function formatPublicOrder(row, includeShippingAddress = false) {
  let items = [];
  try {
    items = row.items_json ? JSON.parse(row.items_json) : [];
  } catch (e) {}
  let shippingAddress = null;
  if (includeShippingAddress && row.shipping_address_json) {
    try {
      shippingAddress = JSON.parse(row.shipping_address_json);
    } catch (e) {}
  }
  return {
    orderCode: row.order_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    totalCents: Number(row.total_cents || 0),
    currency: row.currency || 'usd',
    paymentStatus: row.payment_status || 'paid',
    status: row.printify_status || 'processing',
    shippingCity: row.shipping_city || '',
    shippingCountry: row.shipping_country || '',
    shippingAddress,
    maskedEmail: maskEmail(row.customer_email),
    trackingNumber: row.tracking_number || '',
    trackingUrl: row.tracking_url || '',
    items
  };
}

async function refreshPrintifyStatus(env, row) {
  if (!row || !row.printify_shop_id || !row.printify_order_id) return row;
  const st = String(row.printify_status || '').toLowerCase();
  if (st === 'delivered' || st === 'canceled' || st === 'test-mode-blocked') return row;
  const lastUpd = row.updated_at ? new Date(row.updated_at).getTime() : 0;
  if (Number.isFinite(lastUpd) && (Date.now() - lastUpd) < 60000) return row;
  try {
    const pOrder = await printifyFetch(
      env,
      `/shops/${encodeURIComponent(row.printify_shop_id)}/orders/${encodeURIComponent(row.printify_order_id)}.json`
    );
    const nextStatus = String(pOrder?.status || row.printify_status || 'on-hold');
    const shipment = Array.isArray(pOrder?.shipments) && pOrder.shipments.length > 0 ? pOrder.shipments[0] : null;
    const trackingNumber = shipment?.number || row.tracking_number || null;
    const trackingUrl = shipment?.url || row.tracking_url || null;

    if (nextStatus !== row.printify_status || trackingNumber !== row.tracking_number || trackingUrl !== row.tracking_url) {
      await runTursoSql(
        env,
        `UPDATE plate_orders SET printify_status = ?, tracking_number = ?, tracking_url = ?, updated_at = ? WHERE order_code = ?`,
        [nextStatus, trackingNumber, trackingUrl, new Date().toISOString(), row.order_code]
      );
      return {
        ...row,
        printify_status: nextStatus,
        tracking_number: trackingNumber,
        tracking_url: trackingUrl
      };
    }
  } catch (e) {}
  return row;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };

  try {
    await ensurePlateOrdersTable(env);
    const url = new URL(request.url);
    const sessionId = (url.searchParams.get('session_id') || '').trim();
    const code = (url.searchParams.get('code') || '').trim().toUpperCase();
    const email = (url.searchParams.get('email') || '').trim().toLowerCase();
    const isMine = url.searchParams.get('mine') === '1';
    const isAdminReq = url.searchParams.get('admin') === '1';

    if (isMine) {
      const allowedMine = await checkAuthRateLimit(request, env, 'orders_read', 30);
      if (!allowedMine) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many requests. Please wait a minute.' }), { status: 429, headers: jsonHeaders });
      }
      const storeUser = await getViStoreUser(request, env);
      if (!storeUser) {
        return new Response(JSON.stringify({ ok: true, signedIn: false, orders: [] }), { status: 200, headers: jsonHeaders });
      }
      const { rows } = await runTursoSql(
        env,
        `SELECT * FROM plate_orders WHERE LOWER(customer_email) = LOWER(?) ORDER BY created_at DESC LIMIT 50`,
        [storeUser.email]
      );
      const formatted = [];
      for (const r of (rows || [])) {
        const fresh = await refreshPrintifyStatus(env, r);
        formatted.push(formatPublicOrder(fresh, false));
      }
      return new Response(JSON.stringify({
        ok: true,
        signedIn: true,
        user: { email: storeUser.email, fullName: storeUser.fullName },
        orders: formatted
      }), { status: 200, headers: jsonHeaders });
    }

    if (isAdminReq) {
      const authUser = await getAuthenticatedUser(request, env);
      const isAdminEmail = Boolean(
        authUser &&
        env?.ADMIN_EMAIL &&
        authUser.email &&
        authUser.email.toLowerCase() === env.ADMIN_EMAIL.trim().toLowerCase()
      );
      if (!authUser || (authUser.role !== 'admin' && !isAdminEmail)) {
        return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), { status: 403, headers: jsonHeaders });
      }
      const { rows } = await runTursoSql(env, `SELECT * FROM plate_orders ORDER BY created_at DESC LIMIT 50`);
      return new Response(JSON.stringify({ ok: true, orders: rows || [] }), { status: 200, headers: jsonHeaders });
    }

    if (sessionId) {
      const allowedSess = await checkAuthRateLimit(request, env, 'orders_read', 30);
      if (!allowedSess) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many requests. Please wait a minute.' }), { status: 429, headers: jsonHeaders });
      }
      if (!/^cs_(test|live)_[a-zA-Z0-9]{10,120}$/.test(sessionId)) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid session ID' }), { status: 400, headers: jsonHeaders });
      }
      const storeUser = await getViStoreUser(request, env);
      if (!storeUser || !storeUser.email) {
        return new Response(JSON.stringify({ ok: false, error: 'Sign in required to view order details' }), { status: 401, headers: jsonHeaders });
      }
      const { rows } = await runTursoSql(env, `SELECT * FROM plate_orders WHERE stripe_session_id = ? LIMIT 1`, [sessionId]);
      if (rows && rows.length > 0) {
        const row = rows[0];
        if (!row.customer_email || row.customer_email.toLowerCase() !== storeUser.email.toLowerCase()) {
          return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), { status: 403, headers: jsonHeaders });
        }
        const fresh = await refreshPrintifyStatus(env, row);
        return new Response(JSON.stringify({ ok: true, found: true, order: formatPublicOrder(fresh, true) }), { status: 200, headers: jsonHeaders });
      }
      return new Response(JSON.stringify({
        ok: true,
        found: false,
        order: {
          orderCode: buildOrderCode(sessionId),
          status: 'processing',
          paymentStatus: 'paid',
          items: []
        }
      }), { status: 200, headers: jsonHeaders });
    }

    if (code && email) {
      const allowed = await checkAuthRateLimit(request, env, 'order_lookup');
      if (!allowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many lookup attempts. Please wait a few minutes.' }), { status: 429, headers: jsonHeaders });
      }
      if (!/^VCH-[A-Z0-9]{6,12}$/.test(code) || !email.includes('@')) {
        return new Response(JSON.stringify({ ok: false, error: 'Invalid order code or email' }), { status: 400, headers: jsonHeaders });
      }
      const { rows } = await runTursoSql(
        env,
        `SELECT * FROM plate_orders WHERE UPPER(order_code) = ? AND LOWER(customer_email) = ? LIMIT 1`,
        [code, email]
      );
      if (!rows || rows.length === 0) {
        return new Response(JSON.stringify({ ok: false, error: 'Order not found. Double-check your order code and email.' }), { status: 404, headers: jsonHeaders });
      }
      const fresh = await refreshPrintifyStatus(env, rows[0]);
      return new Response(JSON.stringify({ ok: true, found: true, order: formatPublicOrder(fresh) }), { status: 200, headers: jsonHeaders });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Provide session_id or code + email' }), { status: 400, headers: jsonHeaders });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Unable to load order right now' }), { status: 500, headers: jsonHeaders });
  }
}
