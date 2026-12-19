let cachedGpus = null;

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function estimateFps(gpu) {
  const s = Number(gpu.score) || 40;
  const rt = Number(gpu.rt) || 0.9;
  const vram = Number(gpu.vram) || 8;
  const vram1080 = vram < 6 ? 0.52 : vram < 8 ? 0.78 : 1.0;
  const vram1440 = vram < 8 ? 0.55 : vram < 10 ? 0.82 : 1.0;
  const vram4k = vram < 10 ? 0.45 : vram < 12 ? 0.72 : vram < 16 ? 0.88 : 1.0;

  const base = s * rt * 0.44;
  const fps1080 = Math.max(12, Math.round(base * vram1080));
  const fps1080Up = Math.max(18, Math.round(fps1080 * 1.38));
  const fps1440 = Math.max(10, Math.round(base * 0.68 * vram1440));
  const fps1440Up = Math.max(14, Math.round(fps1440 * 1.40));
  const fps4k = Math.max(6, Math.round(base * 0.39 * vram4k));
  const fps4kUp = Math.max(10, Math.round(fps4k * 1.45));
  const fgMult = gpu.fg === 'dlss4' ? 2.4 : (gpu.fg === 'dlss3' || gpu.fg === 'fsr3') ? 1.65 : 1.0;

  return {
    fps1080,
    fps1080Up,
    fps1080Fg: Math.round(fps1080Up * fgMult),
    fps1440,
    fps1440Up,
    fps1440Fg: Math.round(fps1440Up * fgMult),
    fps4k,
    fps4kUp,
    fps4kFg: Math.round(fps4kUp * fgMult),
    hasFg: fgMult > 1.0
  };
}

function getVerdict(gpu, est) {
  if (est.fps4kUp >= 60 && gpu.vram >= 16) {
    return { label: '4K Ultra Ready', color: '#4ade80', summary: `The ${gpu.name} (${gpu.vram}GB VRAM) handles GTA 6 comfortably at 1440p and 4K High/Ultra with upscaling enabled.` };
  }
  if (est.fps1440Up >= 60 && gpu.vram >= 12) {
    return { label: '1440p 60+ FPS Ready', color: '#4ade80', summary: `The ${gpu.name} (${gpu.vram}GB VRAM) is well suited for 1440p High and 1080p Ultra settings in Leonida.` };
  }
  if (est.fps1080Up >= 55 && gpu.vram >= 8) {
    return { label: '1080p 60 FPS Ready', color: '#38bdf8', summary: `The ${gpu.name} (${gpu.vram}GB VRAM) can run GTA 6 smoothly at 1080p Medium-High with DLSS/FSR/XeSS Quality.` };
  }
  if (est.fps1080Up >= 30 && gpu.vram >= 6) {
    return { label: '1080p Playable (Optimized)', color: '#fbbf24', summary: `The ${gpu.name} (${gpu.vram}GB VRAM) can run GTA 6 at 1080p Low-Medium (30-50 FPS) using aggressive upscaling and medium textures to avoid VRAM stutter.` };
  }
  return { label: 'Below Minimum Recommended', color: '#f87171', summary: `With ${gpu.vram}GB VRAM and lower RAGE 9 ray-tracing throughput, the ${gpu.name} falls below comfortable 1080p targets for GTA 6.` };
}

async function loadGpus(context) {
  if (cachedGpus) return cachedGpus;
  const reqUrl = new URL(context.request.url);
  const res = await context.env.ASSETS.fetch(new Request(new URL('/assets/data/hardware.json', reqUrl.origin)));
  if (!res.ok) return [];
  const data = await res.json();
  cachedGpus = Array.isArray(data.gpus) ? data.gpus : [];
  return cachedGpus;
}

const SLUG_ALIASES = {
  'rx-9060-xt': 'rx-9060-xt-16gb',
  'intel-arc-b580': 'arc-b580',
  'intel-arc-b570': 'arc-b570'
};

export async function onRequest(context) {
  const rawSlug = String((context.params && context.params.slug) || '').toLowerCase().trim();
  const slug = SLUG_ALIASES[rawSlug] || rawSlug;
  const gpus = await loadGpus(context);
  const idx = gpus.findIndex(g => String(g.id || '').toLowerCase() === slug);
  if (idx === -1) {
    return new Response('GPU benchmark page not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }

  const gpu = gpus[idx];
  const est = estimateFps(gpu);
  const verdict = getVerdict(gpu, est);
  const upscaler = gpu.vendor === 'NVIDIA' ? 'DLSS' : gpu.vendor === 'AMD' ? 'FSR' : 'XeSS';
  const vramNote = gpu.vram <= 8
    ? `At ${gpu.vram}GB VRAM, keep Texture Quality on Medium/High and Ray-Traced Reflections on Medium to prevent 1% low frame-time stutters in dense downtown Vice City.`
    : `With ${gpu.vram}GB VRAM, you have safe headroom for High/Ultra textures and GTA 6's mandatory Ray-Traced Global Illumination (RTGI).`;

  const neighbors = gpus
    .filter(g => g.id !== gpu.id)
    .sort((a, b) => Math.abs(a.score - gpu.score) - Math.abs(b.score - gpu.score))
    .slice(0, 6);

  const canonical = `https://vicecityhub.eu/can-i-run-it/${encodeURIComponent(gpu.id)}`;
  const title = `Can ${gpu.name} Run GTA 6? FPS Benchmark & Settings (Dec 2026) | ViceCityHub.eu`;
  const desc = `Estimated GTA 6 PC FPS for ${gpu.name} (${gpu.vram}GB VRAM): ~${est.fps1080Up} FPS at 1080p ${upscaler}, ~${est.fps1440Up} FPS at 1440p. Full VRAM analysis, 220-250 GB SSD requirement, and best settings.`;

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': canonical,
        url: canonical,
        name: title,
        description: desc,
        dateModified: '2026-12-18',
        isPartOf: { '@id': 'https://vicecityhub.eu/#website' }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://vicecityhub.eu/' },
          { '@type': 'ListItem', position: 2, name: 'Can My PC Run GTA 6?', item: 'https://vicecityhub.eu/can-i-run-it' },
          { '@type': 'ListItem', position: 3, name: gpu.name, item: canonical }
        ]
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: `Can ${gpu.name} run GTA 6?`,
            acceptedAnswer: {
              '@type': 'Answer',
              text: `${verdict.summary} Anchored to the live PS5/Xbox Series X RAGE 9 release, we project around ${est.fps1080} FPS native and ${est.fps1080Up} FPS with ${upscaler} Quality at 1080p.`
            }
          },
          {
            '@type': 'Question',
            name: `Is ${gpu.vram}GB VRAM enough for GTA 6 on ${gpu.name}?`,
            acceptedAnswer: {
              '@type': 'Answer',
              text: vramNote
            }
          },
          {
            '@type': 'Question',
            name: 'How much SSD space does GTA 6 PC require?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Based on the live 212 GB console installation released in November 2026, we estimate 220-250 GB of NVMe SSD space for the upcoming PC version.'
            }
          }
        ]
      }
    ]
  };

  const neighborHtml = neighbors.map(n => {
    const ne = estimateFps(n);
    return `<a href="/can-i-run-it/${esc(n.id)}" style="display:block;padding:14px 16px;border-radius:10px;background:#161b22;border:1px solid rgba(255,255,255,0.08);text-decoration:none;color:#f0f6fc;">
      <div style="font-weight:800;font-size:0.92rem;margin-bottom:4px;">${esc(n.name)}</div>
      <div style="font-size:0.78rem;color:#94a3b8;">${esc(n.vram)}GB VRAM &bull; ~${ne.fps1080Up} FPS (1080p)</div>
    </a>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <script data-cfasync="false" src="https://cmp.gatekeeperconsent.com/min.js"></script>
  <script data-cfasync="false" src="https://the.gatekeeperconsent.com/cmp.min.js"></script>
  <script async src="//www.ezojs.com/ezoic/sa.min.js"></script>
  <script>window.ezstandalone=window.ezstandalone||{};ezstandalone.cmd=ezstandalone.cmd||[];</script>
  <script src="//ezoicanalytics.com/analytics.js"></script>
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="https://vicecityhub.eu/assets/brand/og-banner.jpg?v=5">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <link rel="icon" type="image/png" sizes="192x192" href="/assets/brand/favicon-192x192.png?v=3">
  <link rel="stylesheet" href="/fonts/fonts.css">
  <link rel="stylesheet" href="/assets/css/style.min.css?v=8.2">
  <script type="application/ld+json">${JSON.stringify(schema)}</script>
</head>
<body style="background:#0d1117;color:#f0f6fc;font-family:'Plus Jakarta Sans',system-ui,sans-serif;margin:0;padding:0;">
  <main style="max-width:900px;margin:0 auto;padding:28px 18px 72px;">
    <nav aria-label="Breadcrumb" style="font-size:0.82rem;color:#94a3b8;margin-bottom:18px;">
      <a href="/" style="color:#94a3b8;text-decoration:none;">ViceCityHub.eu</a> &rsaquo;
      <a href="/can-i-run-it" style="color:#94a3b8;text-decoration:none;">GTA 6 FPS Test</a> &rsaquo;
      <span style="color:#f0f6fc;">${esc(gpu.name)}</span>
    </nav>

    <div style="display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid ${verdict.color};color:${verdict.color};font-size:0.78rem;font-weight:800;margin-bottom:12px;">
      ${esc(verdict.label)} &bull; Updated Dec 2026
    </div>

    <h1 style="font-size:clamp(1.65rem,4vw,2.45rem);font-weight:900;line-height:1.18;margin:0 0 12px;color:#ffffff;">
      Can ${esc(gpu.name)} Run GTA 6?
    </h1>
    <p style="font-size:1rem;color:#cbd5e1;line-height:1.65;margin:0 0 16px;">
      ${esc(verdict.summary)}
    </p>
    <div style="background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.28);border-radius:10px;padding:12px 15px;font-size:0.84rem;color:#cbd5e1;line-height:1.55;margin:0 0 22px;">
      <strong style="color:#38bdf8;">Methodology Note:</strong> Rockstar Games has not announced official PC system requirements yet. These projections are calibrated directly against the live PlayStation 5 &amp; Xbox Series X console build (8-core Zen 2 CPU at 30 FPS, mandatory RTGI lighting, 212 GB install size).
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:28px;">
      <a href="/can-i-run-it?gpu=${esc(gpu.id)}" style="display:inline-flex;align-items:center;gap:8px;padding:12px 20px;border-radius:10px;background:#ff2a85;color:#ffffff;font-weight:800;font-size:0.9rem;text-decoration:none;">
        Test ${esc(gpu.name)} With Your CPU &rarr;
      </a>
      <a href="/pc-compare" style="display:inline-flex;align-items:center;gap:8px;padding:12px 20px;border-radius:10px;background:#161b22;border:1px solid rgba(255,255,255,0.14);color:#f0f6fc;font-weight:700;font-size:0.9rem;text-decoration:none;">
        Compare vs PS5 &amp; PS5 Pro
      </a>
    </div>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:20px;margin-bottom:24px;overflow-x:auto;">
      <h2 style="font-size:1.15rem;font-weight:800;margin:0 0 14px;color:#ffffff;">Projected GTA 6 FPS on ${esc(gpu.name)} (${esc(gpu.vram)}GB VRAM)</h2>
      <table style="width:100%;border-collapse:collapse;font-size:0.9rem;">
        <thead>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.12);text-align:left;color:#94a3b8;">
            <th style="padding:10px 8px;">Resolution</th>
            <th style="padding:10px 8px;">Native (High)</th>
            <th style="padding:10px 8px;">${esc(upscaler)} Quality</th>
            <th style="padding:10px 8px;">${est.hasFg ? 'With Frame Gen' : 'Recommended Preset'}</th>
          </tr>
        </thead>
        <tbody>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.06);">
            <td style="padding:11px 8px;font-weight:700;">1080p (Full HD)</td>
            <td style="padding:11px 8px;">~${est.fps1080} FPS</td>
            <td style="padding:11px 8px;color:#4ade80;font-weight:800;">~${est.fps1080Up} FPS</td>
            <td style="padding:11px 8px;">${est.hasFg ? `~${est.fps1080Fg} FPS` : (est.fps1080Up >= 55 ? 'High' : 'Low-Medium')}</td>
          </tr>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.06);">
            <td style="padding:11px 8px;font-weight:700;">1440p (QHD)</td>
            <td style="padding:11px 8px;">~${est.fps1440} FPS</td>
            <td style="padding:11px 8px;color:#38bdf8;font-weight:800;">~${est.fps1440Up} FPS</td>
            <td style="padding:11px 8px;">${est.hasFg ? `~${est.fps1440Fg} FPS` : (est.fps1440Up >= 50 ? 'Medium-High' : 'Not Recommended')}</td>
          </tr>
          <tr>
            <td style="padding:11px 8px;font-weight:700;">4K (UHD)</td>
            <td style="padding:11px 8px;">~${est.fps4k} FPS</td>
            <td style="padding:11px 8px;color:#fbbf24;font-weight:800;">~${est.fps4kUp} FPS</td>
            <td style="padding:11px 8px;">${est.hasFg ? `~${est.fps4kFg} FPS` : (est.fps4kUp >= 45 ? 'Medium' : 'Use 1080p/1440p')}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:20px;margin-bottom:24px;">
      <h2 style="font-size:1.15rem;font-weight:800;margin:0 0 10px;color:#ffffff;">VRAM &amp; Optimal Settings Guide</h2>
      <p style="font-size:0.92rem;color:#cbd5e1;line-height:1.65;margin:0 0 10px;">${esc(vramNote)}</p>
      <p style="font-size:0.92rem;color:#94a3b8;line-height:1.65;margin:0;">Pair the ${esc(gpu.name)} with at least 16-32 GB dual-channel RAM, a 6-core/8-core modern CPU (Ryzen 5 5600 / Core i5-12400F or newer), and 220-250 GB of free NVMe SSD storage.</p>
    </section>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:20px;margin-bottom:24px;">
      <h2 style="font-size:1.15rem;font-weight:800;margin:0 0 12px;color:#ffffff;">Frequently Asked Questions</h2>
      <div style="display:flex;flex-direction:column;gap:12px;font-size:0.9rem;">
        <div><strong style="color:#ffffff;display:block;margin-bottom:3px;">Can ${esc(gpu.name)} hit 60 FPS in GTA 6?</strong><span style="color:#cbd5e1;">${est.fps1080Up >= 55 ? `Yes, targeting 1080p with ${esc(upscaler)} Quality (and Frame Gen where supported) puts ${esc(gpu.name)} in the ~${est.fps1080Up} FPS range, provided your CPU does not bottleneck.` : `Hitting a locked 60 FPS natively is unlikely on ${esc(gpu.name)}. Aim for a stable 30-45 FPS cap at 1080p Low-Medium with ${esc(upscaler)} Performance.`}</span></div>
        <div><strong style="color:#ffffff;display:block;margin-bottom:3px;">Will ${esc(gpu.vram)}GB VRAM bottleneck GTA 6 on ${esc(gpu.name)}?</strong><span style="color:#cbd5e1;">${gpu.vram <= 8 ? `8GB or less is tight for RAGE 9 streaming in downtown Vice City. Lower Texture Quality and Ray-Traced Reflections one notch to avoid 1% low stutter.` : `${esc(gpu.vram)}GB VRAM clears the expected 8-12GB threshold comfortably, leaving headroom for High/Ultra textures and upscaling buffers.`}</span></div>
        <div><strong style="color:#ffffff;display:block;margin-bottom:3px;">Do I need an NVMe SSD for GTA 6 on PC?</strong><span style="color:#cbd5e1;">Yes. The console release already takes 212 GB and streams dense world geometry continuously; budget 220-250 GB on a Gen3/Gen4 NVMe SSD to avoid texture pop-in.</span></div>
      </div>
    </section>

    <section style="margin-bottom:28px;">
      <h2 style="font-size:1.15rem;font-weight:800;margin:0 0 14px;color:#ffffff;">Compare Similar GPUs for GTA 6</h2>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;">
        ${neighborHtml}
      </div>
    </section>

    <script>ezstandalone.cmd.push(function(){ezstandalone.showAds({location:"bottom_of_page"});});</script>

    <footer style="border-top:1px solid rgba(255,255,255,0.08);padding-top:18px;font-size:0.82rem;color:#94a3b8;display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;">
      <span>&copy; 2026 ViceCityHub.eu &bull; Unofficial GTA VI Hardware Hub</span>
      <span><a href="/can-i-run-it" style="color:#ff5ca1;text-decoration:none;">Full FPS Calculator</a> &bull; <a href="/guesser" style="color:#4ade80;text-decoration:none;">GTA 6 Guesser</a></span>
    </footer>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400'
    }
  });
}
