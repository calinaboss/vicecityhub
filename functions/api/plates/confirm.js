import { runTursoSql } from '../_turso.js';
import { printifyFetch } from './_printify.js';
import { ensurePlateOrdersTable } from './_orders-db.js';
import { sendAdminAlert } from './_notify.js';

function cleanStr(val, maxLen = 120) {
  return String(val || '').trim().slice(0, maxLen);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), { status: 400, headers: jsonHeaders });
  }

  const sessionId = cleanStr(body?.sessionId, 140);
  const action = cleanStr(body?.action || 'confirm', 32);

  if (!/^cs_(test|live)_[a-zA-Z0-9]{10,120}$/.test(sessionId)) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid session ID' }), { status: 400, headers: jsonHeaders });
  }

  try {
    await ensurePlateOrdersTable(env);
    const { rows } = await runTursoSql(env, `SELECT * FROM plate_orders WHERE stripe_session_id = ? LIMIT 1`, [sessionId]);
    if (!rows || rows.length === 0) {
      return new Response(JSON.stringify({ ok: false, error: 'Order not ready yet' }), { status: 404, headers: jsonHeaders });
    }

    const row = rows[0];
    const currentStatus = String(row.printify_status || '').toLowerCase();
    if (currentStatus !== 'on-hold' && currentStatus !== 'processing') {
      return new Response(JSON.stringify({ ok: true, status: currentStatus, alreadyConfirmed: true }), { status: 200, headers: jsonHeaders });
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

    if (action === 'update_and_confirm' && body?.address) {
      const a = body.address;
      const updatedAddr = {
        first_name: cleanStr(a.first_name || finalAddress?.first_name, 60),
        last_name: cleanStr(a.last_name || finalAddress?.last_name || '-', 60),
        email: cleanStr(finalAddress?.email || row.customer_email, 120),
        phone: cleanStr(a.phone || finalAddress?.phone, 40) || '0000000000',
        country: cleanStr(a.country || finalAddress?.country, 4).toUpperCase(),
        region: cleanStr(a.region, 80),
        address1: cleanStr(a.address1, 150),
        address2: cleanStr(a.address2, 150),
        city: cleanStr(a.city, 80),
        zip: cleanStr(a.zip, 30)
      };

      if (!updatedAddr.first_name || !updatedAddr.address1 || !updatedAddr.city || !updatedAddr.country) {
        return new Response(JSON.stringify({ ok: false, error: 'Please complete all required shipping fields' }), { status: 400, headers: jsonHeaders });
      }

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

      if (shopId && activeOrderId && lineItems.length > 0) {
        try {
          await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(activeOrderId)}/cancel.json`, {
            method: 'POST'
          });
        } catch (e) {}

        const recreated = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders.json`, {
          method: 'POST',
          body: JSON.stringify({
            external_id: `${sessionId}-rev-${Date.now().toString(36)}`,
            label: row.order_code,
            line_items: lineItems,
            shipping_method: 1,
            is_printify_express: false,
            is_economy_shipping: false,
            send_shipping_notification: true,
            address_to: updatedAddr
          })
        });
        if (recreated?.id) {
          activeOrderId = String(recreated.id);
        }
      }

      finalAddress = updatedAddr;
    }

    let nextStatus = 'confirmed';
    if (String(env.PRINTIFY_AUTO_SUBMIT || '').toLowerCase() === 'true' && shopId && activeOrderId) {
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

    if (action === 'update_and_confirm' && finalAddress) {
      await sendAdminAlert(env, {
        title: `Indirizzo modificato ${row.order_code}`,
        body: `Nuova destinazione: ${finalAddress.first_name} ${finalAddress.last_name}, ${finalAddress.address1}, ${finalAddress.city} (${finalAddress.country}) | Stato: ${nextStatus}`
      });
    }

    return new Response(JSON.stringify({
      ok: true,
      status: nextStatus,
      orderId: activeOrderId || null,
      shippingAddress: finalAddress
    }), { status: 200, headers: jsonHeaders });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: 'Unable to confirm order right now' }), { status: 500, headers: jsonHeaders });
  }
}
