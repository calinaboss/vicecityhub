import { isTursoConfigured, runTursoSql } from './_turso.js';

function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function onRequest(context) {
  const { env } = context;
  const CORE_LASTMOD = '2026-12-31';
  const GUIDE_LASTMOD = '2026-12-31';

  const urls = [
    { loc: 'https://vicecityhub.eu/', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guesser', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guesser-rules', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/can-i-run-it', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/it/can-i-run-it', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/it/guesser', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/it/cheats', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/es/can-i-run-it', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/es/guesser', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/es/cheats', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/fr/can-i-run-it', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/fr/guesser', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/fr/cheats', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/pt/can-i-run-it', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/pt/guesser', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/pt/cheats', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/de/can-i-run-it', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/de/guesser', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/de/cheats', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/pc-compare', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides', lastmod: '2027-01-02' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-pc-port-rumors-ces-2027-and-january-dlc-fact-check', lastmod: '2027-01-02' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-sales-take-two-q3-2027-earnings-and-awards-tracker', lastmod: '2027-01-02' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-emerald-springs-selkie-hole-cave-explorers-knife-guide', lastmod: '2027-01-02' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-carly-rae-jepsen-run-away-with-me-day-release-soundtrack', lastmod: '2027-01-02' },
    { loc: 'https://vicecityhub.eu/es/gta-6-online-fecha-lanzamiento', lastmod: '2027-01-02' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-online-release-date-sixm-crossplay-tracker', lastmod: '2027-01-01' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-story-choices-headliners-save-raul-missables', lastmod: '2027-01-01' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-update-vignette-setting-and-relationship-nerf', lastmod: '2027-01-01' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-bulletproof-cars-locations-and-garage-saving', lastmod: '2027-01-01' },
    { loc: 'https://vicecityhub.eu/guides/how-to-go-prone-in-gta-6', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-guesser-pro-tips-and-landmarks', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-money-making-and-heists-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-weapons-and-loadout-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-characters-jason-and-lucia-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-beginner-tips-and-settings-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-pc-release-and-budget-gpu-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-roleplay-and-online-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/best-gta-6-pc-settings-8gb-vram', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-best-vehicles-and-cars-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-cpu-bottleneck-and-ssd-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-dlss-4-vs-dlss-5-frame-gen', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-rtx-4060-vs-rtx-5060-vs-rx-9060-xt', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/leonida-map-regions-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-pc-release-date-specs', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-steam-deck-remote-play', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-vs-gta-5-graphics-map-physics', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-fun-facts-easter-eggs-vice-city-callbacks', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-5-pc-settings-and-fps-boost-guide', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/guides/gta-6-ps5-vs-ps5-pro-vs-xbox-series-x-s', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/giveaway', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/database', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/vehicles', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/standout-vehicles', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/weapons', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/radio', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/characters', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/locations', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/gta-6-map-size-comparison', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/gta-7', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/theories', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/discords', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/cheats', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/faq', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/about', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/creators', lastmod: '2027-01-01' },
    { loc: 'https://vicecityhub.eu/gta-6-pc-hardware-survey', lastmod: '2027-01-01' },
    { loc: 'https://vicecityhub.eu/contact', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/advertise', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/trust', lastmod: GUIDE_LASTMOD },
    { loc: 'https://vicecityhub.eu/entitymap', lastmod: CORE_LASTMOD },
    { loc: 'https://vicecityhub.eu/embed', lastmod: CORE_LASTMOD }
  ];

  try {
    if (env && env.ASSETS && context.request) {
      const origin = new URL(context.request.url).origin;
      const hwRes = await env.ASSETS.fetch(new Request(new URL('/assets/data/hardware.json', origin)));
      if (hwRes.ok) {
        const hw = await hwRes.json();
        const gpus = Array.isArray(hw.gpus) ? hw.gpus : [];
        for (const g of gpus) {
          if (g && g.id) {
            urls.push({
              loc: `https://vicecityhub.eu/can-i-run-it/${encodeURIComponent(g.id)}`,
              lastmod: CORE_LASTMOD
            });
          }
        }
      }
      const vRes = await env.ASSETS.fetch(new Request(new URL('/assets/data/vehicles.json', origin)));
      if (vRes.ok) {
        const vd = await vRes.json();
        const arr = Array.isArray(vd) ? vd : (Array.isArray(vd.vehicles) ? vd.vehicles : []);
        const ranked = arr
          .filter(v => v && v.id && Boolean(v.where && String(v.where).trim().length >= 15))
          .sort((a, b) => ((Number(b.speed) || 0) - (Number(a.speed) || 0)));
        for (const v of ranked) {
          urls.push({
            loc: `https://vicecityhub.eu/vehicles/${encodeURIComponent(v.id)}`,
            lastmod: CORE_LASTMOD
          });
        }
      }
    }
    if (isTursoConfigured(env)) {
      const { rows: tRows } = await runTursoSql(
        env,
        `SELECT slug, updated_at, created_at FROM theory_threads
         WHERE status = 'approved' AND LENGTH(content) >= 120
         ORDER BY pinned DESC, likes_count DESC, created_at DESC
         LIMIT 100`,
        []
      );
      for (const tr of tRows || []) {
        if (tr && tr.slug) {
          const dt = String(tr.updated_at || tr.created_at || CORE_LASTMOD).slice(0, 10);
          urls.push({
            loc: `https://vicecityhub.eu/theories/${encodeURIComponent(tr.slug)}`,
            lastmod: /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : CORE_LASTMOD
          });
        }
      }
    }
  } catch (e) {}

  const xmlItems = urls.map(u => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${escapeXml(u.lastmod)}</lastmod>
  </url>`).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${xmlItems}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
