import { printifyFetch } from './_printify.js';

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
  const clean = String(fullName || 'Customer').trim().replace(/\s+/g, ' ');
  const idx = clean.indexOf(' ');
  if (idx === -1) return { first_name: clean, last_name: '-' };
  return {
    first_name: clean.slice(0, idx),
    last_name: clean.slice(idx + 1)
  };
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

  if (event.type !== 'checkout.session.completed') {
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
  const shopId = String(meta.printify_shop_id || '').trim();
  const productId = String(meta.printify_product_id || '').trim();
  const variantId = Number(meta.printify_variant_id);
  const quantity = Math.max(1, Math.min(10, parseInt(meta.quantity, 10) || 1));

  if (!shopId || !productId || !variantId) {
    return new Response(JSON.stringify({ error: 'Missing Printify metadata' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const shipping = session.shipping_details || session.collected_information?.shipping_details || {};
  const customer = session.customer_details || {};
  const addr = shipping.address || customer.address || {};
  const { first_name, last_name } = splitName(shipping.name || customer.name);

  const orderPayload = {
    external_id: String(session.id),
    label: `VCH-${String(session.id).slice(-8).toUpperCase()}`,
    line_items: [
      {
        product_id: productId,
        variant_id: variantId,
        quantity
      }
    ],
    shipping_method: 1,
    is_printify_express: false,
    is_economy_shipping: false,
    send_shipping_notification: true,
    address_to: {
      first_name,
      last_name,
      email: String(customer.email || ''),
      phone: String(customer.phone || ''),
      country: String(addr.country || ''),
      region: String(addr.state || ''),
      address1: String(addr.line1 || ''),
      address2: String(addr.line2 || ''),
      city: String(addr.city || ''),
      zip: String(addr.postal_code || '')
    }
  };

  try {
    const created = await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders.json`, {
      method: 'POST',
      body: JSON.stringify(orderPayload)
    });

    if (String(env.PRINTIFY_AUTO_SUBMIT || '').toLowerCase() === 'true' && created?.id) {
      await printifyFetch(env, `/shops/${encodeURIComponent(shopId)}/orders/${encodeURIComponent(created.id)}/send_to_production.json`, {
        method: 'POST'
      });
    }

    return new Response(JSON.stringify({ received: true, orderId: created?.id || null }), {
      status: 200,
      headers: jsonHeaders
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: 'Failed to forward order to Printify' }), {
      status: 500,
      headers: jsonHeaders
    });
  }
}
