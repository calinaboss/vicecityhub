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
  const modalLeafletEl = document.getElementById('ga-modal-leaflet');
  const modalZoomLabel = document.getElementById('ga-modal-zoom-label');
  const modalCoords = document.getElementById('ga-modal-coords');
  const modalSaveBtn = document.getElementById('ga-modal-save-btn');
  const modalZoomIn = document.getElementById('ga-modal-zoom-in');
  const modalZoomOut = document.getElementById('ga-modal-zoom-out');
  const modalZoomReset = document.getElementById('ga-modal-zoom-reset');

  const LF_MIN_LAT = -760;
  const LF_MAX_LAT = -195;
  const LF_MIN_LNG = 195;
  const LF_MAX_LNG = 795;
  let modalLeafletMap = null;
  let modalLeafletBounds = null;
  let modalLeafletMarker = null;

  let allSpotsCache = [];
  let allFeedbackCache = [];
  let activeFbFilter = 'with_notes';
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

  function safeHttpsUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\')) return raw;
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' ? u.href : '';
    } catch (e) {
      return '';
    }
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

  function pctToLatLng(xPct, yPct) {
    const lat = LF_MAX_LAT - (yPct / 100) * (LF_MAX_LAT - LF_MIN_LAT);
    const lng = LF_MIN_LNG + (xPct / 100) * (LF_MAX_LNG - LF_MIN_LNG);
    return L.latLng(lat, lng);
  }

  function latLngToPct(latlng) {
    const x = ((latlng.lng - LF_MIN_LNG) / (LF_MAX_LNG - LF_MIN_LNG)) * 100;
    const y = ((LF_MAX_LAT - latlng.lat) / (LF_MAX_LAT - LF_MIN_LAT)) * 100;
    return { x, y };
  }

  function getModalCoverMinZoom() {
    if (!modalLeafletEl) return 0.5;
    const w = modalLeafletEl.clientWidth || 520;
    const h = modalLeafletEl.clientHeight || 420;
    const zW = Math.log2(w / (LF_MAX_LNG - LF_MIN_LNG));
    const zH = Math.log2(h / (LF_MAX_LAT - LF_MIN_LAT));
    return Math.max(0.25, zW, zH);
  }

  function updateModalZoomReadout() {
    if (!modalLeafletMap || !modalZoomLabel) return;
    const z = modalLeafletMap.getZoom();
    modalZoomLabel.textContent = `Z ${z.toFixed(1)}`;
  }

  function initModalLeaflet() {
    if (modalLeafletMap || !modalLeafletEl || typeof window.L === 'undefined') return;
    modalLeafletBounds = L.latLngBounds([LF_MIN_LAT, LF_MIN_LNG], [LF_MAX_LAT, LF_MAX_LNG]);
    const minZ = getModalCoverMinZoom();
    modalLeafletMap = L.map(modalLeafletEl, {
      crs: L.CRS.Simple,
      preferCanvas: true,
      minZoom: minZ,
      maxZoom: 7,
      zoomSnap: 0,
      zoomDelta: 1,
      wheelDebounceTime: 10,
      wheelPxPerZoomLevel: 28,
      bounceAtZoomLimits: false,
      inertia: true,
      zoomControl: false,
      attributionControl: false,
      maxBounds: modalLeafletBounds,
      maxBoundsViscosity: 1.0,
      doubleClickZoom: false
    });

    L.tileLayer('https://gta6.fbritoferreira.com/tiles/night/{z}/{z},{y},{x}.webp', {
      tileSize: 256,
      minZoom: -1,
      minNativeZoom: 0,
      maxNativeZoom: 5,
      maxZoom: 7,
      noWrap: true,
      keepBuffer: 4,
      bounds: L.latLngBounds([-800, 160], [-160, 832])
    }).addTo(modalLeafletMap);

    modalLeafletMap.on('zoomend', updateModalZoomReadout);
    const adminLabels = [
      { name: 'Vice City', x: 503.9, y: 489.7 },
      { name: 'Vice Beach', x: 558.6, y: 485.3 },
      { name: 'Port Gellhorn', x: 305.8, y: 379.8 },
      { name: 'Ambrosia', x: 415.8, y: 380.8 },
      { name: 'Waning Sands', x: 503.1, y: 387.4 },
      { name: 'Hamlet', x: 421.4, y: 610.6 },
      { name: 'Capri', x: 289.3, y: 506.8 },
      { name: 'Key Lento', x: 437, y: 700.4 },
      { name: 'Watson Bay', x: 358.9, y: 619.5 },
      { name: 'Gloriana Key', x: 533.3, y: 557 }
    ];
    adminLabels.forEach(item => {
      L.marker([-item.y, item.x], {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'ga-city-lbl',
          html: `<span style="font:800 11px Outfit,sans-serif;color:rgba(255,255,255,0.85);text-shadow:0 1px 4px #000;white-space:nowrap;pointer-events:none;">${item.name}</span>`,
          iconSize: null
        })
      }).addTo(modalLeafletMap);
    });
    modalLeafletMap.on('click', (e) => {
      const pct = latLngToPct(e.latlng);
      if (pct.x >= 0 && pct.x <= 100 && pct.y >= 0 && pct.y <= 100) {
        setModalPin(pct.x, pct.y);
      }
    });
  }

  function resetModalMap() {
    initModalLeaflet();
    if (!modalLeafletMap || !modalLeafletBounds) return;
    modalLeafletMap.invalidateSize({ animate: false });
    const minZ = getModalCoverMinZoom();
    modalLeafletMap.setMinZoom(minZ);
    modalLeafletMap.setView(modalLeafletBounds.getCenter(), Math.min(2.2, minZ + 0.45), { animate: false });
    updateModalZoomReadout();
  }

  function setModalPin(x, y) {
    initModalLeaflet();
    modalPicked = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
    if (modalLeafletMap) {
      const ll = pctToLatLng(modalPicked.x, modalPicked.y);
      if (modalLeafletMarker) {
        modalLeafletMarker.setLatLng(ll);
      } else {
        const icon = L.divIcon({
          className: 'ga-lf-pin-wrap',
          html: '<div style="width:26px;height:26px;border-radius:50%;border:2px solid #fff;background:#ff2a85 url(assets/images/guesser/pin-guess.webp?v=1) center/cover no-repeat;box-shadow:0 2px 10px rgba(0,0,0,0.85);"></div>',
          iconSize: [26, 26],
          iconAnchor: [13, 13]
        });
        modalLeafletMarker = L.marker(ll, { icon, interactive: false }).addTo(modalLeafletMap);
      }
    }
    modalCoords.textContent = `Pin: X ${modalPicked.x}% | Y ${modalPicked.y}%`;
    modalSaveBtn.disabled = false;
  }

  function openPinModal(spot, actionType) {
    activeSpot = spot;
    activeAction = actionType;
    modalPicked = null;
    if (modalLeafletMarker && modalLeafletMap) {
      modalLeafletMap.removeLayer(modalLeafletMarker);
      modalLeafletMarker = null;
    }
    modalSaveBtn.disabled = true;
    modalCoords.textContent = 'Click on the map to place the exact pin';

    const mediaUrl = spot.videoUrl || spot.imageUrl || '';
    if (modalVideo) {
      modalVideo.src = mediaUrl;
      modalVideo.load();
      modalVideo.play().catch(() => {});
    }

    const safeRefUrl = safeHttpsUrl(spot.mapScreenshotUrl);
    if (safeRefUrl && modalRefWrap && modalRefImg && modalRefLink) {
      modalRefWrap.style.display = 'block';
      modalRefImg.src = safeRefUrl;
      modalRefLink.href = safeRefUrl;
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
    setTimeout(() => {
      resetModalMap();
      if (spot.x !== null && spot.x !== undefined && spot.y !== null && spot.y !== undefined && Number.isFinite(Number(spot.x)) && Number.isFinite(Number(spot.y))) {
        setModalPin(Number(spot.x), Number(spot.y));
      }
    }, 60);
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

  if (modalZoomIn) {
    modalZoomIn.addEventListener('click', () => {
      initModalLeaflet();
      if (modalLeafletMap) modalLeafletMap.zoomIn(1);
    });
  }
  if (modalZoomOut) {
    modalZoomOut.addEventListener('click', () => {
      initModalLeaflet();
      if (modalLeafletMap) modalLeafletMap.zoomOut(1);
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

  function renderFeedbackList() {
    if (!feedbackList) return;
    const withNotes = allFeedbackCache.filter(f => (f.note || '').trim().length > 0);
    const noNotes = allFeedbackCache.filter(f => (f.note || '').trim().length === 0);

    const cNotes = document.getElementById('ga-fb-notes-count');
    const cStars = document.getElementById('ga-fb-stars-count');
    const cAll = document.getElementById('ga-fb-all-count');
    const avgEl = document.getElementById('ga-fb-avg');
    if (cNotes) cNotes.textContent = String(withNotes.length);
    if (cStars) cStars.textContent = String(noNotes.length);
    if (cAll) cAll.textContent = String(allFeedbackCache.length);
    if (avgEl) {
      if (allFeedbackCache.length) {
        const avg = allFeedbackCache.reduce((s, f) => s + (Number(f.rating) || 0), 0) / allFeedbackCache.length;
        avgEl.textContent = `Avg: ${avg.toFixed(2)} / 5 (${allFeedbackCache.length} total)`;
      } else {
        avgEl.textContent = '';
      }
    }

    const items = activeFbFilter === 'with_notes'
      ? withNotes
      : (activeFbFilter === 'no_notes' ? noNotes : allFeedbackCache);

    if (!items.length) {
      feedbackList.innerHTML = '<div class="ga-card" style="text-align:center;color:#94a3b8;">No feedback in this filter yet.</div>';
      return;
    }

    feedbackList.innerHTML = items.map(f => {
      const stars = '&#9733;'.repeat(Math.max(1, Math.min(5, Number(f.rating) || 1)));
      const noteText = (f.note || '').trim();
      return `
        <div class="ga-row" style="grid-template-columns: 1fr auto;">
          <div class="ga-row-meta">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <span style="color:#fbbf24;font-size:1.1rem;letter-spacing:2px;">${stars}</span>
              <strong style="color:#ffffff;">${escapeHtml(f.username || 'Guest')}</strong>
              <span style="font-size:0.76rem;color:#6e7681;">${escapeHtml((f.created_at || '').slice(0, 16))}</span>
            </div>
            ${noteText ? `<p style="margin:4px 0 0;color:#d0d7de;font-size:0.86rem;">${escapeHtml(noteText)}</p>` : ''}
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

  document.querySelectorAll('[data-fb-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeFbFilter = btn.getAttribute('data-fb-filter') || 'with_notes';
      document.querySelectorAll('[data-fb-filter]').forEach(b => b.classList.toggle('active', b === btn));
      renderFeedbackList();
    });
  });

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
      allFeedbackCache = fbItems;
      if (tabFbCount) tabFbCount.textContent = String(fbItems.length);
      renderFeedbackList();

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
            const safeRefUrl = safeHttpsUrl(s.mapScreenshotUrl);
            return `
              <div class="ga-row">
                <div class="ga-row-media">
                  ${renderMediaEl(s.videoUrl || s.imageUrl || '')}
                  ${safeRefUrl ? `<a href="${escapeHtml(safeRefUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;margin-top:8px;border:1px solid rgba(251,191,36,0.4);border-radius:8px;overflow:hidden;"><img src="${escapeHtml(safeRefUrl)}" alt="Pause map location" loading="lazy" style="width:100%;max-height:110px;object-fit:cover;display:block;"></a>` : ''}
                </div>
                <div class="ga-row-meta">
                  <div><strong style="color:#ffffff;">${escapeHtml(s.title || s.id)}</strong> &bull; by <a href="/profile?u=${encodeURIComponent(s.username || 'member')}" style="color:#ff5ca1;text-decoration:none;">@${escapeHtml(s.username || 'member')}</a></div>
                  <div style="font-size:0.82rem;color:#94a3b8;">${pinLabel}</div>
                  ${safeRefUrl ? `<div style="margin-top:4px;"><a href="${escapeHtml(safeRefUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:5px;color:#fbbf24;font-size:0.78rem;font-weight:700;text-decoration:none;"><i class="fa-solid fa-map-pin"></i> View Pause-Map Screenshot (+50% Priority)</a></div>` : ''}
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
