let cachedVehicles = null;

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function safeLocalImagePath(raw) {
  const s = String(raw || '').trim().replace(/^\/+/, '');
  if (!s || s.includes('..') || /^https?:/i.test(s) || !/^[a-zA-Z0-9/_.-]+\.(?:webp|png|jpg|jpeg)$/i.test(s)) {
    return '';
  }
  return s;
}

async function loadVehicles(context) {
  if (cachedVehicles) return cachedVehicles;
  const reqUrl = new URL(context.request.url);
  const res = await context.env.ASSETS.fetch(new Request(new URL('/assets/data/vehicles.json', reqUrl.origin)));
  if (!res.ok) return [];
  const data = await res.json();
  cachedVehicles = Array.isArray(data) ? data : (Array.isArray(data.vehicles) ? data.vehicles : []);
  return cachedVehicles;
}

function statBar(label, val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return '';
  const pct = Math.min(100, Math.max(5, Math.round((num / 10) * 100)));
  return `<div style="margin-bottom:10px;">
    <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:4px;">
      <span style="color:#cbd5e1;font-weight:600;">${esc(label)}</span>
      <span style="color:#4ade80;font-weight:800;">${num.toFixed(1)} / 10</span>
    </div>
    <div style="height:8px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;">
      <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#ff2a85,#4ade80);border-radius:999px;"></div>
    </div>
  </div>`;
}

export async function onRequest(context) {
  const slug = String((context.params && context.params.slug) || '').toLowerCase().trim();
  const vehicles = await loadVehicles(context);
  const globalIdx = vehicles.findIndex(item => String(item.id || '').toLowerCase() === slug);
  const v = globalIdx !== -1 ? vehicles[globalIdx] : null;
  if (!v) {
    return new Response('Vehicle not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
  }

  const sameCat = vehicles.filter(item => item.category === v.category);
  const catIdx = sameCat.findIndex(item => item.id === v.id);
  const related = [];
  const seenIds = new Set([v.id]);
  for (let step = 1; step <= 6 && step < sameCat.length; step++) {
    const cand = sameCat[(catIdx + step) % sameCat.length];
    if (cand && !seenIds.has(cand.id)) {
      seenIds.add(cand.id);
      related.push(cand);
    }
  }
  for (let step = 1; related.length < 6 && step < vehicles.length; step++) {
    const cand = vehicles[(globalIdx + step) % vehicles.length];
    if (cand && !seenIds.has(cand.id)) {
      seenIds.add(cand.id);
      related.push(cand);
    }
  }

  const hasRichContent = Boolean(v.where && String(v.where).trim().length >= 15);
  const robotsMeta = hasRichContent ? 'index, follow, max-image-preview:large' : 'noindex, follow';
  const validSpeeds = sameCat.map(x => Number(x.speed)).filter(n => Number.isFinite(n) && n > 0);
  const avgCatSpeed = validSpeeds.length ? validSpeeds.reduce((a, b) => a + b, 0) / validSpeeds.length : 0;
  const speedRank = validSpeeds.length && Number.isFinite(Number(v.speed)) && Number(v.speed) > 0
    ? validSpeeds.filter(s => s > Number(v.speed)).length + 1
    : null;
  const validAcc = sameCat.map(x => Number(x.acceleration)).filter(n => Number.isFinite(n) && n > 0);
  const avgCatAcc = validAcc.length ? validAcc.reduce((a, b) => a + b, 0) / validAcc.length : 0;
  const validHand = sameCat.map(x => Number(x.handling)).filter(n => Number.isFinite(n) && n > 0);
  const avgCatHand = validHand.length ? validHand.reduce((a, b) => a + b, 0) / validHand.length : 0;
  const classComparison = (avgCatSpeed > 0 && Number.isFinite(Number(v.speed)) && Number(v.speed) > 0)
    ? `Among ${sameCat.length} cataloged ${v.category || 'GTA 6'} vehicles in ViceCityHub's database, the ${v.name} ranks #${speedRank} in top speed (${Number(v.speed).toFixed(1)}/10 vs the ${v.category || 'class'} average of ${avgCatSpeed.toFixed(1)}/10). Acceleration sits at ${Number(v.acceleration || 0).toFixed(1)}/10 (class avg ${avgCatAcc.toFixed(1)}/10) with ${Number(v.handling || 0).toFixed(1)}/10 handling (class avg ${avgCatHand.toFixed(1)}/10).`
    : `The ${v.name} is cataloged under ${v.category || 'GTA 6 Vehicles'} across ${sameCat.length} tracked models in Leonida.`;
  const canonical = `https://vicecityhub.eu/vehicles/${encodeURIComponent(v.id)}`;
  let title = v.where
    ? `${v.name} GTA 6: Location & Stats | ViceCityHub.eu`
    : `${v.name} GTA 6: Stats & Guide | ViceCityHub.eu`;
  if (title.length > 60) title = `${v.name} in GTA 6 | ViceCityHub.eu`;
  if (title.length > 60) title = `${String(v.name).slice(0, 34).trim()} GTA 6 | ViceCityHub.eu`;
  let rawDesc = `${v.name} (${v.category || 'Vehicle'}) in GTA 6.${v.real_name ? ` Inspired by ${v.real_name}.` : ''} Top speed ${v.speed || 'N/A'}/10, handling stats, and how to find it across Leonida.`;
  if (rawDesc.length < 120) {
    rawDesc = `Complete ${v.name} (${v.category || 'Vehicle'}) guide for Grand Theft Auto VI. Top speed ${v.speed || 'N/A'}/10, acceleration, handling stats, and where to find it in Leonida.`;
  }
  const desc = rawDesc.length <= 155 ? rawDesc : rawDesc.slice(0, 152).trim() + '...';
  const keywords = `${v.name.toLowerCase()} gta 6, ${v.name.toLowerCase()} location gta 6, ${v.name.toLowerCase()} price stats${v.real_name ? `, ${v.real_name.toLowerCase()} gta 6` : ''}, gta 6 ${(v.category || 'vehicles').toLowerCase()}, vicecityhub.eu`;
  const safeImgPath = safeLocalImagePath(v.image);
  const imgUrl = safeImgPath ? `https://vicecityhub.eu/${safeImgPath}` : 'https://vicecityhub.eu/assets/brand/og-banner.jpg?v=5';

  const combinedInfo = `${v.where || ''} ${v.summary || ''}`.toLowerCase();
  const isNotForSale = /\b(not sold|isn't sold|not for sale|cannot be purchased|reward for|side quest|conspiracy)\b/i.test(combinedInfo);
  const displayPrice = isNotForSale ? 'Mission / Quest Reward (Not for Sale)' : (v.price || '');

  const howToGetText = v.where
    ? v.where
    : `The ${v.name} does not have a single fixed mission spawn. Look for it circulating in street traffic across Leonida (especially around Vice City, Vice Beach, and highway corridors)${displayPrice && !isNotForSale ? `, or purchase it through in-game dealerships for ${displayPrice}` : ''}. You can also scan it with the in-game WAiNK app to track your vehicle collection progress.`;

  const faqReal = v.real_name
    ? `In real life, the ${v.name} is inspired by the ${v.real_name}.`
    : `The ${v.name} is an in-game ${v.category || 'vehicle'} manufactured by ${v.manufacturer || 'an in-game brand'} in Grand Theft Auto VI.`;
  const faqWhere = v.where
    ? (isNotForSale
      ? `The ${v.name} cannot be bought at regular dealerships; you unlock it by completing its specific Leonida world encounter or collection objective shown in the location section above.`
      : `You can locate the ${v.name} at its marked spawn spot in Leonida (see exact directions above) or track it directly on the ViceCityHub interactive map.`)
    : `You can spot the ${v.name} driving in Leonida street traffic${displayPrice && !isNotForSale ? ` or buy it for ${displayPrice}` : ''}, then scan it with the WAiNK app to log it in your collection.`;
  const faqSpeed = Number(v.speed) >= 8
    ? `Yes. With a ${Number(v.speed).toFixed(1)}/10 top speed rating and ${v.acceleration ? Number(v.acceleration).toFixed(1) + '/10' : 'strong'} acceleration, the ${v.name} ranks among the faster ${v.category || 'vehicles'} in Leonida.`
    : `The ${v.name} is rated ${v.speed ? Number(v.speed).toFixed(1) + '/10' : 'mid-tier'} for top speed and ${v.handling ? Number(v.handling).toFixed(1) + '/10' : 'balanced'} for handling, making it a practical everyday ${v.category || 'ride'} rather than a pure hypercar.`;

  const faqQ1 = `What real-life car is the ${v.name} based on in GTA 6?`;
  const faqQ2 = `Where can you find the ${v.name} in GTA 6?`;
  const faqQ3 = `Is the ${v.name} fast in GTA 6?`;

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        '@id': `${canonical}#article`,
        headline: title.replace(/\s*\|\s*ViceCityHub\.eu$/i, ''),
        description: desc,
        keywords,
        datePublished: '2026-12-18',
        dateModified: '2026-12-27',
        inLanguage: 'en',
        author: { '@type': 'Organization', name: 'ViceCityHub.eu Editorial Team', url: 'https://vicecityhub.eu/about' },
        publisher: {
          '@type': 'Organization',
          name: 'ViceCityHub.eu',
          url: 'https://vicecityhub.eu/',
          logo: { '@type': 'ImageObject', url: 'https://vicecityhub.eu/assets/brand/favicon-512x512.png', width: 512, height: 512 }
        },
        mainEntityOfPage: canonical,
        image: [imgUrl]
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://vicecityhub.eu/' },
          { '@type': 'ListItem', position: 2, name: 'GTA 6 Vehicles', item: 'https://vicecityhub.eu/vehicles' },
          { '@type': 'ListItem', position: 3, name: v.name, item: canonical }
        ]
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          { '@type': 'Question', name: faqQ1, acceptedAnswer: { '@type': 'Answer', text: faqReal } },
          { '@type': 'Question', name: faqQ2, acceptedAnswer: { '@type': 'Answer', text: faqWhere } },
          { '@type': 'Question', name: faqQ3, acceptedAnswer: { '@type': 'Answer', text: faqSpeed } }
        ]
      }
    ]
  };

  const relatedHtml = related.map(r => `<a href="/vehicles/${esc(encodeURIComponent(r.id))}" style="display:block;padding:12px 14px;border-radius:10px;background:#161b22;border:1px solid rgba(255,255,255,0.08);text-decoration:none;color:#f0f6fc;">
    <div style="font-weight:800;font-size:0.9rem;margin-bottom:3px;">${esc(r.name)}</div>
    <div style="font-size:0.78rem;color:#94a3b8;">${esc(r.category || '')}${r.price ? ` &bull; ${esc(r.price)}` : ''}</div>
  </a>`).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="google-adsense-account" content="ca-pub-3729233023466811">
  ${hasRichContent ? '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3729233023466811" crossorigin="anonymous"></script>' : ''}
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="keywords" content="${esc(keywords)}">
  <meta name="robots" content="${robotsMeta}">
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:site_name" content="ViceCityHub.eu">
  <meta property="og:image" content="${esc(imgUrl)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@Vicecityhubeu">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="${esc(imgUrl)}">
  <link rel="icon" type="image/png" sizes="192x192" href="/assets/brand/favicon-192x192.png?v=3">
  <link rel="stylesheet" href="/fonts/fonts.css">
  <link rel="stylesheet" href="/assets/css/style.min.css?v=8.8">
  <script src="/assets/js/analytics.js?v=5.5" defer></script>
  <script type="application/ld+json">${safeJsonLd(schema)}</script>
</head>
<body style="background:#0d1117;color:#f0f6fc;font-family:'Plus Jakarta Sans',system-ui,sans-serif;margin:0;padding:0;">
  <main style="max-width:880px;margin:0 auto;padding:28px 18px 72px;">
    <nav aria-label="Breadcrumb" style="font-size:0.82rem;color:#94a3b8;margin-bottom:18px;">
      <a href="/" style="color:#94a3b8;text-decoration:none;">ViceCityHub.eu</a> &rsaquo;
      <a href="/vehicles" style="color:#94a3b8;text-decoration:none;">GTA 6 Vehicles</a> &rsaquo;
      <span style="color:#f0f6fc;">${esc(v.name)}</span>
    </nav>

    <article>
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">
      <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(255,42,133,0.14);color:#ff5ca1;font-size:0.76rem;font-weight:800;">
        GTA 6 Vehicle Guide &bull; ${esc(v.category || 'Vehicle')}${v.manufacturer ? ` &bull; ${esc(v.manufacturer)}` : ''} &bull; Updated Dec 2026
      </div>
      <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:${hasRichContent ? 'rgba(74,222,128,0.12)' : 'rgba(251,191,36,0.12)'};border:1px solid ${hasRichContent ? 'rgba(74,222,128,0.35)' : 'rgba(251,191,36,0.35)'};color:${hasRichContent ? '#4ade80' : '#fbbf24'};font-size:0.74rem;font-weight:800;">
        ${hasRichContent ? 'Status: Verified In-Game Spawn' : 'Status: Community-Reported Catalog Entry'}
      </div>
    </div>
    <h1 style="font-size:clamp(1.7rem,4vw,2.4rem);font-weight:900;margin:0 0 12px;color:#ffffff;">${esc(v.name)} (GTA 6)</h1>
    ${v.summary ? `<p style="font-size:0.98rem;color:#cbd5e1;line-height:1.65;margin:0 0 20px;">${esc(v.summary)}</p>` : ''}

    ${safeImgPath ? `<div style="margin-bottom:22px;border-radius:14px;overflow:hidden;border:1px solid rgba(255,255,255,0.08);background:#161b22;">
      <img src="/${esc(safeImgPath)}" alt="${esc(v.name)} in GTA 6" width="880" height="420" fetchpriority="high" decoding="async" style="width:100%;max-height:420px;object-fit:cover;display:block;">
    </div>` : ''}

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-bottom:24px;">
      <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:18px;">
        <h2 style="font-size:1.05rem;font-weight:800;margin:0 0 12px;color:#ffffff;">In-Game Specs &amp; Details</h2>
        <div style="font-size:0.88rem;color:#cbd5e1;display:flex;flex-direction:column;gap:8px;">
          ${v.manufacturer ? `<div><strong style="color:#94a3b8;">In-Game Brand:</strong> ${esc(v.manufacturer)}</div>` : ''}
          ${v.real_name ? `<div><strong style="color:#94a3b8;">Real-World Inspiration:</strong> ${esc(v.real_name)}</div>` : ''}
          ${displayPrice ? `<div><strong style="color:#94a3b8;">In-Game Cost:</strong> <span style="color:#4ade80;font-weight:800;">${esc(displayPrice)}</span></div>` : ''}
          ${v.sell_value ? `<div><strong style="color:#94a3b8;">In-Game Resale:</strong> ${esc(v.sell_value)}</div>` : ''}
          ${v.drivetrain ? `<div><strong style="color:#94a3b8;">Drivetrain:</strong> ${esc(v.drivetrain)}</div>` : ''}
          ${v.seats ? `<div><strong style="color:#94a3b8;">Seats:</strong> ${esc(v.seats)}</div>` : ''}
        </div>
      </section>

      <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:18px;">
        <h2 style="font-size:1.05rem;font-weight:800;margin:0 0 12px;color:#ffffff;">Performance Stats</h2>
        ${statBar('Top Speed', v.speed)}
        ${statBar('Acceleration', v.acceleration)}
        ${statBar('Handling', v.handling)}
        ${statBar('Off-Road', v.offroad)}
        ${statBar('Strength / Armor', v.strength)}
      </section>
    </div>

    <section style="background:#161b22;border:1px solid ${v.where ? 'rgba(74,222,128,0.3)' : 'rgba(255,255,255,0.08)'};border-radius:14px;padding:18px;margin-bottom:24px;">
      <h2 style="font-size:1.05rem;font-weight:800;margin:0 0 8px;color:${v.where ? '#4ade80' : '#ffffff'};">${v.where ? `Where to Find ${esc(v.name)} in Leonida` : `How to Get ${esc(v.name)} in GTA 6`}</h2>
      <p style="font-size:0.92rem;color:#e2e8f0;line-height:1.65;margin:0 0 10px;">${esc(howToGetText)}</p>
      <p style="font-size:0.84rem;color:#94a3b8;line-height:1.55;margin:0 0 14px;">Tip: Searching <strong style="color:#ffffff;">${esc(v.name)}</strong> on our <a href="${esc(`https://map.vicecityhub.eu/?q=${encodeURIComponent(v.name)}${(() => { const locSrc = String(v.where || v.summary || ''); const m = locSrc.match(/Peacock Estates|Ambrosia|Vice Beach|Starfish Island|Stockyard|Port Gellhorn|Key Lento|Grassrivers|Capri|Kelly County|Downtown|Vice City/i); return m ? '&area=' + encodeURIComponent(m[0]) : ''; })()}`)}" style="color:#4ade80;font-weight:700;">Interactive Leonida Map</a> jumps straight to its fixed spawn pin or an approximate estimated area in Leonida.</p>
      <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
        <a href="${esc(`https://map.vicecityhub.eu/?q=${encodeURIComponent(v.name)}${(() => { const locSrc = String(v.where || v.summary || ''); const m = locSrc.match(/Peacock Estates|Ambrosia|Vice Beach|Starfish Island|Stockyard|Port Gellhorn|Key Lento|Grassrivers|Capri|Kelly County|Downtown|Vice City/i); return m ? '&area=' + encodeURIComponent(m[0]) : ''; })()}`)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#4ade80;color:#050816;font-weight:800;font-size:0.86rem;text-decoration:none;">Find ${esc(v.name)} on Leonida Map &rarr;</a>
        <a href="/guides/gta-6-bulletproof-cars-locations-and-garage-saving" style="display:inline-block;padding:10px 14px;border-radius:8px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;font-weight:700;font-size:0.84rem;text-decoration:none;">Bulletproof Cars &amp; Garage Guide</a>
      </div>
    </section>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:18px;margin-bottom:24px;">
      <h2 style="font-size:1.05rem;font-weight:800;margin:0 0 8px;color:#ffffff;">Class Benchmark &amp; Driving Analysis</h2>
      <p style="font-size:0.92rem;color:#cbd5e1;line-height:1.65;margin:0 0 10px;">${esc(classComparison)}</p>
      <p style="font-size:0.78rem;color:#94a3b8;margin:0;">Data verification: ${hasRichContent ? 'Fixed spawn location and stats audited against live Leonida gameplay reports.' : 'General traffic catalog entry; fixed spawn not yet verified.'} Read our <a href="/trust" style="color:#38bdf8;">Trust &amp; Verification Center</a>.</p>
    </section>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:18px;margin-bottom:24px;">
      <h2 style="font-size:1.05rem;font-weight:800;margin:0 0 12px;color:#ffffff;">Frequently Asked Questions</h2>
      <div style="display:flex;flex-direction:column;gap:12px;font-size:0.9rem;">
        <div><h3 style="font-size:0.96rem;color:#ffffff;margin:0 0 3px;">${esc(faqQ1)}</h3><p style="color:#cbd5e1;margin:0;">${esc(faqReal)}</p></div>
        <div><h3 style="font-size:0.96rem;color:#ffffff;margin:0 0 3px;">${esc(faqQ2)}</h3><p style="color:#cbd5e1;margin:0;">${esc(faqWhere)}</p></div>
        <div><h3 style="font-size:0.96rem;color:#ffffff;margin:0 0 3px;">${esc(faqQ3)}</h3><p style="color:#cbd5e1;margin:0;">${esc(faqSpeed)}</p></div>
      </div>
    </section>

    <section style="margin-bottom:28px;">
      <h2 style="font-size:1.1rem;font-weight:800;margin:0 0 12px;color:#ffffff;">More ${esc(v.category || 'GTA 6')} Vehicles</h2>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;">
        ${relatedHtml}
      </div>
    </section>
    </article>

    <footer style="border-top:1px solid rgba(255,255,255,0.08);padding-top:18px;font-size:0.82rem;color:#94a3b8;display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <span>&copy; 2027 ViceCityHub.eu &bull; GTA VI Vehicle Database</span>
        <span><a href="/vehicles" style="color:#ff5ca1;text-decoration:none;font-weight:700;">All 620+ GTA 6 Vehicles</a> &bull; <a href="/standout-vehicles" style="color:#cbd5e1;text-decoration:none;">Standout Spawns</a> &bull; <a href="/guides/gta-6-bulletproof-cars-locations-and-garage-saving" style="color:#4ade80;text-decoration:none;">Bulletproof Cars</a> &bull; <a href="/guides/gta-6-best-vehicles-and-cars-guide" style="color:#cbd5e1;text-decoration:none;">Best Cars Guide</a> &bull; <a href="/can-i-run-it" style="color:#38bdf8;text-decoration:none;font-weight:700;">GTA 6 FPS Test</a> &bull; <a href="/guesser" style="color:#4ade80;text-decoration:none;font-weight:700;">GTA 6 Guesser</a></span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:0.78rem;">
        <a href="/theories" style="color:#94a3b8;text-decoration:none;">Forum &amp; Theories</a>
        <a href="/gta-7" style="color:#94a3b8;text-decoration:none;">GTA 7 Hub</a>
        <a href="/trust" style="color:#94a3b8;text-decoration:none;">Trust Center</a>
        <a href="/about" style="color:#94a3b8;text-decoration:none;">About</a>
        <a href="/contact" style="color:#94a3b8;text-decoration:none;">Contact</a>
        <a href="/privacy" style="color:#94a3b8;text-decoration:none;">Privacy Policy</a>
        <a href="/terms" style="color:#94a3b8;text-decoration:none;">Terms</a>
        <a href="/cookies" style="color:#94a3b8;text-decoration:none;">Cookies</a>
      </div>
    </footer>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
