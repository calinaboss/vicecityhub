import { isTursoConfigured, runTursoPipeline } from './_turso.js';

function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toAbsoluteUrl(url, fallback = 'https://vicecityhub.eu/assets/brand/og-banner.jpg') {
  if (!url) return fallback;
  const trimmed = String(url).trim();
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) return `https://vicecityhub.eu${trimmed}`;
  return fallback;
}

export async function onRequest(context) {
  const { env } = context;
  const today = new Date().toISOString().slice(0, 10);

  const urls = [
    { loc: 'https://vicecityhub.eu/', lastmod: today, changefreq: 'hourly', priority: '1.0' },
    { loc: 'https://vicecityhub.eu/guesser', lastmod: today, changefreq: 'daily', priority: '0.98' },
    { loc: 'https://vicecityhub.eu/guesser-rules', lastmod: today, changefreq: 'weekly', priority: '0.85' },
    { loc: 'https://vicecityhub.eu/guesser-submit', lastmod: today, changefreq: 'weekly', priority: '0.82' },
    { loc: 'https://vicecityhub.eu/guides', lastmod: today, changefreq: 'daily', priority: '0.95' },
    { loc: 'https://vicecityhub.eu/guides/how-to-go-prone-in-gta-6', lastmod: today, changefreq: 'weekly', priority: '0.92' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-guesser-pro-tips-and-landmarks', lastmod: today, changefreq: 'weekly', priority: '0.93' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-money-making-and-heists-guide', lastmod: today, changefreq: 'weekly', priority: '0.92' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-weapons-and-loadout-guide', lastmod: today, changefreq: 'weekly', priority: '0.91' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-characters-jason-and-lucia-guide', lastmod: today, changefreq: 'weekly', priority: '0.91' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-beginner-tips-and-settings-guide', lastmod: today, changefreq: 'weekly', priority: '0.92' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-pc-release-and-budget-gpu-guide', lastmod: today, changefreq: 'weekly', priority: '0.93' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-roleplay-and-online-guide', lastmod: today, changefreq: 'weekly', priority: '0.91' },
    { loc: 'https://vicecityhub.eu/guides/best-gta-6-pc-settings-8gb-vram', lastmod: today, changefreq: 'weekly', priority: '0.91' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-best-vehicles-and-cars-guide', lastmod: today, changefreq: 'weekly', priority: '0.90' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-cpu-bottleneck-and-ssd-guide', lastmod: today, changefreq: 'weekly', priority: '0.90' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-dlss-4-vs-dlss-5-frame-gen', lastmod: today, changefreq: 'weekly', priority: '0.91' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-rtx-4060-vs-rtx-5060-vs-rx-9060-xt', lastmod: today, changefreq: 'weekly', priority: '0.91' },
    { loc: 'https://vicecityhub.eu/guides/leonida-map-regions-guide', lastmod: today, changefreq: 'weekly', priority: '0.92' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-pc-release-date-specs', lastmod: today, changefreq: 'weekly', priority: '0.94' },
    { loc: 'https://vicecityhub.eu/guides/gta-6-steam-deck-remote-play', lastmod: today, changefreq: 'weekly', priority: '0.92' },
    { loc: 'https://vicecityhub.eu/can-i-run-it', lastmod: today, changefreq: 'weekly', priority: '0.95' },
    { loc: 'https://vicecityhub.eu/it/can-i-run-it', lastmod: today, changefreq: 'weekly', priority: '0.93' },
    { loc: 'https://vicecityhub.eu/it/guesser', lastmod: today, changefreq: 'weekly', priority: '0.93' },
    { loc: 'https://vicecityhub.eu/es/can-i-run-it', lastmod: today, changefreq: 'weekly', priority: '0.92' },
    { loc: 'https://vicecityhub.eu/es/guesser', lastmod: today, changefreq: 'weekly', priority: '0.92' },
    { loc: 'https://vicecityhub.eu/pc-compare', lastmod: today, changefreq: 'weekly', priority: '0.95' },
    { loc: 'https://vicecityhub.eu/giveaway', lastmod: today, changefreq: 'daily', priority: '0.95' },
    { loc: 'https://vicecityhub.eu/database', lastmod: today, changefreq: 'daily', priority: '0.97' },
    { loc: 'https://vicecityhub.eu/vehicles', lastmod: today, changefreq: 'daily', priority: '0.96' },
    { loc: 'https://vicecityhub.eu/weapons', lastmod: today, changefreq: 'daily', priority: '0.96' },
    { loc: 'https://vicecityhub.eu/radio', lastmod: today, changefreq: 'daily', priority: '0.96' },
    { loc: 'https://vicecityhub.eu/characters', lastmod: today, changefreq: 'weekly', priority: '0.96' },
    { loc: 'https://vicecityhub.eu/locations', lastmod: today, changefreq: 'weekly', priority: '0.96' },
    { loc: 'https://vicecityhub.eu/gta-6-map-size-comparison', lastmod: today, changefreq: 'weekly', priority: '0.96' },
    { loc: 'https://vicecityhub.eu/submit-discord', lastmod: today, changefreq: 'weekly', priority: '0.92' },
    { loc: 'https://vicecityhub.eu/discords', lastmod: today, changefreq: 'hourly', priority: '0.95' },
    { loc: 'https://vicecityhub.eu/cheats', lastmod: today, changefreq: 'daily', priority: '0.95' },
    { loc: 'https://vicecityhub.eu/faq', lastmod: today, changefreq: 'weekly', priority: '0.85' },
    { loc: 'https://vicecityhub.eu/about', lastmod: today, changefreq: 'monthly', priority: '0.70' },
    { loc: 'https://vicecityhub.eu/advertise', lastmod: today, changefreq: 'monthly', priority: '0.75' },
    { loc: 'https://vicecityhub.eu/trust', lastmod: today, changefreq: 'monthly', priority: '0.80' },
    { loc: 'https://vicecityhub.eu/embed', lastmod: today, changefreq: 'monthly', priority: '0.88' },
    { loc: 'https://vicecityhub.eu/privacy', lastmod: today, changefreq: 'monthly', priority: '0.50' },
    { loc: 'https://vicecityhub.eu/terms', lastmod: today, changefreq: 'monthly', priority: '0.50' },
    { loc: 'https://vicecityhub.eu/cookies', lastmod: today, changefreq: 'monthly', priority: '0.45' },
    { loc: 'https://vicecityhub.eu/dsa', lastmod: today, changefreq: 'monthly', priority: '0.45' }
  ];

  try {
    if (env && env.ASSETS && context.request) {
      const origin = new URL(context.request.url).origin;
      const hwRes = await env.ASSETS.fetch(new Request(new URL('/assets/data/hardware.json', origin)));
      if (hwRes.ok) {
        const hw = await hwRes.json();
        const gpus = Array.isArray(hw.gpus) ? hw.gpus.slice(0, 60) : [];
        for (const g of gpus) {
          if (g && g.id) {
            urls.push({
              loc: `https://vicecityhub.eu/can-i-run-it/${encodeURIComponent(g.id)}`,
              lastmod: today,
              changefreq: 'weekly',
              priority: '0.86'
            });
          }
        }
      }
      const vRes = await env.ASSETS.fetch(new Request(new URL('/assets/data/vehicles.json', origin)));
      if (vRes.ok) {
        const vd = await vRes.json();
        const arr = Array.isArray(vd) ? vd : (Array.isArray(vd.vehicles) ? vd.vehicles : []);
        const ranked = arr
          .filter(v => v && v.id && (v.where || (v.summary && v.summary.length >= 40)))
          .sort((a, b) => ((b.where ? 10 : 0) + (Number(b.speed) || 0)) - ((a.where ? 10 : 0) + (Number(a.speed) || 0)))
          .slice(0, 60);
        for (const v of ranked) {
          urls.push({
            loc: `https://vicecityhub.eu/vehicles/${encodeURIComponent(v.id)}`,
            lastmod: today,
            changefreq: 'weekly',
            priority: '0.82'
          });
        }
      }
    }
  } catch (e) {}

  const xmlItems = urls.map(u => {
    let videoXml = '';
    if (u.video) {
      videoXml = `\n    <video:video>
      <video:thumbnail_loc>${escapeXml(u.video.thumbnail)}</video:thumbnail_loc>
      <video:title>${escapeXml(u.video.title)}</video:title>
      <video:description>${escapeXml(u.video.description)}</video:description>
      <video:content_loc>${escapeXml(u.video.contentLoc)}</video:content_loc>
      <video:player_loc allow_embed="yes">${escapeXml(u.video.playerLoc)}</video:player_loc>
      <video:publication_date>${escapeXml(u.video.pubDate)}</video:publication_date>
      <video:family_friendly>yes</video:family_friendly>
      <video:category>${escapeXml(u.video.category)}</video:category>
    </video:video>`;
    }
    return `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${escapeXml(u.lastmod)}</lastmod>
    <changefreq>${escapeXml(u.changefreq)}</changefreq>
    <priority>${escapeXml(u.priority)}</priority>${videoXml}
  </url>`;
  }).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${xmlItems}
</urlset>`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
