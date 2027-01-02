import { isTursoConfigured, runTursoSql, ensureTursoSchema } from './api/_turso.js';

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function safeInvite(url) {
  const raw = String(url || '').trim();
  if (/^https:\/\/(discord\.gg|discord\.com\/invite)\/[a-zA-Z0-9_-]{2,40}$/i.test(raw)) {
    return raw;
  }
  return 'https://discord.gg/Dtgqh9EC7F';
}

function renderDiscordCard(srv) {
  const name = escapeHtml(srv.name || 'GTA 6 Community');
  const tag = escapeHtml(srv.tag || 'Community');
  const country = escapeHtml(srv.countryLabel || 'International');
  const desc = escapeHtml(srv.desc || 'Verified GTA 6 & Vice City Discord community.');
  const invite = escapeHtml(safeInvite(srv.inviteUrl));
  const members = escapeHtml(srv.members || 'Verified Community');

  return `<article class="discord-card">
    <div class="discord-card-top">
      <div class="discord-card-meta">
        <h3 class="discord-card-name">${name}</h3>
        <div class="discord-card-badges">
          <span class="discord-tag">${tag}</span>
          <span class="discord-country">${country}</span>
          <span class="discord-members">${members}</span>
        </div>
      </div>
    </div>
    <p class="discord-card-desc">${desc}</p>
    <div class="discord-card-actions">
      <a href="${invite}" target="_blank" rel="noopener noreferrer nofollow" class="btn-discord-join">
        <i class="fa-brands fa-discord"></i> Join Server
      </a>
    </div>
  </article>`;
}

const OFFICIAL_FALLBACK = {
  name: 'ViceCityHub.eu Official GTA 6 Community',
  tag: 'Official Hub',
  countryLabel: 'International',
  members: 'Verified Community',
  desc: 'Official ViceCityHub Discord for GTA 6 GeoGuessr lobbies, PC FPS benchmark help, Leonida map discoveries, and community giveaways.',
  inviteUrl: 'https://discord.gg/Dtgqh9EC7F'
};

export async function onRequest(context) {
  const { request, env } = context;
  const reqUrl = new URL(request.url);
  if (!env || !env.ASSETS) {
    return context.next();
  }

  const assetRes = await env.ASSETS.fetch(new Request(new URL('/discords.html', reqUrl.origin), { method: 'GET' }));
  if (!assetRes.ok) {
    return assetRes;
  }

  try {
    let servers = [];
    if (isTursoConfigured(env)) {
      await ensureTursoSchema(env);
      const { rows } = await runTursoSql(
        env,
        `SELECT id, name, tag, category, country, country_label as countryLabel,
                invite_url as inviteUrl, members, description as desc
         FROM discord_servers
         WHERE status = 'approved'
         ORDER BY created_at DESC
         LIMIT 40`,
        []
      );
      if (rows && rows.length > 0) servers = rows;
    }

    if (servers.length === 0) {
      servers = [OFFICIAL_FALLBACK];
    }

    const cardsHtml = servers.map(renderDiscordCard).join('\n');
    let html = await assetRes.text();
    html = html.replace(
      /<div class="discords-list" id="discords-page-grid">[\s\S]*?<\/div>/,
      () => `<div class="discords-list" id="discords-page-grid">${cardsHtml}</div>`
    );

    const headers = new Headers(assetRes.headers);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return new Response(html, { status: 200, headers });
  } catch (e) {
    return assetRes;
  }
}
