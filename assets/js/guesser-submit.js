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
  const leafletContainer = document.getElementById('gs-leaflet-map');
  const zoomLabel = document.getElementById('gs-zoom-label');
  const coordsText = document.getElementById('gs-coords-text');

  const zoomInBtn = document.getElementById('gs-zoom-in');
  const zoomOutBtn = document.getElementById('gs-zoom-out');
  const zoomResetBtn = document.getElementById('gs-zoom-reset');
  const expandBtn = document.getElementById('gs-map-expand');
  const doneBtn = document.getElementById('gs-map-done');

  const submitBtn = document.getElementById('gs-submit-btn');
  const submitMsg = document.getElementById('gs-submit-msg');
  const formLoadedAt = Date.now();

  let uploadedClipUrl = '';
  let uploadedRefUrl = '';
  let pickedCoords = null;

  const LF_MIN_LAT = -760;
  const LF_MAX_LAT = -195;
  const LF_MIN_LNG = 195;
  const LF_MAX_LNG = 795;
  let leafletMap = null;
  let leafletBounds = null;
  let pinMarker = null;
  let mapResizeObs = null;

  const LEONIDA_MAP_LABELS = {
    counties: [
      { name: 'Vice-Dale County', x: 508, y: 462 },
      { name: 'Leonard County', x: 486.8, y: 395.5 },
      { name: 'Kelly County', x: 351.2, y: 398.2 },
      { name: 'Lummox County', x: 412.7, y: 293 },
      { name: 'Mariana County', x: 372.7, y: 640.4 },
      { name: 'Grassrivers', x: 395, y: 545 },
      { name: 'Leonida Keys', x: 437, y: 716 }
    ],
    cities: [
      { name: 'Vice City', x: 503.9, y: 489.7 },
      { name: 'Vice Beach', x: 558.6, y: 485.3 },
      { name: 'Port Gellhorn', x: 305.8, y: 379.8 },
      { name: 'Ambrosia', x: 415.8, y: 380.8 },
      { name: 'Waning Sands', x: 503.1, y: 387.4 },
      { name: 'Hamlet', x: 421.4, y: 610.6 },
      { name: 'Capri', x: 289.3, y: 506.8 },
      { name: 'Key Lento', x: 437, y: 700.4 },
      { name: 'Watson Bay', x: 358.9, y: 619.5 },
      { name: 'Gloriana Key', x: 533.3, y: 557 },
      { name: 'Millport', x: 483.9, y: 308.6 }
    ],
    districts: [
      { name: 'Ocean Beach', x: 569.6, y: 488.3 },
      { name: 'Washington Beach', x: 566.2, y: 442.5 },
      { name: 'Downtown', x: 491.6, y: 514.4 },
      { name: 'Crosstown', x: 492.8, y: 473.5 },
      { name: 'Rockridge', x: 470.9, y: 487.1 },
      { name: 'Little Cuba', x: 474.3, y: 511.9 },
      { name: 'Stockyard', x: 500.3, y: 456.1 },
      { name: 'Southside', x: 454, y: 581.6 },
      { name: 'Catalan Key', x: 511, y: 569.3 },
      { name: 'Salton', x: 462.4, y: 518 },
      { name: 'Tequesta', x: 484.8, y: 546.8 },
      { name: 'Vice Decor District', x: 506.1, y: 443.4 },
      { name: 'Port Vice City', x: 545.9, y: 530.1 },
      { name: 'Vice City Airport', x: 435.5, y: 531.8 },
      { name: 'La Perle', x: 482.2, y: 466.8 },
      { name: 'Belville', x: 479.2, y: 424.5 },
      { name: 'Bayside', x: 499.8, y: 481.1 },
      { name: 'Rialto Islands', x: 523.1, y: 474 },
      { name: 'Peregrine Bay', x: 460.9, y: 621.7 },
      { name: 'Balsero', x: 447.3, y: 488.6 },
      { name: 'Allied Crystal', x: 423.5, y: 396.8 },
      { name: 'Gellhorn Raceway', x: 310.4, y: 450.5 }
    ]
  };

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

  function getCoverMinZoom() {
    if (!leafletContainer) return 0.55;
    const w = leafletContainer.clientWidth || 640;
    const h = leafletContainer.clientHeight || 440;
    const zW = Math.log2(w / (LF_MAX_LNG - LF_MIN_LNG));
    const zH = Math.log2(h / (LF_MAX_LAT - LF_MIN_LAT));
    return Math.max(0.45, zW, zH);
  }

  function updateZoomReadout() {
    if (!leafletMap) return;
    const z = leafletMap.getZoom();
    if (zoomLabel) {
      const mult = Math.max(1, Math.pow(2, z - getCoverMinZoom()));
      zoomLabel.textContent = `${mult.toFixed(1)}x`;
    }
    if (leafletContainer) {
      leafletContainer.classList.toggle('gs-show-cities', z >= 1.25);
      leafletContainer.classList.toggle('gs-show-districts', z >= 2.25);
    }
  }

  function clearPinMarker() {
    if (pinMarker && leafletMap) {
      leafletMap.removeLayer(pinMarker);
      pinMarker = null;
    }
  }

  function placePinAtPct(xPct, yPct) {
    if (!leafletMap) return;
    pickedCoords = { x: Number(xPct.toFixed(2)), y: Number(yPct.toFixed(2)) };
    const ll = pctToLatLng(pickedCoords.x, pickedCoords.y);
    if (pinMarker) {
      pinMarker.setLatLng(ll);
    } else {
      const icon = L.divIcon({
        className: 'gs-lf-pin-icon',
        html: '<div style="width:28px;height:28px;border-radius:50%;background:url(\'assets/images/guesser/pin-guess.webp?v=1\') center/cover no-repeat;border:2px solid #ffffff;box-shadow:0 2px 10px rgba(0,0,0,0.8);"></div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
      pinMarker = L.marker(ll, { icon, interactive: false }).addTo(leafletMap);
    }
    if (coordsText) {
      coordsText.textContent = `Pinned location: X ${pickedCoords.x}% | Y ${pickedCoords.y}%`;
    }
  }

  function addLeonidaLabels() {
    if (!leafletMap) return;
    const addGroup = (list, cls) => {
      list.forEach(item => {
        L.marker([-item.y, item.x], {
          interactive: false,
          keyboard: false,
          icon: L.divIcon({
            className: `gs-map-lbl ${cls}`,
            html: item.name,
            iconSize: null
          })
        }).addTo(leafletMap);
      });
    };
    addGroup(LEONIDA_MAP_LABELS.counties, 'gs-map-lbl-county');
    addGroup(LEONIDA_MAP_LABELS.cities, 'gs-map-lbl-city');
    addGroup(LEONIDA_MAP_LABELS.districts, 'gs-map-lbl-district');
  }

  function initLeafletMap() {
    if (leafletMap || !leafletContainer || typeof window.L === 'undefined') return;
    leafletBounds = L.latLngBounds([LF_MIN_LAT, LF_MIN_LNG], [LF_MAX_LAT, LF_MAX_LNG]);
    const initialMinZ = getCoverMinZoom();
    leafletMap = L.map(leafletContainer, {
      crs: L.CRS.Simple,
      preferCanvas: true,
      minZoom: initialMinZ,
      maxZoom: 7,
      zoomSnap: 0,
      zoomDelta: 1,
      wheelDebounceTime: 10,
      wheelPxPerZoomLevel: 28,
      bounceAtZoomLimits: false,
      fadeAnimation: false,
      inertia: true,
      inertiaDeceleration: 2800,
      tapTolerance: 15,
      zoomControl: false,
      attributionControl: false,
      maxBounds: leafletBounds,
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
      keepBuffer: 8,
      updateWhenZooming: false,
      bounds: L.latLngBounds([-800, 160], [-160, 832])
    }).addTo(leafletMap);

    addLeonidaLabels();

    leafletMap.on('zoomend zoom', updateZoomReadout);
    leafletMap.on('click', (e) => {
      const pct = latLngToPct(e.latlng);
      if (pct.x < 0 || pct.x > 100 || pct.y < 0 || pct.y > 100) return;
      placePinAtPct(pct.x, pct.y);
    });

    if (typeof ResizeObserver !== 'undefined' && !mapResizeObs) {
      mapResizeObs = new ResizeObserver(() => {
        if (!leafletMap) return;
        leafletMap.invalidateSize({ animate: false, pan: false });
        const minZ = getCoverMinZoom();
        leafletMap.setMinZoom(minZ);
        if (leafletMap.getZoom() < minZ) {
          leafletMap.setZoom(minZ, { animate: false });
        }
        updateZoomReadout();
      });
      mapResizeObs.observe(leafletContainer);
    }
  }

  function resetMapView() {
    initLeafletMap();
    if (!leafletMap || !leafletBounds) return;
    leafletMap.invalidateSize({ animate: false, pan: false });
    const minZ = getCoverMinZoom();
    leafletMap.setMinZoom(minZ);
    const center = L.latLng((LF_MIN_LAT + LF_MAX_LAT) / 2, (LF_MIN_LNG + LF_MAX_LNG) / 2);
    const startZ = Math.min(2.0, minZ + 0.25);
    leafletMap.setView(center, startZ, { animate: false });
    updateZoomReadout();
  }

  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
      initLeafletMap();
      if (leafletMap) leafletMap.zoomIn(1);
    });
  }

  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
      initLeafletMap();
      if (leafletMap) leafletMap.zoomOut(1);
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
    requestAnimationFrame(() => {
      if (leafletMap) {
        leafletMap.invalidateSize({ animate: false, pan: false });
        const minZ = getCoverMinZoom();
        leafletMap.setMinZoom(minZ);
        if (leafletMap.getZoom() < minZ) leafletMap.setZoom(minZ, { animate: false });
        updateZoomReadout();
      }
    });
  }

  if (expandBtn) expandBtn.addEventListener('click', () => toggleExpanded());
  if (doneBtn) doneBtn.addEventListener('click', () => toggleExpanded(false));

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
            y: pickedCoords.y,
            website_url_hp: document.getElementById('gs-website-hp')?.value || '',
            form_loaded_at: formLoadedAt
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
        clearPinMarker();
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
