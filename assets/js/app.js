document.addEventListener('DOMContentLoaded', () => {

  const toast = document.getElementById('toast-notification');
  const toastText = document.getElementById('toast-text');
  const mobileMenuBtn = document.getElementById('mobile-menu-toggle');
  const mobileDrawer = document.getElementById('mobile-drawer');
  const closeDrawerBtn = document.getElementById('close-drawer');

  const postModal = document.getElementById('create-post-modal');
  const discordModal = document.getElementById('submit-discord-modal');
  const openPostModalBtns = document.querySelectorAll('.trigger-new-post');
  const openDiscordModalBtns = document.querySelectorAll('.trigger-add-discord');
  const closeModalBtns = document.querySelectorAll('.trigger-close-modal');

  const postForm = document.getElementById('new-post-form');
  const discordForm = document.getElementById('new-discord-form');

  const feedContainer = document.getElementById('community-feed');
  const filterChips = document.querySelectorAll('.filter-chip');
  const searchInput = document.getElementById('search-input');
  const searchBtn = document.getElementById('search-btn');

  const discordGrid = document.getElementById('discords-page-grid');
  const discordSearchInput = document.getElementById('discord-search-input');
  const discordCountryFilter = document.getElementById('discord-country-filter');
  const discordTypeFilter = document.getElementById('discord-type-filter');

  const cheatsGrid = document.getElementById('cheats-list-grid');
  const cheatSearchInput = document.getElementById('cheat-search-input');
  const platformPills = document.querySelectorAll('[data-platform]');

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function safeHttpsUrl(url) {
    try {
      const u = new URL(String(url || '').trim());
      return u.protocol === 'https:' ? u.href : '';
    } catch (e) {
      return '';
    }
  }

  function showToast(message) {
    if (!toast) return;
    toastText.textContent = message;
    toast.classList.add('show');
    clearTimeout(toast._timeout);
    toast._timeout = setTimeout(() => {
      toast.classList.remove('show');
    }, 2800);
  }

  function openModal(m) {
    if (!m) return;
    m.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(m) {
    if (!m) return;
    m.classList.remove('open');
    document.body.style.overflow = '';
  }

  openPostModalBtns.forEach(btn => btn.addEventListener('click', (e) => {
    if (!getCurrentUser()) {
      e.preventDefault();
      window.location.href = 'login.html?tab=signup';
      return;
    }
    openModal(postModal);
  }));
  openDiscordModalBtns.forEach(btn => btn.addEventListener('click', (e) => {
    if (!getCurrentUser()) {
      e.preventDefault();
      window.location.href = 'login.html?tab=signup';
      return;
    }
    openModal(discordModal);
  }));

  if (discordModal && (window.location.search.includes('action=submit') || window.location.hash === '#submit')) {
    openModal(discordModal);
  }

  closeModalBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      closeModal(postModal);
      closeModal(discordModal);
    });
  });

  [postModal, discordModal].forEach(m => {
    if (!m) return;
    m.addEventListener('click', (e) => {
      if (e.target === m) closeModal(m);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal(postModal);
      closeModal(discordModal);
      if (mobileDrawer && mobileDrawer.classList.contains('open')) closeDrawer();
    }
  });

  function openDrawer() {
    if (mobileDrawer) {
      mobileDrawer.classList.add('open');
      document.body.style.overflow = 'hidden';
    }
  }
  function closeDrawer() {
    if (mobileDrawer) {
      mobileDrawer.classList.remove('open');
      document.body.style.overflow = '';
    }
  }
  if (mobileMenuBtn) mobileMenuBtn.addEventListener('click', openDrawer);
  if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', closeDrawer);
  if (mobileDrawer) {
    mobileDrawer.addEventListener('click', (e) => {
      if (e.target === mobileDrawer) closeDrawer();
    });
  }

  let posts = [];
  let currentCategory = 'all';
  const POSTS_PER_PAGE = 8;
  let visiblePostCount = POSTS_PER_PAGE;
  let isFeedLoading = true;
  let showAllRockstarNews = false;

  function debounce(fn, wait = 180) {
    let t = null;
    return function(...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  function getCurrentUser() {
    try {
      return JSON.parse(localStorage.getItem('vicecityhub_user') || 'null');
    } catch (e) {
      return null;
    }
  }

  function getLocalLikedPosts() {
    try {
      return new Set(JSON.parse(localStorage.getItem('vch_liked_posts') || '[]'));
    } catch (e) {
      return new Set();
    }
  }

  function saveLocalLikedPost(postId, isLiked) {
    try {
      const set = getLocalLikedPosts();
      if (isLiked) set.add(postId);
      else set.delete(postId);
      localStorage.setItem('vch_liked_posts', JSON.stringify([...set]));
    } catch (e) {}
  }

  function getLocalBookmarkedPosts() {
    try {
      return new Set(JSON.parse(localStorage.getItem('vch_bookmarked_posts') || '[]'));
    } catch (e) {
      return new Set();
    }
  }

  function saveLocalBookmarkedPost(postId, isBookmarked) {
    try {
      const set = getLocalBookmarkedPosts();
      if (isBookmarked) set.add(postId);
      else set.delete(postId);
      localStorage.setItem('vch_bookmarked_posts', JSON.stringify([...set]));
    } catch (e) {}
  }

  function renderPostCard(post, postIndex) {
    const isPinnedClass = post.pinned ? 'pinned' : '';
    const pinBadge = post.pinned ? `<span class="badge-pill mod" style="margin-right: 6px;"><i class="fa-solid fa-thumbtack"></i> Pinned</span>` : '';
    const badgeHtml = post.badge ? `<span class="badge-pill ${escapeHtml(post.badgeClass || '')}">${escapeHtml(post.badge)}</span>` : '';

    const currentUser = getCurrentUser();
    const isOwnPost = Boolean(
      currentUser && (
        (currentUser.id && post.user_id && currentUser.id === post.user_id) ||
        (currentUser.username && post.username && currentUser.username.toLowerCase() === post.username.toLowerCase()) ||
        (currentUser.username && post.author && currentUser.username.toLowerCase() === post.author.toLowerCase())
      )
    );

    const postComments = Array.isArray(post.comments) ? post.comments : [];
    const maxInitial = 2;
    const initialComments = postComments.slice(0, maxInitial);
    const extraComments = postComments.slice(maxInitial);

    const renderComment = (c) => `
      <div class="single-comment">
        <div class="single-comment-meta">
          <span class="author">${escapeHtml(c.author)}</span> &bull; <span>${escapeHtml(formatTimeAgo(c.time))}</span>
        </div>
        <p class="single-comment-text">${escapeHtml(c.text)}</p>
      </div>
    `;

    const initialCommentsHtml = initialComments.map(renderComment).join('');
    const extraCommentsHtml = extraComments.length > 0 ? `
      <div class="extra-comments-collapsed" id="extra-comments-${escapeHtml(post.id)}" style="display: none;">
        ${extraComments.map(renderComment).join('')}
      </div>
      <button type="button" class="btn-show-more-comments" data-id="${escapeHtml(post.id)}">
        <i class="fa-solid fa-chevron-down"></i> View ${extraComments.length} more comments
      </button>
    ` : '';

    let mediaHtml = '';
    const mUrl = post.mediaUrl || post.media_url || '';
    const isOfficialRockstar = post.category === 'official' || String(post.id || '').startsWith('rockstar_');
    if (mUrl) {
      const mType = post.mediaType || post.media_type || '';
      const isVideo = mType === 'video' || /\.(mp4|webm)(\?.*)?$/i.test(mUrl);
      const isExternalLink = mType === 'link';
      const safeExternalUrl = isExternalLink ? safeHttpsUrl(mUrl) : '';
      if (isExternalLink && safeExternalUrl) {
        mediaHtml = `
          <div style="margin: 10px 0 4px;">
            <a href="${escapeHtml(safeExternalUrl)}" target="_blank" rel="ugc nofollow noopener noreferrer" style="display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 6px; background: rgba(255, 171, 0, 0.1); border: 1px solid rgba(255, 171, 0, 0.35); color: #fbbf24; font-size: 0.82rem; font-weight: 700; text-decoration: none;">
              <i class="fa-solid fa-shield-check"></i>
              <span>Read Official Rockstar Newswire Source</span>
              <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 0.72rem;"></i>
            </a>
          </div>
        `;
      } else if (isVideo) {
        mediaHtml = `
          <div class="post-media-container post-video-wrap">
            <video src="${escapeHtml(mUrl)}" class="post-video-player" controls playsinline preload="none"></video>
          </div>
        `;
      } else if (!isExternalLink) {
        const imgPriorityAttrs = postIndex === 0
          ? 'fetchpriority="high" decoding="sync"'
          : 'loading="lazy" decoding="async"';
        mediaHtml = `
          <div class="post-media-container" data-full-img="${escapeHtml(mUrl)}" title="Click to view full screen (drag to pan, scroll to zoom)">
            <img src="${escapeHtml(mUrl)}" alt="${escapeHtml(post.title || 'Feed image')}" width="646" height="363" ${imgPriorityAttrs}>
          </div>
        `;
      }
    }

    const normalizeAvatar = (av) => {
      if (!av || /favicon-(?:192x192|512x512)\.png$/i.test(av)) return 'assets/brand/favicon-64x64.webp';
      return av;
    };
    const safeAvatar = normalizeAvatar(post.avatar);

    const isLikeOnly = post.category === 'admin_feed' || post.badge === 'Admin Feed' || post.categoryLabel === 'Official Feed';
    if (isLikeOnly) {
      return `
        <article class="post-card post-timeline-row ${isPinnedClass}" data-id="${escapeHtml(post.id)}">
          <a href="profile.html?u=${encodeURIComponent(post.username || 'vicecityhub')}" class="post-avatar-col" aria-label="View ${escapeHtml(post.author || 'ViceCityHub')} profile">
            <img class="post-avatar" src="${escapeHtml(safeAvatar)}" alt="${escapeHtml(post.author || 'ViceCityHub')}" width="40" height="40" loading="lazy">
          </a>
          <div class="post-body-col">
            <div class="post-header">
              <div class="post-meta-inline">
                <a href="profile.html?u=${encodeURIComponent(post.username || 'vicecityhub')}" class="author-username">${escapeHtml(post.author || 'ViceCityHub')}</a>
                <span class="badge-pill mod"><i class="fa-solid fa-circle-check"></i> Official</span>
                <span class="post-timestamp">&middot; ${escapeHtml(formatTimeAgo(post.time))}</span>
              </div>
              <span class="post-category-tag">Official Feed</span>
            </div>

            <p class="post-text">${escapeHtml(post.text)}</p>
            ${mediaHtml}

            <div class="post-footer">
              <div class="post-actions-group">
                <button class="action-btn btn-like ${post.isLiked ? 'active-like' : ''}" data-id="${escapeHtml(post.id)}" title="Like this post" aria-label="Like post">
                  <i class="${post.isLiked ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
                  <span>${post.likes || 0}</span>
                </button>
                ${isCurrentUserAdmin() ? `
                  <button class="action-btn btn-admin-delete" data-id="${escapeHtml(post.id)}" title="Delete Post" aria-label="Delete post">
                    <i class="fa-solid fa-trash-can" style="color: #fca5a5;"></i>
                  </button>
                ` : ''}
              </div>
              <span class="post-timestamp">Likes Only</span>
            </div>
          </div>
        </article>
      `;
    }

    const authorHref = String(post.id || '').startsWith('rockstar_')
      ? 'https://www.rockstargames.com/newswire'
      : `profile.html?u=${encodeURIComponent(post.username || post.author)}`;
    const authorTargetAttrs = String(post.id || '').startsWith('rockstar_')
      ? 'target="_blank" rel="ugc nofollow noopener noreferrer"'
      : '';

    return `
      <article class="post-card post-timeline-row ${isPinnedClass}" data-id="${escapeHtml(post.id)}">
        <a href="${authorHref}" ${authorTargetAttrs} class="post-avatar-col" aria-label="View ${escapeHtml(post.author)}">
          <img class="post-avatar" src="${escapeHtml(safeAvatar)}" alt="${escapeHtml(post.author)}" width="40" height="40" loading="lazy">
        </a>
        <div class="post-body-col">
          <div class="post-header">
            <div class="post-meta-inline">
              ${pinBadge}
              <a href="${authorHref}" ${authorTargetAttrs} class="author-username">${escapeHtml(post.author)}</a>
              ${badgeHtml}
              <span class="post-timestamp">@${escapeHtml(post.username)} &middot; ${escapeHtml(formatTimeAgo(post.time))}</span>
            </div>
            <span class="post-category-tag">${escapeHtml(post.categoryLabel)}</span>
          </div>

          <h2 class="post-title"><a href="/d/${encodeURIComponent(post.id)}" class="post-title-link">${escapeHtml(post.title)}</a></h2>
          <p class="post-text">${escapeHtml(post.text)}</p>
          ${mediaHtml}

          <div class="post-footer">
            <div class="post-actions-group">
              <button class="action-btn btn-like ${post.isLiked ? 'active-like' : ''}" data-id="${escapeHtml(post.id)}" aria-label="Like post">
                <i class="${post.isLiked ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
                <span>${post.likes}</span>
              </button>
              <button class="action-btn btn-comments-toggle" data-id="${escapeHtml(post.id)}" aria-label="Toggle comments">
                <i class="fa-regular fa-comment"></i>
                <span>${post.comments.length}</span>
              </button>
              <a href="/d/${encodeURIComponent(post.id)}" class="action-btn" title="Open full discussion thread" aria-label="Open thread: ${escapeHtml(post.title)}">
                <i class="fa-solid fa-arrow-up-right-from-square"></i>
              </a>
              <button class="action-btn btn-share" data-id="${escapeHtml(post.id)}" data-title="${escapeHtml(post.title)}" title="Share post" aria-label="Share post">
                <i class="fa-solid fa-share-nodes"></i>
              </button>
              ${(!isOwnPost && !isOfficialRockstar) ? `
                <button class="action-btn btn-report-post" data-id="${escapeHtml(post.id)}" data-title="${escapeHtml(post.title)}" title="Report Post" aria-label="Report post">
                  <i class="fa-regular fa-flag"></i>
                </button>
              ` : ''}
              ${isCurrentUserAdmin() ? `
                <button class="action-btn btn-admin-pin" data-id="${escapeHtml(post.id)}" title="${post.pinned ? 'Unpin Post' : 'Pin Post'}" aria-label="${post.pinned ? 'Unpin post' : 'Pin post'}">
                  <i class="fa-solid fa-thumbtack" style="color: ${post.pinned ? 'var(--accent-pink)' : 'inherit'};"></i>
                </button>
                <button class="action-btn btn-admin-delete" data-id="${escapeHtml(post.id)}" title="Delete Post" aria-label="Delete post">
                  <i class="fa-solid fa-trash-can" style="color: #fca5a5;"></i>
                </button>
              ` : ''}
            </div>
            <button class="action-btn btn-bookmark ${post.isBookmarked ? 'active-bookmark' : ''}" data-id="${escapeHtml(post.id)}" title="Bookmark post" aria-label="Bookmark post">
              <i class="${post.isBookmarked ? 'fa-solid' : 'fa-regular'} fa-bookmark"></i>
            </button>
          </div>

          <div class="post-comments-drawer" id="comments-${escapeHtml(post.id)}">
            <div class="comment-input-row">
              <input type="text" class="comment-input-field" placeholder="Write a comment..." maxlength="280">
              <button class="comment-submit-btn" data-id="${escapeHtml(post.id)}">Post</button>
            </div>
            <div class="comments-list" id="comments-list-${escapeHtml(post.id)}">
              ${initialCommentsHtml}
              ${extraCommentsHtml}
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function isCurrentUserAdmin() {
    try {
      const u = JSON.parse(localStorage.getItem('vicecityhub_user') || 'null');
      return Boolean(u && u.role === 'admin');
    } catch (e) {
      return false;
    }
  }

  function renderTrendingFeed() {
    const trendingContainer = document.getElementById('trending-feed-list');
    if (!trendingContainer) return;

    const likedPosts = [...posts]
      .filter(p => Number(p.likes || 0) > 0)
      .sort((a, b) => Number(b.likes || 0) - Number(a.likes || 0))
      .slice(0, 5);

    if (likedPosts.length === 0) {
      trendingContainer.innerHTML = `
        <p style="font-size: 0.78rem; color: var(--text-dim);">Posts receiving likes from the community will appear here.</p>
      `;
      return;
    }

    trendingContainer.innerHTML = likedPosts.map(p => `
      <a href="#post-${escapeHtml(p.id)}" class="trending-item" data-trend-id="${escapeHtml(p.id)}">
        <span class="trending-tag">${escapeHtml(p.categoryLabel || p.category || 'Discussions')}</span>
        <span class="trending-title">${escapeHtml(p.title)}</span>
        <span class="trending-stats"><i class="fa-solid fa-thumbs-up" style="color: var(--accent-pink);"></i> ${Number(p.likes || 0)} likes &bull; @${escapeHtml(p.username || p.author)}</span>
      </a>
    `).join('');
  }

  function formatIsoWithTimezone(val) {
    if (!val) return new Date().toISOString();
    if (typeof val === 'number') {
      const ms = val > 1e11 ? val : val * 1000;
      const d = new Date(ms);
      return !isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
    }
    let str = String(val).trim();
    if (!str) return new Date().toISOString();
    if (/^(just now|recently|today|\d+[smhdw]\s*ago)/i.test(str)) {
      return new Date().toISOString();
    }
    if (str.includes(' ') && !str.includes('T')) {
      str = str.replace(' ', 'T');
    }
    const direct = new Date(str);
    if (!isNaN(direct.getTime())) {
      return direct.toISOString();
    }
    const withZ = new Date(str.endsWith('Z') ? str : (str + 'Z'));
    if (!isNaN(withZ.getTime())) {
      return withZ.toISOString();
    }
    return new Date().toISOString();
  }

  function formatTimeAgo(timeStr) {
    if (!timeStr) return 'Recently';
    if (timeStr === 'Recently' || timeStr === 'Just now') return timeStr;
    try {
      const norm = timeStr.includes('T') ? (timeStr.endsWith('Z') ? timeStr : timeStr + 'Z') : (timeStr.replace(' ', 'T') + 'Z');
      const d = new Date(norm);
      if (isNaN(d.getTime())) return timeStr;
      const diff = Math.floor((Date.now() - d.getTime()) / 1000);
      if (diff < 60) return 'Just now';
      if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
      if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
      if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    } catch (e) {
      return timeStr;
    }
  }

  function injectDynamicPostsSchema(items) {
    if (!Array.isArray(items) || items.length === 0) return;
    let tag = document.getElementById('dynamic-posts-jsonld');
    if (!tag) {
      tag = document.createElement('script');
      tag.type = 'application/ld+json';
      tag.id = 'dynamic-posts-jsonld';
      document.head.appendChild(tag);
    }
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'GTA VI Community Discussions & Leonida Map Discoveries',
      itemListElement: items.slice(0, 25).map((p, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        item: {
          '@type': 'DiscussionForumPosting',
          '@id': `https://vicecityhub.eu/index.html#post-${p.id}`,
          url: `https://vicecityhub.eu/index.html#post-${p.id}`,
          headline: p.title,
          articleBody: p.text,
          articleSection: p.categoryLabel || p.category || 'GTA VI Discussions',
          datePublished: formatIsoWithTimezone(p.time || p.created_at),
          dateModified: formatIsoWithTimezone(p.time || p.created_at),
          image: p.media_url ? (p.media_url.startsWith('http') ? p.media_url : `https://vicecityhub.eu/${p.media_url.replace(/^\.?\//, '')}`) : 'https://vicecityhub.eu/assets/brand/og-banner.jpg',
          author: {
            '@type': 'Person',
            name: p.author || p.username || 'ViceCityHub Member',
            url: `https://vicecityhub.eu/profile.html?u=${encodeURIComponent(p.username || p.author || '')}`
          },
          interactionStatistic: [
            {
              '@type': 'InteractionCounter',
              interactionType: 'https://schema.org/LikeAction',
              userInteractionCount: Number(p.likes || 0)
            },
            {
              '@type': 'InteractionCounter',
              interactionType: 'https://schema.org/CommentAction',
              userInteractionCount: Array.isArray(p.comments) ? p.comments.length : 0
            }
          ]
        }
      }))
    };
    tag.textContent = JSON.stringify(schema);
  }

  function renderRockstarCard(post) {
    const rawLink = typeof post.source_url === 'string' ? post.source_url.trim() : '';
    const href = /^https:\/\/(www\.rockstargames\.com|news\.google\.com)\//i.test(rawLink)
      ? rawLink
      : 'https://www.rockstargames.com/newswire';
    const dateLabel = escapeHtml(post.time || 'Official Update');
    const title = escapeHtml(post.title || 'Rockstar Games Newswire Update');
    const summary = escapeHtml(post.text || 'Official announcement published on Rockstar Games Newswire.');
    return `
      <a class="rn-card" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">
        <div class="rn-meta">
          <span class="rn-source"><i class="fa-solid fa-star"></i> Rockstar Newswire</span>
          <span>${dateLabel}</span>
        </div>
        <h3 class="rn-title">${title}</h3>
        <p class="rn-desc">${summary}</p>
        <span class="rn-cta">Read Official Article <i class="fa-solid fa-arrow-up-right-from-square"></i></span>
      </a>
    `;
  }

  function renderFeed() {
    renderTrendingFeed();
    injectDynamicPostsSchema(posts);
    if (!feedContainer) return;

    if (feedContainer.dataset.mode === 'rockstar-only') {
      const rockstarOnly = posts.filter(post =>
        String(post.id || '').startsWith('rockstar_')
      );
      if (rockstarOnly.length === 0) {
        return;
      }
      const initialLimit = 3;
      const visibleRockstar = showAllRockstarNews ? rockstarOnly : rockstarOnly.slice(0, initialLimit);
      const toggleHtml = rockstarOnly.length > initialLimit ? `
        <div class="rn-toggle-wrap">
          <button type="button" class="rn-toggle-btn" id="btn-toggle-rockstar-news" aria-expanded="${showAllRockstarNews ? 'true' : 'false'}">
            ${showAllRockstarNews
              ? '<i class="fa-solid fa-chevron-up"></i> Show Fewer News'
              : `<i class="fa-solid fa-chevron-down"></i> Show All News (${rockstarOnly.length})`}
          </button>
        </div>
      ` : '';
      feedContainer.innerHTML = visibleRockstar.map(post => renderRockstarCard(post)).join('') + toggleHtml;
      return;
    }

    const query = (searchInput?.value || '').toLowerCase().trim();
    let rockstarInAllCount = 0;
    const filtered = posts.filter(post => {
      const matchCat = currentCategory === 'all' || post.category === currentCategory;
      const matchSearch = !query ||
        post.title.toLowerCase().includes(query) ||
        post.text.toLowerCase().includes(query) ||
        post.author.toLowerCase().includes(query);
      if (!matchCat || !matchSearch) return false;
      if (currentCategory === 'all' && !query && String(post.id || '').startsWith('rockstar_')) {
        rockstarInAllCount++;
        if (rockstarInAllCount > 3) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      if (isFeedLoading) {
        return;
      }
      feedContainer.innerHTML = `
        <div class="empty-feed-state">
          <h3 style="font-size: 1.02rem; font-weight: 700; color: var(--text-main); margin-bottom: 6px;">No community posts yet</h3>
          <p style="color: var(--text-muted); font-size: 0.85rem; margin-bottom: 16px;">Be the first to share a discovery, map coordinate, or discussion in Vice City.</p>
          <a href="post.html" class="btn-post-submit" style="text-decoration: none;">
            <i class="fa-solid fa-plus"></i> Create New Post
          </a>
        </div>
      `;
      return;
    }

    const visibleItems = filtered.slice(0, visiblePostCount);
    const remaining = filtered.length - visibleItems.length;
    const loadMoreHtml = remaining > 0 ? `
      <div class="feed-load-more-wrap">
        <button type="button" class="btn-load-more-feed" id="btn-load-more-feed">
          <i class="fa-solid fa-angles-down"></i> Load More Posts (${remaining} remaining)
        </button>
      </div>
    ` : '';

    feedContainer.innerHTML = visibleItems.map((post, idx) => renderPostCard(post, idx)).join('') + loadMoreHtml;
  }

  if (filterChips.length > 0) {
    filterChips.forEach(chip => {
      chip.addEventListener('click', () => {
        filterChips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        currentCategory = chip.dataset.category || 'all';
        visiblePostCount = POSTS_PER_PAGE;
        renderFeed();
      });
    });
  }

  const handleFeedSearch = () => {
    visiblePostCount = POSTS_PER_PAGE;
    renderFeed();
  };
  if (searchInput) searchInput.addEventListener('input', debounce(handleFeedSearch, 180));
  if (searchBtn) searchBtn.addEventListener('click', handleFeedSearch);

  function syncLikeButtonDom(btn, post) {
    if (!btn || !post) return;
    btn.classList.toggle('active-like', Boolean(post.isLiked));
    const icon = btn.querySelector('i');
    if (icon) {
      icon.classList.toggle('fa-solid', Boolean(post.isLiked));
      icon.classList.toggle('fa-regular', !post.isLiked);
    }
    const countSpan = btn.querySelector('span');
    if (countSpan) countSpan.textContent = String(post.likes || 0);
  }

  function syncBookmarkButtonDom(btn, post) {
    if (!btn || !post) return;
    btn.classList.toggle('active-bookmark', Boolean(post.isBookmarked));
    const icon = btn.querySelector('i');
    if (icon) {
      icon.classList.toggle('fa-solid', Boolean(post.isBookmarked));
      icon.classList.toggle('fa-regular', !post.isBookmarked);
    }
  }

  if (feedContainer) {
    feedContainer.addEventListener('click', (e) => {
      const rnToggleBtn = e.target.closest('#btn-toggle-rockstar-news');
      if (rnToggleBtn) {
        showAllRockstarNews = !showAllRockstarNews;
        renderFeed();
        return;
      }
      const loadMoreBtn = e.target.closest('.btn-load-more-feed');
      if (loadMoreBtn) {
        visiblePostCount += POSTS_PER_PAGE;
        renderFeed();
        return;
      }
      const likeBtn = e.target.closest('.btn-like');
      if (likeBtn) {
        if (!getCurrentUser()) {
          window.location.href = 'login.html?tab=signup';
          return;
        }
        const p = posts.find(item => item.id === likeBtn.dataset.id);
        if (p) {
          p.isLiked = !p.isLiked;
          p.likes = Math.max(0, (p.likes || 0) + (p.isLiked ? 1 : -1));
          saveLocalLikedPost(p.id, p.isLiked);
          syncLikeButtonDom(likeBtn, p);
          fetch('/api/posts?action=like', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ postId: p.id })
          }).then(r => r.ok ? r.json() : null).then(data => {
            if (data && typeof data.liked === 'boolean' && data.liked !== p.isLiked) {
              p.isLiked = data.liked;
              p.likes = Math.max(0, (p.likes || 0) + (p.isLiked ? 1 : -1));
              saveLocalLikedPost(p.id, data.liked);
              syncLikeButtonDom(likeBtn, p);
            }
          }).catch(() => {});
        }
        return;
      }

      const bookmarkBtn = e.target.closest('.btn-bookmark');
      if (bookmarkBtn) {
        if (!getCurrentUser()) {
          window.location.href = 'login.html?tab=signup';
          return;
        }
        const p = posts.find(item => item.id === bookmarkBtn.dataset.id);
        if (p) {
          p.isBookmarked = !p.isBookmarked;
          saveLocalBookmarkedPost(p.id, p.isBookmarked);
          syncBookmarkButtonDom(bookmarkBtn, p);
          showToast(p.isBookmarked ? 'Saved to bookmarks' : 'Removed from bookmarks');
          fetch('/api/posts?action=bookmark', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ postId: p.id })
          }).then(r => r.ok ? r.json() : null).then(data => {
            if (data && typeof data.bookmarked === 'boolean' && data.bookmarked !== p.isBookmarked) {
              p.isBookmarked = data.bookmarked;
              saveLocalBookmarkedPost(p.id, data.bookmarked);
              syncBookmarkButtonDom(bookmarkBtn, p);
            }
          }).catch(() => {});
        }
        return;
      }

      const commentsToggle = e.target.closest('.btn-comments-toggle');
      if (commentsToggle) {
        const drawer = document.getElementById(`comments-${commentsToggle.dataset.id}`);
        if (drawer) {
          const isOpen = drawer.classList.toggle('open');
          if (isOpen) {
            const input = drawer.querySelector('.comment-input-field');
            if (input) {
              setTimeout(() => {
                input.focus();
                input.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }, 50);
            }
          }
        }
        return;
      }

      const moreCommentsBtn = e.target.closest('.btn-show-more-comments');
      if (moreCommentsBtn) {
        const postId = moreCommentsBtn.dataset.id;
        const extraBox = document.getElementById(`extra-comments-${postId}`);
        if (extraBox) {
          const isHidden = extraBox.style.display === 'none';
          if (isHidden) {
            extraBox.style.display = 'flex';
            moreCommentsBtn.innerHTML = '<i class="fa-solid fa-chevron-up"></i> Show fewer comments';
          } else {
            extraBox.style.display = 'none';
            const count = extraBox.querySelectorAll('.single-comment').length;
            moreCommentsBtn.innerHTML = `<i class="fa-solid fa-chevron-down"></i> View ${count} more comments`;
          }
        }
        return;
      }

      const commentSubmit = e.target.closest('.comment-submit-btn');
      if (commentSubmit) {
        if (!getCurrentUser()) {
          window.location.href = 'login.html?tab=signup';
          return;
        }
        const drawer = document.getElementById(`comments-${commentSubmit.dataset.id}`);
        const input = drawer.querySelector('.comment-input-field');
        const val = (input.value || '').trim();
        if (!val) return;
        const p = posts.find(item => item.id === commentSubmit.dataset.id);
        if (p) {
          const curUser = getCurrentUser();
          const authorName = curUser ? (curUser.username || 'You') : 'You';
          p.comments.unshift({ author: authorName, time: 'Just now', text: val });
          input.value = '';
          renderFeed();
          const updatedDrawer = document.getElementById(`comments-${p.id}`);
          if (updatedDrawer) updatedDrawer.classList.add('open');
          showToast('Comment published');
          fetch('/api/posts?action=comment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ postId: p.id, text: val })
          }).catch(() => {});
        }
        return;
      }

      const shareBtn = e.target.closest('.btn-share');
      if (shareBtn) {
        const shareUrl = `${window.location.origin}/d/${shareBtn.dataset.id}`;
        const shareTitle = shareBtn.dataset.title || 'GTA VI Community Post on ViceCityHub';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(shareUrl).catch(() => {});
        }
        if (typeof window.openShareBottomPopup === 'function') {
          window.openShareBottomPopup(shareUrl, shareTitle);
        } else {
          showToast('Link copied to clipboard');
        }
        return;
      }

      const reportBtn = e.target.closest('.btn-report-post');
      if (reportBtn) {
        if (!getCurrentUser()) {
          window.location.href = 'login.html?tab=signup';
          return;
        }
        if (typeof window.openReportPostPopup === 'function') {
          window.openReportPostPopup(reportBtn.dataset.id, reportBtn.dataset.title || 'Post');
        }
        return;
      }

      const adminPinBtn = e.target.closest('.btn-admin-pin');
      if (adminPinBtn) {
        const pid = adminPinBtn.dataset.id;
        fetch('/api/admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action: 'pin_post', targetId: pid })
        }).then(r => r.json()).then(d => {
          if (d && d.ok) {
            const p = posts.find(item => item.id === pid);
            if (p) p.pinned = !p.pinned;
            posts.sort((a, b) => Number(b.pinned) - Number(a.pinned));
            renderFeed();
            showToast('Post pin status updated');
          }
        }).catch(() => {});
        return;
      }

      const adminDelBtn = e.target.closest('.btn-admin-delete');
      if (adminDelBtn) {
        const pid = adminDelBtn.dataset.id;
        if (!window.confirm('Delete this post permanently?')) return;
        try {
          const cur = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
          localStorage.setItem('vicecityhub_admin_feed_posts', JSON.stringify(cur.filter(p => p.id !== pid)));
        } catch (e) {}
        posts = posts.filter(item => item.id !== pid);
        renderFeed();
        showToast('Post deleted');
        fetch('/api/admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action: 'delete_post', targetId: pid })
        }).catch(() => {});
        return;
      }
    });

    localStorage.removeItem('vicecityhub_custom_posts');
    let localAdminFeed = [];
    try {
      localAdminFeed = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
    } catch (e) {}
    if (localAdminFeed.length > 0) {
      const localLiked = getLocalLikedPosts();
      posts = localAdminFeed.map(p => ({
        ...p,
        isLiked: localLiked.has(p.id),
        likes: (p.likes || 0) + (localLiked.has(p.id) ? 1 : 0),
        time: p.time || 'Recently',
        avatar: p.avatar || 'assets/brand/favicon-64x64.webp',
        comments: []
      }));
    }
    let hasFreshFeedCache = false;
    try {
      const cachedRaw = sessionStorage.getItem('vch_feed_cache_v1');
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && Array.isArray(cached.posts) && cached.posts.length > 0 && (Date.now() - (cached.ts || 0)) < 120000) {
          posts = cached.posts;
          isFeedLoading = false;
          hasFreshFeedCache = true;
        }
      }
    } catch (e) {}
    renderFeed();

    if (!hasFreshFeedCache) {
    fetch('/api/posts')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        isFeedLoading = false;
        if (data && Array.isArray(data.posts)) {
          const localLiked = getLocalLikedPosts();
          const localBookmarked = getLocalBookmarkedPosts();
          posts = data.posts.map(p => {
            const isLiked = typeof p.isLiked === 'boolean' ? (p.isLiked || localLiked.has(p.id)) : localLiked.has(p.id);
            const isBookmarked = typeof p.isBookmarked === 'boolean' ? (p.isBookmarked || localBookmarked.has(p.id)) : localBookmarked.has(p.id);
            if (isLiked) localLiked.add(p.id);
            if (isBookmarked) localBookmarked.add(p.id);
            return {
              ...p,
              isLiked,
              isBookmarked,
              time: p.time || 'Recently',
              avatar: p.avatar || 'assets/brand/favicon-64x64.webp',
              comments: Array.isArray(p.comments) ? p.comments : []
            };
          });
          try {
            sessionStorage.setItem('vch_feed_cache_v1', JSON.stringify({ ts: Date.now(), posts: posts.slice(0, 30) }));
          } catch (e) {}

          let localFeed = [];
          try {
            localFeed = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
          } catch (e) {}
          localFeed.forEach(lp => {
            if (!posts.some(item => item.id === lp.id)) {
              const isLiked = localLiked.has(lp.id);
              posts.unshift({
                ...lp,
                isLiked,
                likes: (lp.likes || 0) + (isLiked ? 1 : 0),
                time: lp.time || 'Recently',
                avatar: lp.avatar || 'assets/brand/favicon-64x64.webp',
                comments: []
              });
            }
          });
          try {
            localStorage.setItem('vch_liked_posts', JSON.stringify([...localLiked]));
            localStorage.setItem('vch_bookmarked_posts', JSON.stringify([...localBookmarked]));
          } catch (e) {}
          renderFeed();

          if (window.location.hash) {
            const targetId = window.location.hash.replace(/^#post-/, '');
            if (targetId && /^[a-zA-Z0-9_-]{1,64}$/.test(targetId)) {
              const escapedTargetId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(targetId) : targetId;
              setTimeout(() => {
                const targetCard = document.querySelector(`.post-card[data-id="${escapedTargetId}"]`);
                if (targetCard) {
                  targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  const drawer = document.getElementById(`comments-${targetId}`);
                  if (drawer) {
                    drawer.classList.add('open');
                    const input = drawer.querySelector('.comment-input-field');
                    if (input) input.focus();
                  }
                }
              }, 150);
            }
          }
        }
      })
      .catch(() => {
        isFeedLoading = false;
        renderFeed();
      });
    }
  }

  const dedicatedPostForm = document.getElementById('dedicated-post-form');
  const postContentInput = document.getElementById('post-content-input');
  const postCharCounter = document.getElementById('post-char-counter');
  const btnTriggerPostMedia = document.getElementById('btn-trigger-post-media');
  const btnClearPostMedia = document.getElementById('btn-clear-post-media');
  const postMediaFileInput = document.getElementById('post-media-file-input');
  const postMediaStatus = document.getElementById('post-media-status');
  const postMediaPreviewBox = document.getElementById('post-media-preview-box');

  let uploadedPostMediaUrl = '';
  let uploadedPostMediaType = 'image';
  let isUploadingPostMedia = false;

  if (postContentInput && postCharCounter) {
    postContentInput.addEventListener('input', () => {
      postCharCounter.textContent = `${postContentInput.value.length} / 2000`;
    });
  }

  function uint8ToBase64(uint8) {
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < uint8.length; i += step) {
      binary += String.fromCharCode.apply(null, uint8.subarray(i, i + step));
    }
    return btoa(binary);
  }

  async function uploadBinaryInChunks(uint8, mimeType, statusEl) {
    const CHUNK_BYTE_SIZE = 540 * 1024;
    const totalBytes = uint8.byteLength;
    const totalChunks = Math.max(1, Math.ceil(totalBytes / CHUNK_BYTE_SIZE));

    const firstSlice = uint8.subarray(0, Math.min(CHUNK_BYTE_SIZE, totalBytes));
    const firstB64 = uint8ToBase64(firstSlice);

    if (statusEl) statusEl.textContent = `Uploading (1/${totalChunks})...`;

    const initRes = await fetch('/api/media?action=init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        mime_type: mimeType,
        total_bytes: totalBytes,
        total_chunks: totalChunks,
        data_b64: firstB64
      })
    });
    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !initData.media_id) {
      throw new Error(initData.error || 'Media upload initialization failed.');
    }

    const mediaId = initData.media_id;

    for (let idx = 1; idx < totalChunks; idx++) {
      if (statusEl) {
        const pct = Math.round(((idx + 1) / totalChunks) * 100);
        statusEl.textContent = `Uploading media (${pct}%)...`;
      }
      const start = idx * CHUNK_BYTE_SIZE;
      const end = Math.min(start + CHUNK_BYTE_SIZE, totalBytes);
      const sliceB64 = uint8ToBase64(uint8.subarray(start, end));

      const chunkRes = await fetch('/api/media?action=chunk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          media_id: mediaId,
          chunk_index: idx,
          data_b64: sliceB64
        })
      });
      if (!chunkRes.ok) {
        const errD = await chunkRes.json().catch(() => ({}));
        throw new Error(errD.error || `Failed on chunk ${idx + 1}`);
      }
    }

    return {
      mediaUrl: initData.media_url,
      mediaType: initData.media_type
    };
  }

  async function compressAndStripExifImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const MAX_DIM = 1440;
          let w = img.width;
          let h = img.height;
          if (w > MAX_DIM || h > MAX_DIM) {
            if (w >= h) {
              h = Math.round((h * MAX_DIM) / w);
              w = MAX_DIM;
            } else {
              w = Math.round((w * MAX_DIM) / h);
              h = MAX_DIM;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);

          canvas.toBlob((blob) => {
            if (!blob) return reject(new Error('Image compression failed'));
            blob.arrayBuffer().then(buf => {
              resolve({ uint8: new Uint8Array(buf), mimeType: blob.type || 'image/webp' });
            }).catch(reject);
          }, 'image/webp', 0.82);
        };
        img.onerror = () => reject(new Error('Invalid image file'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('File read error'));
      reader.readAsDataURL(file);
    });
  }

  if (btnTriggerPostMedia && postMediaFileInput) {
    btnTriggerPostMedia.addEventListener('click', () => postMediaFileInput.click());

    if (btnClearPostMedia) {
      btnClearPostMedia.addEventListener('click', () => {
        uploadedPostMediaUrl = '';
        uploadedPostMediaType = 'image';
        postMediaFileInput.value = '';
        btnClearPostMedia.style.display = 'none';
        if (postMediaStatus) postMediaStatus.textContent = 'No file selected';
        if (postMediaPreviewBox) {
          postMediaPreviewBox.style.display = 'none';
          postMediaPreviewBox.innerHTML = '';
        }
      });
    }

    postMediaFileInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      const MAX_BYTES = 15 * 1024 * 1024;
      if (file.size > MAX_BYTES) {
        showToast('File exceeds the 15 MB limit. Please choose a file under 15 MB.');
        postMediaFileInput.value = '';
        return;
      }

      const isImage = /^image\/(jpeg|png|webp|gif)$/i.test(file.type);
      const isVideo = /^video\/(mp4|webm)$/i.test(file.type);

      if (!isImage && !isVideo) {
        showToast('Only JPG, PNG, WebP, GIF, MP4, or WebM files are permitted.');
        postMediaFileInput.value = '';
        return;
      }

      isUploadingPostMedia = true;
      if (postMediaStatus) postMediaStatus.textContent = isImage ? 'Optimizing & stripping EXIF...' : 'Preparing video...';

      try {
        let uint8;
        let mimeType = file.type.toLowerCase();

        if (isImage && mimeType !== 'image/gif') {
          const compressed = await compressAndStripExifImage(file);
          uint8 = compressed.uint8;
          mimeType = compressed.mimeType;
        } else {
          const buf = await file.arrayBuffer();
          uint8 = new Uint8Array(buf);
        }

        const result = await uploadBinaryInChunks(uint8, mimeType, postMediaStatus);
        uploadedPostMediaUrl = result.mediaUrl;
        uploadedPostMediaType = result.mediaType;

        if (postMediaStatus) {
          const kb = Math.max(1, Math.round(uint8.byteLength / 1024));
          postMediaStatus.textContent = `Ready (${kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB'})`;
        }
        if (btnClearPostMedia) btnClearPostMedia.style.display = 'inline-flex';

        if (postMediaPreviewBox) {
          postMediaPreviewBox.style.display = 'block';
          if (uploadedPostMediaType === 'video') {
            postMediaPreviewBox.innerHTML = `
              <div class="post-media-container post-video-wrap">
                <video src="${escapeHtml(uploadedPostMediaUrl)}" class="post-video-player" controls playsinline></video>
              </div>
            `;
          } else {
            postMediaPreviewBox.innerHTML = `
              <div class="post-media-container" data-full-img="${escapeHtml(uploadedPostMediaUrl)}" title="Click for Fullscreen Discord-Style Preview">
                <img src="${escapeHtml(uploadedPostMediaUrl)}" alt="Post preview">
              </div>
            `;
          }
        }
        showToast('Media uploaded and verified!');
      } catch (err) {
        uploadedPostMediaUrl = '';
        if (postMediaStatus) postMediaStatus.textContent = err.message || 'Upload failed';
        showToast(err.message || 'Media upload failed.');
      } finally {
        isUploadingPostMedia = false;
      }
    });
  }

  if (dedicatedPostForm) {
    dedicatedPostForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!getCurrentUser()) {
        window.location.href = 'login.html?tab=signup';
        return;
      }
      if (isUploadingPostMedia) {
        showToast('Please wait for the media upload to finish.');
        return;
      }
      const hp = document.getElementById('website_url_hp')?.value || '';
      if (hp.trim().length > 0) return;

      const authorRaw = (document.getElementById('post-author-input')?.value || '').trim();
      const author = authorRaw.replace(/[^\w\s-]/g, '').slice(0, 24) || 'Player_VI';
      const username = author.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'playervi';
      const title = document.getElementById('post-title-input').value.trim();
      const category = document.getElementById('post-category-select').value;
      const text = document.getElementById('post-content-input').value.trim();
      const externalMediaUrl = (document.getElementById('post-media-input')?.value || '').trim();
      const mediaUrl = uploadedPostMediaUrl || externalMediaUrl;
      const mediaType = uploadedPostMediaUrl ? uploadedPostMediaType : 'image';

      const catMap = {
        discussions: 'Discussions',
        leaks: 'Map',
        official: 'Official News'
      };

      const cachedUser = JSON.parse(localStorage.getItem('vicecityhub_user') || 'null');

      const newPost = {
        id: `post-${Date.now()}`,
        category: category,
        categoryLabel: catMap[category] || 'Discussions',
        pinned: false,
        author: (cachedUser && cachedUser.username) || author,
        username: ((cachedUser && cachedUser.username) || username).toLowerCase(),
        badge: (cachedUser && cachedUser.role === 'admin') ? 'Official' : 'Member',
        badgeClass: (cachedUser && cachedUser.role === 'admin') ? 'mod' : 'verified',
        time: 'Just now',
        avatar: (cachedUser && cachedUser.avatar_url) || 'assets/brand/favicon-64x64.webp',
        title: title,
        text: text,
        mediaUrl: mediaUrl,
        mediaType: mediaType,
        likes: 1,
        isLiked: true,
        bookmarks: 0,
        isBookmarked: false,
        comments: []
      };

      const turnstileInput = dedicatedPostForm.querySelector('[name="cf-turnstile-response"]');
      const cfTurnstileResponse = turnstileInput ? turnstileInput.value : '';

      try {
        const res = await fetch('/api/posts?action=create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            author,
            title,
            category,
            text,
            mediaUrl,
            mediaType,
            website_url_hp: hp,
            cfTurnstileResponse
          })
        });
        if (res.status === 401) {
          window.location.href = 'login.html?tab=signup';
          return;
        }
        if (res.status === 403 || res.status === 400 || res.status === 429) {
          const errData = await res.json().catch(() => ({}));
          showToast(errData.error || 'Security verification failed. Please retry.');
          if (window.turnstile) window.turnstile.reset();
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (data && data.pending) {
            const modBanner = document.getElementById('post-moderation-banner');
            if (modBanner) {
              modBanner.style.display = 'block';
              modBanner.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            dedicatedPostForm.reset();
            showToast('Waiting for the moderators approval');
            return;
          }
        }
      } catch (err) {}

      showToast('Post published! Redirecting to Feed...');
      setTimeout(() => {
        window.location.href = 'index.html';
      }, 700);
    });
  }

  const DISCORD_REGEX = /^https:\/\/(discord\.gg\/[a-zA-Z0-9_-]{2,32}|discord\.com\/invite\/[a-zA-Z0-9_-]{2,32})$/;

  let discordServers = [];

  function injectDynamicDiscordsSchema(servers) {
    if (!Array.isArray(servers) || servers.length === 0) return;
    let tag = document.getElementById('dynamic-discords-jsonld');
    if (!tag) {
      tag = document.createElement('script');
      tag.type = 'application/ld+json';
      tag.id = 'dynamic-discords-jsonld';
      document.head.appendChild(tag);
    }
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Verified GTA VI Discord Servers Directory - ViceCityHub.eu',
      description: 'Directory of verified Grand Theft Auto VI (GTA 6) Discord servers for Roleplay (RP), Heists, Modding, and International communities.',
      itemListElement: servers.map((s, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        item: {
          '@type': 'Organization',
          name: s.name,
          description: s.desc,
          url: s.inviteUrl,
          sameAs: [s.inviteUrl],
          keywords: `GTA 6 Discord, GTA VI ${s.tag || 'Community'}, ${s.countryLabel || 'International'} GTA 6 Server`
        }
      }))
    };
    tag.textContent = JSON.stringify(schema);
  }

  function initSearchableCountryPicker(selectEl) {
    if (!selectEl || selectEl.dataset.enhanced === '1') return;
    selectEl.dataset.enhanced = '1';
    selectEl.style.display = 'none';

    const wrap = document.createElement('div');
    wrap.className = 'country-picker-wrap';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'country-picker-trigger';

    const triggerLeft = document.createElement('span');
    triggerLeft.className = 'country-picker-trigger-left';

    const globeIcon = document.createElement('i');
    globeIcon.className = 'fa-solid fa-earth-americas';
    globeIcon.style.color = 'var(--accent-pink)';

    const triggerLabel = document.createElement('span');
    triggerLabel.className = 'country-picker-trigger-label';

    const chevron = document.createElement('i');
    chevron.className = 'fa-solid fa-chevron-down';
    chevron.style.fontSize = '0.72rem';
    chevron.style.color = 'var(--text-dim)';

    triggerLeft.appendChild(globeIcon);
    triggerLeft.appendChild(triggerLabel);
    trigger.appendChild(triggerLeft);
    trigger.appendChild(chevron);

    const dropdown = document.createElement('div');
    dropdown.className = 'country-picker-dropdown';

    const searchWrap = document.createElement('div');
    searchWrap.className = 'country-picker-search-wrap';

    const searchIcon = document.createElement('i');
    searchIcon.className = 'fa-solid fa-magnifying-glass';

    const searchInputEl = document.createElement('input');
    searchInputEl.type = 'text';
    searchInputEl.className = 'country-picker-search-input';
    searchInputEl.placeholder = 'Search country or language...';
    searchInputEl.autocomplete = 'off';

    searchWrap.appendChild(searchIcon);
    searchWrap.appendChild(searchInputEl);

    const listBox = document.createElement('div');
    listBox.className = 'country-picker-list';

    dropdown.appendChild(searchWrap);
    dropdown.appendChild(listBox);

    wrap.appendChild(trigger);
    wrap.appendChild(dropdown);
    selectEl.parentNode.insertBefore(wrap, selectEl.nextSibling);

    const optionsData = Array.from(selectEl.options).map(opt => ({
      value: opt.value,
      label: opt.textContent.trim()
    }));

    function updateTriggerText() {
      const currentOpt = optionsData.find(o => o.value === selectEl.value) || optionsData[0];
      triggerLabel.textContent = currentOpt ? currentOpt.label : 'Select Country';
    }

    function renderOptionsList(filterText = '') {
      const q = filterText.toLowerCase().trim();
      listBox.innerHTML = '';
      const matched = optionsData.filter(o =>
        !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)
      );

      if (matched.length === 0) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'country-picker-empty';
        emptyEl.textContent = 'No matching country found';
        listBox.appendChild(emptyEl);
        return;
      }

      matched.forEach(o => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'country-picker-option' + (o.value === selectEl.value ? ' active' : '');

        const nameSpan = document.createElement('span');
        nameSpan.textContent = o.label;

        const codeSpan = document.createElement('span');
        codeSpan.className = 'country-picker-code';
        codeSpan.textContent = o.value === 'all' ? 'ALL' : o.value.toUpperCase();

        btn.appendChild(nameSpan);
        btn.appendChild(codeSpan);

        btn.addEventListener('click', () => {
          selectEl.value = o.value;
          updateTriggerText();
          wrap.classList.remove('open');
          searchInputEl.value = '';
          selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        });

        listBox.appendChild(btn);
      });
    }

    updateTriggerText();
    renderOptionsList('');

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !wrap.classList.contains('open');
      document.querySelectorAll('.country-picker-wrap.open').forEach(w => w.classList.remove('open'));
      if (willOpen) {
        wrap.classList.add('open');
        searchInputEl.value = '';
        renderOptionsList('');
        setTimeout(() => searchInputEl.focus(), 30);
      }
    });

    dropdown.addEventListener('click', (e) => e.stopPropagation());

    searchInputEl.addEventListener('input', () => {
      renderOptionsList(searchInputEl.value);
    });

    document.addEventListener('click', () => {
      wrap.classList.remove('open');
    });
  }

  initSearchableCountryPicker(discordCountryFilter);
  initSearchableCountryPicker(document.getElementById('discord-country-select'));

  function renderDiscords() {
    if (!discordGrid) return;
    injectDynamicDiscordsSchema(discordServers);
    const query = (discordSearchInput?.value || '').toLowerCase().trim();
    const selCountry = discordCountryFilter?.value || 'all';
    const selType = discordTypeFilter?.value || 'all';

    const filtered = discordServers.filter(s => {
      const matchQuery = !query || s.name.toLowerCase().includes(query) || s.tag.toLowerCase().includes(query) || s.desc.toLowerCase().includes(query);
      const matchCountry = selCountry === 'all' || s.country === selCountry;
      const matchType = selType === 'all' || s.category === selType;
      return matchQuery && matchCountry && matchType;
    });

    if (filtered.length === 0) {
      if (selCountry !== 'all') {
        discordGrid.innerHTML = `
          <div class="empty-feed-state">
            <h3 style="font-size: 1.08rem; font-weight: 700; color: var(--text-main); margin-bottom: 6px;">:( no servers available in this country</h3>
            <p style="color: var(--text-muted); font-size: 0.85rem; margin-bottom: 16px;">Be the first to share a GTA VI Discord server for this country or language.</p>
            <a href="submit-discord.html" class="btn-discord" style="height: 40px; padding: 0 18px; text-decoration: none;">
              <i class="fa-solid fa-plus"></i> Share Your Discord Server
            </a>
          </div>
        `;
      } else {
        discordGrid.innerHTML = `
          <div class="empty-feed-state">
            <h3 style="font-size: 1.02rem; font-weight: 700; color: var(--text-main); margin-bottom: 6px;">No Discord servers listed yet</h3>
            <p style="color: var(--text-muted); font-size: 0.85rem; margin-bottom: 16px;">Have a GTA VI Roleplay, Heist, or Community server? Share it in the directory.</p>
            <a href="submit-discord.html" class="btn-discord" style="height: 40px; padding: 0 18px; text-decoration: none;">
              <i class="fa-solid fa-plus"></i> Share Your Discord Server
            </a>
          </div>
        `;
      }
      return;
    }

    discordGrid.innerHTML = filtered.map(s => {
      const rawIcon = s.iconUrl || s.icon_url || '';
      const hasValidIcon = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(rawIcon);
      const avatarContent = hasValidIcon
        ? `<img src="${escapeHtml(rawIcon)}" alt="${escapeHtml(s.name)}" class="discord-server-logo-img" loading="lazy">`
        : `<i class="fa-brands fa-discord"></i>`;

      const rawDesc = s.desc || '';
      const isLong = rawDesc.length > 95 || rawDesc.includes('\n');
      let descMarkup = '';

      if (isLong) {
        const shortText = rawDesc.replace(/\s+/g, ' ').slice(0, 95).trim() + '...';
        descMarkup = `
          <div class="discord-desc-container">
            <div class="discord-list-desc discord-desc-short">${escapeHtml(shortText)}</div>
            <div class="discord-list-desc discord-desc-full" style="display: none;">${escapeHtml(rawDesc)}</div>
            <button type="button" class="btn-discord-desc-toggle" aria-expanded="false">
              See more <i class="fa-solid fa-chevron-down"></i>
            </button>
          </div>
        `;
      } else {
        descMarkup = `<p class="discord-list-desc">${escapeHtml(rawDesc)}</p>`;
      }

      const safeInviteHref = safeHttpsUrl(s.inviteUrl || s.invite_url);

      return `
      <div class="discord-list-item">
        <div class="discord-list-left">
          <div class="discord-avatar-box">
            ${avatarContent}
          </div>
          <div class="discord-list-info">
            <div class="discord-list-title-row">
              <span class="discord-list-name">${escapeHtml(s.name)}</span>
              <span class="discord-pill-tag">${escapeHtml(s.tag)}</span>
              <span class="discord-country-tag">${escapeHtml(s.countryLabel)}</span>
            </div>
            ${descMarkup}
          </div>
        </div>
        <div class="discord-list-right">
          <span class="discord-members-count"><i class="fa-solid fa-users"></i> ${escapeHtml(s.members)}</span>
          ${safeInviteHref ? `<a href="${escapeHtml(safeInviteHref)}" target="_blank" rel="ugc nofollow noopener noreferrer" class="btn-discord-join">
            <i class="fa-brands fa-discord"></i> Join Server
          </a>` : ''}
        </div>
      </div>
    `;
    }).join('');
  }

  if (discordGrid) {
    localStorage.removeItem('vicecityhub_custom_discords');
    renderDiscords();

    discordGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-discord-desc-toggle');
      if (!btn) return;
      e.preventDefault();
      const container = btn.closest('.discord-desc-container');
      if (!container) return;
      const isExpanded = container.classList.toggle('is-expanded');
      btn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
      btn.innerHTML = isExpanded
        ? 'See less <i class="fa-solid fa-chevron-up"></i>'
        : 'See more <i class="fa-solid fa-chevron-down"></i>';
    });

    let hasFreshDiscordsCache = false;
    try {
      const cachedDiscordsRaw = sessionStorage.getItem('vch_discords_cache_v1');
      if (cachedDiscordsRaw) {
        const parsed = JSON.parse(cachedDiscordsRaw);
        if (parsed && Array.isArray(parsed.servers) && parsed.servers.length > 0 && (Date.now() - (parsed.ts || 0)) < 300000) {
          discordServers = parsed.servers;
          hasFreshDiscordsCache = true;
          renderDiscords();
        }
      }
    } catch (e) {}

    if (!hasFreshDiscordsCache) {
      fetch('/api/discords')
        .then(r => r.ok ? r.json() : null)
        .then(data => {
          if (data && Array.isArray(data.servers)) {
            discordServers = data.servers;
            try {
              sessionStorage.setItem('vch_discords_cache_v1', JSON.stringify({ ts: Date.now(), servers: data.servers }));
            } catch (e) {}
            renderDiscords();
          }
        })
        .catch(() => {});
    }

    if (discordSearchInput) discordSearchInput.addEventListener('input', debounce(renderDiscords, 180));
    if (discordCountryFilter) discordCountryFilter.addEventListener('change', renderDiscords);
    if (discordTypeFilter) discordTypeFilter.addEventListener('change', renderDiscords);
  }

  let uploadedDiscordLogoDataUrl = '';
  const btnTriggerDiscordLogo = document.getElementById('btn-trigger-discord-logo');
  const btnClearDiscordLogo = document.getElementById('btn-clear-discord-logo');
  const discordLogoFileInput = document.getElementById('discord-logo-file-input');
  const discordLogoPreviewBox = document.getElementById('discord-logo-preview-box');
  const discordLogoStatus = document.getElementById('discord-logo-status');

  if (btnTriggerDiscordLogo && discordLogoFileInput) {
    btnTriggerDiscordLogo.addEventListener('click', () => discordLogoFileInput.click());

    if (btnClearDiscordLogo) {
      btnClearDiscordLogo.addEventListener('click', () => {
        uploadedDiscordLogoDataUrl = '';
        discordLogoFileInput.value = '';
        btnClearDiscordLogo.style.display = 'none';
        if (discordLogoPreviewBox) {
          discordLogoPreviewBox.innerHTML = '<i class="fa-brands fa-discord"></i>';
        }
        if (discordLogoStatus) {
          discordLogoStatus.textContent = 'Default Discord icon (160x160 square auto-crop)';
        }
      });
    }

    discordLogoFileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      const MAX_LOGO_BYTES = 5 * 1024 * 1024;
      if (file.size > MAX_LOGO_BYTES) {
        showToast('Server logo exceeds the 5 MB limit. Please choose an image under 5 MB.');
        discordLogoFileInput.value = '';
        return;
      }

      if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
        showToast('Only JPG, PNG, or WebP images are permitted.');
        discordLogoFileInput.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const SIZE = 160;
          canvas.width = SIZE;
          canvas.height = SIZE;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#0d1117';
          ctx.fillRect(0, 0, SIZE, SIZE);

          const scale = Math.max(SIZE / img.width, SIZE / img.height);
          const drawW = img.width * scale;
          const drawH = img.height * scale;
          const dx = (SIZE - drawW) / 2;
          const dy = (SIZE - drawH) / 2;

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, dx, dy, drawW, drawH);

          let dataUrl = canvas.toDataURL('image/webp', 0.80);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.80);
          }

          uploadedDiscordLogoDataUrl = dataUrl;
          if (discordLogoPreviewBox) {
            discordLogoPreviewBox.innerHTML = `<img src="${escapeHtml(dataUrl)}" alt="Server Logo Preview" class="discord-server-logo-img">`;
          }
          if (btnClearDiscordLogo) {
            btnClearDiscordLogo.style.display = 'inline-flex';
          }
          if (discordLogoStatus) {
            const approxKb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
            discordLogoStatus.textContent = `Logo optimized (~${approxKb} KB • 100% EXIF removed)`;
          }
          showToast('Server logo optimized and ready!');
        };
        img.onerror = () => {
          showToast('Invalid or corrupted image file.');
          discordLogoFileInput.value = '';
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  const dedicatedDiscordForm = document.getElementById('dedicated-discord-form');
  if (dedicatedDiscordForm) {
    dedicatedDiscordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!getCurrentUser()) {
        window.location.href = 'login.html?tab=signup';
        return;
      }
      const hp = document.getElementById('discord_hp_url')?.value || '';
      if (hp.trim().length > 0) return;

      const name = document.getElementById('discord-name-input').value.trim();
      const inviteUrl = document.getElementById('discord-url-input').value.trim();
      const category = document.getElementById('discord-category-select').value;
      const countrySelectEl = document.getElementById('discord-country-select');
      const country = countrySelectEl?.value || 'intl';
      const desc = document.getElementById('discord-desc-input').value.trim();

      if (!DISCORD_REGEX.test(inviteUrl)) {
        showToast('Invalid Discord invite! Must be https://discord.gg/... or https://discord.com/invite/...');
        return;
      }

      const turnstileInput = dedicatedDiscordForm.querySelector('[name="cf-turnstile-response"]');
      const cfTurnstileResponse = turnstileInput ? turnstileInput.value : '';

      try {
        const res = await fetch('/api/discords', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            inviteUrl,
            category,
            country,
            desc,
            iconUrl: uploadedDiscordLogoDataUrl,
            discord_hp_url: hp,
            cfTurnstileResponse
          })
        });
        if (res.status === 401) {
          window.location.href = 'login.html?tab=signup';
          return;
        }
        if (res.status === 403 || res.status === 400 || res.status === 429) {
          const errData = await res.json().catch(() => ({}));
          showToast(errData.error || 'Security verification failed. Please retry.');
          if (window.turnstile) window.turnstile.reset();
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (data && data.pending) {
            const modBanner = document.getElementById('discord-moderation-banner');
            if (modBanner) {
              modBanner.style.display = 'block';
              modBanner.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            dedicatedDiscordForm.reset();
            if (btnClearDiscordLogo) btnClearDiscordLogo.click();
            showToast('Waiting for the moderators approval');
            return;
          }
        }
      } catch (err) {}

      showToast('Discord server listed! Redirecting to Directory...');
      setTimeout(() => {
        window.location.href = 'discords.html';
      }, 700);
    });
  }

  const cheatsData = [
    {
      id: 'cheat-p1',
      category: 'player',
      categoryLabel: 'Player',
      title: '$250,000',
      tag: 'Player \u2022 Unlock: Make $250,000 from fenced goods',
      desc: 'Instantly gives you $250,000.',
      sequence: ['Up', 'Right', 'Down', 'Left', 'Up', 'Left', 'Down', 'Right']
    },
    {
      id: 'cheat-p2',
      category: 'player',
      categoryLabel: 'Player',
      title: 'Drunk',
      tag: 'Player \u2022 Unlock: Spend $2,500 on alcohol',
      desc: 'Instantly makes you and your partner drunk.',
      sequence: ['Up', 'Left', 'Right', 'Up', 'Up', 'Left', 'Right', 'Up', 'Left', 'Right']
    },
    {
      id: 'cheat-p3',
      category: 'player',
      categoryLabel: 'Player',
      title: 'Raise Heat Level',
      tag: 'Player \u2022 Unlock: Story / Progression',
      desc: 'Raises your level of heat across the map.',
      sequence: ['Left', 'Down', 'Right', 'Down', 'Up', 'Down', 'Up']
    },
    {
      id: 'cheat-p4',
      category: 'player',
      categoryLabel: 'Player',
      title: 'Unlimited Focus',
      tag: 'Player \u2022 Unlock: Story / Progression',
      desc: 'Focus never runs out.',
      sequence: ['Down', 'Up', 'Up', 'Down', 'Up', 'Down', 'Up', 'Down', 'Up', 'Right']
    },
    {
      id: 'cheat-p5',
      category: 'player',
      categoryLabel: 'Player',
      title: 'Raise Wanted Level',
      tag: 'Player \u2022 Unlock: Lose a 3-star wanted level 50 times',
      desc: 'Raises your wanted level.',
      sequence: []
    },
    {
      id: 'cheat-p6',
      category: 'player',
      categoryLabel: 'Player',
      title: 'No Fall Damage',
      tag: 'Player \u2022 Unlock: Survive a freefall from 40 feet 20 times',
      desc: 'You are immune to fall damage.',
      sequence: []
    },
    {
      id: 'cheat-p7',
      category: 'player',
      categoryLabel: 'Player',
      title: 'Parachute',
      tag: 'Player \u2022 Unlock: Complete 50 skydives or base jumps from 300 feet or higher',
      desc: 'Adds a parachute to your loadout.',
      sequence: []
    },
    {
      id: 'cheat-p8',
      category: 'player',
      categoryLabel: 'Player',
      title: 'Body Armor',
      tag: 'Player \u2022 Unlock: Complete 100 workouts',
      desc: 'Adds body armor to your loadout.',
      sequence: []
    },
    {
      id: 'cheat-p9',
      category: 'player',
      categoryLabel: 'Player',
      title: 'Repair Vehicle',
      tag: 'Player \u2022 Unlock: Get 1st place in 10 races at Gellhorn Raceway, Thrillbilly Mud Club, and Boone Speedway',
      desc: 'Fully repairs your current vehicle.',
      sequence: []
    },
    {
      id: 'cheat-p10',
      category: 'player',
      categoryLabel: 'Player',
      title: 'Unlimited Nitrous',
      tag: 'Player \u2022 Unlock: Complete 50 stunt jumps',
      desc: 'Nitrous and fuel never runs out on vehicles.',
      sequence: []
    },
    {
      id: 'cheat-c1',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Max Ammo',
      tag: 'Combat \u2022 Unlock: Earn 25 bronze medals or better at shooting ranges',
      desc: 'Refills ammunition to maximum capacity for all equipped weapons.',
      sequence: ['Down', 'Up', 'Right', 'Down', 'Left', 'Left', 'Up', 'Up', 'Down', 'Left']
    },
    {
      id: 'cheat-c2',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Infinite Ammo',
      tag: 'Combat \u2022 Unlock: Earn 25 silver medals or better at shooting ranges',
      desc: 'Grants unlimited weapon ammunition.',
      sequence: ['Down', 'Up', 'Right', 'Down', 'Left', 'Left', 'Up', 'Down', 'Down', 'Down']
    },
    {
      id: 'cheat-c3',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'No Reload',
      tag: 'Combat \u2022 Unlock: Earn 25 gold medals at shooting ranges',
      desc: 'Fire continuously without ever needing to reload.',
      sequence: ['Down', 'Up', 'Right', 'Down', 'Left', 'Left', 'Up', 'Down', 'Down', 'Up']
    },
    {
      id: 'cheat-c4',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Attack Force',
      tag: 'Combat \u2022 Unlock: Finish the main story',
      desc: 'Bullets and melee attacks blast targets away with extreme force.',
      sequence: ['Down', 'Up', 'Left', 'Left', 'Right', 'Down', 'Down', 'Up', 'Down']
    },
    {
      id: 'cheat-c5',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Exploding Balls',
      tag: 'Combat \u2022 Unlock: Deal explosive damage to 20 enemies',
      desc: 'Projectiles trigger explosive impact blasts.',
      sequence: ['Down', 'Up', 'Left', 'Left', 'Right', 'Down', 'Down', 'Up', 'Right']
    },
    {
      id: 'cheat-c6',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Vehicle Force',
      tag: 'Combat \u2022 Unlock: Kill 25 enemies using a vehicle',
      desc: 'Grants heavy ramming force to your vehicle on collision.',
      sequence: ['Down', 'Up', 'Left', 'Left', 'Right', 'Down', 'Left', 'Up', 'Down']
    },
    {
      id: 'cheat-c7',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'All Explosive Weapons',
      tag: 'Combat \u2022 Unlock: Throw 100 grenades',
      desc: 'Equips all explosive weapons to your arsenal.',
      sequence: []
    },
    {
      id: 'cheat-c8',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Incendiary Ammo',
      tag: 'Combat \u2022 Unlock: Burn 100 enemies with fire damage',
      desc: 'Rounds ignite targets on impact.',
      sequence: []
    },
    {
      id: 'cheat-c9',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Exploding Bottles',
      tag: 'Combat \u2022 Unlock: Throw 100 molotovs',
      desc: 'Thrown bottles detonate on impact.',
      sequence: []
    },
    {
      id: 'cheat-c10',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Explosive Shotgun',
      tag: 'Combat \u2022 Unlock: Hit 100 enemies with explosive damage',
      desc: 'Shotgun shells detonate with explosive force.',
      sequence: []
    },
    {
      id: 'cheat-c11',
      category: 'combat',
      categoryLabel: 'Combat',
      title: 'Hauners H-AT',
      tag: 'Combat \u2022 Unlock: Blow up 100 vehicles',
      desc: 'Equips the heavy anti-tank Hauners H-AT weapon.',
      sequence: []
    },
    {
      id: 'cheat-v1',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Maibatsu Boomazoom',
      tag: 'Vehicles \u2022 Unlock: Complete 5 shopping challenges',
      desc: 'Spawns the Maibatsu Boomazoom.',
      sequence: ['Left', 'Up', 'Right', 'Down', 'Left', 'Left', 'Up', 'Left']
    },
    {
      id: 'cheat-v2',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'MTL Pumper',
      tag: 'Vehicles \u2022 Unlock: Discover the MTL Pumper in the Progress menu',
      desc: 'Spawns the MTL Pumper fire truck.',
      sequence: ['Left', 'Up', 'Right', 'Down', 'Left', 'Right', 'Right', 'Up']
    },
    {
      id: 'cheat-v3',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'HVY Bulldozer',
      tag: 'Vehicles \u2022 Unlock: Discover the HVY Bulldozer in the Progress menu',
      desc: 'Spawns the heavy HVY Bulldozer.',
      sequence: ['Left', 'Up', 'Right', 'Down', 'Left', 'Right', 'Right', 'Down']
    },
    {
      id: 'cheat-v4',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Interstate Ambulance',
      tag: 'Vehicles \u2022 Unlock: Discover the Interstate Ambulance in the Progress menu',
      desc: 'Spawns the Interstate Ambulance.',
      sequence: []
    },
    {
      id: 'cheat-v5',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Airboat 09',
      tag: 'Vehicles \u2022 Unlock: Complete 5 survival challenges',
      desc: 'Spawns the Grassrivers Airboat 09.',
      sequence: []
    },
    {
      id: 'cheat-v6',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Bravado Banshee',
      tag: 'Vehicles \u2022 Unlock: Complete all combat challenges',
      desc: 'Spawns the Bravado Banshee sports car.',
      sequence: []
    },
    {
      id: 'cheat-v7',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Tuff BMX',
      tag: 'Vehicles \u2022 Unlock: Complete 5 fitness challenges',
      desc: 'Spawns the Tuff BMX bicycle.',
      sequence: []
    },
    {
      id: 'cheat-v8',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Nagasaki Carbon RS',
      tag: 'Vehicles \u2022 Unlock: Complete all exploration challenges',
      desc: 'Spawns the Nagasaki Carbon RS sport bike.',
      sequence: []
    },
    {
      id: 'cheat-v9',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: '\u201965 Vapid Dominator',
      tag: 'Vehicles \u2022 Unlock: Complete all fitness challenges',
      desc: 'Spawns the classic \u201965 Vapid Dominator muscle car.',
      sequence: []
    },
    {
      id: 'cheat-v10',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Progen Emerus',
      tag: 'Vehicles \u2022 Unlock: Complete all vehicle challenges',
      desc: 'Spawns the Progen Emerus hypercar.',
      sequence: []
    },
    {
      id: 'cheat-v11',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Inflatable Flamingo',
      tag: 'Vehicles \u2022 Unlock: Destroy 50 cocaine flamingos',
      desc: 'Spawns the Inflatable Flamingo.',
      sequence: []
    },
    {
      id: 'cheat-v12',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Vapid Stanier G2 Taxi',
      tag: 'Vehicles \u2022 Unlock: Complete 5 sports challenges',
      desc: 'Spawns the Vapid Stanier G2 Taxi.',
      sequence: []
    },
    {
      id: 'cheat-v13',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Hauners P-996 Lazer',
      tag: 'Vehicles \u2022 Unlock: Complete all challenges',
      desc: 'Spawns the Hauners P-996 Lazer fighter jet.',
      sequence: []
    },
    {
      id: 'cheat-v14',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Lapwing Mallard',
      tag: 'Vehicles \u2022 Unlock: Complete 5 vehicle challenges',
      desc: 'Spawns the Lapwing Mallard stunt plane.',
      sequence: []
    },
    {
      id: 'cheat-v15',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Brimstone Golfer',
      tag: 'Vehicles \u2022 Unlock: Complete all sports challenges',
      desc: 'Spawns the Brimstone Golfer cart.',
      sequence: []
    },
    {
      id: 'cheat-v16',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Hauners Rhino Tank',
      tag: 'Vehicles \u2022 Unlock: Complete all survival challenges',
      desc: 'Spawns the armored Hauners Rhino Tank.',
      sequence: []
    },
    {
      id: 'cheat-v17',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Maibatsu Sanchez',
      tag: 'Vehicles \u2022 Unlock: Complete 5 criminal challenges',
      desc: 'Spawns the Maibatsu Sanchez dirt bike.',
      sequence: []
    },
    {
      id: 'cheat-v18',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Nagasaki Sea Sparrow',
      tag: 'Vehicles \u2022 Unlock: Complete 5 exploration challenges',
      desc: 'Spawns the Nagasaki Sea Sparrow amphibious helicopter.',
      sequence: []
    },
    {
      id: 'cheat-v19',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Speeder 700 GT',
      tag: 'Vehicles \u2022 Unlock: Complete 5 combat challenges',
      desc: 'Spawns the Speeder 700 GT speedboat.',
      sequence: []
    },
    {
      id: 'cheat-v20',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Truffade Thrax',
      tag: 'Vehicles \u2022 Unlock: Complete all shopping challenges',
      desc: 'Spawns the Truffade Thrax supercar.',
      sequence: []
    },
    {
      id: 'cheat-v21',
      category: 'vehicles',
      categoryLabel: 'Spawn Vehicles',
      title: 'Western Zombie Bobber',
      tag: 'Vehicles \u2022 Unlock: Complete all criminal challenges',
      desc: 'Spawns the Western Zombie Bobber chopper motorcycle.',
      sequence: []
    },
    {
      id: 'cheat-e1',
      category: 'environment',
      categoryLabel: 'Environment',
      title: 'Cycle Weather',
      tag: 'Environment \u2022 Unlock: Finish the main story',
      desc: 'Cycles through weather conditions across Vice City and Leonida.',
      sequence: ['Down', 'Right', 'Up', 'Down', 'Right', 'Up', 'Right']
    },
    {
      id: 'cheat-e2',
      category: 'environment',
      categoryLabel: 'Environment',
      title: 'Move Time Forward',
      tag: 'Environment \u2022 Unlock: Find 10 collectible watches',
      desc: 'Advances the in-game time of day.',
      sequence: []
    },
    {
      id: 'cheat-e3',
      category: 'environment',
      categoryLabel: 'Environment',
      title: 'Pause Time of Day',
      tag: 'Environment \u2022 Unlock: Find 20 collectible watches',
      desc: 'Freezes the current time of day.',
      sequence: []
    },
    {
      id: 'cheat-f1',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Cataclysm',
      tag: 'Screen Filter \u2022 Unlock: Discover Martha\u2019s Vamos in the Progress menu',
      desc: 'Applies the Cataclysm visual screen filter.',
      sequence: ['Down', 'Down', 'Up', 'Right', 'Right', 'Up', 'Left', 'Left', 'Right', 'Right']
    },
    {
      id: 'cheat-f2',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Dollhouse',
      tag: 'Screen Filter \u2022 Unlock: Spend 8 hours with your partner',
      desc: 'Applies the Dollhouse visual screen filter.',
      sequence: ['Down', 'Down', 'Up', 'Right', 'Right', 'Up', 'Left', 'Left', 'Down', 'Right']
    },
    {
      id: 'cheat-f3',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Faded Glory',
      tag: 'Screen Filter \u2022 Unlock: Rob 50 stores with your partner',
      desc: 'Applies the Faded Glory visual screen filter.',
      sequence: ['Down', 'Down', 'Up', 'Right', 'Right', 'Up', 'Left', 'Left', 'Left', 'Right']
    },
    {
      id: 'cheat-f4',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Golden Hour',
      tag: 'Screen Filter \u2022 Unlock: Spend 4 hours holding hands',
      desc: 'Applies the Golden Hour sunset visual filter.',
      sequence: []
    },
    {
      id: 'cheat-f5',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Powdered Sugar',
      tag: 'Screen Filter \u2022 Unlock: Scan all space debris with WAiNK',
      desc: 'Applies the Powdered Sugar visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f6',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Pinhole',
      tag: 'Screen Filter \u2022 Unlock: Clear 25 gang operations with your partner',
      desc: 'Applies the Pinhole camera visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f7',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Neon Jungle',
      tag: 'Screen Filter \u2022 Unlock: Discover all 16 Girlypop Vehicles',
      desc: 'Applies the Neon Jungle visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f8',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Yesteryear',
      tag: 'Screen Filter \u2022 Unlock: Discover the Ridgeway',
      desc: 'Applies the retro Yesteryear visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f9',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Videotape',
      tag: 'Screen Filter \u2022 Unlock: Complete 50 activities with your partner',
      desc: 'Applies the VHS Videotape visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f10',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Dark Mirror',
      tag: 'Screen Filter \u2022 Unlock: Make $500,000 selling vehicles',
      desc: 'Applies the Dark Mirror visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f11',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Migraine',
      tag: 'Screen Filter \u2022 Unlock: Survive 6 minutes with a 6-star wanted level',
      desc: 'Applies the Migraine distortion visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f12',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Bubblegum',
      tag: 'Screen Filter \u2022 Unlock: Find all 24 collectible cards for the Vice City Flamingos',
      desc: 'Applies the Bubblegum pink visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f13',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Fast Forward',
      tag: 'Screen Filter \u2022 Unlock: Complete 50 meditations',
      desc: 'Applies the Fast Forward visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f14',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Fisheye',
      tag: 'Screen Filter \u2022 Unlock: Catch 100 fish',
      desc: 'Applies the Fisheye lens visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f15',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Pixel Art',
      tag: 'Screen Filter \u2022 Unlock: Make $250,000 selling collectibles',
      desc: 'Applies the retro 8-bit Pixel Art visual screen filter.',
      sequence: []
    },
    {
      id: 'cheat-f16',
      category: 'filters',
      categoryLabel: 'Screen Filters',
      title: 'Hellscape',
      tag: 'Screen Filter \u2022 Unlock: Steal 100 cop vehicles',
      desc: 'Applies the Hellscape visual screen filter.',
      sequence: []
    }
  ];

  let currentPlatform = 'all';
  let currentCheatCategory = 'all';

  function getUnlockedCheatsSet() {
    try {
      const arr = JSON.parse(localStorage.getItem('vch_cheats_unlocked') || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (e) {
      return new Set();
    }
  }

  function saveUnlockedCheatsSet(set) {
    try {
      localStorage.setItem('vch_cheats_unlocked', JSON.stringify(Array.from(set)));
    } catch (e) {}
  }

  function updateUnlockedCheatsCounter(set) {
    const el = document.getElementById('cheats-unlocked-counter');
    if (el) el.textContent = `${set.size} / ${cheatsData.length} Unlocked`;
  }

  const dpadIconMap = {
    Up: 'fa-arrow-up',
    Right: 'fa-arrow-right',
    Down: 'fa-arrow-down',
    Left: 'fa-arrow-left'
  };

  function renderPrefixBadges(platform) {
    const psBadge = `<span class="console-prefix ps-prefix"><i class="fa-brands fa-playstation"></i> PS5: Up (Phone) &rarr; Hold L1 + R1</span>`;
    const xbBadge = `<span class="console-prefix xb-prefix"><i class="fa-brands fa-xbox"></i> Xbox: Up (Phone) &rarr; Hold LB + RB</span>`;
    if (platform === 'ps5') return psBadge;
    if (platform === 'xbox') return xbBadge;
    return `${psBadge} ${xbBadge}`;
  }

  function renderCheats() {
    if (!cheatsGrid) return;
    const unlockedSet = getUnlockedCheatsSet();
    updateUnlockedCheatsCounter(unlockedSet);
    const query = (cheatSearchInput?.value || '').toLowerCase().trim();
    const filtered = cheatsData.filter(c => {
      const matchCat = currentCheatCategory === 'all' || c.category === currentCheatCategory;
      const codeStr = c.sequence.join(', ').toLowerCase();
      const matchQuery = !query ||
        c.title.toLowerCase().includes(query) ||
        c.desc.toLowerCase().includes(query) ||
        c.tag.toLowerCase().includes(query) ||
        codeStr.includes(query);
      return matchCat && matchQuery;
    });

    if (filtered.length === 0) {
      cheatsGrid.innerHTML = `
        <div class="widget-card" style="text-align: center; padding: 36px 20px;">
          <p style="color: var(--text-muted); margin-bottom: 6px;">No cheat codes matching "${escapeHtml(query)}".</p>
          <span style="font-size: 0.8rem; color: var(--text-dim);">Discovered a new D-pad code? Email info@vicecityhub.eu</span>
        </div>
      `;
      return;
    }

    cheatsGrid.innerHTML = filtered.map(c => {
      const isUnlocked = unlockedSet.has(c.id);
      const hasSequence = Array.isArray(c.sequence) && c.sequence.length > 0;
      const plainCode = hasSequence ? c.sequence.join(', ') : '';
      const dpadBadgesHtml = hasSequence
        ? c.sequence.map(dir => `
          <span class="dpad-badge dpad-${dir.toLowerCase()}">
            <i class="fa-solid ${dpadIconMap[dir] || 'fa-circle'}"></i> ${escapeHtml(dir)}
          </span>
        `).join('')
        : `<span class="cheat-unlock-tag" style="background: rgba(251, 191, 36, 0.12); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.3);"><i class="fa-solid fa-lock"></i> Unlock via In-Game Challenge (D-Pad Sequence TBD)</span>`;

      const copyBtnHtml = hasSequence
        ? `<button class="cheat-copy-btn btn-copy-cheat" data-code="${escapeHtml(plainCode)}" title="Copy D-Pad Sequence">
            <i class="fa-solid fa-copy"></i> <span>Copy</span>
          </button>`
        : '';

      return `
        <div class="cheat-row-card" data-cheat-id="${escapeHtml(c.id)}" style="${isUnlocked ? 'border-color: rgba(74, 222, 128, 0.35);' : ''}">
          <div class="cheat-row-info">
            <div class="cheat-row-title-line">
              <label class="cheat-unlock-check" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:0.74rem;color:${isUnlocked ? '#4ade80' : '#94a3b8'};font-weight:700;"><input type="checkbox" class="cheat-unlocked-cb" data-cheat-unlock="${escapeHtml(c.id)}" ${isUnlocked ? 'checked' : ''} aria-label="Mark ${escapeHtml(c.title)} as unlocked"><span>${isUnlocked ? 'Unlocked' : 'Mark Unlocked'}</span></label>
              <h3 class="cheat-row-title">${escapeHtml(c.title)}</h3>
              <span class="cheat-unlock-tag">${escapeHtml(c.tag)}</span>
            </div>
            <p class="cheat-row-desc">${escapeHtml(c.desc)}</p>
            <div class="cheat-prefix-row">
              ${renderPrefixBadges(currentPlatform)}
            </div>
          </div>

          <div class="cheat-row-sequence-box">
            <div class="dpad-sequence-wrap">
              ${dpadBadgesHtml}
            </div>
            ${copyBtnHtml}
          </div>
        </div>
      `;
    }).join('');
  }

  if (cheatsGrid) {
    renderCheats();

    if (cheatSearchInput) cheatSearchInput.addEventListener('input', debounce(renderCheats, 180));

    cheatsGrid.addEventListener('change', (e) => {
      const cb = e.target.closest('.cheat-unlocked-cb');
      if (!cb) return;
      const cid = cb.getAttribute('data-cheat-unlock');
      if (!cid) return;
      const set = getUnlockedCheatsSet();
      if (cb.checked) set.add(cid);
      else set.delete(cid);
      saveUnlockedCheatsSet(set);
      renderCheats();
    });

    document.addEventListener('click', (e) => {
      const catPill = e.target.closest('[data-cheat-cat]');
      if (catPill) {
        document.querySelectorAll('[data-cheat-cat]').forEach(p => p.classList.remove('active'));
        catPill.classList.add('active');
        currentCheatCategory = catPill.dataset.cheatCat || 'all';
        renderCheats();
        return;
      }

      const platPill = e.target.closest('[data-platform]');
      if (platPill) {
        document.querySelectorAll('[data-platform]').forEach(p => p.classList.remove('active'));
        platPill.classList.add('active');
        currentPlatform = platPill.dataset.platform || 'all';
        renderCheats();
        return;
      }
    });

    cheatsGrid.addEventListener('click', (e) => {
      const copyBtn = e.target.closest('.btn-copy-cheat');
      if (copyBtn) {
        const code = copyBtn.dataset.code;
        navigator.clipboard.writeText(code).then(() => {
          showToast('D-Pad sequence copied to clipboard!');
        });
      }
    });
  }

  function renderNavbarAuthUser(user) {
    if (!user || !user.username) return;
    const leftRailAuth = document.querySelector('.left-rail-auth-link');
    if (leftRailAuth) {
      leftRailAuth.href = 'profile.html';
      leftRailAuth.innerHTML = `<i class="fa-solid fa-circle-user"></i><span>@${escapeHtml(user.username)}</span>`;
    }
    const navRight = document.querySelector('.header-nav-right');
    if (navRight) {
      navRight.querySelectorAll('.nav-auth-link').forEach(el => el.remove());
      if (!navRight.querySelector('.nav-user-pill')) {
        const avatarSrc = user.avatar_url || 'assets/brand/favicon-64x64.webp';
        const pill = document.createElement('a');
        pill.href = 'profile.html';
        pill.className = 'nav-user-pill';
        pill.title = 'My Profile';
        pill.innerHTML = `
          <img src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(user.username)}" class="nav-user-avatar">
          <span class="nav-user-name">${escapeHtml(user.username)}</span>
        `;

        const settingsLink = document.createElement('a');
        settingsLink.href = 'settings.html';
        settingsLink.className = 'nav-settings-icon';
        settingsLink.title = 'Account Settings';
        settingsLink.setAttribute('aria-label', 'Account Settings');
        settingsLink.innerHTML = '<i class="fa-solid fa-gear"></i>';

        const mobileBtn = navRight.querySelector('.mobile-menu-btn');
        if (mobileBtn) {
          navRight.insertBefore(pill, mobileBtn);
          navRight.insertBefore(settingsLink, mobileBtn);
        } else {
          navRight.appendChild(pill);
          navRight.appendChild(settingsLink);
        }
      }

      if (user.role === 'admin' && !navRight.querySelector('.nav-admin-icon')) {
        const adminLink = document.createElement('a');
        adminLink.href = 'admin.html';
        adminLink.className = 'nav-settings-icon nav-admin-icon';
        adminLink.title = 'Admin Panel';
        adminLink.setAttribute('aria-label', 'Admin Panel');
        adminLink.innerHTML = '<i class="fa-solid fa-shield-halved" style="color: var(--accent-pink);"></i>';
        const mobileBtn = navRight.querySelector('.mobile-menu-btn');
        if (mobileBtn) {
          navRight.insertBefore(adminLink, mobileBtn);
        } else {
          navRight.appendChild(adminLink);
        }
      }
    }

    const postAuthorInput = document.getElementById('post-author-input');
    if (postAuthorInput && !postAuthorInput.value) {
      postAuthorInput.value = user.username;
    }
  }

  let hasCachedAuthUser = false;
  try {
    const cachedUser = JSON.parse(localStorage.getItem('vicecityhub_user') || 'null');
    if (cachedUser && cachedUser.username) {
      hasCachedAuthUser = true;
      renderNavbarAuthUser(cachedUser);
    }
  } catch (e) {}

  const authCheckPages = /\/(login|profile|post|admin|submit-discord)\.html$/i;
  if (hasCachedAuthUser || authCheckPages.test(window.location.pathname)) {
    fetch('/api/auth?action=me', { credentials: 'same-origin' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data && data.authenticated && data.user) {
          localStorage.setItem('vicecityhub_user', JSON.stringify(data.user));
          renderNavbarAuthUser(data.user);
        } else if (data && data.authenticated === false) {
          localStorage.removeItem('vicecityhub_user');
        }
      })
      .catch(() => {});
  }

  document.addEventListener('click', (e) => {
    const postLink = e.target.closest('a[href*="post.html"], a[href*="submit-discord.html"], a[href*="submit-tutorial.html"]');
    if (postLink) {
      const cached = localStorage.getItem('vicecityhub_user');
      if (!cached) {
        e.preventDefault();
        window.location.href = 'login.html?tab=signup';
        return;
      }
    }

    const mediaBox = e.target.closest('.post-media-container[data-full-img]');
    if (mediaBox) {
      const src = mediaBox.getAttribute('data-full-img');
      if (src && typeof window.openDiscordMediaViewer === 'function') {
        e.preventDefault();
        window.openDiscordMediaViewer(src);
      }
    }
  });

  window.openDiscordMediaViewer = function(imgSrc) {
    if (!imgSrc) return;
    let viewer = document.getElementById('discord-media-viewer');
    if (!viewer) {
      viewer = document.createElement('div');
      viewer.id = 'discord-media-viewer';
      viewer.className = 'discord-media-viewer';
      viewer.innerHTML = `
        <div class="discord-viewer-topbar">
          <span class="discord-viewer-hint">
            <i class="fa-solid fa-up-down-left-right" style="color: var(--accent-pink);"></i> Hold &amp; drag to pan &bull; Scroll or pinch to zoom
          </span>
          <div class="discord-viewer-controls">
            <button type="button" class="discord-viewer-btn" id="dv-zoom-out" title="Zoom Out" aria-label="Zoom Out"><i class="fa-solid fa-minus"></i></button>
            <button type="button" class="discord-viewer-btn" id="dv-zoom-reset" title="Reset Position" aria-label="Reset">100%</button>
            <button type="button" class="discord-viewer-btn" id="dv-zoom-in" title="Zoom In" aria-label="Zoom In"><i class="fa-solid fa-plus"></i></button>
            <button type="button" class="discord-viewer-btn dv-close" id="dv-close-btn" title="Close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
          </div>
        </div>
        <div class="discord-viewer-stage" id="dv-stage">
          <img id="dv-image" class="discord-viewer-img" src="" alt="Full Screen Preview" draggable="false">
        </div>
      `;
      document.body.appendChild(viewer);
    }

    const stage = document.getElementById('dv-stage');
    const img = document.getElementById('dv-image');
    const btnIn = document.getElementById('dv-zoom-in');
    const btnOut = document.getElementById('dv-zoom-out');
    const btnReset = document.getElementById('dv-zoom-reset');
    const btnClose = document.getElementById('dv-close-btn');

    let scale = 1;
    let posX = 0;
    let posY = 0;
    let isDragging = false;
    let startX = 0;
    let startY = 0;

    function updateTransform() {
      img.style.transform = `translate3d(${posX}px, ${posY}px, 0) scale(${scale})`;
      if (btnReset) btnReset.textContent = `${Math.round(scale * 100)}%`;
    }

    img.src = imgSrc;
    scale = 1;
    posX = 0;
    posY = 0;
    updateTransform();
    viewer.classList.add('open');

    function closeViewer() {
      viewer.classList.remove('open');
      img.src = '';
      window.onmousemove = null;
      window.onmouseup = null;
    }

    btnClose.onclick = closeViewer;
    btnIn.onclick = () => { scale = Math.min(5, scale + 0.3); updateTransform(); };
    btnOut.onclick = () => { scale = Math.max(0.5, scale - 0.3); updateTransform(); };
    btnReset.onclick = () => { scale = 1; posX = 0; posY = 0; updateTransform(); };

    stage.onmousedown = (e) => {
      if (e.target === stage && scale === 1 && posX === 0 && posY === 0) {
        closeViewer();
        return;
      }
      e.preventDefault();
      isDragging = true;
      startX = e.clientX - posX;
      startY = e.clientY - posY;
      img.style.cursor = 'grabbing';
    };

    window.onmousemove = (e) => {
      if (!isDragging || !viewer.classList.contains('open')) return;
      posX = e.clientX - startX;
      posY = e.clientY - startY;
      updateTransform();
    };

    window.onmouseup = () => {
      if (isDragging) {
        isDragging = false;
        img.style.cursor = 'grab';
      }
    };

    stage.onwheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.18 : -0.18;
      scale = Math.max(0.4, Math.min(5, scale + delta));
      updateTransform();
    };

    let pinchDist = 0;
    let pinchScale = 1;

    stage.ontouchstart = (e) => {
      if (e.touches.length === 1) {
        isDragging = true;
        startX = e.touches[0].clientX - posX;
        startY = e.touches[0].clientY - posY;
      } else if (e.touches.length === 2) {
        isDragging = false;
        pinchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        pinchScale = scale;
      }
    };

    stage.ontouchmove = (e) => {
      if (isDragging && e.touches.length === 1) {
        e.preventDefault();
        posX = e.touches[0].clientX - startX;
        posY = e.touches[0].clientY - startY;
        updateTransform();
      } else if (e.touches.length === 2 && pinchDist > 0) {
        e.preventDefault();
        const d = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        scale = Math.max(0.4, Math.min(5, pinchScale * (d / pinchDist)));
        updateTransform();
      }
    };

    stage.ontouchend = () => {
      isDragging = false;
      pinchDist = 0;
    };
  };

  window.openShareBottomPopup = function(shareUrl, shareTitle) {
    let sheet = document.getElementById('share-bottom-popup');
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.id = 'share-bottom-popup';
      sheet.className = 'share-bottom-popup';
      sheet.innerHTML = `
        <div class="share-popup-inner">
          <div class="share-popup-head">
            <span class="share-popup-copied">
              <i class="fa-solid fa-circle-check" style="color: #34d399;"></i> Link copied! Share on:
            </span>
            <button type="button" class="share-popup-close" id="btn-close-share-popup" aria-label="Close">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <div class="share-popup-links" id="share-popup-links"></div>
        </div>
      `;
      document.body.appendChild(sheet);
    }

    const linksBox = document.getElementById('share-popup-links');
    const closeBtn = document.getElementById('btn-close-share-popup');
    const encUrl = encodeURIComponent(shareUrl);
    const encText = encodeURIComponent(`${shareTitle} - ${shareUrl}`);
    const encTitle = encodeURIComponent(shareTitle);

    linksBox.innerHTML = `
      <a href="https://api.whatsapp.com/send?text=${encText}" target="_blank" rel="noopener noreferrer" class="share-platform-btn">
        <i class="fa-brands fa-whatsapp" style="color: #25d366;"></i> <span>WhatsApp</span>
      </a>
      <button type="button" class="share-platform-btn" id="share-btn-tiktok">
        <i class="fa-brands fa-tiktok" style="color: #ff0050;"></i> <span>TikTok</span>
      </button>
      <button type="button" class="share-platform-btn" id="share-btn-instagram">
        <i class="fa-brands fa-instagram" style="color: #e1306c;"></i> <span>Instagram</span>
      </button>
      <a href="https://x.com/intent/tweet?url=${encUrl}&text=${encTitle}" target="_blank" rel="noopener noreferrer" class="share-platform-btn">
        <i class="fa-brands fa-x-twitter"></i> <span>X / Twitter</span>
      </a>
      <a href="https://t.me/share/url?url=${encUrl}&text=${encTitle}" target="_blank" rel="noopener noreferrer" class="share-platform-btn">
        <i class="fa-brands fa-telegram" style="color: #24A1DE;"></i> <span>Telegram</span>
      </a>
      <button type="button" class="share-platform-btn" id="share-btn-discord">
        <i class="fa-brands fa-discord" style="color: #5865f2;"></i> <span>Discord</span>
      </button>
      <a href="mailto:?subject=${encTitle}&body=${encText}" class="share-platform-btn">
        <i class="fa-solid fa-envelope" style="color: var(--accent-pink);"></i> <span>Email</span>
      </a>
    `;

    const ttBtn = document.getElementById('share-btn-tiktok');
    if (ttBtn) {
      ttBtn.onclick = () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(`${shareTitle} ${shareUrl} #GTA6 #GTAVI #ViceCityHub`).catch(() => {});
        }
        if (navigator.share) {
          navigator.share({ title: shareTitle, text: `${shareTitle} #GTA6 #GTAVI #ViceCityHub`, url: shareUrl }).catch(() => {});
        } else {
          showToast('Link & tags copied for TikTok!');
          window.open('https://www.tiktok.com/', '_blank', 'noopener,noreferrer');
        }
      };
    }

    const igBtn = document.getElementById('share-btn-instagram');
    if (igBtn) {
      igBtn.onclick = () => {
        if (navigator.share) {
          navigator.share({ title: shareTitle, url: shareUrl }).catch(() => {});
        } else {
          window.open('https://www.instagram.com/', '_blank', 'noopener,noreferrer');
        }
      };
    }

    const dcBtn = document.getElementById('share-btn-discord');
    if (dcBtn) {
      dcBtn.onclick = () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(`${shareTitle} ${shareUrl}`).catch(() => {});
        }
        showToast('Formatted link copied for Discord!');
      };
    }

    if (closeBtn) {
      closeBtn.onclick = () => sheet.classList.remove('show');
    }

    sheet.classList.add('show');
    clearTimeout(window.__sharePopupTimer);
    window.__sharePopupTimer = setTimeout(() => {
      sheet.classList.remove('show');
    }, 9000);
  };

  window.openReportPostPopup = function(postId, postTitle) {
    if (!postId) return;
    if (!getCurrentUser()) {
      window.location.href = 'login.html?tab=signup';
      return;
    }
    const targetPost = posts.find(p => p.id === postId);
    const currentUser = getCurrentUser();
    if (targetPost && currentUser) {
      const isOwner = (
        (currentUser.id && targetPost.user_id && currentUser.id === targetPost.user_id) ||
        (currentUser.username && targetPost.username && currentUser.username.toLowerCase() === targetPost.username.toLowerCase()) ||
        (currentUser.username && targetPost.author && currentUser.username.toLowerCase() === targetPost.author.toLowerCase())
      );
      if (isOwner) {
        showToast('You cannot report your own post.');
        return;
      }
    }

    let sheet = document.getElementById('report-bottom-popup');
    if (!sheet) {
      sheet = document.createElement('div');
      sheet.id = 'report-bottom-popup';
      sheet.className = 'share-bottom-popup';
      sheet.innerHTML = `
        <div class="share-popup-inner">
          <div class="share-popup-head">
            <span class="share-popup-copied">
              <i class="fa-solid fa-flag" style="color: #f87171;"></i> Report Post to Moderators:
            </span>
            <button type="button" class="share-popup-close" id="btn-close-report-popup" aria-label="Close">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <div id="report-target-label" style="font-size: 0.78rem; color: var(--text-muted); margin-bottom: 10px;"></div>
          <div class="share-popup-links" id="report-reasons-box"></div>
        </div>
      `;
      document.body.appendChild(sheet);
    }

    const labelEl = document.getElementById('report-target-label');
    const reasonsBox = document.getElementById('report-reasons-box');
    const closeBtn = document.getElementById('btn-close-report-popup');
    if (labelEl) labelEl.textContent = `Select a reason for reporting "${postTitle.slice(0, 60)}":`;

    const reasons = [
      'Spam or Scam Link',
      'Fake Leak / Untagged Spoiler',
      'Harassment or Toxicity',
      'Inappropriate / NSFW Content'
    ];

    reasonsBox.innerHTML = reasons.map(r => `
      <button type="button" class="share-platform-btn" data-report-reason="${escapeHtml(r)}">
        <i class="fa-solid fa-triangle-exclamation" style="color: #f87171;"></i> <span>${escapeHtml(r)}</span>
      </button>
    `).join('');

    reasonsBox.onclick = async (ev) => {
      const btn = ev.target.closest('[data-report-reason]');
      if (!btn) return;
      const reason = btn.getAttribute('data-report-reason');
      sheet.classList.remove('show');
      try {
        const res = await fetch('/api/posts?action=report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ postId, reason })
        });
        const data = await res.json().catch(() => null);
        if (res.ok) {
          showToast('Report submitted to moderators. Thank you!');
        } else {
          showToast(data && data.error ? data.error : 'Could not submit report. Please try again later.');
        }
      } catch (e) {
        showToast('Network error while reporting post.');
      }
    };

    if (closeBtn) {
      closeBtn.onclick = () => sheet.classList.remove('show');
    }

    sheet.classList.add('show');
  };

});

(function initMedalGiveaway() {
  const DISMISS_KEY = 'vch_vistore_drop_seen_v1';

  function trackViStoreClick(sourcePath) {
    try {
      if (typeof window.vchTrack === 'function') {
        window.vchTrack('shop_popup_click', { destination: 'https://shop.vicecityhub.eu/', source_path: sourcePath, transport_type: 'beacon' });
      } else if (typeof window.gtag === 'function') {
        window.gtag('event', 'shop_popup_click', { destination: 'https://shop.vicecityhub.eu/', source_path: sourcePath, transport_type: 'beacon' });
      }
    } catch (e) {}
  }

  function ensureDropModal() {
    let backdrop = document.getElementById('vch-gw-backdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'vch-gw-backdrop';
    backdrop.className = 'vch-gw-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'vch-drop-title');
    backdrop.innerHTML = ''
      + '<div class="vch-drop-modal">'
      + '  <button type="button" class="vch-drop-close" id="vch-gw-close" aria-label="Close">&times;</button>'
      + '  <div class="vch-drop-bg" aria-hidden="true">'
      + '    <img src="/assets/images/plates/shop/hoodie-palmvi-black-front.webp" alt="" loading="lazy" decoding="async">'
      + '    <img src="/assets/images/plates/shop/tote-vicecity-black-front.webp" alt="" loading="lazy" decoding="async">'
      + '  </div>'
      + '  <div class="vch-drop-content">'
      + '    <img src="/assets/images/plates/shop/vistore-logo.webp" alt="ViStore" class="vch-drop-logo" width="104" height="30" decoding="async">'
      + '    <h2 class="vch-drop-title" id="vch-drop-title">We are dropping Vice City merch real soon</h2>'
      + '    <p class="vch-drop-sub">Redeem your discount code for the drop.</p>'
      + '    <a href="https://shop.vicecityhub.eu/" class="vch-drop-btn" id="vch-drop-cta">Claim Discount Code &rarr;</a>'
      + '  </div>'
      + '</div>';
    document.body.appendChild(backdrop);

    function closeModal() {
      backdrop.classList.remove('open');
      try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
    }

    const closeBtn = document.getElementById('vch-gw-close');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    const ctaBtn = document.getElementById('vch-drop-cta');
    if (ctaBtn) ctaBtn.addEventListener('click', () => {
      try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
      trackViStoreClick(window.location.pathname || '/');
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    return backdrop;
  }

  window.openViStoreDropModal = function() {
    const backdrop = ensureDropModal();
    if (backdrop) backdrop.classList.add('open');
  };

  function bindHomeViStoreCard() {
    const homeCta = document.getElementById('vch-home-vistore-cta');
    if (homeCta && !homeCta.dataset.vchBound) {
      homeCta.dataset.vchBound = '1';
      homeCta.addEventListener('click', () => {
        trackViStoreClick('/');
      });
    }
  }

  function bindBtcCopyButtons() {
    const VCH_CRYPTO = Object.freeze({
      btc: Object.freeze({
        label: 'BTC',
        name: 'Bitcoin',
        color: '#f7931a',
        btnBg: '#f7931a',
        btnFg: '#0d1117',
        glow: 'rgba(247,147,26,0.28)',
        border: 'rgba(247,147,26,0.34)',
        addr: 'bc1qqeq04rs2r6s9deacvt7a9magm5zdd2me2twhke',
        svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1.9 14.3v1.5h-1.2v-1.5h-1v1.5h-1.2v-1.5H8.7v-1.3h.9c.3 0 .4-.1.4-.4V9.4c0-.3-.1-.4-.4-.4h-.9V7.7h1.8V6.2h1.2v1.5h1V6.2h1.2v1.5c1.5.2 2.4.9 2.4 2.1 0 .9-.5 1.5-1.3 1.8 1 .3 1.6 1 1.6 2 0 1.5-1 2.4-2.7 2.7zm-.6-7.3h-1.6v2.3h1.6c.8 0 1.3-.4 1.3-1.1 0-.8-.5-1.2-1.3-1.2zm.3 3.4h-1.9v2.5h1.9c.9 0 1.5-.4 1.5-1.2 0-.9-.6-1.3-1.5-1.3z"/></svg>'
      }),
      eth: Object.freeze({
        label: 'ETH',
        name: 'Ethereum',
        color: '#8fa8ff',
        btnBg: '#8fa8ff',
        btnFg: '#0d1117',
        glow: 'rgba(143,168,255,0.28)',
        border: 'rgba(143,168,255,0.34)',
        addr: '0xF31445Df8F520849a02D04ba0E0FE431Dc58CA76',
        svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2 5.8 12.2 12 15.9l6.2-3.7L12 2zm0 15.2L5.8 13.5 12 22l6.2-8.5L12 17.2z"/></svg>'
      }),
      sol: Object.freeze({
        label: 'SOL',
        name: 'Solana',
        color: '#14f195',
        btnBg: '#14f195',
        btnFg: '#0d1117',
        glow: 'rgba(20,241,149,0.26)',
        border: 'rgba(20,241,149,0.34)',
        addr: 'F8zmhRgqnRMGczk18P8UMujAk5SA5YVx2YQHguesguoj',
        svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M5.2 16.5a.8.8 0 0 1 .6-.3h13.5c.4 0 .6.4.3.7l-2.3 2.3a.8.8 0 0 1-.6.3H3.2c-.4 0-.6-.4-.3-.7l2.3-2.3zm0-11.7a.8.8 0 0 1 .6-.3h13.5c.4 0 .6.4.3.7l-2.3 2.3a.8.8 0 0 1-.6.3H3.2c-.4 0-.6-.4-.3-.7l2.3-2.3zm13.5 5.8a.8.8 0 0 1 .6.3l.3.3c.3.3.1.7-.3.7H5.8a.8.8 0 0 1-.6-.3l-2.3-2.3c-.3-.3-.1-.7.3-.7h15.5z"/></svg>'
      }),
      xmr: Object.freeze({
        label: 'XMR',
        name: 'Monero',
        color: '#ff7a29',
        btnBg: '#ff7a29',
        btnFg: '#0d1117',
        glow: 'rgba(255,122,41,0.28)',
        border: 'rgba(255,122,41,0.34)',
        addr: '45M28i7KoysQVYpojVFzeLfES1VXTQkohhAwvTDi8pW3Go1GWHwrjpr8c8KaFer3phEXzw88DK26BhQBuMJ8J9vWUs9yFSe',
        svg: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-5.4 13.5H4.8a7.8 7.8 0 0 1-.6-3.5A7.8 7.8 0 0 1 12 4.2a7.8 7.8 0 0 1 7.8 7.8c0 1.2-.2 2.4-.6 3.5h-1.8V8.8L12 14.2 6.6 8.8v6.7zm2.2 0v-3.5l3.2 3.2 3.2-3.2v3.5h2.6A7.8 7.8 0 0 1 12 19.8a7.8 7.8 0 0 1-5.8-2.6h2.6v-1.7z"/></svg>'
      })
    });

    if (!document.getElementById('vch-crypto-css')) {
      const st = document.createElement('style');
      st.id = 'vch-crypto-css';
      st.textContent = [
        '[data-crypto-box]{transition:border-color .22s ease,box-shadow .22s ease;}',
        '[data-crypto-tab]{display:inline-flex;align-items:center;gap:5px;transition:transform .16s ease,background-color .18s ease,border-color .18s ease,box-shadow .18s ease,color .18s ease;}',
        '[data-crypto-tab]:hover{transform:translateY(-1px);border-color:rgba(255,255,255,0.32)!important;}',
        '[data-crypto-tab]:active{transform:scale(0.96);}',
        '[data-copy-btc]{display:inline-flex;align-items:center;gap:6px;transition:transform .16s ease,background-color .18s ease,box-shadow .18s ease,filter .18s ease;}',
        '[data-copy-btc]:hover{transform:translateY(-1px);filter:brightness(1.06);}',
        '[data-copy-btc]:active{transform:scale(0.96);}',
        '.vch-crypto-icon-badge{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:8px;transition:transform .2s cubic-bezier(.22,1,.36,1),background-color .2s ease,color .2s ease;}',
        '.vch-crypto-pop{transform:scale(1.12);}',
        '@keyframes vchAddrFade{from{opacity:.35;transform:translateY(2px);}to{opacity:1;transform:translateY(0);}}',
        '.vch-addr-swap{animation:vchAddrFade .2s ease;}'
      ].join('');
      document.head.appendChild(st);
    }

    function applyCoinState(box, key, animate) {
      const entry = Object.prototype.hasOwnProperty.call(VCH_CRYPTO, key) ? VCH_CRYPTO[key] : VCH_CRYPTO.btc;
      box.setAttribute('data-active-crypto', key);
      box.style.borderColor = entry.border;
      box.style.boxShadow = '0 6px 22px -12px ' + entry.glow;

      let badge = box.querySelector('.vch-crypto-icon-badge');
      if (!badge) {
        const legacyIcon = box.querySelector('.fa-bitcoin');
        if (legacyIcon) {
          badge = document.createElement('span');
          badge.className = 'vch-crypto-icon-badge';
          legacyIcon.replaceWith(badge);
        }
      }
      if (badge) {
        badge.innerHTML = entry.svg;
        badge.style.backgroundColor = entry.glow;
        badge.style.color = entry.color;
        if (animate) {
          badge.classList.add('vch-crypto-pop');
          setTimeout(() => { badge.classList.remove('vch-crypto-pop'); }, 200);
        }
      }

      box.querySelectorAll('[data-crypto-tab]').forEach((b) => {
        const k = String(b.getAttribute('data-crypto-tab') || '').toLowerCase();
        const c = VCH_CRYPTO[k];
        if (!c) return;
        const active = k === key;
        if (!b.dataset.vchIconReady) {
          b.dataset.vchIconReady = '1';
          b.innerHTML = c.svg.replace('width="16" height="16"', 'width="13" height="13"') + '<span>' + c.label + '</span>';
        }
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
        b.style.background = active ? c.btnBg : '#0d1117';
        b.style.color = active ? c.btnFg : '#e2e8f0';
        b.style.borderColor = active ? c.btnBg : 'rgba(255,255,255,0.14)';
        b.style.boxShadow = active ? ('0 0 12px ' + c.glow) : 'none';
      });

      const codeEl = box.querySelector('[data-crypto-addr]');
      if (codeEl) {
        codeEl.textContent = entry.addr;
        if (animate) {
          codeEl.classList.remove('vch-addr-swap');
          void codeEl.offsetWidth;
          codeEl.classList.add('vch-addr-swap');
        }
      }

      const copyBtn = box.querySelector('[data-copy-btc]');
      if (copyBtn) {
        const nextLbl = 'Copy ' + entry.label;
        copyBtn.setAttribute('data-label', nextLbl);
        copyBtn.textContent = nextLbl;
        copyBtn.style.background = entry.btnBg;
        copyBtn.style.color = entry.btnFg;
        copyBtn.style.boxShadow = '0 0 12px ' + entry.glow;
      }
    }

    document.querySelectorAll('[data-crypto-box]').forEach((box) => {
      applyCoinState(box, box.getAttribute('data-active-crypto') || 'btc', false);
    });

    if (window.__vchCryptoBound) return;
    window.__vchCryptoBound = true;

    document.addEventListener('click', (e) => {
      const tab = e.target && e.target.closest ? e.target.closest('[data-crypto-tab]') : null;
      if (tab) {
        const key = String(tab.getAttribute('data-crypto-tab') || '').toLowerCase();
        if (!Object.prototype.hasOwnProperty.call(VCH_CRYPTO, key)) return;
        const box = tab.closest('[data-crypto-box]');
        if (!box) return;
        applyCoinState(box, key, true);
        return;
      }
      const btn = e.target && e.target.closest ? e.target.closest('[data-copy-btc]') : null;
      if (!btn) return;
      const box = btn.closest('[data-crypto-box]');
      const key = (box && box.getAttribute('data-active-crypto')) || 'btc';
      const entry = Object.prototype.hasOwnProperty.call(VCH_CRYPTO, key) ? VCH_CRYPTO[key] : VCH_CRYPTO.btc;
      const done = () => {
        const prev = btn.getAttribute('data-label') || ('Copy ' + entry.label);
        btn.setAttribute('data-label', prev);
        btn.textContent = 'Copied ' + entry.label + '!';
        btn.style.background = '#4ade80';
        btn.style.color = '#0d1117';
        btn.style.boxShadow = '0 0 14px rgba(74,222,128,0.35)';
        setTimeout(() => {
          btn.textContent = prev;
          btn.style.background = entry.btnBg;
          btn.style.color = entry.btnFg;
          btn.style.boxShadow = '0 0 12px ' + entry.glow;
        }, 2000);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(entry.addr).then(done).catch(() => {});
      } else {
        try {
          const ta = document.createElement('textarea');
          ta.value = entry.addr;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          done();
        } catch (err) {}
      }
    });
  }

  function mountGiveaway() {
    bindHomeViStoreCard();
    bindBtcCopyButtons();
    const p = (window.location.pathname || '/').toLowerCase();
    if (/\/(admin|guesser-admin|login|hp|403|404|embed|privacy|terms|cookies|dsa|giveaway)/.test(p)) return;
    if (document.getElementById('vch-gw-ticker')) return;

    const ticker = document.createElement('div');
    ticker.id = 'vch-gw-ticker';
    ticker.className = 'vch-gw-ticker';
    ticker.setAttribute('role', 'link');
    ticker.setAttribute('tabindex', '0');
    ticker.setAttribute('aria-label', 'Open $150 GTA Edit Giveaway page');
    ticker.innerHTML = '<div class="vch-gw-mini"><span class="vch-gw-money">$150 Giveaway</span><span>Sponsored by <span class="vch-gw-accent">Medal.tv</span></span><i class="fa-solid fa-chevron-right vch-gw-arrow"></i></div>';
    document.body.prepend(ticker);
    document.body.classList.add('has-vch-gw-bar');

    ticker.addEventListener('click', () => { window.location.href = '/giveaway'; });
    ticker.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        window.location.href = '/giveaway';
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountGiveaway);
  } else {
    mountGiveaway();
  }
})();
