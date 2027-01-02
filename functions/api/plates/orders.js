import { runTursoSql, getAuthenticatedUser, sanitizeExternalUrl } from '../_turso.js';
import { printifyFetch } from './_printify.js';
import { ensurePlateOrdersTable, buildOrderCode } from './_orders-db.js';
import { getViStoreUser, checkAuthRateLimit } from './_auth.js';
import { recordHoneypotHit } from '../_honeypot.js';

const SKIP_REFRESH_STATUSES = new Set([
  'delivered',
  'canceled',
  'test-mode-blocked',
  'updating',
  'held-manual-only',
  'pending-review'
]);

function maskEmail(email) {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 1) return s ? '***' : '';
  return s[0] + '***' + s.slice(at);
}

function safeTrackingUrl(raw) {
  return sanitizeExternalUrl(String(raw || '').trim());
}

function parseShipments(row) {
  let shipments = [];
  if (row && row.shipments_json) {
    try {
      const parsed = JSON.parse(row.shipments_json);
      if (Array.isArray(parsed)) {
        shipments = parsed
          .filter(s => s && (s.number || s.url))
          .map(s => ({
            carrier: String(s.carrier || '').trim().slice(0, 60),
            number: String(s.number || '').trim().slice(0, 80),
            url: safeTrackingUrl(s.url),
            deliveredAt: s.deliveredAt || null
          }));
      }
    } catch (e) {}
  }
  if (shipments.length === 0 && (row?.tracking_number || row?.tracking_url)) {
    shipments = [{
      carrier: '',
      number: row.tracking_number || '',
      url: safeTrackingUrl(row.tracking_url),
      deliveredAt: null
    }];
  }
  return shipments;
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
  const shipments = parseShipments(row);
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
    trackingNumber: row.tracking_number || (shipments[0]?.number || ''),
    trackingUrl: safeTrackingUrl(row.tracking_url) || (shipments[0]?.url || ''),
    shipments,
    items
  };
}

async function recoverStaleUpdatingLock(env, row) {
  if (!row) return row;
  const st = String(row.printify_status || '').toLowerCase();
  if (st !== 'updating') return row;
  const lastUpd = row.updated_at ? new Date(row.updated_at).getTime() : 0;
  if (!Number.isFinite(lastUpd) || (Date.now() - lastUpd) <= 2 * 60 * 1000) return row;
  const nowIso = new Date().toISOString();
  const staleIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  try {
    const res = await runTursoSql(
      env,
      `UPDATE plate_orders
       SET printify_status = 'pending-review',
           printify_error = COALESCE(printify_error, 'Recovered stale updating lock'),
           updated_at = ?
       WHERE order_code = ?
         AND LOWER(COALESCE(printify_status, '')) = 'updating'
         AND updated_at < ?`,
      [nowIso, row.order_code, staleIso]
    );
    if (res && Number(res.affectedRowCount || 0) === 1) {
      return {
        ...row,
        printify_status: 'pending-review',
        printify_error: row.printify_error || 'Recovered stale updating lock',
        updated_at: nowIso
      };
    }
  } catch (e) {}
  return row;
}

function isRefreshEligible(row) {
  if (!row || !row.printify_shop_id || !row.printify_order_id) return false;
  const st = String(row.printify_status || '').toLowerCase();
  if (SKIP_REFRESH_STATUSES.has(st)) return false;
  const lastUpd = row.updated_at ? new Date(row.updated_at).getTime() : 0;
  if (Number.isFinite(lastUpd) && (Date.now() - lastUpd) < 60000) return false;
  return true;
}

async function refreshPrintifyStatus(env, initialRow) {
  const row = await recoverStaleUpdatingLock(env, initialRow);
  if (!isRefreshEligible(row)) return row;
  const st = String(row.printify_status || '').toLowerCase();
  try {
    const pOrder = await printifyFetch(
      env,
      `/shops/${encodeURIComponent(row.printify_shop_id)}/orders/${encodeURIComponent(row.printify_order_id)}.json`
    );
    const remoteStatus = String(pOrder?.status || row.printify_status || 'on-hold');
    const nextStatus = (st === 'confirmed' && remoteStatus.toLowerCase() === 'on-hold')
      ? row.printify_status
      : remoteStatus;

    const rawShipments = Array.isArray(pOrder?.shipments) ? pOrder.shipments : [];
    const normalizedShipments = rawShipments
      .filter(s => s && (s.number || s.url))
      .map(s => ({
        carrier: String(s.carrier || '').trim().slice(0, 60),
        number: String(s.number || '').trim().slice(0, 80),
        url: safeTrackingUrl(s.url),
        deliveredAt: s.delivered_at ? String(s.delivered_at) : null
      }));
    const shipmentsJson = normalizedShipments.length > 0
      ? JSON.stringify(normalizedShipments)
      : (row.shipments_json || null);
    const firstShip = normalizedShipments[0] || null;
    const trackingNumber = firstShip?.number || row.tracking_number || null;
    const trackingUrl = firstShip?.url || row.tracking_url || null;
    const nowIso = new Date().toISOString();

    await runTursoSql(
      env,
      `UPDATE plate_orders
       SET printify_status = ?, tracking_number = ?, tracking_url = ?, shipments_json = ?, updated_at = ?
       WHERE order_code = ?
         AND LOWER(COALESCE(printify_status, '')) NOT IN ('updating', 'held-manual-only', 'pending-review')`,
      [nextStatus, trackingNumber, trackingUrl, shipmentsJson, nowIso, row.order_code]
    );
    return {
      ...row,
      printify_status: nextStatus,
      tracking_number: trackingNumber,
      tracking_url: trackingUrl,
      shipments_json: shipmentsJson,
      updated_at: nowIso
    };
  } catch (e) {}
  return row;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow'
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
      const allowedMine = await checkAuthRateLimit(request, env, 'orders_read', 60, '', 5 * 60 * 1000);
      if (!allowedMine) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many requests. Please wait a minute.' }), { status: 429, headers: jsonHeaders });
      }
      const storeUser = await getViStoreUser(request, env);
      if (!storeUser) {
        return new Response(JSON.stringify({ ok: true, signedIn: false, orders: [] }), { status: 200, headers: jsonHeaders });
      }
      const isGoogleVerified = Boolean(storeUser.hasGoogle || storeUser.google_id);
      const { rows } = isGoogleVerified
        ? await runTursoSql(
            env,
            `SELECT * FROM plate_orders WHERE user_id = ? OR (user_id IS NULL AND LOWER(customer_email) = LOWER(?)) ORDER BY created_at DESC LIMIT 50`,
            [storeUser.id, storeUser.email]
          )
        : await runTursoSql(
            env,
            `SELECT * FROM plate_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`,
            [storeUser.id]
          );

      const workingRows = [];
      for (const r of (rows || [])) {
        workingRows.push(await recoverStaleUpdatingLock(env, r));
      }

      const refreshIndices = [];
      for (let i = 0; i < workingRows.length && refreshIndices.length < 5; i++) {
        if (isRefreshEligible(workingRows[i])) {
          refreshIndices.push(i);
        }
      }

      if (refreshIndices.length > 0) {
        const results = await Promise.allSettled(
          refreshIndices.map(idx => refreshPrintifyStatus(env, workingRows[idx]))
        );
        results.forEach((res, pos) => {
          if (res.status === 'fulfilled' && res.value) {
            workingRows[refreshIndices[pos]] = res.value;
          }
        });
      }

      const formatted = workingRows.map(r => formatPublicOrder(r, false));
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
        authUser.google_id &&
        env?.ADMIN_EMAIL &&
        authUser.email &&
        authUser.email.toLowerCase() === env.ADMIN_EMAIL.trim().toLowerCase()
      );
      if (!authUser || (authUser.role !== 'admin' && !isAdminEmail)) {
        recordHoneypotHit(context, {
          eventType: 'HONEYPOT_ADMIN_PANEL',
          action: 'plates_orders_admin',
          identifier: authUser ? `@${authUser.username}` : 'guest',
          actorId: authUser ? authUser.id : null
        });
        return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), { status: 403, headers: jsonHeaders });
      }
      const admAllowed = await checkAuthRateLimit(request, env, 'orders_admin', 60, authUser.id, 5 * 60 * 1000);
      if (!admAllowed) {
        return new Response(JSON.stringify({ ok: false, error: 'Too many requests' }), { status: 429, headers: jsonHeaders });
      }
      const { rows } = await runTursoSql(env, `SELECT * FROM plate_orders ORDER BY created_at DESC LIMIT 50`);
      return new Response(JSON.stringify({ ok: true, orders: rows || [] }), { status: 200, headers: jsonHeaders });
    }

    if (sessionId) {
      const allowedSess = await checkAuthRateLimit(request, env, 'orders_read', 60, '', 5 * 60 * 1000);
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
        const isGoogleVerified = Boolean(storeUser.hasGoogle || storeUser.google_id);
        const isOwner = (row.user_id && row.user_id === storeUser.id) ||
          (!row.user_id && row.customer_email && row.customer_email.toLowerCase() === storeUser.email.toLowerCase() && isGoogleVerified);
        if (!isOwner) {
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

    if (code || email) {
      return new Response(JSON.stringify({ ok: false, error: 'Sign in to your ViStore account to view orders' }), { status: 401, headers: jsonHeaders });
    }

    return new Response(JSON.stringify({ ok: false, error: 'Provide session_id or mine=1' }), { status: 400, headers: jsonHeaders });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Unable to load order right now' }), { status: 500, headers: jsonHeaders });
  }
}
