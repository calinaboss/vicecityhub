import { runTursoSql } from '../_turso.js';

let tableReady = false;

export async function ensurePlateOrdersTable(env) {
  if (tableReady) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS plate_orders (
      order_code TEXT PRIMARY KEY,
      stripe_session_id TEXT UNIQUE,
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
      created_at TEXT,
      updated_at TEXT
    )`
  );
  try {
    await runTursoSql(env, `ALTER TABLE plate_orders ADD COLUMN shipping_address_json TEXT`);
  } catch (e) {}
  tableReady = true;
}

export function buildOrderCode(sessionId) {
  const clean = String(sessionId || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = clean.slice(-8) || String(Date.now()).slice(-8);
  return `VCH-${suffix}`;
}

export async function upsertPlateOrder(env, order) {
  await ensurePlateOrdersTable(env);
  const now = new Date().toISOString();
  await runTursoSql(
    env,
    `INSERT INTO plate_orders (
      order_code, stripe_session_id, customer_email, customer_name,
      shipping_country, shipping_city, shipping_address_json, items_json,
      total_cents, currency, payment_status, printify_shop_id, printify_order_id,
      printify_status, printify_error, tracking_number, tracking_url, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(stripe_session_id) DO UPDATE SET
      customer_name = COALESCE(excluded.customer_name, plate_orders.customer_name),
      shipping_country = COALESCE(excluded.shipping_country, plate_orders.shipping_country),
      shipping_city = COALESCE(excluded.shipping_city, plate_orders.shipping_city),
      shipping_address_json = COALESCE(excluded.shipping_address_json, plate_orders.shipping_address_json),
      printify_order_id = COALESCE(excluded.printify_order_id, plate_orders.printify_order_id),
      printify_status = COALESCE(excluded.printify_status, plate_orders.printify_status),
      printify_error = excluded.printify_error,
      tracking_number = COALESCE(excluded.tracking_number, plate_orders.tracking_number),
      tracking_url = COALESCE(excluded.tracking_url, plate_orders.tracking_url),
      updated_at = excluded.updated_at`,
    [
      order.orderCode,
      order.stripeSessionId,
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
      order.createdAt || now,
      now
    ]
  );
}
