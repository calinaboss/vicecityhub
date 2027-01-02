import {
  isTursoConfigured,
  runTursoSql,
  getAuthenticatedUser
} from '../api/_turso.js';
import {
  ALLOWED_GAMES,
  ALLOWED_TAGS,
  ALLOWED_EVIDENCE,
  ensureTheoriesSchema,
  escapeHtml,
  safeJsonLd,
  formatIsoTime,
  formatDisplayDate,
  normalizeAvatar,
  normalizeTheoryMediaUrl
} from '../api/_theories.js';

function renderThreadCardHtml(row, likedSet) {
  const gameKey = Object.prototype.hasOwnProperty.call(ALLOWED_GAMES, row.game) ? row.game : 'gta6';
  const tagKey = Object.prototype.hasOwnProperty.call(ALLOWED_TAGS, row.tag) ? row.tag : 'story';
  const evKey = Object.prototype.hasOwnProperty.call(ALLOWED_EVIDENCE, row.evidence_level) ? row.evidence_level : 'theory';
  const isLiked = likedSet ? likedSet.has(row.id) : false;
  const avatar = normalizeAvatar(row.author_avatar);
  const mediaUrl = normalizeTheoryMediaUrl(row.media_url);
  const profileHref = `/profile?u=${encodeURIComponent(row.username)}`;
  const threadUrl = `/theories/${encodeURIComponent(row.slug)}`;
  const iso = formatIsoTime(row.created_at);
  const dispDate = formatDisplayDate(row.created_at);
  const commentsCount = Number(row.comments_count) || 0;
  const likesCount = Number(row.likes_count) || 0;

  return `<article class="th-card" data-thread-id="${escapeHtml(row.id)}">
    <div class="th-avatar-col">
      <a href="${escapeHtml(profileHref)}" class="th-card-pfp-link" aria-label="${escapeHtml(row.author)} profile">
        <img src="${escapeHtml(avatar)}" alt="${escapeHtml(row.author)}" class="th-card-pfp" width="42" height="42" loading="lazy" decoding="async">
      </a>
    </div>
    <div class="th-card-main">
      <div class="th-card-meta-head">
        <a href="${escapeHtml(profileHref)}" class="th-author-link">${escapeHtml(row.author)}</a>
        ${row.badge === 'Official' ? '<span class="th-badge-official">Official</span>' : ''}
        <span>&middot;</span>
        <time datetime="${escapeHtml(iso)}">${escapeHtml(dispDate)}</time>
      </div>
      <div class="th-pill-row">
        ${Number(row.pinned) === 1 ? '<span class="th-pin-pill">Pinned</span>' : ''}
        <span class="th-game-pill th-game-pill--${escapeHtml(gameKey)}">${escapeHtml(ALLOWED_GAMES[gameKey])}</span>
        <span class="th-tag-pill th-tag-pill--${escapeHtml(tagKey)}">${escapeHtml(ALLOWED_TAGS[tagKey])}</span>
        <span class="th-ev-pill th-ev-pill--${escapeHtml(evKey)}">${escapeHtml(ALLOWED_EVIDENCE[evKey])}</span>
      </div>
      <h2 class="th-card-title"><a href="${escapeHtml(threadUrl)}">${escapeHtml(row.title)}</a></h2>
      <p class="th-card-excerpt">${escapeHtml(row.content)}</p>
      ${mediaUrl ? `<a href="${escapeHtml(threadUrl)}"><img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(row.title)}" class="th-card-thumb" loading="lazy" decoding="async"></a>` : ''}
      <div class="th-card-foot">
        <button type="button" class="th-foot-like-btn${isLiked ? ' is-liked' : ''}" data-like-target="thread" data-target-id="${escapeHtml(row.id)}" aria-pressed="${isLiked ? 'true' : 'false'}" aria-label="Like theory">
          <i class="fa-solid fa-heart"></i><span data-like-count="1">${likesCount}</span>
        </button>
        <a href="${escapeHtml(threadUrl)}#comments" class="th-foot-link">
          <i class="fa-regular fa-comment"></i> ${commentsCount} ${commentsCount === 1 ? 'Reply' : 'Replies'}
        </a>
      </div>
    </div>
  </article>`;
}

export async function onRequest(context) {
  const { request, env } = context;
  const reqUrl = new URL(request.url);
  if (!env || !env.ASSETS) {
    return context.next();
  }

  const assetRes = await env.ASSETS.fetch(new Request(new URL('/theories.html', reqUrl.origin), { method: 'GET' }));
  if (!assetRes.ok) {
    return assetRes;
  }

  if (!isTursoConfigured(env)) {
    return assetRes;
  }

  try {
    await ensureTheoriesSchema(env);
    const cookieHeader = request.headers.get('Cookie') || '';
    const authUser = cookieHeader.includes('vicecityhub_session=') ? await getAuthenticatedUser(request, env) : null;

    const { rows: threadRows } = await runTursoSql(
      env,
      `SELECT id, slug, user_id, author, username, author_avatar, badge, game, tag, evidence_level,
              title, content, media_url, likes_count, comments_count, pinned, created_at
       FROM theory_threads
       WHERE status = 'approved'
       ORDER BY pinned DESC, (likes_count * 2 + comments_count * 3) DESC, created_at DESC
       LIMIT 20`,
      []
    );

    const { rows: cntRows } = await runTursoSql(
      env,
      `SELECT COUNT(*) AS total, COALESCE(SUM(comments_count), 0) AS replies FROM theory_threads WHERE status = 'approved'`,
      []
    );
    const total = Number(cntRows && cntRows[0] ? cntRows[0].total : 0);
    const totalReplies = Number(cntRows && cntRows[0] ? cntRows[0].replies : 0);

    const likedSet = new Set();
    if (authUser && threadRows && threadRows.length > 0) {
      const { rows: likeRows } = await runTursoSql(
        env,
        `SELECT target_id FROM theory_likes WHERE user_id = ? AND target_type = 'thread'`,
        [authUser.id]
      );
      for (const lr of likeRows || []) likedSet.add(lr.target_id);
    }

    const cardsHtml = (threadRows || []).length > 0
      ? threadRows.map(r => renderThreadCardHtml(r, likedSet)).join('\n')
      : '<div class="th-empty-state">No threads yet. Be the first to start a discussion!</div>';

    const trendingHtml = (threadRows || []).slice(0, 5).map(r => {
      const gKey = Object.prototype.hasOwnProperty.call(ALLOWED_GAMES, r.game) ? r.game : 'gta6';
      const tKey = Object.prototype.hasOwnProperty.call(ALLOWED_TAGS, r.tag) ? r.tag : 'story';
      return `<li><a href="/theories/${escapeHtml(encodeURIComponent(r.slug))}" class="th-side-link">${escapeHtml(r.title)}</a><span class="th-side-meta">${escapeHtml(ALLOWED_GAMES[gKey])} &bull; ${escapeHtml(ALLOWED_TAGS[tKey])} &bull; ${Number(r.likes_count) || 0} likes</span></li>`;
    }).join('');

    const itemListSchema = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Latest GTA 6 & GTA 7 Community Forum Threads',
      itemListElement: (threadRows || []).slice(0, 15).map((r, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: r.title,
        url: `https://vicecityhub.eu/theories/${encodeURIComponent(r.slug)}`
      }))
    };

    let html = await assetRes.text();
    html = html.replace(
      '<span id="th-total-count">5</span>',
      `<span id="th-total-count">${total}</span>`
    );
    html = html.replace(
      '<strong id="th-side-threads">5</strong>',
      `<strong id="th-side-threads">${total}</strong>`
    );
    html = html.replace(
      '<strong id="th-side-replies">0</strong>',
      `<strong id="th-side-replies">${totalReplies}</strong>`
    );
    if (trendingHtml) {
      html = html.replace(
        /<ul id="th-side-trending" class="th-side-list">[\s\S]*?<\/ul>/,
        () => `<ul id="th-side-trending" class="th-side-list">${trendingHtml}</ul>`
      );
    }
    html = html.replace(
      /<div id="th-list" class="th-list">[\s\S]*?<\/div>/,
      () => `<div id="th-list" class="th-list" data-ssr="1" data-ssr-count="${(threadRows || []).length}" data-ssr-total="${total}">${cardsHtml}</div>`
    );
    html = html.replace(
      '</head>',
      () => `  <script type="application/ld+json">${safeJsonLd(itemListSchema)}</script>\n</head>`
    );

    const headers = new Headers(assetRes.headers);
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cache-Control', authUser ? 'private, no-store' : 'public, max-age=20, stale-while-revalidate=60');
    return new Response(html, { status: 200, headers });
  } catch (e) {
    return assetRes;
  }
}
