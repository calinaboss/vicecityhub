export const PRINTIFY_BASE = 'https://api.printify.com/v1';
export const PRINTIFY_USER_AGENT = 'ViceCityHub/1.0 (info@vicecityhub.eu)';
export const PLATE_PRICE_CENTS = 1999;
export const PLATE_SHIPPING_CENTS = 299;
export const PLATE_CURRENCY = 'usd';

export async function printifyFetch(env, path, options = {}) {
  const token = (env.PRINTIFY_API_TOKEN || '').trim();
  if (!token) {
    throw new Error('PRINTIFY_API_TOKEN is not configured');
  }
  const headers = {
    'Authorization': `Bearer ${token}`,
    'User-Agent': PRINTIFY_USER_AGENT,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };
  const res = await fetch(`${PRINTIFY_BASE}${path}`, {
    ...options,
    headers
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {
    data = { raw: text };
  }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || `Printify HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.details = data;
    throw err;
  }
  return data;
}

export async function resolveShopId(env) {
  const explicit = (env.PRINTIFY_SHOP_ID || '').trim();
  if (explicit) return explicit;
  const shops = await printifyFetch(env, '/shops.json');
  if (!Array.isArray(shops) || shops.length === 0) {
    throw new Error('No Printify shops found for this token');
  }
  const apiShop = shops.find(s => String(s.sales_channel || '').toLowerCase() === 'api' || String(s.sales_channel || '').toLowerCase() === 'disconnected');
  return String((apiShop || shops[0]).id);
}

export function normalizeProduct(p) {
  const variants = Array.isArray(p.variants) ? p.variants : [];
  const defaultVariant = variants.find(v => v.is_enabled && v.is_available !== false) || variants.find(v => v.is_enabled) || variants[0] || null;
  const images = Array.isArray(p.images) ? p.images : [];
  const defaultImg = images.find(i => i.is_default) || images[0] || null;
  const gallery = images.map(i => i.src).filter(Boolean);
  return {
    id: String(p.id),
    title: String(p.title || 'Leonida Aluminum Plate'),
    description: String(p.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    image: defaultImg ? defaultImg.src : '',
    images: gallery,
    variantId: defaultVariant ? Number(defaultVariant.id) : null,
    priceCents: PLATE_PRICE_CENTS,
    shippingCents: PLATE_SHIPPING_CENTS,
    currency: PLATE_CURRENCY,
    visible: p.visible !== false
  };
}
