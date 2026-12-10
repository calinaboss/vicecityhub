document.addEventListener('DOMContentLoaded', () => {
  const mainEl = document.getElementById('ga-main');
  const badgeEl = document.getElementById('ga-admin-badge');
  const pendingList = document.getElementById('ga-pending-list');
  const approvedList = document.getElementById('ga-approved-list');
  const feedbackList = document.getElementById('ga-feedback-list');
  const statPending = document.getElementById('ga-stat-pending');
  const statApproved = document.getElementById('ga-stat-approved');
  const statPlayers = document.getElementById('ga-stat-players');
  const tabPendingCount = document.getElementById('ga-tab-pending-count');
  const tabApprovedCount = document.getElementById('ga-tab-approved-count');
  const tabFbCount = document.getElementById('ga-tab-fb-count');
  const toastEl = document.getElementById('ga-toast');

  const clipFileInput = document.getElementById('ga-clip-file');
  const clipPreview = document.getElementById('ga-clip-preview');
  const uploadStatus = document.getElementById('ga-upload-status');
  const pickerEl = document.getElementById('ga-picker');
  const pickerPin = document.getElementById('ga-picker-pin');
  const pickerCoordsEl = document.getElementById('ga-picker-coords');
  const publishBtn = document.getElementById('ga-publish-btn');
  const publishMsg = document.getElementById('ga-publish-msg');

  const pinModal = document.getElementById('ga-pin-modal');
  const pinModalTitle = document.getElementById('ga-pin-modal-title');
  const pinModalClose = document.getElementById('ga-pin-modal-close');
  const modalVideo = document.getElementById('ga-modal-video');
  const modalRefWrap = document.getElementById('ga-modal-ref-wrap');
  const modalRefLink = document.getElementById('ga-modal-ref-link');
  const modalRefImg = document.getElementById('ga-modal-ref-img');
  const modalViewport = document.getElementById('ga-modal-viewport');
  const modalStage = document.getElementById('ga-modal-stage');
  const modalPin = document.getElementById('ga-modal-pin');
  const modalZoomLabel = document.getElementById('ga-modal-zoom-label');
  const modalCoords = document.getElementById('ga-modal-coords');
  const modalSaveBtn = document.getElementById('ga-modal-save-btn');
  const modalZoomIn = document.getElementById('ga-modal-zoom-in');
  const modalZoomOut = document.getElementById('ga-modal-zoom-out');
  const modalZoomReset = document.getElementById('ga-modal-zoom-reset');

  let allSpotsCache = [];
  let uploadedUrl = '';
  let picked = null;

  let activeSpot = null;
  let activeAction = 'approve_spot';
  let modalPicked = null;
  let mZoom = 1;
  let mPanX = 0;
  let mPanY = 0;
  let mDragging = false;
  let mStartX = 0;
  let mStartY = 0;
  let mStartPanX = 0;
  let mStartPanY = 0;
  let mMoved = 0;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    setTimeout(() => toastEl.classList.remove('show'), 2800);
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  async function uploadChunkedMedia(file, statusEl) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const chunkSize = 600000;
    const totalChunks = Math.max(1, Math.ceil(buf.length / chunkSize));
    if (statusEl) statusEl.textContent = `Uploading 1 / ${totalChunks}...`;

    const initRes = await fetch('/api/media?action=init', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mime_type: file.type,
        total_bytes: buf.length,
        total_chunks: totalChunks,
        data_b64: bytesToBase64(buf.subarray(0, Math.min(chunkSize, buf.length)))
      })
    });
    const initData = await initRes.json();
    if (!initRes.ok || !initData.media_url) throw new Error(initData.error || 'Upload failed');

    for (let i = 1; i < totalChunks; i++) {
      if (statusEl) statusEl.textContent = `Uploading ${i + 1} / ${totalChunks}...`;
      const slice = buf.subarray(i * chunkSize, Math.min((i + 1) * chunkSize, buf.length));
      const chunkRes = await fetch('/api/media?action=chunk', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          media_id: initData.media_id,
          chunk_index: i,
          data_b64: bytesToBase64(slice)
        })
      });
      if (!chunkRes.ok) throw new Error('Chunk upload failed');
    }
    return initData.media_url;
  }

  function getModalMinZoom() {
    if (!modalViewport || !modalStage) return 1;
    const vw = modalViewport.clientWidth || 1;
    const vh = modalViewport.clientHeight || 1;
    const sw = modalStage.offsetWidth || 1;
    const sh = modalStage.offsetHeight || 1;
    return Math.max(1, vw / sw, vh / sh);
  }

  function applyModalTransform() {
    if (!modalStage || !modalViewport) return;
    const minZ = getModalMinZoom();
    mZoom = Math.max(minZ, Math.min(6, mZoom));
    const vw = modalViewport.clientWidth;
    const vh = modalViewport.clientHeight;
    const sw = modalStage.offsetWidth * mZoom;
    const sh = modalStage.offsetHeight * mZoom;
    mPanX = Math.max(Math.min(0, vw - sw), Math.min(0, mPanX));
    mPanY = Math.max(Math.min(0, vh - sh), Math.min(0, mPanY));
    modalStage.style.transform = `translate3d(${mPanX}px, ${mPanY}px, 0) scale(${mZoom})`;
    modalStage.style.setProperty('--ga-zoom', String(mZoom));
    if (modalZoomLabel) modalZoomLabel.textContent = `${mZoom.toFixed(1)}x`;
  }

  function resetModalMap() {
    mZoom = getModalMinZoom();
    const vw = modalViewport.clientWidth;
    const vh = modalViewport.clientHeight;
    const sw = modalStage.offsetWidth * mZoom;
    const sh = modalStage.offsetHeight * mZoom;
    mPanX = (vw - sw) / 2;
    mPanY = (vh - sh) / 2;
    applyModalTransform();
  }

  function zoomModalAround(nextZoom, clientX, clientY) {
    const rect = modalViewport.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const prev = mZoom;
    const clamped = Math.max(getModalMinZoom(), Math.min(6, nextZoom));
    const ratio = clamped / prev;
    mPanX = cx - (cx - mPanX) * ratio;
    mPanY = cy - (cy - mPanY) * ratio;
    mZoom = clamped;
    applyModalTransform();
  }

  function setModalPin(x, y) {
    modalPicked = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
    modalPin.style.left = `${modalPicked.x}%`;
    modalPin.style.top = `${modalPicked.y}%`;
    modalPin.style.display = 'block';
    modalCoords.textContent = `Pin: X ${modalPicked.x}% | Y ${modalPicked.y}%`;
    modalSaveBtn.disabled = false;
  }

  function openPinModal(spot, actionType) {
    activeSpot = spot;
    activeAction = actionType;
    modalPicked = null;
    modalPin.style.display = 'none';
    modalSaveBtn.disabled = true;
    modalCoords.textContent = 'Click on the map to place the exact pin';

    const mediaUrl = spot.videoUrl || spot.imageUrl || '';
    if (modalVideo) {
      modalVideo.src = mediaUrl;
      modalVideo.load();
      modalVideo.play().catch(() => {});
    }

    if (spot.mapScreenshotUrl && modalRefWrap && modalRefImg && modalRefLink) {
      modalRefWrap.style.display = 'block';
      modalRefImg.src = spot.mapScreenshotUrl;
      modalRefLink.href = spot.mapScreenshotUrl;
    } else if (modalRefWrap) {
      modalRefWrap.style.display = 'none';
    }

    if (pinModalTitle) {
      pinModalTitle.textContent = actionType === 'update_spot_pin'
        ? `Edit Pin - ${spot.title || spot.id}`
        : `Set Pin & Approve - ${spot.title || spot.id}`;
    }
    if (modalSaveBtn) {
      modalSaveBtn.innerHTML = actionType === 'update_spot_pin'
        ? '<i class="fa-solid fa-floppy-disk"></i> Save New Pin'
        : '<i class="fa-solid fa-check"></i> Save Pin & Approve Live';
    }

    pinModal.classList.add('open');
    requestAnimationFrame(() => {
      resetModalMap();
      if (spot.x !== null && spot.x !== undefined && spot.y !== null && spot.y !== undefined && Number.isFinite(Number(spot.x)) && Number.isFinite(Number(spot.y))) {
        setModalPin(Number(spot.x), Number(spot.y));
      }
    });
  }

  function closePinModal() {
    pinModal.classList.remove('open');
    if (modalVideo) {
      modalVideo.pause();
      modalVideo.removeAttribute('src');
      modalVideo.load();
    }
    activeSpot = null;
  }

  if (pinModalClose) pinModalClose.addEventListener('click', closePinModal);
  if (pinModal) {
    pinModal.addEventListener('click', (e) => {
      if (e.target === pinModal) closePinModal();
    });
  }

  if (modalViewport) {
    modalViewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomModalAround(mZoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX, e.clientY);
    }, { passive: false });

    modalViewport.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      mDragging = true;
      mMoved = 0;
      mStartX = e.clientX;
      mStartY = e.clientY;
      mStartPanX = mPanX;
      mStartPanY = mPanY;
      modalViewport.setPointerCapture(e.pointerId);
    });

    modalViewport.addEventListener('pointermove', (e) => {
      if (!mDragging) return;
      const dx = e.clientX - mStartX;
      const dy = e.clientY - mStartY;
      mMoved = Math.hypot(dx, dy);
      if (mMoved > 4) {
        mPanX = mStartPanX + dx;
        mPanY = mStartPanY + dy;
        applyModalTransform();
      }
    });

    modalViewport.addEventListener('pointerup', (e) => {
      if (!mDragging) return;
      mDragging = false;
      try { modalViewport.releasePointerCapture(e.pointerId); } catch (err) {}
      if (mMoved <= 6) {
        const rect = modalStage.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        if (x >= 0 && x <= 100 && y >= 0 && y <= 100) {
          setModalPin(x, y);
        }
      }
    });
  }

  if (modalZoomIn) {
    modalZoomIn.addEventListener('click', () => {
      const r = modalViewport.getBoundingClientRect();
      zoomModalAround(mZoom * 1.35, r.left + r.width / 2, r.top + r.height / 2);
    });
  }
  if (modalZoomOut) {
    modalZoomOut.addEventListener('click', () => {
      const r = modalViewport.getBoundingClientRect();
      zoomModalAround(mZoom / 1.35, r.left + r.width / 2, r.top + r.height / 2);
    });
  }
  if (modalZoomReset) modalZoomReset.addEventListener('click', resetModalMap);

  if (modalSaveBtn) {
    modalSaveBtn.addEventListener('click', async () => {
      if (!activeSpot || !modalPicked) return;
      modalSaveBtn.disabled = true;
      try {
        const res = await fetch(`/api/guesser?action=${encodeURIComponent(activeAction)}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            spotId: activeSpot.id,
            x: modalPicked.x,
            y: modalPicked.y
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'Action failed');
        showToast(activeAction === 'update_spot_pin' ? 'Pin updated!' : 'Spot pinned & approved live!');
        closePinModal();
        loadAdminDashboard();
      } catch (err) {
        showToast(err.message || 'Error saving pin');
        modalSaveBtn.disabled = false;
      }
    });
  }

  document.querySelectorAll('[data-ga-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-ga-tab');
      document.querySelectorAll('[data-ga-tab]').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.ga-panel').forEach(p => {
        p.classList.toggle('active', p.id === `ga-panel-${target}`);
      });
    });
  });

  function renderMediaEl(url) {
    const safe = escapeHtml(url);
    if (/\.mp4|\.webm|\/api\/media/i.test(url)) {
      return `<video src="${safe}" controls muted playsinline preload="metadata"></video>`;
    }
    return `<img src="${safe}" alt="Spot media" loading="lazy">`;
  }

  async function loadAdminDashboard() {
    try {
      const [spotsRes, lbRes, fbRes] = await Promise.all([
        fetch('/api/guesser?action=admin_spots', { credentials: 'same-origin' }),
        fetch('/api/guesser?action=leaderboard', { credentials: 'same-origin' }),
        fetch('/api/guesser?action=admin_feedback', { credentials: 'same-origin' })
      ]);
      if (spotsRes.status === 401 || spotsRes.status === 403) {
        window.location.replace('/403.html');
        return;
      }
      const spotsData = spotsRes.ok ? await spotsRes.json() : { spots: [] };
      const lbData = lbRes.ok ? await lbRes.json() : { allTime: [] };
      const fbData = fbRes.ok ? await fbRes.json() : { feedback: [] };
      const fbItems = fbData.feedback || [];
      if (tabFbCount) tabFbCount.textContent = String(fbItems.length);

      if (feedbackList) {
        if (!fbItems.length) {
          feedbackList.innerHTML = '<div class="ga-card" style="text-align:center;color:#94a3b8;">No player feedback received yet.</div>';
        } else {
          feedbackList.innerHTML = fbItems.map(f => {
            const stars = '&#9733;'.repeat(Math.max(1, Math.min(5, Number(f.rating) || 1)));
            return `
              <div class="ga-row" style="grid-template-columns: 1fr auto;">
                <div class="ga-row-meta">
                  <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                    <span style="color:#fbbf24;font-size:1.1rem;letter-spacing:2px;">${stars}</span>
                    <strong style="color:#ffffff;">${escapeHtml(f.username || 'Guest')}</strong>
                    <span style="font-size:0.76rem;color:#6e7681;">${escapeHtml((f.created_at || '').slice(0, 16))}</span>
                  </div>
                  <p style="margin:4px 0 0;color:#d0d7de;font-size:0.86rem;">${escapeHtml(f.note || '(No note)')}</p>
                </div>
                <div class="ga-row-actions">
                  <button type="button" class="ga-btn-danger" data-ga-del-fb="${escapeHtml(f.id)}">
                    <i class="fa-solid fa-trash-can"></i> Delete
                  </button>
                </div>
              </div>
            `;
          }).join('');
        }
      }

      const all = spotsData.spots || [];
      allSpotsCache = all;
      const pending = all.filter(s => s.status === 'pending');
      const approved = all.filter(s => s.status === 'approved');

      if (statPending) statPending.textContent = String(pending.length);
      if (statApproved) statApproved.textContent = String(approved.length);
      if (statPlayers) statPlayers.textContent = String((lbData.allTime || []).length);
      if (tabPendingCount) tabPendingCount.textContent = String(pending.length);
      if (tabApprovedCount) tabApprovedCount.textContent = String(approved.length);

      if (pendingList) {
        if (!pending.length) {
          pendingList.innerHTML = '<div class="ga-card" style="text-align:center;color:#94a3b8;">No pending 360&deg; clip requests right now.</div>';
        } else {
          pendingList.innerHTML = pending.map(s => {
            const hasPin = s.x !== null && s.x !== undefined && s.y !== null && s.y !== undefined;
            const pinLabel = hasPin
              ? `Pin: X ${Number(s.x).toFixed(1)}% &bull; Y ${Number(s.y).toFixed(1)}%`
              : '<span style="color:#fbbf24;font-weight:700;">Position not set yet</span>';
            return `
              <div class="ga-row">
                <div class="ga-row-media">
                  ${renderMediaEl(s.videoUrl || s.imageUrl || '')}
                  ${s.mapScreenshotUrl ? `<a href="${escapeHtml(s.mapScreenshotUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;margin-top:8px;border:1px solid rgba(251,191,36,0.4);border-radius:8px;overflow:hidden;"><img src="${escapeHtml(s.mapScreenshotUrl)}" alt="Pause map location" loading="lazy" style="width:100%;max-height:110px;object-fit:cover;display:block;"></a>` : ''}
                </div>
                <div class="ga-row-meta">
                  <div><strong style="color:#ffffff;">${escapeHtml(s.title || s.id)}</strong> &bull; by <a href="/profile?u=${encodeURIComponent(s.username || 'member')}" style="color:#ff5ca1;text-decoration:none;">@${escapeHtml(s.username || 'member')}</a></div>
                  <div style="font-size:0.82rem;color:#94a3b8;">${pinLabel}</div>
                  ${s.mapScreenshotUrl ? `<div style="margin-top:4px;"><a href="${escapeHtml(s.mapScreenshotUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:5px;color:#fbbf24;font-size:0.78rem;font-weight:700;text-decoration:none;"><i class="fa-solid fa-map-pin"></i> View Pause-Map Screenshot (+50% Priority)</a></div>` : ''}
                  <div style="font-size:0.76rem;color:#6e7681;">ID: ${escapeHtml(s.id)} &bull; ${escapeHtml((s.created_at || '').slice(0, 16))}</div>
                </div>
                <div class="ga-row-actions">
                  <button type="button" class="ga-btn-pin" data-ga-open-pin="${escapeHtml(s.id)}" data-ga-pin-mode="approve_spot">
                    <i class="fa-solid fa-location-crosshairs"></i> ${hasPin ? 'Review Pin & Approve' : 'Set Pin & Approve'}
                  </button>
                  ${hasPin ? `<button type="button" class="ga-btn-primary" data-ga-act="approve_spot" data-ga-id="${escapeHtml(s.id)}"><i class="fa-solid fa-check"></i> Quick Approve</button>` : ''}
                  <button type="button" class="ga-btn-danger" data-ga-act="reject_spot" data-ga-id="${escapeHtml(s.id)}">
                    <i class="fa-solid fa-trash-can"></i> Reject
                  </button>
                </div>
              </div>
            `;
          }).join('');
        }
      }

      if (approvedList) {
        if (!approved.length) {
          approvedList.innerHTML = '<div class="ga-card" style="text-align:center;color:#94a3b8;">No approved live clips yet. Pin and approve pending clips first.</div>';
        } else {
          approvedList.innerHTML = approved.map(s => `
            <div class="ga-row">
              <div class="ga-row-media">${renderMediaEl(s.videoUrl || s.imageUrl || '')}</div>
              <div class="ga-row-meta">
                <div><strong style="color:#ffffff;">${escapeHtml(s.title || s.id)}</strong> &bull; @${escapeHtml(s.username || 'vicecityhub')}</div>
                <div style="font-size:0.82rem;color:#94a3b8;">Pin: X ${Number(s.x).toFixed(1)}% &bull; Y ${Number(s.y).toFixed(1)}%</div>
                <div style="font-size:0.76rem;color:#6e7681;">ID: ${escapeHtml(s.id)}</div>
              </div>
              <div class="ga-row-actions">
                <button type="button" class="ga-btn-pin" data-ga-open-pin="${escapeHtml(s.id)}" data-ga-pin-mode="update_spot_pin">
                  <i class="fa-solid fa-location-dot"></i> Edit Pin
                </button>
                <button type="button" class="ga-btn-danger" data-ga-act="delete_spot" data-ga-id="${escapeHtml(s.id)}">
                  <i class="fa-solid fa-trash-can"></i> Delete
                </button>
              </div>
            </div>
          `).join('');
        }
      }
    } catch (e) {
      showToast('Failed to load admin data');
    }
  }

  document.addEventListener('click', async (e) => {
    const openPinBtn = e.target.closest('[data-ga-open-pin]');
    if (openPinBtn) {
      const id = openPinBtn.getAttribute('data-ga-open-pin');
      const mode = openPinBtn.getAttribute('data-ga-pin-mode') || 'approve_spot';
      const spot = allSpotsCache.find(s => s.id === id);
      if (spot) openPinModal(spot, mode);
      return;
    }

    const delFbBtn = e.target.closest('[data-ga-del-fb]');
    if (delFbBtn) {
      const fbId = delFbBtn.getAttribute('data-ga-del-fb');
      delFbBtn.disabled = true;
      try {
        const res = await fetch('/api/guesser?action=delete_feedback', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ feedbackId: fbId })
        });
        if (res.ok) {
          showToast('Feedback deleted');
          loadAdminDashboard();
        }
      } catch (err) {
        delFbBtn.disabled = false;
      }
      return;
    }

    const actBtn = e.target.closest('[data-ga-act]');
    if (!actBtn) return;
    const action = actBtn.getAttribute('data-ga-act');
    const spotId = actBtn.getAttribute('data-ga-id');
    actBtn.disabled = true;
    try {
      const res = await fetch(`/api/guesser?action=${encodeURIComponent(action)}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spotId })
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        showToast(action === 'approve_spot' ? 'Approved live!' : 'Spot removed');
        loadAdminDashboard();
      } else {
        showToast(data.error || 'Action failed');
        actBtn.disabled = false;
      }
    } catch (err) {
      showToast('Network error');
      actBtn.disabled = false;
    }
  });

  const refreshBtn = document.getElementById('ga-refresh-btn');
  if (refreshBtn) refreshBtn.addEventListener('click', loadAdminDashboard);

  if (pickerEl) {
    pickerEl.addEventListener('click', (e) => {
      const rect = pickerEl.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      picked = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
      if (pickerPin) {
        pickerPin.style.left = `${picked.x}%`;
        pickerPin.style.top = `${picked.y}%`;
        pickerPin.style.display = 'block';
      }
      if (pickerCoordsEl) pickerCoordsEl.textContent = `Pinned: X ${picked.x}% | Y ${picked.y}%`;
    });
  }

  if (clipFileInput) {
    clipFileInput.addEventListener('change', async () => {
      const file = clipFileInput.files && clipFileInput.files[0];
      if (!file) return;
      if (uploadStatus) uploadStatus.textContent = 'Uploading clip...';
      try {
        uploadedUrl = await uploadChunkedMedia(file, uploadStatus);
        if (uploadStatus) uploadStatus.textContent = 'Clip uploaded and ready.';
        if (clipPreview) {
          clipPreview.src = uploadedUrl;
          clipPreview.style.display = 'block';
        }
      } catch (err) {
        uploadedUrl = '';
        if (uploadStatus) uploadStatus.textContent = err.message || 'Upload failed.';
      }
    });
  }

  if (publishBtn) {
    publishBtn.addEventListener('click', async () => {
      if (!uploadedUrl || !picked) {
        if (publishMsg) publishMsg.textContent = 'Upload a clip and drop a pin first.';
        return;
      }
      publishBtn.disabled = true;
      try {
        const res = await fetch('/api/guesser?action=submit_spot', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageUrl: uploadedUrl, x: picked.x, y: picked.y })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Publish failed');
        if (publishMsg) publishMsg.textContent = 'Published live!';
        uploadedUrl = '';
        picked = null;
        if (clipFileInput) clipFileInput.value = '';
        if (clipPreview) clipPreview.style.display = 'none';
        if (pickerPin) pickerPin.style.display = 'none';
        loadAdminDashboard();
      } catch (err) {
        if (publishMsg) publishMsg.textContent = err.message || 'Error publishing.';
      } finally {
        publishBtn.disabled = false;
      }
    });
  }

  async function verifyAdmin() {
    try {
      const res = await fetch('/api/auth?action=me', { credentials: 'same-origin' });
      const data = res.ok ? await res.json() : null;
      if (!data || !data.authenticated || !data.user || data.user.role !== 'admin') {
        window.location.replace('/403.html');
        return;
      }
      if (badgeEl) badgeEl.innerHTML = `<i class="fa-solid fa-shield-halved"></i> @${escapeHtml(data.user.username)}`;
      if (mainEl) mainEl.style.display = 'block';
      loadAdminDashboard();
    } catch (e) {
      window.location.replace('/403.html');
    }
  }

  verifyAdmin();
});
