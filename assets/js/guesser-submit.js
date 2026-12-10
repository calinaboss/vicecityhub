document.addEventListener('DOMContentLoaded', () => {
  const authGate = document.getElementById('gs-auth-gate');
  const formEl = document.getElementById('gs-form');
  const usernameEl = document.getElementById('gs-username');

  const clipInput = document.getElementById('gs-clip-input');
  const clipStatus = document.getElementById('gs-clip-status');
  const clipPreview = document.getElementById('gs-clip-preview');

  const refInput = document.getElementById('gs-ref-input');
  const refStatus = document.getElementById('gs-ref-status');
  const refPreview = document.getElementById('gs-ref-preview');

  const mapShell = document.getElementById('gs-map-shell');
  const mapViewport = document.getElementById('gs-map-viewport');
  const mapStage = document.getElementById('gs-map-stage');
  const pinEl = document.getElementById('gs-pin');
  const zoomLabel = document.getElementById('gs-zoom-label');
  const coordsText = document.getElementById('gs-coords-text');

  const zoomInBtn = document.getElementById('gs-zoom-in');
  const zoomOutBtn = document.getElementById('gs-zoom-out');
  const zoomResetBtn = document.getElementById('gs-zoom-reset');
  const expandBtn = document.getElementById('gs-map-expand');
  const doneBtn = document.getElementById('gs-map-done');

  const submitBtn = document.getElementById('gs-submit-btn');
  const submitMsg = document.getElementById('gs-submit-msg');

  let uploadedClipUrl = '';
  let uploadedRefUrl = '';
  let pickedCoords = null;

  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startPanX = 0;
  let startPanY = 0;
  let movedDistance = 0;

  function getMinZoom() {
    if (!mapViewport || !mapStage) return 1;
    const vw = mapViewport.clientWidth || 1;
    const vh = mapViewport.clientHeight || 1;
    const sw = mapStage.offsetWidth || 1;
    const sh = mapStage.offsetHeight || 1;
    return Math.max(1, vw / sw, vh / sh);
  }

  function clampPan() {
    if (!mapViewport || !mapStage) return;
    const vw = mapViewport.clientWidth;
    const vh = mapViewport.clientHeight;
    const sw = mapStage.offsetWidth * zoom;
    const sh = mapStage.offsetHeight * zoom;
    const minX = Math.min(0, vw - sw);
    const minY = Math.min(0, vh - sh);
    panX = Math.max(minX, Math.min(0, panX));
    panY = Math.max(minY, Math.min(0, panY));
  }

  function applyTransform() {
    if (!mapStage) return;
    const minZ = getMinZoom();
    zoom = Math.max(minZ, Math.min(6, zoom));
    clampPan();
    mapStage.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
    mapStage.style.setProperty('--gs-zoom', String(zoom));
    if (zoomLabel) zoomLabel.textContent = `${zoom.toFixed(1)}x`;
  }

  function resetMapView() {
    zoom = getMinZoom();
    const vw = mapViewport.clientWidth;
    const vh = mapViewport.clientHeight;
    const sw = mapStage.offsetWidth * zoom;
    const sh = mapStage.offsetHeight * zoom;
    panX = (vw - sw) / 2;
    panY = (vh - sh) / 2;
    applyTransform();
  }

  function zoomAround(newZoom, clientX, clientY) {
    const rect = mapViewport.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const prevZoom = zoom;
    const minZ = getMinZoom();
    const nextZoom = Math.max(minZ, Math.min(6, newZoom));
    const ratio = nextZoom / prevZoom;
    panX = cx - (cx - panX) * ratio;
    panY = cy - (cy - panY) * ratio;
    zoom = nextZoom;
    applyTransform();
  }

  function placePinFromEvent(clientX, clientY) {
    const rect = mapStage.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = ((clientY - rect.top) / rect.height) * 100;
    if (x < 0 || x > 100 || y < 0 || y > 100) return;
    pickedCoords = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
    pinEl.style.left = `${pickedCoords.x}%`;
    pinEl.style.top = `${pickedCoords.y}%`;
    pinEl.style.display = 'block';
    coordsText.textContent = `Pinned location: X ${pickedCoords.x}% | Y ${pickedCoords.y}%`;
  }

  if (mapViewport) {
    mapViewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      zoomAround(zoom * factor, e.clientX, e.clientY);
    }, { passive: false });

    mapViewport.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      dragging = true;
      movedDistance = 0;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      startPanX = panX;
      startPanY = panY;
      mapViewport.setPointerCapture(e.pointerId);
    });

    mapViewport.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      movedDistance = Math.hypot(dx, dy);
      if (movedDistance > 4) {
        panX = startPanX + dx;
        panY = startPanY + dy;
        applyTransform();
      }
    });

    mapViewport.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      try { mapViewport.releasePointerCapture(e.pointerId); } catch (err) {}
      if (movedDistance <= 6) {
        placePinFromEvent(e.clientX, e.clientY);
      }
    });

    mapViewport.addEventListener('pointercancel', () => {
      dragging = false;
    });
  }

  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
      const rect = mapViewport.getBoundingClientRect();
      zoomAround(zoom * 1.35, rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
  }

  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
      const rect = mapViewport.getBoundingClientRect();
      zoomAround(zoom / 1.35, rect.left + rect.width / 2, rect.top + rect.height / 2);
    });
  }

  if (zoomResetBtn) {
    zoomResetBtn.addEventListener('click', resetMapView);
  }

  function toggleExpanded(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !mapShell.classList.contains('is-expanded');
    mapShell.classList.toggle('is-expanded', next);
    document.body.style.overflow = next ? 'hidden' : '';
    if (expandBtn) {
      expandBtn.innerHTML = next
        ? '<i class="fa-solid fa-compress"></i> <span>Minimize</span>'
        : '<i class="fa-solid fa-expand"></i> <span>Expand</span>';
    }
    requestAnimationFrame(() => applyTransform());
  }

  if (expandBtn) expandBtn.addEventListener('click', () => toggleExpanded());
  if (doneBtn) doneBtn.addEventListener('click', () => toggleExpanded(false));
  window.addEventListener('resize', () => applyTransform());

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  async function uploadMediaFile(file, statusEl) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const chunkSize = 600000;
    const totalChunks = Math.max(1, Math.ceil(buf.length / chunkSize));
    const firstB64 = bytesToBase64(buf.subarray(0, Math.min(chunkSize, buf.length)));
    if (statusEl) statusEl.textContent = `Uploading 1 / ${totalChunks}...`;

    const initRes = await fetch('/api/media?action=init', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mime_type: file.type,
        total_bytes: buf.length,
        total_chunks: totalChunks,
        data_b64: firstB64
      })
    });
    const initData = await initRes.json();
    if (!initRes.ok || !initData.media_url) {
      throw new Error(initData.error || 'Upload failed');
    }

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
      if (!chunkRes.ok) {
        const errData = await chunkRes.json().catch(() => ({}));
        throw new Error(errData.error || 'Chunk upload failed');
      }
    }

    return initData.media_url;
  }

  if (clipInput) {
    clipInput.addEventListener('change', async () => {
      const file = clipInput.files && clipInput.files[0];
      if (!file) return;
      if (!/^video\/(mp4|webm)$/i.test(file.type)) {
        clipStatus.style.color = '#f87171';
        clipStatus.textContent = 'Only MP4 or WebM video clips are accepted.';
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        clipStatus.style.color = '#f87171';
        clipStatus.textContent = 'Clip is too large. Keep it 5-7 seconds and under 15MB.';
        return;
      }
      clipStatus.style.color = '#94a3b8';
      clipStatus.textContent = 'Uploading 360° clip...';
      try {
        uploadedClipUrl = await uploadMediaFile(file, clipStatus);
        clipStatus.style.color = '#34d399';
        clipStatus.textContent = '360° clip uploaded and ready.';
        clipPreview.src = uploadedClipUrl;
        clipPreview.style.display = 'block';
      } catch (err) {
        uploadedClipUrl = '';
        clipStatus.style.color = '#f87171';
        clipStatus.textContent = err.message || 'Upload failed.';
      }
    });
  }

  async function stripExifToWebp(file) {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image file.'));
        el.src = imgUrl;
      });
      const maxDim = 1600;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        const ratio = Math.min(maxDim / w, maxDim / h);
        w = Math.max(1, Math.round(w * ratio));
        h = Math.max(1, Math.round(h * ratio));
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('Image encoding failed.')), 'image/webp', 0.85);
      });
      return new File([blob], 'map-ref.webp', { type: 'image/webp' });
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  if (refInput) {
    refInput.addEventListener('change', async () => {
      const file = refInput.files && refInput.files[0];
      if (!file) return;
      if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
        refStatus.style.color = '#f87171';
        refStatus.textContent = 'Only JPG, PNG, or WebP screenshots are accepted.';
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        refStatus.style.color = '#f87171';
        refStatus.textContent = 'Screenshot must be under 10MB.';
        return;
      }
      refStatus.style.color = '#94a3b8';
      refStatus.textContent = 'Sanitizing & uploading pause-map screenshot...';
      try {
        const cleanFile = await stripExifToWebp(file);
        uploadedRefUrl = await uploadMediaFile(cleanFile, refStatus);
        refStatus.style.color = '#34d399';
        refStatus.textContent = 'Pause-map screenshot uploaded and ready.';
        refPreview.src = uploadedRefUrl;
        refPreview.style.display = 'block';
      } catch (err) {
        uploadedRefUrl = '';
        refStatus.style.color = '#f87171';
        refStatus.textContent = err.message || 'Upload failed.';
      }
    });
  }

  if (formEl) {
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!uploadedClipUrl) {
        submitMsg.style.color = '#f87171';
        submitMsg.textContent = 'Please upload your 5-7s 360° video clip first.';
        return;
      }
      if (!uploadedRefUrl) {
        submitMsg.style.color = '#f87171';
        submitMsg.textContent = 'Please upload a pause-map screenshot of the exact location.';
        return;
      }
      if (!pickedCoords) {
        submitMsg.style.color = '#f87171';
        submitMsg.textContent = 'Please drop a pin on the Leonida map first.';
        return;
      }
      submitBtn.disabled = true;
      submitMsg.style.color = '#94a3b8';
      submitMsg.textContent = 'Submitting clip for admin review...';
      try {
        const res = await fetch('/api/guesser?action=submit_spot', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageUrl: uploadedClipUrl,
            mapScreenshotUrl: uploadedRefUrl,
            x: pickedCoords.x,
            y: pickedCoords.y
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Submission failed');
        submitMsg.style.color = '#34d399';
        submitMsg.textContent = 'Clip submitted! Once approved by an admin, you earn +1 point on the Top Contributors Leaderboard.';
        uploadedClipUrl = '';
        uploadedRefUrl = '';
        pickedCoords = null;
        formEl.reset();
        clipPreview.style.display = 'none';
        refPreview.style.display = 'none';
        pinEl.style.display = 'none';
        clipStatus.textContent = '';
        refStatus.textContent = '';
        coordsText.textContent = 'Click anywhere on the map to place the exact pin.';
      } catch (err) {
        submitMsg.style.color = '#f87171';
        submitMsg.textContent = err.message || 'Submission failed.';
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  async function initAuth() {
    try {
      const res = await fetch('/api/auth?action=me', { credentials: 'same-origin' });
      const data = res.ok ? await res.json() : null;
      if (data && data.authenticated && data.user) {
        if (usernameEl) usernameEl.textContent = `@${data.user.username || 'member'}`;
        if (authGate) authGate.style.display = 'none';
        if (formEl) formEl.style.display = 'flex';
        requestAnimationFrame(() => resetMapView());
      } else {
        if (authGate) authGate.style.display = 'block';
        if (formEl) formEl.style.display = 'none';
      }
    } catch (err) {
      if (authGate) authGate.style.display = 'block';
      if (formEl) formEl.style.display = 'none';
    }
  }

  initAuth();
});
