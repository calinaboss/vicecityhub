import { runTursoSql } from '../_turso.js';

let tableReady = false;
let promoTableReady = false;

export async function ensurePlateOrdersTable(env) {
  if (tableReady) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS plate_orders (
      order_code TEXT PRIMARY KEY,
      stripe_session_id TEXT UNIQUE,
      user_id TEXT,
      customer_email TEXT,
      customer_name TEXT,
      shipping_country TEXT,
      shipping_city TEXT,
      shipping_address_json TEXT,
      items_json TEXT,
      total_cents INTEGER,
      currency TEXT,
      payment_status TEXT,
      printify_shop_id TEXT,
      printify_order_id TEXT,
      printify_status TEXT,
      printify_error TEXT,
      tracking_number TEXT,
      tracking_url TEXT,
      cart_hash TEXT,
      shipments_json TEXT,
      created_at TEXT,
      updated_at TEXT
    )`
  );
  try {
    await runTursoSql(env, `ALTER TABLE plate_orders ADD COLUMN shipping_address_json TEXT`);
  } catch (e) {}
  try {
    await runTursoSql(env, `ALTER TABLE plate_orders ADD COLUMN user_id TEXT`);
  } catch (e) {}
  try {
    await runTursoSql(env, `ALTER TABLE plate_orders ADD COLUMN cart_hash TEXT`);
  } catch (e) {}
  try {
    await runTursoSql(env, `ALTER TABLE plate_orders ADD COLUMN shipments_json TEXT`);
  } catch (e) {}
  try {
    await runTursoSql(env, `CREATE INDEX IF NOT EXISTS idx_plate_orders_user_cart ON plate_orders(user_id, cart_hash, created_at)`);
  } catch (e) {}
  tableReady = true;
}

export async function ensurePromoTable(env) {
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

function sanitizeAddressText(val, maxLen = 120) {
  let s = String(val || '');
  s = s
    .replace(/ß/g, 'ss')
    .replace(/[øØ]/g, m => (m === 'ø' ? 'o' : 'O'))
    .replace(/[łŁ]/g, m => (m === 'ł' ? 'l' : 'L'))
    .replace(/[đĐ]/g, m => (m === 'đ' ? 'd' : 'D'))
    .replace(/[æÆ]/g, m => (m === 'æ' ? 'ae' : 'AE'))
    .replace(/[œŒ]/g, m => (m === 'œ' ? 'oe' : 'OE'))
    .replace(/[þÞ]/g, m => (m === 'þ' ? 'th' : 'TH'))
    .replace(/[ðÐ]/g, m => (m === 'ð' ? 'd' : 'D'))
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\uFE0E\uFE0F]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return maxLen > 0 ? s.slice(0, maxLen).trim() : s;
}

function sanitizePhone(rawPhone) {
  const s = String(rawPhone || '').trim();
  const hasPlus = s.startsWith('+');
  const digits = s.replace(/\D+/g, '');
  if (!digits) return '0000000000';
  return ((hasPlus ? '+' : '') + digits).slice(0, 15);
}

export function normalizePrintifyAddress(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};

  let firstName = sanitizeAddressText(src.first_name, 50);
  let lastName = sanitizeAddressText(src.last_name, 50);
  if ((!firstName || firstName === '-') && src.name) {
    const full = sanitizeAddressText(src.name, 100);
    const spaceIdx = full.indexOf(' ');
    if (spaceIdx === -1) {
      firstName = full;
      lastName = '';
    } else {
      firstName = full.slice(0, spaceIdx).trim().slice(0, 50);
      lastName = full.slice(spaceIdx + 1).trim().slice(0, 50);
    }
  }
  if (!firstName || firstName === '-') firstName = 'Customer';
  if (!lastName || lastName === '-') lastName = firstName || 'Customer';

  const rawAddr1 = sanitizeAddressText(src.address1 ?? src.line1, 150);
  const rawAddr2 = sanitizeAddressText(src.address2 ?? src.line2, 150);
  let address1 = rawAddr1;
  let address2 = rawAddr2;
  if (rawAddr1.length > 35) {
    const cut = rawAddr1.lastIndexOf(' ', 35);
    let overflow = '';
    if (cut >= 10) {
      address1 = rawAddr1.slice(0, cut).trim();
      overflow = rawAddr1.slice(cut + 1).trim();
    } else {
      address1 = rawAddr1.slice(0, 35).trim();
      overflow = rawAddr1.slice(35).trim();
    }
    address2 = [overflow, rawAddr2].filter(Boolean).join(' ');
  }
  address1 = address1.slice(0, 35).trim();
  address2 = address2.slice(0, 30).trim();

  const city = sanitizeAddressText(src.city, 50);
  const region = sanitizeAddressText(src.region ?? src.state, 40);
  const country = sanitizeAddressText(src.country, 4).replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 2);
  const zip = sanitizeAddressText(src.zip ?? src.postal_code, 20) || '00000';
  const email = String(src.email || '').trim().slice(0, 120);
  const phone = sanitizePhone(src.phone);

  return {
    first_name: firstName,
    last_name: lastName,
    email,
    phone,
    country,
    region,
    address1,
    address2,
    city,
    zip
  };
}

export function buildOrderCode(sessionId) {
  const clean = String(sessionId || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = clean.slice(-8) || String(Date.now()).slice(-8);
  return `VCH-${suffix}`;
}

export async function upsertPlateOrder(env, order) {
  await ensurePlateOrdersTable(env);
  const now = new Date().toISOString();
  const shipmentsVal = order.shipmentsJson !== undefined
    ? order.shipmentsJson
    : (Array.isArray(order.shipments) ? JSON.stringify(order.shipments) : null);
  await runTursoSql(
    env,
    `INSERT INTO plate_orders (
      order_code, stripe_session_id, user_id, customer_email, customer_name,
      shipping_country, shipping_city, shipping_address_json, items_json,
      total_cents, currency, payment_status, printify_shop_id, printify_order_id,
      printify_status, printify_error, tracking_number, tracking_url, cart_hash,
      shipments_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(stripe_session_id) DO UPDATE SET
      user_id = COALESCE(plate_orders.user_id, excluded.user_id),
      cart_hash = COALESCE(plate_orders.cart_hash, excluded.cart_hash),
      customer_name = CASE
        WHEN LOWER(COALESCE(plate_orders.printify_status, '')) IN ('confirmed', 'in-production', 'updating', 'pending-review', 'shipped', 'fulfilled', 'delivered', 'canceled')
        THEN plate_orders.customer_name
        ELSE COALESCE(excluded.customer_name, plate_orders.customer_name)
      END,
      shipping_country = CASE
        WHEN LOWER(COALESCE(plate_orders.printify_status, '')) IN ('confirmed', 'in-production', 'updating', 'pending-review', 'shipped', 'fulfilled', 'delivered', 'canceled')
        THEN plate_orders.shipping_country
        ELSE COALESCE(excluded.shipping_country, plate_orders.shipping_country)
      END,
      shipping_city = CASE
        WHEN LOWER(COALESCE(plate_orders.printify_status, '')) IN ('confirmed', 'in-production', 'updating', 'pending-review', 'shipped', 'fulfilled', 'delivered', 'canceled')
        THEN plate_orders.shipping_city
        ELSE COALESCE(excluded.shipping_city, plate_orders.shipping_city)
      END,
      shipping_address_json = CASE
        WHEN LOWER(COALESCE(plate_orders.printify_status, '')) IN ('confirmed', 'in-production', 'updating', 'pending-review', 'shipped', 'fulfilled', 'delivered', 'canceled')
        THEN plate_orders.shipping_address_json
        ELSE COALESCE(excluded.shipping_address_json, plate_orders.shipping_address_json)
      END,
      printify_order_id = COALESCE(plate_orders.printify_order_id, excluded.printify_order_id),
      printify_status = CASE
        WHEN LOWER(COALESCE(plate_orders.printify_status, '')) IN ('confirmed', 'in-production', 'updating', 'pending-review', 'shipped', 'fulfilled', 'delivered', 'canceled')
        THEN plate_orders.printify_status
        ELSE COALESCE(excluded.printify_status, plate_orders.printify_status)
      END,
      printify_error = CASE
        WHEN LOWER(COALESCE(plate_orders.printify_status, '')) IN ('confirmed', 'in-production', 'updating', 'pending-review', 'shipped', 'fulfilled', 'delivered', 'canceled')
        THEN plate_orders.printify_error
        ELSE excluded.printify_error
      END,
      tracking_number = COALESCE(excluded.tracking_number, plate_orders.tracking_number),
      tracking_url = COALESCE(excluded.tracking_url, plate_orders.tracking_url),
      shipments_json = COALESCE(excluded.shipments_json, plate_orders.shipments_json),
      updated_at = excluded.updated_at`,
    [
      order.orderCode,
      order.stripeSessionId,
      order.userId || null,
      order.customerEmail || '',
      order.customerName || '',
      order.shippingCountry || '',
      order.shippingCity || '',
      order.shippingAddress ? JSON.stringify(order.shippingAddress) : null,
      JSON.stringify(order.items || []),
      Number(order.totalCents || 0),
      order.currency || 'usd',
      order.paymentStatus || 'paid',
      order.printifyShopId || '',
      order.printifyOrderId || null,
      order.printifyStatus || 'processing',
      order.printifyError || null,
      order.trackingNumber || null,
      order.trackingUrl || null,
      order.cartHash || null,
      shipmentsVal,
      order.createdAt || now,
      now
    ]
  );
}
