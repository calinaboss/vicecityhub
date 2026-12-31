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

function renderParagraphsHtml(text) {
  return String(text || '')
    .split(/\n{2,}/)
    .map(block => block.trim())
    .filter(Boolean)
    .map(block => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const rawSlug = params && params.slug ? String(params.slug).trim().toLowerCase() : '';

  if (!rawSlug || !/^[a-z0-9-]{6,90}$/.test(rawSlug)) {
    return new Response('Theory Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }

  if (!isTursoConfigured(env)) {
    return new Response('Database Unavailable', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }

  await ensureTheoriesSchema(env);

  const { rows: threadRows } = await runTursoSql(
    env,
    `SELECT id, slug, user_id, author, username, author_avatar, badge, game, tag, evidence_level,
            title, content, media_url, likes_count, comments_count, pinned, created_at
     FROM theory_threads
     WHERE slug = ? AND status = 'approved'
     LIMIT 1`,
    [rawSlug]
  );

  if (!threadRows || threadRows.length === 0) {
    const notFoundHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, follow">
  <title>Theory Not Found | ViceCityHub Theories Forum</title>
  <link rel="stylesheet" href="/assets/css/style.min.css?v=8.6">
</head>
<body style="display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;background:#0d1117;color:#c9d1d9;padding:24px;">
  <div style="max-width:460px;">
    <h1 style="font-size:1.7rem;color:#ffffff;margin-bottom:10px;">Theory Thread Not Found</h1>
    <p style="font-size:0.92rem;color:#94a3b8;margin-bottom:20px;">This theory may have been removed by its author or moved.</p>
    <a href="/theories" style="display:inline-flex;padding:10px 18px;border-radius:10px;background:#ff2a85;color:#ffffff;font-weight:700;text-decoration:none;">Browse All Theories</a>
  </div>
</body>
</html>`;
    return new Response(notFoundHtml, {
      status: 404,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  const thread = threadRows[0];
  const cookieHeader = request.headers.get('Cookie') || '';
  const authUser = cookieHeader.includes('vicecityhub_session=') ? await getAuthenticatedUser(request, env) : null;

  const { rows: commentRows } = await runTursoSql(
    env,
    `SELECT id, thread_id, parent_id, user_id, author, username, author_avatar, badge,
            content, likes_count, created_at
     FROM theory_comments
     WHERE thread_id = ? AND status = 'approved'
     ORDER BY created_at ASC
     LIMIT 250`,
    [thread.id]
  );

  const { rows: relatedRows } = await runTursoSql(
    env,
    `SELECT slug, game, tag, title, likes_count, comments_count
     FROM theory_threads
     WHERE status = 'approved' AND id != ?
     ORDER BY (CASE WHEN game = ? THEN 1 ELSE 0 END) DESC, likes_count DESC, created_at DESC
     LIMIT 5`,
    [thread.id, thread.game]
  );

  const likedThread = new Set();
  const likedComments = new Set();
  if (authUser) {
    const { rows: likeRows } = await runTursoSql(
      env,
      `SELECT target_type, target_id FROM theory_likes
       WHERE user_id = ? AND (
         (target_type = 'thread' AND target_id = ?) OR
         (target_type = 'comment' AND target_id IN (SELECT id FROM theory_comments WHERE thread_id = ?))
       )`,
      [authUser.id, thread.id, thread.id]
    );
    for (const lr of likeRows || []) {
      if (lr.target_type === 'thread') likedThread.add(lr.target_id);
      if (lr.target_type === 'comment') likedComments.add(lr.target_id);
    }
  }

  const gameKey = Object.prototype.hasOwnProperty.call(ALLOWED_GAMES, thread.game) ? thread.game : 'gta6';
  const tagKey = Object.prototype.hasOwnProperty.call(ALLOWED_TAGS, thread.tag) ? thread.tag : 'story';
  const evKey = Object.prototype.hasOwnProperty.call(ALLOWED_EVIDENCE, thread.evidence_level) ? thread.evidence_level : 'theory';
  const gameLabel = ALLOWED_GAMES[gameKey];
  const tagLabel = ALLOWED_TAGS[tagKey];
  const evLabel = ALLOWED_EVIDENCE[evKey];

  const canonicalUrl = `https://vicecityhub.eu/theories/${thread.slug}`;
  const rawBodyFlat = String(thread.content || '').replace(/\s+/g, ' ').trim();
  const cleanExcerpt = rawBodyFlat.length <= 155 ? rawBodyFlat : rawBodyFlat.slice(0, 152).replace(/\s+\S*$/, '') + '...';
  const rawTitleFlat = String(thread.title || '').replace(/\s+/g, ' ').trim();
  const shortTitle = rawTitleFlat.length <= 44 ? rawTitleFlat : rawTitleFlat.slice(0, 44).replace(/\s+\S*$/, '');
  const metaTitle = `${shortTitle} | ${gameLabel} Forum`;
  const isoDate = formatIsoTime(thread.created_at);
  const displayDate = formatDisplayDate(thread.created_at);
  const avatarUrl = normalizeAvatar(thread.author_avatar);
  const mediaUrl = normalizeTheoryMediaUrl(thread.media_url);
  const isIndexable = String(thread.content || '').trim().length >= 80;
  const robotsContent = isIndexable
    ? 'index, follow, max-image-preview:large, max-snippet:-1'
    : 'noindex, follow';

  const topComments = [];
  const repliesByParent = new Map();
  for (const c of commentRows || []) {
    if (c.parent_id) {
      if (!repliesByParent.has(c.parent_id)) repliesByParent.set(c.parent_id, []);
      repliesByParent.get(c.parent_id).push(c);
    } else {
      topComments.push(c);
    }
  }

  const schemaComments = topComments.slice(0, 25).map(c => ({
    '@type': 'Comment',
    text: String(c.content || '').slice(0, 600),
    datePublished: formatIsoTime(c.created_at),
    author: {
      '@type': 'Person',
      name: c.author,
      url: `https://vicecityhub.eu/profile?u=${encodeURIComponent(c.username)}`
    },
    interactionStatistic: {
      '@type': 'InteractionCounter',
      interactionType: 'https://schema.org/LikeAction',
      userInteractionCount: Number(c.likes_count) || 0
    }
  }));

  const forumSchema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'DiscussionForumPosting',
        '@id': `${canonicalUrl}#post`,
        headline: thread.title,
        text: String(thread.content || '').slice(0, 4000),
        url: canonicalUrl,
        datePublished: isoDate,
        inLanguage: 'en',
        articleSection: `${gameLabel} - ${tagLabel}`,
        keywords: `${gameLabel} theory, ${tagLabel}, ${evLabel}, ViceCityHub`,
        ...(mediaUrl ? { image: `https://vicecityhub.eu${mediaUrl}` } : {}),
        author: {
          '@type': 'Person',
          name: thread.author,
          url: `https://vicecityhub.eu/profile?u=${encodeURIComponent(thread.username)}`
        },
        publisher: {
          '@type': 'Organization',
          name: 'ViceCityHub.eu',
          url: 'https://vicecityhub.eu/'
        },
        interactionStatistic: [
          {
            '@type': 'InteractionCounter',
            interactionType: 'https://schema.org/LikeAction',
            userInteractionCount: Number(thread.likes_count) || 0
          },
          {
            '@type': 'InteractionCounter',
            interactionType: 'https://schema.org/CommentAction',
            userInteractionCount: (commentRows || []).length
          }
        ],
        commentCount: (commentRows || []).length,
        comment: schemaComments
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://vicecityhub.eu/' },
          { '@type': 'ListItem', position: 2, name: 'Theories Forum', item: 'https://vicecityhub.eu/theories' },
          { '@type': 'ListItem', position: 3, name: thread.title.slice(0, 80), item: canonicalUrl }
        ]
      }
    ]
  };

  function renderCommentCard(c, isReply) {
    const cLiked = likedComments.has(c.id);
    const cCanDel = Boolean(authUser && (String(authUser.id) === String(c.user_id) || authUser.role === 'admin'));
    const cAvatar = normalizeAvatar(c.author_avatar);
    const replies = isReply ? [] : (repliesByParent.get(c.id) || []);
    const repliesHtml = replies.length
      ? `<div class="th-replies">${replies.map(r => renderCommentCard(r, true)).join('')}</div>`
      : '';
    return `<article class="th-comment${isReply ? ' th-comment--reply' : ''}" data-comment-id="${escapeHtml(c.id)}">
      <div class="th-comment-head">
        <a href="/profile?u=${encodeURIComponent(c.username)}" class="th-author-link">
          <img src="${escapeHtml(cAvatar)}" alt="${escapeHtml(c.author)}" class="th-avatar" width="26" height="26" loading="lazy">
          <span class="th-author-name">${escapeHtml(c.author)}</span>
        </a>
        ${c.badge === 'Official' ? '<span class="th-badge-official">Official</span>' : ''}
        <time class="th-time" datetime="${escapeHtml(formatIsoTime(c.created_at))}">${escapeHtml(formatDisplayDate(c.created_at))}</time>
      </div>
      <div class="th-comment-body">${renderParagraphsHtml(c.content)}</div>
      <div class="th-comment-actions">
        <button type="button" class="th-action-btn${cLiked ? ' is-liked' : ''}" data-like-target="comment" data-target-id="${escapeHtml(c.id)}" aria-pressed="${cLiked ? 'true' : 'false'}">
          <i class="fa-solid fa-heart"></i> <span data-like-count="1">${Number(c.likes_count) || 0}</span>
        </button>
        <button type="button" class="th-action-btn" data-reply-btn="${escapeHtml(isReply && c.parent_id ? c.parent_id : c.id)}" data-reply-user="${escapeHtml(c.author)}">
          <i class="fa-solid fa-reply"></i> Reply
        </button>
        <button type="button" class="th-action-btn" data-report-target="comment" data-target-id="${escapeHtml(c.id)}">
          <i class="fa-regular fa-flag"></i> Report
        </button>
        ${cCanDel ? `<button type="button" class="th-action-btn th-action-btn--danger" data-delete-target="comment" data-target-id="${escapeHtml(c.id)}"><i class="fa-regular fa-trash-can"></i> Delete</button>` : ''}
      </div>
      ${repliesHtml}
    </article>`;
  }

  const threadLiked = likedThread.has(thread.id);
  const threadCanDel = Boolean(authUser && (String(authUser.id) === String(thread.user_id) || authUser.role === 'admin'));
  const commentsHtml = topComments.length
    ? topComments.map(c => renderCommentCard(c, false)).join('')
    : '<p class="th-empty-comments">No replies yet. Be the first to weigh in on this theory.</p>';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="google-adsense-account" content="ca-pub-3729233023466811">
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3729233023466811" crossorigin="anonymous"></script>
  <title>${escapeHtml(metaTitle)}</title>
  <meta name="description" content="${escapeHtml(cleanExcerpt)}">
  <meta name="robots" content="${robotsContent}">
  <meta name="theme-color" content="#0d1117">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">

  <meta property="og:type" content="article">
  <meta property="og:title" content="${escapeHtml(metaTitle)}">
  <meta property="og:description" content="${escapeHtml(cleanExcerpt)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${mediaUrl ? escapeHtml(`https://vicecityhub.eu${mediaUrl}`) : 'https://vicecityhub.eu/assets/brand/og-banner.jpg?v=5'}">
  <meta property="og:site_name" content="ViceCityHub.eu">

  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@Vicecityhubeu">
  <meta name="twitter:title" content="${escapeHtml(metaTitle)}">
  <meta name="twitter:description" content="${escapeHtml(cleanExcerpt)}">

  <link rel="icon" type="image/png" sizes="32x32" href="/assets/brand/favicon-32x32.png?v=3">
  <link rel="stylesheet" href="/fonts/fonts.css">
  <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossorigin>
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css" integrity="sha512-DTOQO9RWCH3ppGqcWaEA1BIZOC6xxalwEsw9c2QQeAIftl+Vegovlnee1c9QX4TctnWMn13TZye+giMm8e2LwA==" crossorigin="anonymous" referrerpolicy="no-referrer" media="print" data-async-css>
  <noscript><link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css" integrity="sha512-DTOQO9RWCH3ppGqcWaEA1BIZOC6xxalwEsw9c2QQeAIftl+Vegovlnee1c9QX4TctnWMn13TZye+giMm8e2LwA==" crossorigin="anonymous" referrerpolicy="no-referrer"></noscript>
  <link rel="stylesheet" href="/assets/css/style.min.css?v=8.6">
  <link rel="stylesheet" href="/assets/css/theories.min.css?v=1.2">
  <script src="/assets/js/analytics.js?v=5.5" defer></script>
  <script type="application/ld+json">${safeJsonLd(forumSchema)}</script>
</head>
<body class="has-x-rail">
  <aside class="desktop-left-rail" aria-label="Quick Hub Navigation">
    <a href="/" class="left-rail-brand" aria-label="ViceCityHub Home">
      <img src="/assets/brand/logo.webp" alt="ViceCityHub" width="115" height="30" loading="lazy">
    </a>
    <nav class="left-rail-nav">
      <a href="/" class="left-rail-link"><i class="fa-solid fa-house"></i><span>Home</span></a>
      <a href="/theories" class="left-rail-link active"><i class="fa-solid fa-comments"></i><span>Theories Forum</span></a>
      <a href="/guesser" class="left-rail-link"><i class="fa-solid fa-earth-americas"></i><span>GTA 6 Guesser</span></a>
      <a href="/can-i-run-it" class="left-rail-link"><i class="fa-solid fa-microchip"></i><span>FPS Test</span></a>
      <a href="/guides" class="left-rail-link"><i class="fa-solid fa-book-open"></i><span>Guides</span></a>
      <a href="/gta-7" class="left-rail-link"><i class="fa-solid fa-compass"></i><span>GTA 7 Hub</span></a>
      <a href="/database" class="left-rail-link"><i class="fa-solid fa-database"></i><span>Database</span></a>
      <a href="https://map.vicecityhub.eu" class="left-rail-link"><i class="fa-solid fa-map-location-dot"></i><span>Interactive Map</span></a>
    </nav>
    <div class="left-rail-footer">
      <a href="/login" class="left-rail-auth-link"><i class="fa-regular fa-user"></i><span>Account / Log in</span></a>
    </div>
  </aside>

  <header class="site-header">
    <div class="header-container">
      <a href="/" class="mobile-brand-link" aria-label="ViceCityHub Homepage">
        <img src="/assets/brand/favicon-128x128.webp" alt="ViceCityHub" class="mobile-brand-logo" width="44" height="44">
      </a>
      <nav class="header-nav-left" aria-label="Main Navigation">
        <a href="/" class="nav-link">Feed</a>
        <a href="/theories" class="nav-link active">Theories</a>
        <a href="/guesser" class="nav-link">Guesser</a>
        <a href="/can-i-run-it" class="nav-link">FPS Test</a>
        <a href="/guides" class="nav-link">Guides</a>
        <a href="/database" class="nav-link">Database</a>
        <a href="https://map.vicecityhub.eu" class="nav-link">Map</a>
      </nav>
      <div class="nav-divider" aria-hidden="true"></div>
      <div class="header-nav-right">
        <a href="/theories#new" class="btn-post"><i class="fa-solid fa-plus"></i> New Theory</a>
        <a href="/login" class="nav-auth-link">Log in</a>
        <button class="mobile-menu-btn" id="mobile-menu-toggle" aria-label="Open Navigation"><i class="fa-solid fa-bars"></i></button>
      </div>
    </div>
  </header>

  <main class="th-main" data-theory-page="detail" data-thread-id="${escapeHtml(thread.id)}" data-thread-slug="${escapeHtml(thread.slug)}">
    <nav class="breadcrumb-nav" aria-label="Breadcrumb" style="margin-bottom:16px;">
      <a href="/"><i class="fa-solid fa-house"></i> Home</a>
      <span class="breadcrumb-sep">/</span>
      <a href="/theories">Theories Forum</a>
      <span class="breadcrumb-sep">/</span>
      <span aria-current="page">${escapeHtml(thread.title.slice(0, 60))}</span>
    </nav>

    <div class="th-layout">
      <div class="th-primary">
        <article class="th-detail-card">
          <div class="th-pill-row">
            <span class="th-game-pill th-game-pill--${escapeHtml(gameKey)}">${escapeHtml(gameLabel)}</span>
            <span class="th-tag-pill th-tag-pill--${escapeHtml(tagKey)}">${escapeHtml(tagLabel)}</span>
            <span class="th-ev-pill th-ev-pill--${escapeHtml(evKey)}">${escapeHtml(evLabel)}</span>
          </div>

          <h1 class="th-detail-title">${escapeHtml(thread.title)}</h1>

          <div class="th-author-bar">
            <a href="/profile?u=${encodeURIComponent(thread.username)}" class="th-author-link">
              <img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(thread.author)}" class="th-avatar" width="30" height="30">
              <span class="th-author-name">${escapeHtml(thread.author)}</span>
            </a>
            ${thread.badge === 'Official' ? '<span class="th-badge-official">Official</span>' : ''}
            <span class="th-dot">&bull;</span>
            <time class="th-time" datetime="${escapeHtml(isoDate)}">${escapeHtml(displayDate)}</time>
          </div>

          <div class="th-detail-body">${renderParagraphsHtml(thread.content)}</div>

          ${mediaUrl ? `<figure class="th-detail-figure"><img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(thread.title)}" class="th-detail-img" loading="lazy" decoding="async"></figure>` : ''}

          <div class="th-detail-actions">
            <button type="button" class="th-like-btn${threadLiked ? ' is-liked' : ''}" data-like-target="thread" data-target-id="${escapeHtml(thread.id)}" aria-pressed="${threadLiked ? 'true' : 'false'}">
              <i class="fa-solid fa-heart"></i> <span data-like-count="1">${Number(thread.likes_count) || 0}</span> Likes
            </button>
            <span class="th-stat-chip"><i class="fa-regular fa-comment"></i> <span id="th-comment-total">${(commentRows || []).length}</span> Replies</span>
            <button type="button" class="th-action-btn" id="th-share-btn"><i class="fa-solid fa-link"></i> <span data-share-lbl="1">Copy Link</span></button>
            <button type="button" class="th-action-btn" data-report-target="thread" data-target-id="${escapeHtml(thread.id)}"><i class="fa-regular fa-flag"></i> Report</button>
            ${threadCanDel ? `<button type="button" class="th-action-btn th-action-btn--danger" data-delete-target="thread" data-target-id="${escapeHtml(thread.id)}"><i class="fa-regular fa-trash-can"></i> Delete Thread</button>` : ''}
          </div>
        </article>

        <section class="th-comments-section" id="comments" aria-label="Replies">
          <h2 class="th-comments-heading">Discussion (<span id="th-comment-heading-count">${(commentRows || []).length}</span>)</h2>

          <div id="th-reply-composer-wrap" class="th-composer-box">
            <div id="th-replying-banner" class="th-replying-banner" hidden>
              <span>Replying to <strong id="th-replying-user"></strong></span>
              <button type="button" id="th-cancel-reply" class="th-cancel-reply">Cancel</button>
            </div>
            <form id="th-comment-form" novalidate>
              <input type="text" name="website_url_hp" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;width:1px;height:1px;opacity:0;" aria-hidden="true">
              <label for="th-comment-input" class="sr-only">Write a reply</label>
              <textarea id="th-comment-input" class="th-textarea" rows="3" maxlength="1500" placeholder="Add your answer, clue, or follow-up take..."></textarea>
              <div class="th-composer-foot">
                <span id="th-comment-status" class="th-status-msg"></span>
                <button type="submit" id="th-comment-submit" class="th-btn-primary">Post Reply</button>
              </div>
            </form>
          </div>

          <div id="th-comments-list" class="th-comments-list">${commentsHtml}</div>
        </section>

        <div style="margin-top:24px;">
          <a href="/theories" class="th-back-link"><i class="fa-solid fa-arrow-left"></i> Back to All Forum Discussions</a>
        </div>
      </div>

      <aside class="th-sidebar" aria-label="More Discussions and Tools">
        <div class="th-side-card">
          <h2 class="th-side-title"><i class="fa-solid fa-comments" style="color:#ff5ca1;"></i> More Discussions</h2>
          <ul class="th-side-list">
            ${(relatedRows || []).map(r => {
              const rg = Object.prototype.hasOwnProperty.call(ALLOWED_GAMES, r.game) ? ALLOWED_GAMES[r.game] : 'GTA 6';
              const rt = Object.prototype.hasOwnProperty.call(ALLOWED_TAGS, r.tag) ? ALLOWED_TAGS[r.tag] : 'Discussion';
              return `<li><a href="/theories/${escapeHtml(encodeURIComponent(r.slug))}" class="th-side-link">${escapeHtml(r.title)}</a><span class="th-side-meta">${escapeHtml(rg)} &bull; ${escapeHtml(rt)} &bull; ${Number(r.likes_count) || 0} likes</span></li>`;
            }).join('')}
          </ul>
          <a href="/theories#new" class="th-btn-primary" style="width:100%;margin-top:12px;"><i class="fa-solid fa-plus"></i> Start a New Thread</a>
        </div>

        <div class="th-side-card">
          <h2 class="th-side-title"><i class="fa-solid fa-toolbox" style="color:#38bdf8;"></i> Free GTA 6 &amp; GTA 7 Tools</h2>
          <div class="th-side-tools">
            <a href="/can-i-run-it" class="th-side-tool-link"><span>Can My PC Run GTA 6?</span><i class="fa-solid fa-arrow-right"></i></a>
            <a href="/guesser" class="th-side-tool-link"><span>GTA 6 GeoGuessr Free</span><i class="fa-solid fa-arrow-right"></i></a>
            <a href="/gta-7" class="th-side-tool-link"><span>GTA 7 Release &amp; Map Hub</span><i class="fa-solid fa-arrow-right"></i></a>
            <a href="/gta-6-map-size-comparison" class="th-side-tool-link"><span>Leonida vs San Andreas Size</span><i class="fa-solid fa-arrow-right"></i></a>
            <a href="/guides/best-gta-6-pc-settings-8gb-vram" class="th-side-tool-link"><span>Best 8GB VRAM Settings</span><i class="fa-solid fa-arrow-right"></i></a>
            <a href="/cheats" class="th-side-tool-link"><span>All 61 PS5 &amp; Xbox Cheats</span><i class="fa-solid fa-arrow-right"></i></a>
            <a href="/vehicles" class="th-side-tool-link"><span>623 Vehicles Database</span><i class="fa-solid fa-arrow-right"></i></a>
          </div>
        </div>
      </aside>
    </div>
  </main>

  <div class="mobile-drawer" id="mobile-drawer" aria-hidden="true">
    <div class="drawer-panel">
      <div class="drawer-header">
        <img src="/assets/brand/logo.webp" alt="ViceCityHub" class="drawer-logo-img" width="140" height="64" loading="lazy">
        <button class="modal-close-btn" id="close-drawer" aria-label="Close Navigation"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <ul class="drawer-links">
        <li><a href="/" class="drawer-link"><i class="fa-solid fa-house"></i> Community Feed</a></li>
        <li><a href="/theories" class="drawer-link active"><i class="fa-solid fa-comments"></i> Theories Forum</a></li>
        <li><a href="/guesser" class="drawer-link"><i class="fa-solid fa-earth-americas"></i> GTA 6 Guesser</a></li>
        <li><a href="/can-i-run-it" class="drawer-link"><i class="fa-solid fa-microchip"></i> GTA 6 FPS Test</a></li>
        <li><a href="/guides" class="drawer-link"><i class="fa-solid fa-book-open"></i> Editorial Guides</a></li>
        <li><a href="/gta-7" class="drawer-link"><i class="fa-solid fa-compass"></i> GTA 7 Hub</a></li>
        <li><a href="/database" class="drawer-link"><i class="fa-solid fa-database"></i> Database Hub</a></li>
        <li><a href="/login" class="drawer-link"><i class="fa-solid fa-user"></i> Log in / Sign in</a></li>
      </ul>
    </div>
  </div>

  <footer class="footer">
    <div class="footer-bottom-bar" style="margin-top:0;border-top:none;">
      <p class="footer-disclaimer-text">&copy; 2026 ViceCityHub.eu &bull; Independent GTA VI &amp; GTA VII Community Theories Forum.</p>
      <span>vicecityhub.eu</span>
    </div>
  </footer>

  <script src="/assets/js/app.min.js?v=8.3" defer></script>
  <script src="/assets/js/theories.min.js?v=1.3" defer></script>
</body>
</html>`;

  const cacheHeader = authUser
    ? 'private, no-store'
    : 'public, max-age=30, stale-while-revalidate=120';
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': cacheHeader,
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
