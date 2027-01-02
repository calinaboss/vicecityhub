document.addEventListener('DOMContentLoaded', () => {
  const bannerStrip = document.getElementById('profile-banner-strip');
  const btnOpenEditor = document.getElementById('btn-open-profile-editor');
  const avatarImg = document.getElementById('profile-avatar-img');
  const btnTriggerAvatar = document.getElementById('btn-trigger-avatar-upload');
  const avatarFileInput = document.getElementById('profile-avatar-file-input');
  const usernameDisplay = document.getElementById('profile-username-display');
  const roleBadge = document.getElementById('profile-role-badge');
  const followersCountEl = document.getElementById('profile-followers-count');
  const followingCountEl = document.getElementById('profile-following-count');
  const bioDisplay = document.getElementById('profile-bio-display');
  const socialsBar = document.getElementById('profile-socials-bar');
  const ownerActions = document.getElementById('profile-owner-actions');
  const visitorActions = document.getElementById('profile-visitor-actions');
  const btnFollowToggle = document.getElementById('btn-follow-toggle');
  const btnToggleEditPanel = document.getElementById('btn-toggle-edit-panel');
  const editPanel = document.getElementById('profile-edit-panel');
  const btnCancelEdit = document.getElementById('btn-cancel-profile-edit');
  const profileUpdateForm = document.getElementById('profile-update-form');
  const saveFeedback = document.getElementById('profile-save-feedback');
  const postsListEl = document.getElementById('profile-posts-list');

  const bannerColorPicker = document.getElementById('banner-color-picker');
  const bannerHexInput = document.getElementById('banner-hex-input');
  const bioInput = document.getElementById('profile-bio-input');
  const bioCharCount = document.getElementById('bio-char-count');
  const discordInput = document.getElementById('profile-discord-input');
  const socialXInput = document.getElementById('social-x-input');
  const socialYoutubeInput = document.getElementById('social-youtube-input');
  const socialTwitchInput = document.getElementById('social-twitch-input');
  const socialInstagramInput = document.getElementById('social-instagram-input');
  const socialTiktokInput = document.getElementById('social-tiktok-input');
  const socialGithubInput = document.getElementById('social-github-input');
  const socialWebsiteInput = document.getElementById('social-website-input');

  const cropModal = document.getElementById('avatar-crop-modal');
  const cropCanvas = document.getElementById('avatar-crop-canvas');
  const cropZoomSlider = document.getElementById('crop-zoom-slider');
  const cropSizeBadge = document.getElementById('crop-size-badge');
  const btnCloseCropModal = document.getElementById('btn-close-crop-modal');
  const btnCancelCrop = document.getElementById('btn-cancel-crop');
  const btnApplyCrop = document.getElementById('btn-apply-crop');

  let currentProfile = null;
  let isOwnProfile = false;
  let isFollowing = false;
  let pendingAvatarDataUrl = '';

  function showToast(msg) {
    const toast = document.getElementById('toast-notification');
    const toastText = document.getElementById('toast-text');
    if (!toast || !toastText) return;
    toastText.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3200);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function applyBannerHex(hex) {
    const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#ff2a85';
    if (bannerStrip) {
      bannerStrip.style.background = `linear-gradient(135deg, ${clean} 0%, #161b22 95%)`;
      bannerStrip.style.borderTop = `3px solid ${clean}`;
    }
  }

  function safeHttpsUrl(url) {
    const raw = String(url || '').trim();
    if (!raw || /[\s"'<>\\\u0000-\u001F]/.test(raw)) return '';
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' ? u.href : '';
    } catch (e) {
      return '';
    }
  }

  function safeAvatarSrc(url) {
    const raw = String(url || '').trim();
    if (!raw) return 'assets/brand/favicon-192x192.png';
    if (/^\/api\/avatar\?u=[a-zA-Z0-9_.-]{1,40}$/.test(raw)) return raw;
    if (/^\/?assets\/[a-zA-Z0-9/_.-]+$/.test(raw) && !raw.includes('..') && !raw.includes('//')) return raw;
    if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(raw) && raw.length < 150000) return raw;
    return safeHttpsUrl(raw) || 'assets/brand/favicon-192x192.png';
  }

  function safePostMediaSrc(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (/^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(raw)) return raw;
    if (/^\/?assets\/[a-zA-Z0-9/_.?=&%-]+$/.test(raw) && !raw.includes('..') && !raw.includes('//')) return raw;
    if (/^data:image\/(webp|jpeg|png|gif);base64,[A-Za-z0-9+/=]+$/.test(raw) && raw.length < 2200000) return raw;
    return safeHttpsUrl(raw);
  }

  function resolveAbsoluteImageUrl(url) {
    if (!url || typeof url !== 'string') return 'https://vicecityhub.eu/assets/brand/favicon-512x512.png';
    const clean = url.trim();
    if (!clean || clean.startsWith('data:') || clean.includes(';base64')) {
      return 'https://vicecityhub.eu/assets/brand/favicon-512x512.png';
    }
    const httpsHref = safeHttpsUrl(clean);
    if (httpsHref) return httpsHref;
    if (/^\/?assets\/[a-zA-Z0-9/_.-]+$/.test(clean) && !clean.includes('..') && !clean.includes('//')) {
      return `https://vicecityhub.eu/${clean.replace(/^\.?\//, '')}`;
    }
    return 'https://vicecityhub.eu/assets/brand/favicon-512x512.png';
  }

  function renderSocialsBar(profile) {
    if (!socialsBar) return;
    socialsBar.textContent = '';

    const links = profile.social_links || {};
    const discordHandle = (profile.discord_handle || '').trim();

    if (discordHandle) {
      const discordBtn = document.createElement('button');
      discordBtn.type = 'button';
      discordBtn.className = 'profile-social-pill discord-copy-pill';
      discordBtn.title = 'Click to copy Discord username';
      const dcIcon = document.createElement('i');
      dcIcon.className = 'fa-brands fa-discord';
      const dcSpan = document.createElement('span');
      dcSpan.textContent = discordHandle;
      const cpIcon = document.createElement('i');
      cpIcon.className = 'fa-regular fa-copy';
      cpIcon.style.cssText = 'font-size: 0.72rem; opacity: 0.75;';
      discordBtn.append(dcIcon, document.createTextNode(' '), dcSpan, document.createTextNode(' '), cpIcon);
      discordBtn.addEventListener('click', () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(discordHandle).then(() => {
            showToast(`Discord username copied: ${discordHandle}`);
          }).catch(() => {
            showToast(`Discord: ${discordHandle}`);
          });
        } else {
          showToast(`Discord: ${discordHandle}`);
        }
      });
      socialsBar.appendChild(discordBtn);
    }

    const iconMap = [
      { key: 'x', icon: 'fa-brands fa-x-twitter', label: 'X / Twitter' },
      { key: 'youtube', icon: 'fa-brands fa-youtube', label: 'YouTube' },
      { key: 'twitch', icon: 'fa-brands fa-twitch', label: 'Twitch' },
      { key: 'instagram', icon: 'fa-brands fa-instagram', label: 'Instagram' },
      { key: 'tiktok', icon: 'fa-brands fa-tiktok', label: 'TikTok' },
      { key: 'github', icon: 'fa-brands fa-github', label: 'GitHub' },
      { key: 'website', icon: 'fa-solid fa-globe', label: 'Website' }
    ];

    iconMap.forEach(item => {
      const safeUrl = safeHttpsUrl(links[item.key]);
      if (!safeUrl) return;
      const a = document.createElement('a');
      a.href = safeUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer ugc';
      a.className = 'profile-social-pill';
      a.title = item.label;
      a.setAttribute('aria-label', item.label);
      const ic = document.createElement('i');
      ic.className = item.icon;
      const sp = document.createElement('span');
      sp.textContent = item.label;
      a.append(ic, document.createTextNode(' '), sp);
      socialsBar.appendChild(a);
    });
  }

  function renderUserPosts(posts) {
    if (!postsListEl) return;
    postsListEl.textContent = '';
    if (!Array.isArray(posts) || posts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-feed-state';
      empty.style.padding = '28px 12px';
      const ic = document.createElement('i');
      ic.className = 'fa-regular fa-message';
      ic.style.cssText = 'font-size: 1.6rem; color: var(--text-dim); margin-bottom: 8px; display: block;';
      const p = document.createElement('p');
      p.style.cssText = 'font-size: 0.85rem; color: var(--text-muted);';
      p.textContent = 'No community posts published yet.';
      empty.append(ic, p);
      postsListEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    posts.forEach(p => {
      const article = document.createElement('article');
      article.className = 'post-card';

      const header = document.createElement('div');
      header.className = 'post-header';
      const catTag = document.createElement('span');
      catTag.className = 'post-category-tag';
      catTag.textContent = String(p.category_label || p.category || 'Discussions');
      const timeTag = document.createElement('span');
      timeTag.className = 'post-timestamp';
      timeTag.textContent = String(p.created_at || '').slice(0, 10) || 'Recent';
      header.append(catTag, timeTag);

      const h3 = document.createElement('h3');
      h3.className = 'post-title';
      h3.textContent = String(p.title || '');

      const bodyP = document.createElement('p');
      bodyP.className = 'post-text';
      bodyP.textContent = String(p.content || '');

      article.append(header, h3, bodyP);

      const mUrl = safePostMediaSrc(p.media_url || '');
      if (mUrl) {
        const isVideo = p.media_type === 'video' || /\.(mp4|webm)(\?.*)?$/i.test(mUrl);
        const mediaWrap = document.createElement('div');
        if (isVideo) {
          mediaWrap.className = 'post-media-container post-video-wrap';
          const video = document.createElement('video');
          video.src = mUrl;
          video.className = 'post-video-player';
          video.controls = true;
          video.playsInline = true;
          video.preload = 'metadata';
          mediaWrap.appendChild(video);
        } else {
          mediaWrap.className = 'post-media-container';
          mediaWrap.setAttribute('data-full-img', mUrl);
          mediaWrap.title = 'Click for Fullscreen Preview';
          const img = document.createElement('img');
          img.src = mUrl;
          img.alt = String(p.title || 'Post image');
          img.loading = 'lazy';
          mediaWrap.appendChild(img);
        }
        article.appendChild(mediaWrap);
      }

      const footer = document.createElement('div');
      footer.className = 'post-footer';
      const group = document.createElement('div');
      group.className = 'post-actions-group';

      const likesSpan = document.createElement('span');
      likesSpan.className = 'action-btn';
      likesSpan.style.cursor = 'default';
      const heartIc = document.createElement('i');
      heartIc.className = 'fa-solid fa-heart';
      heartIc.style.color = 'var(--accent-pink)';
      likesSpan.append(heartIc, document.createTextNode(' ' + String(Number(p.likes_count || 0))));

      const commentsSpan = document.createElement('span');
      commentsSpan.className = 'action-btn';
      commentsSpan.style.cursor = 'default';
      const commIc = document.createElement('i');
      commIc.className = 'fa-regular fa-comment';
      commentsSpan.append(commIc, document.createTextNode(' ' + String(Number(p.comments_count || 0))));

      group.append(likesSpan, commentsSpan);

      const feedLink = document.createElement('a');
      feedLink.href = 'index.html';
      feedLink.style.cssText = 'font-size: 0.78rem; color: var(--accent-pink); font-weight: 600;';
      const arrowIc = document.createElement('i');
      arrowIc.className = 'fa-solid fa-arrow-right';
      feedLink.append(document.createTextNode('View in Feed '), arrowIc);

      footer.append(group, feedLink);
      article.appendChild(footer);
      frag.appendChild(article);
    });
    postsListEl.appendChild(frag);
  }

  function populateProfileUI(data) {
    currentProfile = data.profile;
    isOwnProfile = Boolean(data.isOwnProfile);
    isFollowing = Boolean(data.isFollowing);

    document.title = `@${currentProfile.username} \u2022 GTA 6 Community Profile \u2022 ViceCityHub`;

    if (usernameDisplay) usernameDisplay.textContent = currentProfile.username;
    if (roleBadge) {
      const isAdmin = currentProfile.role === 'admin';
      roleBadge.textContent = isAdmin ? 'ADMIN' : 'MEMBER';
      roleBadge.className = isAdmin ? 'badge-pill mod' : 'badge-pill verified';
    }

    if (avatarImg) {
      avatarImg.src = safeAvatarSrc(currentProfile.avatar_url);
    }

    applyBannerHex(currentProfile.banner_color || '#ff2a85');

    if (followersCountEl) followersCountEl.textContent = Number(currentProfile.followers_count || 0);
    if (followingCountEl) followingCountEl.textContent = Number(currentProfile.following_count || 0);

    if (bioDisplay) {
      bioDisplay.textContent = currentProfile.bio
        ? currentProfile.bio
        : 'ViceCityHub community member exploring Leonida & Vice City.';
    }

    renderSocialsBar(currentProfile);
    renderUserPosts(data.posts || []);

    let schemaTag = document.getElementById('dynamic-profile-jsonld');
    if (!schemaTag) {
      schemaTag = document.createElement('script');
      schemaTag.type = 'application/ld+json';
      schemaTag.id = 'dynamic-profile-jsonld';
      document.head.appendChild(schemaTag);
    }
    const resolvedAvatar = resolveAbsoluteImageUrl(currentProfile.avatar_url);
    const socialUrls = Object.values(currentProfile.social_links || {}).map(safeHttpsUrl).filter(Boolean);
    schemaTag.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      mainEntity: {
        '@type': 'Person',
        name: currentProfile.username || 'ViceCityHub Member',
        alternateName: currentProfile.username ? `@${currentProfile.username}` : '@member',
        description: currentProfile.bio || 'ViceCityHub GTA VI community member.',
        image: resolvedAvatar,
        url: `https://vicecityhub.eu/profile.html?u=${encodeURIComponent(currentProfile.username || 'member')}`,
        sameAs: socialUrls,
        interactionStatistic: {
          '@type': 'InteractionCounter',
          interactionType: 'https://schema.org/FollowAction',
          userInteractionCount: Number(currentProfile.followers_count || 0)
        }
      }
    });

    if (isOwnProfile) {
      if (ownerActions) ownerActions.style.display = 'flex';
      if (visitorActions) visitorActions.style.display = 'none';
      if (btnTriggerAvatar) btnTriggerAvatar.style.display = 'flex';
      if (btnOpenEditor) btnOpenEditor.style.display = 'inline-flex';

      const cached = JSON.parse(localStorage.getItem('vicecityhub_user') || '{}');
      cached.id = currentProfile.id;
      cached.username = currentProfile.username;
      cached.role = currentProfile.role;
      cached.avatar_url = currentProfile.avatar_url;
      cached.banner_color = currentProfile.banner_color;
      localStorage.setItem('vicecityhub_user', JSON.stringify(cached));

      const hex = currentProfile.banner_color || '#ff2a85';
      if (bannerColorPicker) bannerColorPicker.value = hex;
      if (bannerHexInput) bannerHexInput.value = hex;
      if (bioInput) {
        bioInput.value = currentProfile.bio || '';
        if (bioCharCount) bioCharCount.textContent = `${bioInput.value.length} / 300`;
      }
      if (discordInput) discordInput.value = currentProfile.discord_handle || '';

      const links = currentProfile.social_links || {};
      if (socialXInput) socialXInput.value = links.x || '';
      if (socialYoutubeInput) socialYoutubeInput.value = links.youtube || '';
      if (socialTwitchInput) socialTwitchInput.value = links.twitch || '';
      if (socialInstagramInput) socialInstagramInput.value = links.instagram || '';
      if (socialTiktokInput) socialTiktokInput.value = links.tiktok || '';
      if (socialGithubInput) socialGithubInput.value = links.github || '';
      if (socialWebsiteInput) socialWebsiteInput.value = links.website || '';
    } else {
      if (ownerActions) ownerActions.style.display = 'none';
      if (visitorActions) visitorActions.style.display = 'flex';
      if (btnTriggerAvatar) btnTriggerAvatar.style.display = 'none';
      if (btnOpenEditor) btnOpenEditor.style.display = 'none';
      updateFollowButtonState();
    }
  }

  function updateFollowButtonState() {
    if (!btnFollowToggle) return;
    if (isFollowing) {
      btnFollowToggle.className = 'btn-secondary';
      btnFollowToggle.innerHTML = '<i class="fa-solid fa-user-check"></i> <span>Following</span>';
    } else {
      btnFollowToggle.className = 'btn-post-submit';
      btnFollowToggle.innerHTML = '<i class="fa-solid fa-user-plus"></i> <span>Follow</span>';
    }
  }

  async function loadProfile() {
    const params = new URLSearchParams(window.location.search);
    const u = (params.get('u') || '').trim();
    const endpoint = u ? `/api/profile?u=${encodeURIComponent(u)}` : '/api/profile';

    try {
      const res = await fetch(endpoint, { credentials: 'same-origin' });
      if (res.status === 404 && !u) {
        window.location.href = 'login.html?tab=signup';
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.profile) {
        if (!u) {
          window.location.href = 'login.html?tab=signup';
          return;
        }
        if (usernameDisplay) usernameDisplay.textContent = 'User Not Found';
        if (bioDisplay) bioDisplay.textContent = data.error || 'This profile does not exist.';
        return;
      }
      populateProfileUI(data);
    } catch (err) {
      if (usernameDisplay) usernameDisplay.textContent = 'Offline / Error';
    }
  }

  loadProfile();

  if (btnFollowToggle) {
    btnFollowToggle.addEventListener('click', async () => {
      const u = localStorage.getItem('vicecityhub_user');
      if (!u) {
        window.location.href = 'login.html?tab=signup';
        return;
      }
      if (!currentProfile) return;
      try {
        const res = await fetch('/api/profile?action=follow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ username: currentProfile.username })
        });
        if (res.status === 401) {
          window.location.href = 'login.html?tab=signup';
          return;
        }
        const data = await res.json();
        if (res.ok && data.ok) {
          isFollowing = Boolean(data.following);
          if (followersCountEl) followersCountEl.textContent = Number(data.followers_count || 0);
          updateFollowButtonState();
          showToast(isFollowing ? `Now following @${currentProfile.username}` : `Unfollowed @${currentProfile.username}`);
        }
      } catch (e) {
        showToast('Could not update follow status.');
      }
    });
  }

  function toggleEditPanel(forceOpen) {
    if (!editPanel) return;
    const isHidden = editPanel.style.display === 'none';
    const shouldShow = typeof forceOpen === 'boolean' ? forceOpen : isHidden;
    editPanel.style.display = shouldShow ? 'block' : 'none';
    if (shouldShow) {
      editPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  if (btnToggleEditPanel) btnToggleEditPanel.addEventListener('click', () => toggleEditPanel());
  if (btnOpenEditor) btnOpenEditor.addEventListener('click', () => toggleEditPanel(true));
  if (btnCancelEdit) btnCancelEdit.addEventListener('click', () => toggleEditPanel(false));

  if (bannerColorPicker && bannerHexInput) {
    bannerColorPicker.addEventListener('input', () => {
      bannerHexInput.value = bannerColorPicker.value.toLowerCase();
      applyBannerHex(bannerColorPicker.value);
    });
    bannerHexInput.addEventListener('input', () => {
      let val = bannerHexInput.value.trim();
      if (!val.startsWith('#')) val = '#' + val;
      if (/^#[0-9a-fA-F]{6}$/.test(val)) {
        bannerColorPicker.value = val.toLowerCase();
        applyBannerHex(val);
      }
    });
  }

  document.querySelectorAll('.hex-swatch').forEach(btn => {
    btn.addEventListener('click', () => {
      const hex = btn.getAttribute('data-hex');
      if (hex && bannerColorPicker && bannerHexInput) {
        bannerColorPicker.value = hex;
        bannerHexInput.value = hex;
        applyBannerHex(hex);
      }
    });
  });

  if (bioInput && bioCharCount) {
    bioInput.addEventListener('input', () => {
      bioCharCount.textContent = `${bioInput.value.length} / 300`;
    });
  }

  let cropImageObj = null;
  let cropScale = 1;
  let cropBaseScale = 1;
  let cropOffsetX = 0;
  let cropOffsetY = 0;
  let isDraggingCrop = false;
  let dragStartX = 0;
  let dragStartY = 0;

  function drawCropCanvas() {
    if (!cropCanvas || !cropImageObj) return;
    const ctx = cropCanvas.getContext('2d');
    const W = cropCanvas.width;
    const H = cropCanvas.height;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, W, H);

    const totalScale = cropBaseScale * cropScale;
    const drawW = cropImageObj.width * totalScale;
    const drawH = cropImageObj.height * totalScale;

    const maxOffsetX = Math.max(0, (drawW - W) / 2);
    const maxOffsetY = Math.max(0, (drawH - H) / 2);
    cropOffsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, cropOffsetX));
    cropOffsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, cropOffsetY));

    const x = (W - drawW) / 2 + cropOffsetX;
    const y = (H - drawH) / 2 + cropOffsetY;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cropImageObj, x, y, drawW, drawH);
  }

  function exportOptimizedAvatarDataUrl() {
    if (!cropCanvas || !cropImageObj) return '';

    const outCanvas = document.createElement('canvas');
    outCanvas.width = 256;
    outCanvas.height = 256;
    const outCtx = outCanvas.getContext('2d');
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(cropCanvas, 0, 0, cropCanvas.width, cropCanvas.height, 0, 0, 256, 256);

    let dataUrl = outCanvas.toDataURL('image/webp', 0.78);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = outCanvas.toDataURL('image/jpeg', 0.78);
    }
    if (cropSizeBadge) {
      const approxKb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
      cropSizeBadge.textContent = `Auto-optimized: ~${approxKb} KB (100% EXIF metadata removed)`;
    }
    return dataUrl;
  }

  if (btnTriggerAvatar && avatarFileInput) {
    btnTriggerAvatar.addEventListener('click', () => avatarFileInput.click());

    avatarFileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      const MAX_BYTES = 5 * 1024 * 1024;
      if (file.size > MAX_BYTES) {
        showToast('Image exceeds 5 MB limit. Please choose a file under 5 MB.');
        avatarFileInput.value = '';
        return;
      }

      if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
        showToast('Only JPG, PNG, or WebP images are allowed.');
        avatarFileInput.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          cropImageObj = img;
          const W = cropCanvas ? cropCanvas.width : 256;
          const H = cropCanvas ? cropCanvas.height : 256;
          cropBaseScale = Math.max(W / img.width, H / img.height);
          cropScale = 1;
          cropOffsetX = 0;
          cropOffsetY = 0;
          if (cropZoomSlider) cropZoomSlider.value = '1';
          drawCropCanvas();
          exportOptimizedAvatarDataUrl();
          if (cropModal) {
            cropModal.classList.add('open');
            cropModal.setAttribute('aria-hidden', 'false');
          }
        };
        img.onerror = () => {
          showToast('Could not read image file.');
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  if (cropZoomSlider) {
    cropZoomSlider.addEventListener('input', () => {
      cropScale = parseFloat(cropZoomSlider.value) || 1;
      drawCropCanvas();
      exportOptimizedAvatarDataUrl();
    });
  }

  if (cropCanvas) {
    const startDrag = (clientX, clientY) => {
      if (!cropImageObj) return;
      isDraggingCrop = true;
      dragStartX = clientX - cropOffsetX;
      dragStartY = clientY - cropOffsetY;
    };
    const moveDrag = (clientX, clientY) => {
      if (!isDraggingCrop || !cropImageObj) return;
      cropOffsetX = clientX - dragStartX;
      cropOffsetY = clientY - dragStartY;
      drawCropCanvas();
    };
    const endDrag = () => {
      if (isDraggingCrop) {
        isDraggingCrop = false;
        exportOptimizedAvatarDataUrl();
      }
    };

    cropCanvas.addEventListener('mousedown', (e) => {
      e.preventDefault();
      startDrag(e.clientX, e.clientY);
    });
    window.addEventListener('mousemove', (e) => moveDrag(e.clientX, e.clientY));
    window.addEventListener('mouseup', endDrag);

    cropCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      cropScale = Math.max(1, Math.min(3.5, cropScale + delta));
      if (cropZoomSlider) cropZoomSlider.value = String(cropScale.toFixed(2));
      drawCropCanvas();
      exportOptimizedAvatarDataUrl();
    }, { passive: false });

    let pinchStartDist = 0;
    let pinchStartScale = 1;

    cropCanvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        startDrag(e.touches[0].clientX, e.touches[0].clientY);
      } else if (e.touches.length === 2) {
        isDraggingCrop = false;
        pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        pinchStartScale = cropScale;
      }
    }, { passive: true });
    cropCanvas.addEventListener('touchmove', (e) => {
      if (isDraggingCrop && e.touches.length === 1) {
        e.preventDefault();
        moveDrag(e.touches[0].clientX, e.touches[0].clientY);
      } else if (e.touches.length === 2 && pinchStartDist > 0) {
        e.preventDefault();
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        cropScale = Math.max(1, Math.min(3.5, pinchStartScale * (dist / pinchStartDist)));
        if (cropZoomSlider) cropZoomSlider.value = String(cropScale.toFixed(2));
        drawCropCanvas();
      }
    }, { passive: false });
    cropCanvas.addEventListener('touchend', endDrag);
  }

  function closeCropModal() {
    if (cropModal) {
      cropModal.classList.remove('open');
      cropModal.setAttribute('aria-hidden', 'true');
    }
    if (avatarFileInput) avatarFileInput.value = '';
  }

  if (btnCloseCropModal) btnCloseCropModal.addEventListener('click', closeCropModal);
  if (btnCancelCrop) btnCancelCrop.addEventListener('click', closeCropModal);

  if (btnApplyCrop) {
    btnApplyCrop.addEventListener('click', async () => {
      const optimizedDataUrl = exportOptimizedAvatarDataUrl();
      if (!optimizedDataUrl) return;
      pendingAvatarDataUrl = optimizedDataUrl;
      if (avatarImg) avatarImg.src = optimizedDataUrl;
      closeCropModal();

      await saveProfileToServer(true);
    });
  }

  async function saveProfileToServer(silentAvatarOnly = false) {
    if (!currentProfile) return;
    const payload = {
      avatar_url: pendingAvatarDataUrl || '',
      banner_color: (bannerHexInput && bannerHexInput.value.trim()) || currentProfile.banner_color || '#ff2a85',
      bio: bioInput ? bioInput.value.trim() : (currentProfile.bio || ''),
      discord_handle: discordInput ? discordInput.value.trim() : (currentProfile.discord_handle || ''),
      social_links: {
        x: socialXInput ? socialXInput.value.trim() : '',
        youtube: socialYoutubeInput ? socialYoutubeInput.value.trim() : '',
        twitch: socialTwitchInput ? socialTwitchInput.value.trim() : '',
        instagram: socialInstagramInput ? socialInstagramInput.value.trim() : '',
        tiktok: socialTiktokInput ? socialTiktokInput.value.trim() : '',
        github: socialGithubInput ? socialGithubInput.value.trim() : '',
        website: socialWebsiteInput ? socialWebsiteInput.value.trim() : ''
      }
    };

    if (!silentAvatarOnly && saveFeedback) {
      saveFeedback.style.display = 'block';
      saveFeedback.style.background = 'rgba(59, 130, 246, 0.14)';
      saveFeedback.style.color = '#93c5fd';
      saveFeedback.textContent = 'Saving profile...';
    }

    try {
      const res = await fetch('/api/profile?action=update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (!silentAvatarOnly && saveFeedback) {
          saveFeedback.style.background = 'rgba(239, 68, 68, 0.16)';
          saveFeedback.style.color = '#fca5a5';
          saveFeedback.textContent = data.error || 'Could not save profile changes.';
        } else {
          showToast(data.error || 'Could not save profile picture.');
        }
        return;
      }

      currentProfile = { ...currentProfile, ...data.profile };
      pendingAvatarDataUrl = '';
      if (avatarImg) avatarImg.src = safeAvatarSrc(currentProfile.avatar_url);
      applyBannerHex(currentProfile.banner_color);
      if (bioDisplay) {
        bioDisplay.textContent = currentProfile.bio || 'ViceCityHub community member exploring Leonida & Vice City.';
      }
      renderSocialsBar(currentProfile);

      const cached = JSON.parse(localStorage.getItem('vicecityhub_user') || '{}');
      cached.avatar_url = currentProfile.avatar_url;
      cached.banner_color = currentProfile.banner_color;
      localStorage.setItem('vicecityhub_user', JSON.stringify(cached));

      if (!silentAvatarOnly && saveFeedback) {
        saveFeedback.style.background = 'rgba(16, 185, 129, 0.16)';
        saveFeedback.style.color = '#6ee7b7';
        saveFeedback.textContent = 'Profile updated!';
        setTimeout(() => {
          saveFeedback.style.display = 'none';
          toggleEditPanel(false);
        }, 900);
      }
      showToast(silentAvatarOnly ? 'Profile picture optimized & saved!' : 'Profile changes saved!');
    } catch (err) {
      showToast('Network error while saving profile.');
    }
  }

  if (profileUpdateForm) {
    profileUpdateForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveProfileToServer(false);
    });
  }
});
