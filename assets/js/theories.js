(() => {
  'use strict';

  const MAX_IMG_BYTES = 5 * 1024 * 1024;
  const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const CHUNK_RAW_BYTES = 360000;

  let currentUser = null;
  const state = {
    game: 'all',
    tag: 'all',
    evidence: 'all',
    sort: 'hot',
    q: '',
    offset: 0,
    limit: 20,
    total: 0,
    loading: false,
    uploading: false,
    uploadedMediaUrl: '',
    replyParentId: null
  };

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'className') node.className = v;
        else if (k === 'text') node.textContent = String(v);
        else node.setAttribute(k, String(v));
      }
    }
    if (children) {
      for (const child of children) {
        if (!child) continue;
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    }
    return node;
  }

  function formatDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Recent';
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function safeAvatar(raw) {
    const s = String(raw || '').trim();
    if (/^\/assets\/[a-zA-Z0-9/_.-]+$/.test(s) && !s.includes('..')) return s;
    if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 135000) return s;
    return '/assets/brand/favicon-64x64.webp';
  }

  function safeMediaUrl(raw) {
    const s = String(raw || '').trim();
    return /^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(s) ? s : '';
  }

  async function fetchAuthUser() {
    try {
      const res = await fetch('/api/auth?action=me', { credentials: 'same-origin' });
      const data = await res.json();
      if (data && data.authenticated && data.user) {
        currentUser = data.user;
      } else {
        currentUser = null;
      }
    } catch (e) {
      currentUser = null;
    }
    updateAuthStrip();
    updateDetailAuthNotice();
  }

  function updateDetailAuthNotice() {
    const wrap = document.getElementById('th-reply-composer-wrap');
    if (!wrap) return;
    let notice = document.getElementById('th-guest-reply-notice');
    if (!currentUser) {
      if (!notice) {
        notice = el('div', { id: 'th-guest-reply-notice', className: 'th-auth-strip', style: 'margin-bottom:12px;' }, [
          el('span', { text: 'Log in or sign up free to reply or like comments.' }),
          el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
            el('a', { href: '/login?tab=signup', className: 'th-btn-primary', text: 'Sign Up Free' }),
            el('a', { href: '/login', className: 'th-btn-secondary', text: 'Log In' })
          ])
        ]);
        wrap.insertBefore(notice, wrap.firstChild);
      }
    } else if (notice) {
      notice.remove();
    }
  }

  function updateAuthStrip() {
    const strip = document.getElementById('th-auth-strip');
    if (!strip) return;
    strip.textContent = '';
    if (currentUser) {
      const left = el('span', null, [
        'Signed in as ',
        el('strong', { text: '@' + currentUser.username }),
        ' - you can publish theories, upload photos (up to 5 MB), like, and reply.'
      ]);
      const btn = el('button', { type: 'button', className: 'th-btn-primary', id: 'th-open-composer-inline' }, [
        el('i', { className: 'fa-solid fa-plus' }),
        ' New Theory'
      ]);
      btn.addEventListener('click', openComposerModal);
      strip.appendChild(left);
      strip.appendChild(btn);
    } else {
      const left = el('span', { text: 'Log in or create a free ViceCityHub account to post GTA 6 & GTA 7 theories, attach screenshots, like, and join threads.' });
      const actions = el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, [
        el('a', { href: '/login?tab=signup', className: 'th-btn-primary', text: 'Sign Up Free' }),
        el('a', { href: '/login', className: 'th-btn-secondary', text: 'Log In' })
      ]);
      strip.appendChild(left);
      strip.appendChild(actions);
    }
  }

  function requireLoginToast(msg) {
    if (currentUser) return true;
    const go = window.confirm((msg || 'You need a free ViceCityHub account for this action.') + '\n\nGo to Login / Sign Up now?');
    if (go) window.location.href = '/login';
    return false;
  }

  async function apiPost(action, payload) {
    const res = await fetch('/api/theories?action=' + encodeURIComponent(action), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Request failed (' + res.status + ').');
    }
    return data;
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  async function stripExifAndPrepareImage(file) {
    if (!ALLOWED_MIMES.has(file.type)) {
      throw new Error('Only JPG, PNG, WebP, or GIF photos are supported.');
    }
    if (file.size > MAX_IMG_BYTES) {
      throw new Error('Photo exceeds the 5 MB maximum limit.');
    }
    if (file.type === 'image/gif') {
      const buf = await file.arrayBuffer();
      return { bytes: new Uint8Array(buf), mime: 'image/gif' };
    }
    const bitmap = await createImageBitmap(file);
    const maxW = 1600;
    const scale = bitmap.width > maxW ? (maxW / bitmap.width) : 1;
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (typeof bitmap.close === 'function') bitmap.close();

    let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
    let outMime = 'image/webp';
    if (!blob || blob.type !== 'image/webp') {
      blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
      outMime = 'image/jpeg';
    }
    if (!blob || blob.size > MAX_IMG_BYTES) {
      throw new Error('Processed image is still larger than 5 MB. Please choose a smaller photo.');
    }
    const buf = await blob.arrayBuffer();
    return { bytes: new Uint8Array(buf), mime: outMime };
  }

  async function uploadPhoto(file, onProgress) {
    if (onProgress) onProgress('Cleaning metadata & optimizing photo...');
    const { bytes, mime } = await stripExifAndPrepareImage(file);
    const totalChunks = Math.max(1, Math.ceil(bytes.length / CHUNK_RAW_BYTES));
    const firstSlice = bytes.subarray(0, Math.min(bytes.length, CHUNK_RAW_BYTES));

    if (onProgress) onProgress('Uploading photo (1/' + totalChunks + ')...');
    const initRes = await fetch('/api/media?action=init', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mime_type: mime,
        total_bytes: bytes.length,
        total_chunks: totalChunks,
        data_b64: bytesToBase64(firstSlice)
      })
    });
    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !initData.media_id || !initData.media_url) {
      throw new Error(initData.error || 'Failed to upload photo.');
    }

    for (let idx = 1; idx < totalChunks; idx++) {
      if (onProgress) onProgress('Uploading photo (' + (idx + 1) + '/' + totalChunks + ')...');
      const start = idx * CHUNK_RAW_BYTES;
      const slice = bytes.subarray(start, Math.min(bytes.length, start + CHUNK_RAW_BYTES));
      const chRes = await fetch('/api/media?action=chunk', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          media_id: initData.media_id,
          chunk_index: idx,
          data_b64: bytesToBase64(slice)
        })
      });
      const chData = await chRes.json().catch(() => ({}));
      if (!chRes.ok) {
        throw new Error(chData.error || 'Failed while uploading photo chunk.');
      }
    }

    return initData.media_url;
  }

  function buildThreadCard(t) {
    const profileHref = '/profile?u=' + encodeURIComponent(t.username);
    const pfpLink = el('a', {
      href: profileHref,
      className: 'th-card-pfp-link',
      'aria-label': t.author + ' profile'
    }, [
      el('img', {
        src: safeAvatar(t.avatar),
        alt: t.author,
        className: 'th-card-pfp',
        width: 42,
        height: 42,
        loading: 'lazy',
        decoding: 'async'
      })
    ]);

    const metaItems = [
      el('a', { href: profileHref, className: 'th-author-link', text: t.author })
    ];
    if (t.badge === 'Official') {
      metaItems.push(el('span', { className: 'th-badge-official', text: 'Official' }));
    }
    metaItems.push(
      el('span', { text: '·' }),
      el('time', { datetime: t.createdAt, text: formatDate(t.createdAt) })
    );

    const safeGame = String(t.game || '').replace(/[^a-z0-9_-]/gi, '');
    const safeTag = String(t.tag || '').replace(/[^a-z0-9_-]/gi, '');
    const safeEv = String(t.evidence || '').replace(/[^a-z0-9_-]/gi, '');
    const pills = [
      el('span', { className: 'th-game-pill th-game-pill--' + safeGame, text: t.gameLabel }),
      el('span', { className: 'th-tag-pill th-tag-pill--' + safeTag, text: t.tagLabel }),
      el('span', { className: 'th-ev-pill th-ev-pill--' + safeEv, text: t.evidenceLabel })
    ];
    if (t.pinned) {
      pills.unshift(el('span', { className: 'th-pin-pill', text: 'Pinned' }));
    }

    const threadUrl = '/theories/' + encodeURIComponent(t.slug);
    const mainChildren = [
      el('div', { className: 'th-card-meta-head' }, metaItems),
      el('div', { className: 'th-pill-row' }, pills),
      el('h2', { className: 'th-card-title' }, [
        el('a', { href: threadUrl, text: t.title })
      ]),
      el('p', { className: 'th-card-excerpt', text: t.content })
    ];

    const imgUrl = safeMediaUrl(t.mediaUrl);
    if (imgUrl) {
      mainChildren.push(
        el('a', { href: threadUrl }, [
          el('img', {
            src: imgUrl,
            alt: t.title,
            className: 'th-card-thumb',
            loading: 'lazy',
            decoding: 'async'
          })
        ])
      );
    }

    const likeBtn = el('button', {
      type: 'button',
      className: 'th-foot-like-btn' + (t.isLiked ? ' is-liked' : ''),
      'data-like-target': 'thread',
      'data-target-id': t.id,
      'aria-pressed': t.isLiked ? 'true' : 'false',
      'aria-label': 'Like theory'
    }, [
      el('i', { className: 'fa-solid fa-heart' }),
      el('span', { 'data-like-count': '1', text: t.likes })
    ]);

    const footItems = [
      likeBtn,
      el('a', { href: threadUrl + '#comments', className: 'th-foot-link' }, [
        el('i', { className: 'fa-regular fa-comment' }),
        ' ' + t.commentsCount + (t.commentsCount === 1 ? ' Reply' : ' Replies')
      ])
    ];
    mainChildren.push(el('div', { className: 'th-card-foot' }, footItems));

    return el('article', { className: 'th-card', 'data-thread-id': t.id }, [
      el('div', { className: 'th-avatar-col' }, [pfpLink]),
      el('div', { className: 'th-card-main' }, mainChildren)
    ]);
  }

  async function loadThreads(append) {
    const listEl = document.getElementById('th-list');
    const loadMoreBtn = document.getElementById('th-load-more');
    const countEl = document.getElementById('th-total-count');
    if (!listEl || state.loading) return;
    state.loading = true;
    if (!append) {
      state.offset = 0;
      listEl.textContent = '';
      listEl.appendChild(el('div', { className: 'th-empty-state', text: 'Loading community theories...' }));
    }

    try {
      const qs = new URLSearchParams({
        game: state.game,
        tag: state.tag,
        evidence: state.evidence,
        sort: state.sort,
        limit: String(state.limit),
        offset: String(state.offset)
      });
      if (state.q.length >= 2) qs.set('q', state.q);
      const res = await fetch('/api/theories?' + qs.toString(), { credentials: 'same-origin' });
      const data = await res.json();
      if (!append) listEl.textContent = '';

      const items = Array.isArray(data.threads) ? data.threads : [];
      state.total = Number(data.total || 0);
      if (countEl) countEl.textContent = String(state.total);

      if (items.length === 0 && !append) {
        listEl.appendChild(el('div', { className: 'th-empty-state', text: 'No theories match these filters yet. Start the first thread!' }));
      } else {
        for (const item of items) {
          listEl.appendChild(buildThreadCard(item));
        }
        state.offset += items.length;
      }

      if (loadMoreBtn) {
        loadMoreBtn.hidden = state.offset >= state.total;
      }
    } catch (e) {
      if (!append) {
        listEl.textContent = '';
        listEl.appendChild(el('div', { className: 'th-empty-state', text: 'Could not load theories right now. Please refresh.' }));
      }
    } finally {
      state.loading = false;
    }
  }

  function openComposerModal() {
    if (!requireLoginToast('Log in or create a free account to post a theory thread.')) return;
    const modal = document.getElementById('th-composer-modal');
    if (modal) {
      modal.hidden = false;
      const titleInput = document.getElementById('th-new-title');
      if (titleInput) titleInput.focus();
    }
  }

  function closeComposerModal() {
    const modal = document.getElementById('th-composer-modal');
    if (modal) modal.hidden = true;
  }

  function buildCommentNode(c, isReply) {
    const bodyEl = el('div', { className: 'th-comment-body' });
    String(c.content || '').split(/\n{2,}/).filter(Boolean).forEach((para) => {
      bodyEl.appendChild(el('p', { text: para.trim() }));
    });

    const likeBtn = el('button', {
      type: 'button',
      className: 'th-action-btn' + (c.isLiked ? ' is-liked' : ''),
      'data-like-target': 'comment',
      'data-target-id': c.id,
      'aria-pressed': c.isLiked ? 'true' : 'false'
    }, [
      el('i', { className: 'fa-solid fa-heart' }),
      ' ',
      el('span', { 'data-like-count': '1', text: c.likes || 0 })
    ]);

    const replyBtn = el('button', {
      type: 'button',
      className: 'th-action-btn',
      'data-reply-btn': isReply && c.parentId ? c.parentId : c.id,
      'data-reply-user': c.author
    }, [
      el('i', { className: 'fa-solid fa-reply' }),
      ' Reply'
    ]);

    const reportBtn = el('button', {
      type: 'button',
      className: 'th-action-btn',
      'data-report-target': 'comment',
      'data-target-id': c.id
    }, [
      el('i', { className: 'fa-regular fa-flag' }),
      ' Report'
    ]);

    const actionChildren = [likeBtn, replyBtn, reportBtn];
    if (c.canDelete) {
      actionChildren.push(
        el('button', {
          type: 'button',
          className: 'th-action-btn th-action-btn--danger',
          'data-delete-target': 'comment',
          'data-target-id': c.id
        }, [
          el('i', { className: 'fa-regular fa-trash-can' }),
          ' Delete'
        ])
      );
    }

    const headChildren = [
      el('a', { href: '/profile?u=' + encodeURIComponent(c.username), className: 'th-author-link' }, [
        el('img', { src: safeAvatar(c.avatar), alt: c.author, className: 'th-avatar', width: 26, height: 26, loading: 'lazy' }),
        el('span', { className: 'th-author-name', text: c.author })
      ])
    ];
    if (c.badge === 'Official') {
      headChildren.push(el('span', { className: 'th-badge-official', text: 'Official' }));
    }
    headChildren.push(el('time', { className: 'th-time', datetime: c.createdAt, text: formatDate(c.createdAt) }));

    return el('article', {
      className: 'th-comment' + (isReply ? ' th-comment--reply' : ''),
      'data-comment-id': c.id
    }, [
      el('div', { className: 'th-comment-head' }, headChildren),
      bodyEl,
      el('div', { className: 'th-comment-actions' }, actionChildren)
    ]);
  }

  function setupGlobalClicks() {
    document.addEventListener('click', async (e) => {
      const target = e.target;
      if (!target || !target.closest) return;

      const likeBtn = target.closest('[data-like-target]');
      if (likeBtn) {
        if (!requireLoginToast('Log in to like theories and comments.')) return;
        const targetType = likeBtn.getAttribute('data-like-target');
        const targetId = likeBtn.getAttribute('data-target-id');
        if (!targetType || !targetId || likeBtn.disabled) return;
        likeBtn.disabled = true;
        try {
          const data = await apiPost('like', { targetType, targetId });
          likeBtn.classList.toggle('is-liked', Boolean(data.isLiked));
          likeBtn.setAttribute('aria-pressed', data.isLiked ? 'true' : 'false');
          const cnt = likeBtn.querySelector('[data-like-count]');
          if (cnt) cnt.textContent = String(data.likes);
        } catch (err) {
          window.alert(err.message);
        } finally {
          likeBtn.disabled = false;
        }
        return;
      }

      const replyBtn = target.closest('[data-reply-btn]');
      if (replyBtn) {
        if (!requireLoginToast('Log in to reply to comments.')) return;
        state.replyParentId = replyBtn.getAttribute('data-reply-btn');
        const user = replyBtn.getAttribute('data-reply-user') || 'member';
        const banner = document.getElementById('th-replying-banner');
        const userSpan = document.getElementById('th-replying-user');
        const input = document.getElementById('th-comment-input');
        if (banner && userSpan) {
          userSpan.textContent = '@' + user;
          banner.hidden = false;
        }
        if (input) {
          input.focus();
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }

      const delBtn = target.closest('[data-delete-target]');
      if (delBtn) {
        if (!requireLoginToast('Log in first.')) return;
        const targetType = delBtn.getAttribute('data-delete-target');
        const targetId = delBtn.getAttribute('data-target-id');
        if (!window.confirm('Delete this ' + targetType + ' permanently?')) return;
        delBtn.disabled = true;
        try {
          const delRes = await apiPost('delete', { targetType, targetId });
          if (targetType === 'thread') {
            window.location.href = '/theories';
          } else {
            const card = delBtn.closest('[data-comment-id]');
            if (card) card.remove();
            if (typeof delRes.commentsCount === 'number') {
              setCommentCount(delRes.commentsCount);
            } else {
              bumpCommentCount(-1);
            }
          }
        } catch (err) {
          window.alert(err.message);
          delBtn.disabled = false;
        }
        return;
      }

      const reportBtn = target.closest('[data-report-target]');
      if (reportBtn) {
        if (!requireLoginToast('Log in to submit a moderation report.')) return;
        const targetType = reportBtn.getAttribute('data-report-target');
        const targetId = reportBtn.getAttribute('data-target-id');
        const reason = window.prompt('Reason for report? Type one of: spam, harassment, misinformation, nsfw, copyright, other', 'spam');
        if (!reason) return;
        try {
          const data = await apiPost('report', { targetType, targetId, reason: reason.trim().toLowerCase() });
          window.alert(data.message || 'Report submitted.');
        } catch (err) {
          window.alert(err.message);
        }
        return;
      }

      const zoomImg = target.closest('.th-detail-img');
      if (zoomImg) {
        const lb = el('div', { className: 'th-lightbox', role: 'dialog', 'aria-label': 'Image Preview' }, [
          el('img', { src: zoomImg.src, alt: zoomImg.alt || 'Theory photo' })
        ]);
        lb.addEventListener('click', () => lb.remove());
        document.body.appendChild(lb);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const lb = document.querySelector('.th-lightbox');
      if (lb) {
        lb.remove();
        return;
      }
      const modal = document.getElementById('th-composer-modal');
      if (modal && !modal.hidden) closeComposerModal();
    });
  }

  function setCommentCount(val) {
    const safe = String(Math.max(0, Number(val) || 0));
    const a = document.getElementById('th-comment-total');
    const b = document.getElementById('th-comment-heading-count');
    if (a) a.textContent = safe;
    if (b) b.textContent = safe;
  }

  function bumpCommentCount(delta) {
    const a = document.getElementById('th-comment-total');
    const b = document.getElementById('th-comment-heading-count');
    if (a) a.textContent = String(Math.max(0, (parseInt(a.textContent, 10) || 0) + delta));
    if (b) b.textContent = String(Math.max(0, (parseInt(b.textContent, 10) || 0) + delta));
  }

  function initHubPage() {
    document.querySelectorAll('[data-filter-game]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-filter-game]').forEach((x) => x.classList.remove('is-active'));
        btn.classList.add('is-active');
        state.game = btn.getAttribute('data-filter-game') || 'all';
        loadThreads(false);
      });
    });

    document.querySelectorAll('[data-filter-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-filter-tag]').forEach((x) => x.classList.remove('is-active'));
        btn.classList.add('is-active');
        state.tag = btn.getAttribute('data-filter-tag') || 'all';
        loadThreads(false);
      });
    });

    const evSel = document.getElementById('th-evidence-select');
    if (evSel) {
      evSel.addEventListener('change', () => {
        state.evidence = evSel.value || 'all';
        loadThreads(false);
      });
    }

    const sortSel = document.getElementById('th-sort-select');
    if (sortSel) {
      sortSel.addEventListener('change', () => {
        state.sort = sortSel.value || 'hot';
        loadThreads(false);
      });
    }

    const searchInput = document.getElementById('th-search-input');
    if (searchInput) {
      let timer = null;
      searchInput.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          state.q = searchInput.value.trim();
          loadThreads(false);
        }, 260);
      });
    }

    const loadMoreBtn = document.getElementById('th-load-more');
    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', () => loadThreads(true));
    }

    const openBtn = document.getElementById('th-open-composer');
    if (openBtn) openBtn.addEventListener('click', openComposerModal);

    const sideNewBtn = document.getElementById('th-side-new-btn');
    if (sideNewBtn) {
      sideNewBtn.addEventListener('click', (e) => {
        e.preventDefault();
        openComposerModal();
      });
    }

    const closeBtn = document.getElementById('th-close-composer');
    if (closeBtn) closeBtn.addEventListener('click', closeComposerModal);

    const modal = document.getElementById('th-composer-modal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeComposerModal();
      });
    }

    const titleEl = document.getElementById('th-new-title');
    const titleCount = document.getElementById('th-title-count');
    if (titleEl && titleCount) {
      titleEl.addEventListener('input', () => {
        titleCount.textContent = titleEl.value.length + '/140';
      });
    }

    const bodyEl = document.getElementById('th-new-content');
    const bodyCount = document.getElementById('th-body-count');
    if (bodyEl && bodyCount) {
      bodyEl.addEventListener('input', () => {
        bodyCount.textContent = bodyEl.value.length + '/5000';
      });
    }

    const fileInput = document.getElementById('th-photo-input');
    const uploadStatus = document.getElementById('th-upload-status');
    const previewImg = document.getElementById('th-upload-preview');
    const clearPhotoBtn = document.getElementById('th-clear-photo');
    const submitBtn = document.getElementById('th-create-submit');

    if (clearPhotoBtn) {
      clearPhotoBtn.addEventListener('click', () => {
        state.uploadedMediaUrl = '';
        if (fileInput) fileInput.value = '';
        if (previewImg) {
          previewImg.hidden = true;
          previewImg.removeAttribute('src');
        }
        clearPhotoBtn.hidden = true;
        if (uploadStatus) {
          uploadStatus.textContent = 'Optional: JPG, PNG, WebP, or GIF up to 5 MB (EXIF metadata automatically stripped).';
          uploadStatus.className = 'th-status-msg';
        }
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        if (!ALLOWED_MIMES.has(file.type)) {
          if (uploadStatus) {
            uploadStatus.textContent = 'Only JPG, PNG, WebP, or GIF images are allowed.';
            uploadStatus.className = 'th-status-msg is-error';
          }
          fileInput.value = '';
          return;
        }
        if (file.size > MAX_IMG_BYTES) {
          if (uploadStatus) {
            uploadStatus.textContent = 'File is too large. Maximum allowed photo size is 5 MB.';
            uploadStatus.className = 'th-status-msg is-error';
          }
          fileInput.value = '';
          return;
        }
        state.uploading = true;
        if (submitBtn) submitBtn.disabled = true;
        try {
          const mediaUrl = await uploadPhoto(file, (msg) => {
            if (uploadStatus) {
              uploadStatus.textContent = msg;
              uploadStatus.className = 'th-status-msg';
            }
          });
          state.uploadedMediaUrl = mediaUrl;
          if (previewImg) {
            previewImg.src = mediaUrl;
            previewImg.hidden = false;
          }
          if (clearPhotoBtn) clearPhotoBtn.hidden = false;
          if (uploadStatus) {
            uploadStatus.textContent = 'Photo attached and verified (EXIF stripped).';
            uploadStatus.className = 'th-status-msg is-ok';
          }
        } catch (err) {
          state.uploadedMediaUrl = '';
          fileInput.value = '';
          if (uploadStatus) {
            uploadStatus.textContent = err.message || 'Upload failed.';
            uploadStatus.className = 'th-status-msg is-error';
          }
        } finally {
          state.uploading = false;
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    const form = document.getElementById('th-create-form');
    const formStatus = document.getElementById('th-create-status');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (state.uploading) {
          if (formStatus) {
            formStatus.textContent = 'Please wait for the photo upload to finish.';
            formStatus.className = 'th-status-msg';
          }
          return;
        }
        if (!requireLoginToast('Please log in to publish your theory.')) return;
        const game = (document.getElementById('th-new-game') || {}).value || 'gta6';
        const tag = (document.getElementById('th-new-tag') || {}).value || 'story';
        const evidence = (document.getElementById('th-new-evidence') || {}).value || 'theory';
        const title = (titleEl ? titleEl.value : '').trim();
        const content = (bodyEl ? bodyEl.value : '').trim();
        const hp = (form.querySelector('input[name="website_url_hp"]') || {}).value || '';

        if (title.length < 10) {
          if (formStatus) {
            formStatus.textContent = 'Title must be at least 10 characters.';
            formStatus.className = 'th-status-msg is-error';
          }
          return;
        }
        if (content.length < 30) {
          if (formStatus) {
            formStatus.textContent = 'Write at least 30 characters explaining your theory.';
            formStatus.className = 'th-status-msg is-error';
          }
          return;
        }

        if (submitBtn) submitBtn.disabled = true;
        if (formStatus) {
          formStatus.textContent = 'Publishing thread...';
          formStatus.className = 'th-status-msg';
        }
        try {
          const res = await apiPost('create', {
            game,
            tag,
            evidence,
            title,
            content,
            mediaUrl: state.uploadedMediaUrl,
            website_url_hp: hp
          });
          if (res && res.thread && typeof res.thread.url === 'string' && /^\/theories\/[a-zA-Z0-9_-]{1,120}$/.test(res.thread.url)) {
            window.location.href = res.thread.url;
          } else {
            closeComposerModal();
            loadThreads(false);
          }
        } catch (err) {
          if (formStatus) {
            formStatus.textContent = err.message || 'Could not publish thread.';
            formStatus.className = 'th-status-msg is-error';
          }
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    const listEl = document.getElementById('th-list');
    if (listEl && listEl.getAttribute('data-ssr') === '1') {
      state.offset = parseInt(listEl.getAttribute('data-ssr-count') || '0', 10) || 0;
      state.total = parseInt(listEl.getAttribute('data-ssr-total') || '0', 10) || 0;
      if (loadMoreBtn) loadMoreBtn.hidden = state.offset >= state.total;
    } else {
      loadThreads(false);
    }
  }

  function initDetailPage(mainEl) {
    const threadId = mainEl.getAttribute('data-thread-id') || '';
    const cancelBtn = document.getElementById('th-cancel-reply');
    const banner = document.getElementById('th-replying-banner');
    if (cancelBtn && banner) {
      cancelBtn.addEventListener('click', () => {
        state.replyParentId = null;
        banner.hidden = true;
      });
    }

    const shareBtn = document.getElementById('th-share-btn');
    if (shareBtn) {
      shareBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          const lbl = shareBtn.querySelector('[data-share-lbl]') || shareBtn;
          lbl.textContent = 'Link Copied';
          setTimeout(() => {
            lbl.textContent = 'Copy Link';
          }, 1800);
        } catch (e) {}
      });
    }

    const form = document.getElementById('th-comment-form');
    const input = document.getElementById('th-comment-input');
    const statusEl = document.getElementById('th-comment-status');
    const submitBtn = document.getElementById('th-comment-submit');
    const listEl = document.getElementById('th-comments-list');

    if (form && input) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!requireLoginToast('Log in or sign up free to reply in this thread.')) return;
        const content = input.value.trim();
        const hp = (form.querySelector('input[name="website_url_hp"]') || {}).value || '';
        if (content.length < 2) {
          if (statusEl) {
            statusEl.textContent = 'Reply is too short.';
            statusEl.className = 'th-status-msg is-error';
          }
          return;
        }
        if (submitBtn) submitBtn.disabled = true;
        if (statusEl) {
          statusEl.textContent = 'Posting reply...';
          statusEl.className = 'th-status-msg';
        }
        try {
          const data = await apiPost('comment', {
            threadId,
            parentId: state.replyParentId,
            content,
            website_url_hp: hp
          });
          input.value = '';
          if (statusEl) {
            statusEl.textContent = 'Reply posted.';
            statusEl.className = 'th-status-msg is-ok';
          }
          const emptyMsg = listEl && listEl.querySelector('.th-empty-comments');
          if (emptyMsg) emptyMsg.remove();

          if (data.comment && listEl) {
            if (data.comment.parentId) {
              const parentCard = listEl.querySelector('[data-comment-id="' + CSS.escape(data.comment.parentId) + '"]');
              if (parentCard) {
                let repliesBox = parentCard.querySelector('.th-replies');
                if (!repliesBox) {
                  repliesBox = el('div', { className: 'th-replies' });
                  parentCard.appendChild(repliesBox);
                }
                repliesBox.appendChild(buildCommentNode(data.comment, true));
              } else {
                listEl.appendChild(buildCommentNode(data.comment, false));
              }
            } else {
              listEl.appendChild(buildCommentNode(data.comment, false));
            }
            bumpCommentCount(1);
          }

          state.replyParentId = null;
          if (banner) banner.hidden = true;
        } catch (err) {
          if (statusEl) {
            statusEl.textContent = err.message || 'Could not post reply.';
            statusEl.className = 'th-status-msg is-error';
          }
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    setupGlobalClicks();
    const mainEl = document.querySelector('[data-theory-page]');
    const mode = mainEl ? mainEl.getAttribute('data-theory-page') : '';
    if (mode === 'hub') initHubPage();
    else if (mode === 'detail') initDetailPage(mainEl);
    await fetchAuthUser();
    if (mode === 'hub' && window.location.hash === '#new') {
      openComposerModal();
    }
  });
})();
