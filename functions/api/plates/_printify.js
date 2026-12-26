export const PRINTIFY_BASE = 'https://api.printify.com/v1';
export const PRINTIFY_USER_AGENT = 'ViceCityHub/1.0 (info@vicecityhub.eu)';
export const PLATE_PRICE_CENTS = 2299;
export const US_SHIPPING_CENTS = 599;
export const US_FREE_SHIPPING_THRESHOLD_CENTS = 6500;
export const INTL_SHIPPING_CENTS = 1099;
export const INTL_FREE_SHIPPING_THRESHOLD_CENTS = 8500;
export const FLAT_SHIPPING_CENTS = US_SHIPPING_CENTS;
export const FREE_SHIPPING_THRESHOLD_CENTS = US_FREE_SHIPPING_THRESHOLD_CENTS;
export const PLATE_SHIPPING_CENTS = FLAT_SHIPPING_CENTS;
export const PLATE_CURRENCY = 'usd';

export function resolveShippingConfig(countryCode) {
  const cc = String(countryCode || '').trim().toUpperCase();
  if (cc === 'US') {
    return {
      zone: 'US',
      shippingCents: US_SHIPPING_CENTS,
      freeThresholdCents: US_FREE_SHIPPING_THRESHOLD_CENTS,
      minDays: 3,
      maxDays: 8,
      paidLabel: 'US Tracked Shipping',
      freeLabel: 'Free US Tracked Shipping'
    };
  }
  return {
    zone: 'INTL',
    shippingCents: INTL_SHIPPING_CENTS,
    freeThresholdCents: INTL_FREE_SHIPPING_THRESHOLD_CENTS,
    minDays: 7,
    maxDays: 20,
    paidLabel: 'International Tracked Shipping',
    freeLabel: 'Free International Tracked Shipping'
  };
}

const TYPE_STORE_PRICE_CENTS = {
  plate: 2299,
  tshirt: 2499,
  polo: 3899,
  sweatshirt: 3699,
  blanket: 5499,
  tote: 2599,
  airpods: 2299,
  hat: 2699,
  beanie: 2799,
  case: 1699,
  mug: 1499,
  other: 1999
};

const PRODUCT_PRICE_OVERRIDES = {
  '6b2ac4a45a56572120046a0d': 4999,
  '6b2d237b73217c9797080cdc': 4999,
  '6b2d196eeddbd3ef5708e43c': 2999
};

const PRODUCT_CARD_OVERRIDES = {
  '6b2ac4a45a56572120046a0d': {
    cardImage: '/assets/images/plates/shop/hoodie-overwrite-black-combo.webp',
    badge: 'Front & Back',
    doubleSided: true,
    isHoodie: true
  },
  '6b2d237b73217c9797080cdc': {
    cardImage: '/assets/images/plates/shop/hoodie-palmvi-black-combo.webp',
    badge: 'Front & Back',
    doubleSided: true,
    isHoodie: true
  },
  '6b2d196eeddbd3ef5708e43c': {
    cardImage: '/assets/images/plates/shop/tee-palmvi64-black-combo.webp',
    badge: 'Front & Back',
    doubleSided: true
  }
};

const BLOCKED_COPYRIGHT_PRODUCT_IDS = new Set([
  '6b2927adfd4aab7ddb0e65e8',
  '6b292d52dbbb207d4f0374a9',
  '6b29682cc883b81827098fa6',
  '6b2a9b5d1902acb664069fb0',
  '6b2aa5f96d5a5e886a08c675',
  '6b2aad594ae6b123fe076cb5',
  '6b2abc71dc8bbe2a9d09fa01',
  '6b2ac4a45a56572120046a0d',
  '6b2ad17ebfc9ab52b30b404e',
  '6b2930e553f5f73fb7053c63',
  '6b29538871d166d35c0a8eb0',
  '6b29622e36811fe7c80912ed',
  '6b29813d4580ca3604007c0b'
]);

const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', 'ONE SIZE'];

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
    headers,
    signal: options.signal || AbortSignal.timeout(8000)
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

export async function fetchAllPrintifyProducts(env, shopId) {
  const all = [];
  const seenIds = new Set();
  const encodedShop = encodeURIComponent(shopId);
  for (let page = 1; page <= 10; page++) {
    const payload = await printifyFetch(env, `/shops/${encodedShop}/products.json?limit=50&page=${page}`);
    const pageItems = Array.isArray(payload?.data)
      ? payload.data
      : (Array.isArray(payload) ? payload : []);
    if (pageItems.length === 0) break;
    for (const item of pageItems) {
      const id = item && item.id !== undefined ? String(item.id) : '';
      if (id && seenIds.has(id)) continue;
      if (id) seenIds.add(id);
      all.push(item);
    }
    if (Array.isArray(payload)) break;
    const currentPage = Number(payload?.current_page || page);
    const lastPage = Number(payload?.last_page || 0);
    if (lastPage > 0 && currentPage >= lastPage) break;
    if (lastPage === 0 && pageItems.length < 50) break;
  }
  return all;
}

const LOCAL_PLATE_MATCHERS = [
  { test: t => t.includes('oranges') || (t.includes('goodtime') && !t.includes('1969') && !t.includes('1968')), path: '/assets/images/plates/shop/leonida-goodtime-state.webp' },
  { test: t => t.includes('1969'), path: '/assets/images/plates/shop/leonida-1969-vintage.webp' },
  { test: t => t.includes('1968') || t.includes('gloriana'), path: '/assets/images/plates/shop/gloriana-1968-classic.webp' },
  { test: t => t.includes('flamingo'), path: '/assets/images/plates/shop/vice-city-flamingos.webp' },
  { test: t => t.includes('copperhead') || t.includes('snake'), path: '/assets/images/plates/shop/ambrosia-copperheads.webp' },
  { test: t => t.includes('narco') || t.includes('basketball'), path: '/assets/images/plates/shop/vice-city-narcos.webp' },
  { test: t => t.includes('gator') || t.includes('alligator'), path: '/assets/images/plates/shop/we-got-gators.webp' },
  { test: t => t.includes('poach') || t.includes('endangered'), path: '/assets/images/plates/shop/poach-endangered.webp' },
  { test: t => t.includes('state college'), path: '/assets/images/plates/shop/leonida-state-college.webp' },
  { test: t => t.includes('university'), path: '/assets/images/plates/shop/university-of-vice-city.webp' },
  { test: t => t.includes('diving') || t.includes('dive'), path: '/assets/images/plates/shop/diving-institute.webp' },
  { test: t => t.includes('jackal') || t.includes('capri'), path: '/assets/images/plates/shop/capri-city-jackals.webp' }
];

function matchLocalPlateWebp(title) {
  const lower = String(title || '').toLowerCase();
  for (const m of LOCAL_PLATE_MATCHERS) {
    if (m.test(lower)) return m.path;
  }
  return '';
}

const CATALOG_COPY_OVERRIDES = [
  {
    test: (t, type) => type === 'plate' && (t.includes('oranges') || (t.includes('goodtime') && !t.includes('1969') && !t.includes('1968'))),
    title: 'Leonida Goodtime State Plate',
    description: 'Classic Leonida sunshine state aluminum vanity plate featuring iconic citrus artwork, crisp 300 DPI matte print, and 4 pre-drilled mounting holes.'
  },
  {
    test: (t, type) => type === 'plate' && t.includes('1969'),
    title: 'Leonida 1969 Vintage Plate',
    description: 'Retro 1969 Goodtime State edition aluminum plate with weathered vintage lettering, matte finish, and 4 pre-drilled holes for wall or desk display.'
  },
  {
    test: (t, type) => type === 'plate' && (t.includes('1968') || t.includes('gloriana')),
    title: 'Gloriana 1968 Classic Plate',
    description: 'Throwback 1968 Gloriana state plate printed on rigid 11.8" x 6.1" lightweight aluminum with vibrant 300 DPI matte finish.'
  },
  {
    test: (t, type) => type === 'plate' && t.includes('flamingo'),
    title: 'Vice City Flamingos Plate',
    description: 'Neon-inspired Vice City Flamingos collector plate crafted from lightweight matte aluminum with sharp full-color detail.'
  },
  {
    test: (t, type) => type === 'plate' && (t.includes('copperhead') || t.includes('snake')),
    title: 'Ambrosia Copperheads Plate',
    description: 'Ambrosia Copperheads emblem plate printed at 300 DPI on durable 11.8" x 6.1" matte aluminum with 4 mounting holes.'
  },
  {
    test: (t, type) => type === 'plate' && (t.includes('narco') || t.includes('basketball')),
    title: 'Vice City Basketball Plate',
    description: 'Bold Vice City hoops graphic aluminum vanity plate with vibrant matte finish, built for gaming rooms, desks, and wall displays.'
  },
  {
    test: (t, type) => type === 'plate' && (t.includes('gator') || t.includes('alligator')),
    title: 'We Got Gators Leonida Plate',
    description: 'Grassrivers wildlife edition aluminum plate featuring the classic Leonida alligator badge and crisp 300 DPI matte printing.'
  },
  {
    test: (t, type) => type === 'plate' && (t.includes('poach') || t.includes('endangered')),
    title: 'Keeping It Endangered Plate',
    description: 'Satirical Leonida wildlife parody plate printed on rigid matte aluminum with vivid eco-friendly inks and 4 pre-drilled holes.'
  },
  {
    test: (t, type) => type === 'plate' && t.includes('state college'),
    title: 'Leonida State College Plate',
    description: 'Collegiate crest edition aluminum plate celebrating Leonida State College, finished in durable matte 300 DPI full-color print.'
  },
  {
    test: (t, type) => type === 'plate' && t.includes('university'),
    title: 'University of Vice City Plate',
    description: 'University of Vice City crest plate on lightweight 11.8" x 6.1" matte aluminum with 4 pre-drilled holes for easy mounting.'
  },
  {
    test: (t, type) => type === 'plate' && (t.includes('jackal') || t.includes('capri')),
    title: 'Capri City Jackals Plate',
    description: 'Capri City Jackals wolf mascot team plate printed on durable 11.8" x 6.1" matte aluminum with vibrant 300 DPI detail.'
  },
  {
    test: (t, type) => type === 'plate' && (t.includes('diving') || t.includes('dive')),
    title: 'Leonida Diving Institute Plate',
    description: 'Coastal Leonida Diving Institute edition plate on rigid matte aluminum with crisp full-color artwork.'
  },
  {
    test: (t, type, id) => id === '6b2d237b73217c9797080cdc',
    title: 'Vice City Script x Palm VI Hoodie',
    description: 'Neon pink cursive Vice City chest print paired with a bold monochrome palm-silhouette VI back graphic. Medium-heavy 271 g/m2 (8.0 oz) 50/50 cotton-poly hooded sweatshirt (Gildan 18500) with double-lined hood, pouch pocket, and double-sided DTG print.'
  },
  {
    test: (t, type, id) => type === 'sweatshirt' && id !== '6b2d237b73217c9797080cdc' && (t.includes('palm tree') || t.includes('palm vi') || (t.includes('vice city') && t.includes('sweatshirt'))),
    title: 'Vice City Script x Palm VI Crewneck',
    description: 'Neon pink cursive Vice City chest print paired with a bold monochrome palm-silhouette VI back graphic. Medium-heavy 271 g/m2 (8.0 oz) 50/50 cotton-polyester unisex crewneck sweatshirt (Gildan 18000) with ribbed knit collar and double-sided DTG print.'
  },
  {
    test: (t, type, id) => id === '6b2ac4a45a56572120046a0d' || (type === 'sweatshirt' && (t.includes('overwrite') || t.includes('lester'))),
    title: 'OVERWRITE/ Lester x Karim Hoodie',
    description: 'Old era meets new era: neon green ØVERWRITE/ terminal print on the chest with a half-Lester, half-Karim ASCII art hacker crest on the back. Medium-heavy 271 g/m2 (8.0 oz) 50/50 cotton-poly hooded sweatshirt (Gildan 18500) with double-lined hood and pouch pocket.'
  },
  {
    test: (t, type) => type === 'sweatshirt' && (t.includes('here we go again') || t.includes('ah sh')),
    title: 'Here We Go Again Crewneck',
    description: '"Ah sh*t, here we go again." - Minimalist retro chest quote printed on a medium-heavy 271 g/m2 (8.0 oz) 50/50 cotton-polyester unisex crewneck sweatshirt (Gildan 18000) with ribbed knit collar and soft DTG finish.'
  },
  {
    test: (t, type) => type === 'sweatshirt' && (t.includes('karim') || t.includes('hdmi')),
    title: "Switching HDMI's Karim Crewneck",
    description: '"how i feel after switching hdmi\'s" - Inspired by Karim, Vice City\'s sharpest hacker. Printed on a medium-heavy 271 g/m2 (8.0 oz) 50/50 cotton-polyester unisex crewneck sweatshirt (Gildan 18000) with ribbed knit collar and soft DTG finish.'
  },
  {
    test: (t, type) => type === 'sweatshirt' && t.includes('wasted'),
    title: 'Wasted Classic Crewneck Sweatshirt',
    description: 'Iconic red WASTED chest print on a medium-heavy 271 g/m2 (8.0 oz) 50/50 cotton-polyester unisex crewneck sweatshirt (Gildan 18000) with ribbed knit collar, double-needle stitching, and soft DTG finish.'
  },
  {
    test: (t, type) => type === 'tshirt' && t.includes('wasted'),
    title: 'Wasted Classic Softstyle Tee',
    description: 'Iconic red WASTED chest print on an ultra-soft 153 g/m2 (4.5 oz) 100% ring-spun cotton unisex Softstyle t-shirt (Gildan 64000) with classic fit and durable DTG finish.'
  },
  {
    test: (t, type, id) => id === '6b2c2472c7e088bfa50214b8' || (type === 'tshirt' && t.includes('lucia')),
    title: 'How Me & Lucia Be Moving Tee',
    description: 'Viral meme graphic printed on an ultra-soft 153 g/m2 (4.5 oz) 100% ring-spun cotton unisex Softstyle t-shirt (Gildan 64000) with classic fit and durable DTG finish.'
  },
  {
    test: (t, type) => type === 'tshirt' && (t.includes('mamita') || t.includes('do it') || t.includes('raul')),
    title: 'Raul Cutscene Phrase Tee',
    description: '"C\'mon, do it, mamita" - Inspired by Raul\'s iconic final cutscene line. Bold blood-splatter graphic printed on a heavyweight 203 g/m2 (6.0 oz) 100% preshrunk combed ring-spun cotton unisex t-shirt with soft DTG finish.'
  },
  {
    test: (t, type) => type === 'polo',
    title: 'Vice City Script Pique Polo',
    description: 'Minimalist neon pink cursive Vice City chest print on a heavyweight 220 g/m2 (6.5 oz) 100% ring-spun US cotton Hammer double pique polo with contoured welt collar, dyed-to-match buttons, and side vents.'
  },
  {
    test: (t, type, id) => id === '6b2d196eeddbd3ef5708e43c' || (type === 'tshirt' && (t.includes('palm tree vi') || t.includes('tropical graphic'))),
    title: 'Vice City Script x Palm VI Tee',
    description: 'Neon pink cursive Vice City chest print paired with a bold monochrome palm-silhouette VI back graphic. Printed on an ultra-soft 153 g/m2 (4.5 oz) 100% ring-spun cotton unisex Softstyle t-shirt (Gildan 64000) with double-sided DTG print.'
  },
  {
    test: (t, type) => type === 'tshirt' && (t.includes('professional') || t.includes('adapts')),
    title: 'A Professional Adapts Softstyle Tee',
    description: '"A professional adapts. Are you a professional?" - Minimalist quote inspired by Raul Bautista. Printed on an ultra-soft 153 g/m2 (4.5 oz) 100% ring-spun cotton unisex Softstyle t-shirt (Gildan 64000) with durable DTG finish.'
  },
  {
    test: (t, type) => type === 'tshirt' && (t.includes('juicy') || t.includes("wasn't you") || t.includes('nate')),
    title: "It Wasn't You, Juicy? Softstyle Tee",
    description: '"It wasn\'t you, Juicy, was it?" - Inspired by Nate\'s unforgettable final moment. Printed on an ultra-soft 153 g/m2 (4.5 oz) 100% ring-spun cotton unisex Softstyle t-shirt (Gildan 64000) with durable DTG finish.'
  },
  {
    test: (t, type) => type === 'tshirt' && (t.includes('here we go again') || t.includes('ah sh')),
    title: 'Here We Go Again CJ Heavyweight Tee',
    description: '"Ah sh*t, here we go again." - Iconic CJ retro graphic printed on a heavyweight 203 g/m2 (6.0 oz) 100% preshrunk combed ring-spun cotton unisex t-shirt with soft DTG finish.'
  },
  {
    test: (t, type) => type === 'tshirt' && (t.includes('realest') || t.includes('cal ')),
    title: 'Realest MF Cal Heavyweight Tee',
    description: '"Realest mf yk rn:" - Featuring Cal Hampton living his best Leonida pool life. Printed on a heavyweight 203 g/m2 (6.0 oz) 100% preshrunk combed ring-spun cotton unisex t-shirt with soft DTG finish.'
  },
  {
    test: (t, type) => type === 'tshirt' && t.includes('trust'),
    title: 'Trust No One Heavyweight Tee',
    description: 'Streetwear Trust No One graphic print on a heavyweight 203 g/m2 (6.0 oz) 100% preshrunk combed ring-spun cotton unisex t-shirt with soft DTG finish.'
  },
  {
    test: (t, type) => type === 'airpods',
    title: 'Vice City Sunset AirPods Case',
    description: '3D full-wrap polycarbonate AirPods case featuring vivid Vice City sunset palm artwork, glossy scratch-resistant finish, Qi wireless charging support, and carabiner clip included. Available for AirPods Gen 1-4 and Pro 1-3.'
  },
  {
    test: (t, type) => type === 'tote',
    title: 'Vice City Palm VI Organic Tote Bag',
    description: '100% certified organic cotton twill tote bag (272 g/m2 / 8 oz, 16" x 14.5" x 5" gusseted base) featuring crisp white palm-silhouette VI artwork, 24.5" handles, and 30 lbs (13.6 kg) carrying capacity.'
  },
  {
    test: (t, type) => type === 'blanket',
    title: 'Vice City Sunset Fleece Blanket',
    description: 'Ultra-soft 315gsm Arctic fleece throw blanket (50" x 60" / 127 x 152 cm) with vivid, fade-resistant dye-sublimation Vice City sunset artwork and hemmed edges for beds, sofas, and gaming rooms.'
  },
  {
    test: (t, type) => type === 'beanie',
    title: 'Vice City Script Embroidered Beanie',
    description: 'Neon pink cursive Vice City embroidery on a soft breathable 60% cotton / 40% acrylic cuffed knit beanie (OTTO 82-480) with comfortable one-size form-fitting shape. Available in Black and White.'
  },
  {
    test: (t, type) => type === 'hat',
    title: 'Vice City Script Trucker Hat',
    description: 'Neon pink cursive Vice City script on a structured 5-panel Otto foam trucker hat with breathable mesh back, pre-curved visor, and adjustable snapback fit. Available in Black, White, and Hot Pink / White.'
  },
  {
    test: (t, type) => type === 'case',
    title: 'Vice City Protective Phone Case',
    description: 'Slim protective phone case with crisp 300 DPI UV-printed Vice City artwork and precision camera and port cutouts for iPhone 16 and Galaxy S25 models.'
  }
];

function resolveStoreCopy(rawTitle, rawDesc, productType, productId) {
  const lower = String(rawTitle || '').toLowerCase();
  const pid = String(productId || '');
  for (const rule of CATALOG_COPY_OVERRIDES) {
    if (rule.test(lower, productType, pid)) {
      return { title: rule.title, description: rule.description };
    }
  }
  return {
    title: String(rawTitle || 'ViStore Collectible').trim(),
    description: cleanDescription(rawDesc)
  };
}

function matchLocalVariantAssets(productType, title, colorTitle, sizeTitle, productId) {
  const t = String(title || '').toLowerCase();
  const c = String(colorTitle || '').toLowerCase();
  const s = String(sizeTitle || '').toLowerCase();
  const pid = String(productId || '');
  if (productType === 'case') {
    if (c.includes('transparent') || c.includes('clear')) {
      return {
        image: '/assets/images/plates/shop/case-vicecity-transparent.webp',
        gallery: ['/assets/images/plates/shop/case-vicecity-transparent.webp']
      };
    }
    if (s.includes('samsung') || s.includes('galaxy') || s.includes('s25')) {
      return {
        image: '/assets/images/plates/shop/case-s25-black.webp',
        gallery: ['/assets/images/plates/shop/case-s25-black.webp']
      };
    }
    return {
      image: '/assets/images/plates/shop/case-vicecity-black.webp',
      gallery: ['/assets/images/plates/shop/case-vicecity-black.webp']
    };
  }
  if (productType === 'sweatshirt' && pid === '6b2d237b73217c9797080cdc') {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/hoodie-palmvi-white-front.webp',
        gallery: ['/assets/images/plates/shop/hoodie-palmvi-white-front.webp', '/assets/images/plates/shop/hoodie-palmvi-white-back.webp']
      };
    }
    return {
      image: '/assets/images/plates/shop/hoodie-palmvi-black-front.webp',
      gallery: ['/assets/images/plates/shop/hoodie-palmvi-black-front.webp', '/assets/images/plates/shop/hoodie-palmvi-black-back.webp']
    };
  }
  if (productType === 'sweatshirt' && pid !== '6b2d237b73217c9797080cdc' && (t.includes('palm tree') || t.includes('palm vi') || (t.includes('vice city') && t.includes('sweatshirt')))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/crewneck-palmvi-white-front.webp',
        gallery: ['/assets/images/plates/shop/crewneck-palmvi-white-front.webp', '/assets/images/plates/shop/crewneck-palmvi-white-back.webp']
      };
    }
    return {
      image: '/assets/images/plates/shop/crewneck-palmvi-black-front.webp',
      gallery: ['/assets/images/plates/shop/crewneck-palmvi-black-front.webp', '/assets/images/plates/shop/crewneck-palmvi-black-back.webp']
    };
  }
  if (productType === 'sweatshirt' && (pid === '6b2ac4a45a56572120046a0d' || t.includes('overwrite') || t.includes('lester'))) {
    return {
      image: '/assets/images/plates/shop/hoodie-overwrite-black-front.webp',
      gallery: ['/assets/images/plates/shop/hoodie-overwrite-black-front.webp', '/assets/images/plates/shop/hoodie-overwrite-black-back.webp']
    };
  }
  if (productType === 'sweatshirt' && (t.includes('here we go again') || t.includes('ah sh'))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/crewneck-ahshit-white-front.webp?v=2',
        gallery: ['/assets/images/plates/shop/crewneck-ahshit-white-front.webp?v=2', '/assets/images/plates/shop/crewneck-wasted-white-back.webp']
      };
    }
    return {
      image: '/assets/images/plates/shop/crewneck-ahshit-black-front.webp?v=2',
      gallery: ['/assets/images/plates/shop/crewneck-ahshit-black-front.webp?v=2', '/assets/images/plates/shop/crewneck-wasted-black-back.webp']
    };
  }
  if (productType === 'sweatshirt' && (t.includes('karim') || t.includes('hdmi'))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/crewneck-karim-white-front.webp',
        gallery: ['/assets/images/plates/shop/crewneck-karim-white-front.webp', '/assets/images/plates/shop/crewneck-karim-white-back.webp']
      };
    }
    return {
      image: '/assets/images/plates/shop/crewneck-karim-black-front.webp',
      gallery: ['/assets/images/plates/shop/crewneck-karim-black-front.webp', '/assets/images/plates/shop/crewneck-karim-black-back.webp']
    };
  }
  if (productType === 'sweatshirt' && t.includes('wasted')) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/crewneck-wasted-white-front.webp',
        gallery: ['/assets/images/plates/shop/crewneck-wasted-white-front.webp', '/assets/images/plates/shop/crewneck-wasted-white-back.webp']
      };
    }
    if (c.includes('gray') || c.includes('grey')) {
      return {
        image: '/assets/images/plates/shop/crewneck-wasted-gray-front.webp',
        gallery: ['/assets/images/plates/shop/crewneck-wasted-gray-front.webp', '/assets/images/plates/shop/crewneck-wasted-gray-back.webp']
      };
    }
    return {
      image: '/assets/images/plates/shop/crewneck-wasted-black-front.webp',
      gallery: ['/assets/images/plates/shop/crewneck-wasted-black-front.webp', '/assets/images/plates/shop/crewneck-wasted-black-back.webp']
    };
  }
  if (productType === 'tshirt' && t.includes('wasted')) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-wasted64-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-wasted64-white-front.webp', '/assets/images/plates/shop/tee-lucia64-white-back.webp']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-wasted64-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-wasted64-black-front.webp', '/assets/images/plates/shop/tee-lucia64-black-back.webp']
      };
    }
  }
  if (productType === 'tshirt' && (pid === '6b2c2472c7e088bfa50214b8' || t.includes('lucia'))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-lucia64-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-lucia64-white-front.webp', '/assets/images/plates/shop/tee-lucia64-white-back.webp']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-lucia64-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-lucia64-black-front.webp', '/assets/images/plates/shop/tee-lucia64-black-back.webp']
      };
    }
  }
  if (productType === 'tshirt' && (t.includes('mamita') || t.includes('do it'))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-mamita-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-mamita-white-front.webp', '/assets/images/plates/shop/tee-mamita-white-back.webp']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-mamita-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-mamita-black-front.webp', '/assets/images/plates/shop/tee-mamita-black-back.webp']
      };
    }
  }
  if (productType === 'polo') {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/polo-vicecity-white-front.webp',
        gallery: ['/assets/images/plates/shop/polo-vicecity-white-front.webp', '/assets/images/plates/shop/polo-vicecity-white-back.webp']
      };
    }
    return {
      image: '/assets/images/plates/shop/polo-vicecity-black-front.webp',
      gallery: ['/assets/images/plates/shop/polo-vicecity-black-front.webp', '/assets/images/plates/shop/polo-vicecity-black-back.webp']
    };
  }
  if (productType === 'tshirt' && (pid === '6b2d196eeddbd3ef5708e43c' || t.includes('palm tree vi') || t.includes('tropical graphic'))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-palmvi64-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-palmvi64-white-front.webp', '/assets/images/plates/shop/tee-palmvi64-white-back.webp']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-palmvi64-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-palmvi64-black-front.webp', '/assets/images/plates/shop/tee-palmvi64-black-back.webp']
      };
    }
  }
  if (productType === 'tshirt' && (t.includes('professional') || t.includes('adapts'))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-professional64-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-professional64-white-front.webp', '/assets/images/plates/shop/tee-lucia64-white-back.webp']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-professional64-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-professional64-black-front.webp', '/assets/images/plates/shop/tee-lucia64-black-back.webp']
      };
    }
  }
  if (productType === 'tshirt' && (t.includes('juicy') || t.includes("wasn't you") || t.includes('nate'))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-juicy64-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-juicy64-white-front.webp', '/assets/images/plates/shop/tee-lucia64-white-back.webp']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-juicy64-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-juicy64-black-front.webp', '/assets/images/plates/shop/tee-lucia64-black-back.webp']
      };
    }
  }
  if (productType === 'tshirt' && (t.includes('here we go again') || t.includes('ah sh'))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-ahshit-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-ahshit-white-front.webp', '/assets/images/plates/shop/tee-white-back.webp?v=2']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-ahshit-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-ahshit-black-front.webp', '/assets/images/plates/shop/tee-black-back.webp?v=2']
      };
    }
  }
  if (productType === 'tshirt' && (t.includes('realest') || t.includes('cal '))) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-realest-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-realest-white-front.webp', '/assets/images/plates/shop/tee-realest-white-back.webp']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-realest-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-realest-black-front.webp', '/assets/images/plates/shop/tee-realest-black-back.webp']
      };
    }
  }
  if (productType === 'tshirt' && t.includes('trust')) {
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/tee-trust-white-front.webp',
        gallery: ['/assets/images/plates/shop/tee-trust-white-front.webp', '/assets/images/plates/shop/tee-trust-white-back.webp']
      };
    }
    if (c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/tee-trust-black-front.webp',
        gallery: ['/assets/images/plates/shop/tee-trust-black-front.webp', '/assets/images/plates/shop/tee-trust-black-back.webp']
      };
    }
  }
  if (productType === 'airpods') {
    let key = 'pro3';
    if (s.includes('pro') && s.includes('2')) key = 'pro2';
    else if (s.includes('pro') && s.includes('1')) key = 'pro1';
    else if (s.includes('pro') && s.includes('3')) key = 'pro3';
    else if (s.includes('4')) key = 'gen4';
    else if (s.includes('3')) key = 'gen3';
    else if (s.includes('2')) key = 'gen2';
    else if (s.includes('1')) key = 'gen1';
    return {
      image: `/assets/images/plates/shop/airpods-${key}-front.webp`,
      gallery: [`/assets/images/plates/shop/airpods-${key}-front.webp`, `/assets/images/plates/shop/airpods-${key}-open.webp`]
    };
  }
  if (productType === 'tote') {
    return {
      image: '/assets/images/plates/shop/tote-vicecity-black-front.webp?v=2',
      gallery: ['/assets/images/plates/shop/tote-vicecity-black-front.webp?v=2', '/assets/images/plates/shop/tote-vicecity-black-back.webp?v=2']
    };
  }
  if (productType === 'blanket') {
    return {
      image: '/assets/images/plates/shop/blanket-sunset-front.webp',
      gallery: ['/assets/images/plates/shop/blanket-sunset-front.webp', '/assets/images/plates/shop/blanket-sunset-folded.webp']
    };
  }
  if (productType === 'beanie') {
    if (c.includes('gray') || c.includes('grey')) {
      return {
        image: '/assets/images/plates/shop/beanie-gray-front.webp',
        gallery: ['/assets/images/plates/shop/beanie-gray-front.webp', '/assets/images/plates/shop/beanie-gray-back.webp']
      };
    }
    if (c.includes('white')) {
      return {
        image: '/assets/images/plates/shop/beanie-white-front.webp?v=2',
        gallery: ['/assets/images/plates/shop/beanie-white-front.webp?v=2', '/assets/images/plates/shop/beanie-white-back.webp?v=2']
      };
    }
    return {
      image: '/assets/images/plates/shop/beanie-black-front.webp?v=2',
      gallery: ['/assets/images/plates/shop/beanie-black-front.webp?v=2', '/assets/images/plates/shop/beanie-black-back.webp?v=2']
    };
  }
  if (productType === 'hat') {
    if (c.includes('pink') || c.includes('rose') || c.includes('magenta') || c.includes('neon')) {
      return {
        image: '/assets/images/plates/shop/hat-pink-front.webp?v=2',
        gallery: [
          '/assets/images/plates/shop/hat-pink-front.webp?v=2',
          '/assets/images/plates/shop/hat-pink-side.webp?v=2',
          '/assets/images/plates/shop/hat-pink-back.webp?v=2'
        ]
      };
    }
    if (c.includes('white') && !c.includes('black')) {
      return {
        image: '/assets/images/plates/shop/hat-white-front.webp?v=2',
        gallery: [
          '/assets/images/plates/shop/hat-white-front.webp?v=2',
          '/assets/images/plates/shop/hat-white-side.webp?v=2',
          '/assets/images/plates/shop/hat-white-back.webp?v=2'
        ]
      };
    }
    return {
      image: '/assets/images/plates/shop/hat-black-front.webp?v=2',
      gallery: [
        '/assets/images/plates/shop/hat-black-front.webp?v=2',
        '/assets/images/plates/shop/hat-black-side.webp?v=2',
        '/assets/images/plates/shop/hat-black-back.webp?v=2'
      ]
    };
  }
  return null;
}

function detectProductType(p, sizeTitles) {
  const titleLower = String(p.title || '').toLowerCase();
  const sizesStr = (sizeTitles || []).join(' ').toLowerCase();
  const hay = [
    titleLower,
    String(p.description || '').toLowerCase(),
    ...(Array.isArray(p.tags) ? p.tags.map(t => String(t).toLowerCase()) : [])
  ].join(' ');

  if (
    titleLower.includes('airpod') ||
    sizesStr.includes('airpod') ||
    String(p.id || '') === '6b2ad17ebfc9ab52b30b404e'
  ) {
    return 'airpods';
  }
  if (
    titleLower.includes('phone case') ||
    titleLower.includes('iphone') ||
    titleLower.includes('galaxy') ||
    sizesStr.includes('iphone') ||
    sizesStr.includes('galaxy') ||
    hay.includes('tough case') ||
    hay.includes('snap case')
  ) {
    return 'case';
  }
  if (
    titleLower.includes('license plate') ||
    titleLower.includes('vanity plate') ||
    titleLower.includes('plate') ||
    matchLocalPlateWebp(p.title)
  ) {
    return 'plate';
  }
  if (
    titleLower.includes('tote') ||
    titleLower.includes('bag') ||
    hay.includes('tote bag') ||
    hay.includes('oad113') ||
    String(p.id || '') === '6b2acb9ead8015ce61012510'
  ) {
    return 'tote';
  }
  if (
    titleLower.includes('blanket') ||
    hay.includes('fleece blanket') ||
    String(p.id || '') === '6b2abc71dc8bbe2a9d09fa01'
  ) {
    return 'blanket';
  }
  if (
    titleLower.includes('polo') ||
    hay.includes('pique polo')
  ) {
    return 'polo';
  }
  if (
    titleLower.includes('sweatshirt') ||
    titleLower.includes('crewneck') ||
    titleLower.includes('hoodie') ||
    hay.includes('18000') ||
    hay.includes('crewneck sweatshirt') ||
    String(p.id || '') === '6b2a9646dc8bbe2a9d09de1a'
  ) {
    return 'sweatshirt';
  }
  if (
    titleLower.includes('t-shirt') ||
    titleLower.includes('tshirt') ||
    titleLower.includes('tee') ||
    titleLower.includes('shirt') ||
    /\b(s|m|l|xl|2xl)\b/.test(sizesStr)
  ) {
    return 'tshirt';
  }
  if (
    titleLower.includes('beanie') ||
    titleLower.includes('knit') ||
    hay.includes('knit beanie') ||
    hay.includes('82-480') ||
    String(p.id || '') === '6b29682cc883b81827098fa6'
  ) {
    return 'beanie';
  }
  if (
    titleLower.includes('hat') ||
    titleLower.includes('cap') ||
    titleLower.includes('trucker') ||
    hay.includes('trucker hat') ||
    hay.includes('foam hat') ||
    /\botto\b/.test(hay)
  ) {
    return 'hat';
  }
  if (hay.includes('gildan') || hay.includes('t-shirt')) {
    return 'tshirt';
  }
  if (hay.includes('mug') || hay.includes('11oz') || hay.includes('15oz') || hay.includes('tumbler')) {
    return 'mug';
  }
  return 'other';
}

function cleanDescription(rawDesc) {
  const plain = String(rawDesc || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return '';
  if (/^(s\s+m\s+l\s+xl|size guide|width,\s*in|length,\s*in)/i.test(plain)) {
    return '';
  }
  const cutIdx = plain.search(/\b(size guide|s\s+m\s+l\s+xl|width,\s*in|length,\s*in)\b/i);
  if (cutIdx > 20) {
    return plain.slice(0, cutIdx).trim();
  }
  return plain;
}

function cleanColorTitle(rawColor) {
  const c = String(rawColor || '').trim();
  if (!c) return '';
  if (/hot pink\s*\/\s*white\s*\/\s*hot pink/i.test(c)) return 'Hot Pink / White';
  return c.replace(/\s*\/\s*/g, ' / ');
}

function detectPlateSubcat(title) {
  const t = String(title || '').toLowerCase();
  if (t.includes('university') || t.includes('college') || t.includes('diving')) return 'school';
  if (t.includes('gator') || t.includes('flamingo') || t.includes('endangered') || t.includes('snake') || t.includes('copperhead')) return 'wildlife';
  if (t.includes('basketball') || t.includes('narco') || t.includes('sport') || t.includes('jackal') || t.includes('capri')) return 'sport';
  return 'standard';
}

function computeVariantPriceCents(productType, rawPriceCents, productId, rawTitle) {
  const pid = String(productId || '');
  const tLow = String(rawTitle || '').toLowerCase();
  if (pid && PRODUCT_PRICE_OVERRIDES[pid]) {
    return PRODUCT_PRICE_OVERRIDES[pid];
  }
  if (productType === 'sweatshirt' && pid !== '6b2d237b73217c9797080cdc' && (tLow.includes('palm tree') || tLow.includes('palm vi'))) {
    return 4299;
  }
  if (TYPE_STORE_PRICE_CENTS[productType]) {
    return TYPE_STORE_PRICE_CENTS[productType];
  }
  const n = Number(rawPriceCents);
  if (Number.isFinite(n) && n >= 999 && n <= 25000) {
    return Math.round(n);
  }
  return TYPE_STORE_PRICE_CENTS.other;
}

function sortSizes(sizes) {
  return [...sizes].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(String(a).toUpperCase());
    const ib = SIZE_ORDER.indexOf(String(b).toUpperCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return String(a).localeCompare(String(b));
  });
}

function guessHexFromColorName(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('transparent') || n.includes('clear')) return 'transparent';
  if (n.includes('pink') || n.includes('rose') || n.includes('magenta')) return '#ec4899';
  if (n.includes('black')) return '#18181b';
  if (n.includes('white')) return '#ffffff';
  if (n.includes('navy')) return '#1e3a8a';
  if (n.includes('blue')) return '#2563eb';
  if (n.includes('red')) return '#dc2626';
  if (n.includes('green')) return '#16a34a';
  if (n.includes('grey') || n.includes('gray')) return '#71717a';
  return '#18181b';
}

export function normalizeProduct(p) {
  const allVariants = Array.isArray(p.variants) ? p.variants : [];
  const enabledAll = allVariants.filter(v => v.is_enabled);
  const baseVariants = enabledAll.length > 0 ? enabledAll : allVariants;

  const optionValMap = new Map();
  const options = Array.isArray(p.options) ? p.options : [];
  for (const opt of options) {
    const optType = String(opt.type || '').toLowerCase();
    const optName = String(opt.name || '').toLowerCase();
    const isColor = optType === 'color' || optName.includes('color') || optName.includes('colour');
    const isSize = optType === 'size' || optName.includes('size') || optName.includes('model');
    const values = Array.isArray(opt.values) ? opt.values : [];
    for (const val of values) {
      optionValMap.set(Number(val.id), {
        isColor,
        isSize,
        title: String(val.title || '').trim(),
        hex: Array.isArray(val.colors) && val.colors[0] ? String(val.colors[0]) : ''
      });
    }
  }

  const rawSizeTitles = [];
  for (const v of baseVariants) {
    const vOpts = Array.isArray(v.options) ? v.options : [];
    for (const oid of vOpts) {
      const info = optionValMap.get(Number(oid));
      if (info && info.isSize) rawSizeTitles.push(info.title);
    }
  }

  const productType = detectProductType(p, rawSizeTitles);
  const rawTitle = String(p.title || 'ViStore Collectible');
  const copy = resolveStoreCopy(rawTitle, p.description, productType, p.id);
  const title = copy.title;
  const localPlateWebp = productType === 'plate' ? matchLocalPlateWebp(rawTitle) : '';
  const images = Array.isArray(p.images) ? p.images : [];
  const defaultImgObj = images.find(i => i.is_default) || images[0] || null;
  const fallbackRemote = defaultImgObj ? defaultImgObj.src : '';

  const normalizedVariants = baseVariants.map(v => {
    const vid = Number(v.id);
    const vOpts = Array.isArray(v.options) ? v.options : [];
    let color = '';
    let colorHex = '';
    let size = '';
    for (const oid of vOpts) {
      const info = optionValMap.get(Number(oid));
      if (!info) continue;
      if (info.isColor && !color) {
        color = cleanColorTitle(info.title);
        colorHex = info.hex || guessHexFromColorName(info.title);
      } else if (info.isSize && !size) {
        size = info.title;
      }
    }

    if (!color && !size && v.title && String(v.title).includes('/')) {
      const parts = String(v.title).split('/').map(s => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        color = parts[0];
        colorHex = guessHexFromColorName(color);
        size = parts[1];
      }
    }

    const matchingImgs = images.filter(img => Array.isArray(img.variant_ids) && img.variant_ids.includes(vid));
    const frontImg = matchingImgs.find(img => img.position === 'front' || img.is_default) || matchingImgs[0] || defaultImgObj;
    const remoteVariantImg = frontImg ? frontImg.src : fallbackRemote;
    const remoteGallery = matchingImgs.map(i => i.src).filter(Boolean);

    const localOverride = matchLocalVariantAssets(productType, rawTitle, color, size, p.id);
    const finalImg = localPlateWebp || (localOverride ? localOverride.image : '') || remoteVariantImg;
    const finalGallery = localPlateWebp
      ? [localPlateWebp, '/assets/images/plates/shop/back.webp']
      : (localOverride ? localOverride.gallery : (remoteGallery.length ? Array.from(new Set(remoteGallery)).slice(0, 4) : (finalImg ? [finalImg] : [])));

    const labelParts = [];
    if (productType !== 'plate') {
      if (color && productType !== 'airpods') labelParts.push(color);
      if (size && size.toLowerCase() !== 'one size') labelParts.push(size);
      else if (size && !color) labelParts.push(size);
    }

    return {
      id: vid,
      title: String(v.title || ''),
      label: labelParts.join(' / '),
      color,
      colorHex: colorHex || (color ? guessHexFromColorName(color) : ''),
      size,
      priceCents: computeVariantPriceCents(productType, v.price, p.id, rawTitle),
      inStock: Boolean(v.is_enabled) && v.is_available !== false,
      image: finalImg,
      remoteImage: remoteVariantImg,
      gallery: finalGallery
    };
  });

  const ALLOWED_APPAREL_SIZES = new Set(['S', 'M', 'L', 'XL']);
  const isSizedApparel = productType === 'tshirt' || productType === 'sweatshirt' || productType === 'polo';
  const eligibleVariants = isSizedApparel
    ? normalizedVariants.filter(v => !v.size || ALLOWED_APPAREL_SIZES.has(String(v.size).toUpperCase()))
    : normalizedVariants;
  const inStockVariants = eligibleVariants.filter(v => v.inStock);
  const productInStock = inStockVariants.length > 0;
  const finalVariants = productInStock ? inStockVariants : eligibleVariants;

  const colorMap = new Map();
  const sizeSet = new Set();
  for (const v of finalVariants) {
    if (v.color && !colorMap.has(v.color)) {
      colorMap.set(v.color, { title: v.color, hex: v.colorHex || guessHexFromColorName(v.color) });
    }
    if (v.size) {
      sizeSet.add(v.size);
    }
  }
  const finalSizes = isSizedApparel
    ? sortSizes(Array.from(sizeSet).filter(sz => ALLOWED_APPAREL_SIZES.has(String(sz).toUpperCase())))
    : sortSizes(Array.from(sizeSet));

  const defaultVariant = productType === 'airpods'
    ? (finalVariants.find(v => String(v.size || '').toLowerCase().includes('pro') && String(v.size || '').includes('3')) || finalVariants[0] || null)
    : (finalVariants.find(v => v.color.toLowerCase().includes('black')) || finalVariants[0] || null);
  const colors = productType === 'airpods' ? [] : Array.from(colorMap.values());
  const sizes = finalSizes;
  const minPriceCents = finalVariants.length
    ? Math.min(...finalVariants.map(v => v.priceCents))
    : (TYPE_STORE_PRICE_CENTS[productType] || 1999);

  const rawLow = rawTitle.toLowerCase();
  const isPalmViCrewneck = productType === 'sweatshirt' && String(p.id) !== '6b2d237b73217c9797080cdc' && (rawLow.includes('palm tree') || rawLow.includes('palm vi'));
  const cardMeta = PRODUCT_CARD_OVERRIDES[String(p.id)] || (isPalmViCrewneck ? {
    cardImage: '/assets/images/plates/shop/crewneck-palmvi-black-combo.webp',
    badge: 'Front & Back',
    doubleSided: true
  } : null);

  return {
    id: String(p.id),
    title,
    productType,
    plateSubcat: productType === 'plate' ? detectPlateSubcat(rawTitle) : '',
    description: copy.description,
    image: (defaultVariant && defaultVariant.image) || localPlateWebp || fallbackRemote,
    cardImage: (cardMeta && cardMeta.cardImage) || '',
    badge: (cardMeta && cardMeta.badge) || '',
    doubleSided: Boolean(cardMeta && cardMeta.doubleSided),
    isHoodie: Boolean(cardMeta && cardMeta.isHoodie),
    remoteImage: (defaultVariant && defaultVariant.remoteImage) || fallbackRemote,
    images: (defaultVariant && defaultVariant.gallery) || (fallbackRemote ? [fallbackRemote] : []),
    variantId: productInStock && defaultVariant ? defaultVariant.id : null,
    variants: productInStock ? finalVariants : [],
    colors,
    sizes,
    hasOptions: productInStock && productType !== 'plate' && (colors.length > 1 || sizes.length > 1),
    inStock: productInStock,
    priceCents: minPriceCents,
    shippingCents: PLATE_SHIPPING_CENTS,
    currency: PLATE_CURRENCY,
    visible: p.visible !== false && !BLOCKED_COPYRIGHT_PRODUCT_IDS.has(String(p.id))
  };
}
