(function () {
  const MAX_BYTES = 45 * 1024 * 1024;
  const MAX_SECONDS = 85;
  const CHUNK_BYTES = 540 * 1024;

  const authGate = document.getElementById('gw-auth-gate');
  const formWrap = document.getElementById('gw-form-wrap');
  const signedAsEl = document.getElementById('gw-signed-as');
  const form = document.getElementById('gw-submit-form');
  const fileInput = document.getElementById('gw-video-file');
  const fileNameEl = document.getElementById('gw-file-name');
  const previewVideo = document.getElementById('gw-preview-video');
  const progressWrap = document.getElementById('gw-progress-wrap');
  const progressBar = document.getElementById('gw-progress-bar');
  const progressText = document.getElementById('gw-progress-text');
  const statusMsg = document.getElementById('gw-status-msg');
  const submitBtn = document.getElementById('gw-submit-btn');
  const confirmModal = document.getElementById('gw-confirm-modal');
  const confirmClose = document.getElementById('gw-confirm-close');
  const confirmYes = document.getElementById('gw-confirm-yes');
  const confirmNo = document.getElementById('gw-confirm-no');
  const cfName = document.getElementById('gw-cf-name');
  const cfMedal = document.getElementById('gw-cf-medal');
  const cfContact = document.getElementById('gw-cf-contact');

  let selectedFile = null;
  let pendingPayload = null;

  function setStatus(text, color) {
    if (!statusMsg) return;
    statusMsg.style.color = color || '#cbd5e1';
    statusMsg.textContent = text;
  }

  function bytesToBase64(uint8) {
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < uint8.length; i += step) {
      binary += String.fromCharCode.apply(null, uint8.subarray(i, i + step));
    }
    return btoa(binary);
  }

  function checkDuration(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => {
        const dur = v.duration;
        URL.revokeObjectURL(url);
        resolve(Number.isFinite(dur) ? dur : 0);
      };
      v.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(0);
      };
      v.src = url;
    });
  }

  async function uploadLosslessMp4(file) {
    const buffer = await file.arrayBuffer();
    const uint8 = new Uint8Array(buffer);
    const totalBytes = uint8.byteLength;
    const totalChunks = Math.max(1, Math.ceil(totalBytes / CHUNK_BYTES));

    if (progressWrap) progressWrap.style.display = 'block';
    if (progressBar) progressBar.style.width = '5%';
    if (progressText) progressText.textContent = `Uploading original MP4 (1 / ${totalChunks})...`;

    const firstSlice = uint8.subarray(0, Math.min(CHUNK_BYTES, totalBytes));
    const initRes = await fetch('/api/media?action=init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        mime_type: 'video/mp4',
        total_bytes: totalBytes,
        total_chunks: totalChunks,
        data_b64: bytesToBase64(firstSlice)
      })
    });
    const initData = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !initData.media_id) {
      throw new Error(initData.error || 'Video upload init failed.');
    }

    const mediaId = initData.media_id;
    for (let idx = 1; idx < totalChunks; idx++) {
      const start = idx * CHUNK_BYTES;
      const end = Math.min(start + CHUNK_BYTES, totalBytes);
      const slice = uint8.subarray(start, end);
      const pct = Math.round(((idx + 1) / totalChunks) * 100);
      if (progressBar) progressBar.style.width = pct + '%';
      if (progressText) progressText.textContent = `Uploading original MP4 (${idx + 1} / ${totalChunks} - ${pct}%)...`;

      const chRes = await fetch('/api/media?action=chunk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          media_id: mediaId,
          chunk_index: idx,
          data_b64: bytesToBase64(slice)
        })
      });
      const chData = await chRes.json().catch(() => ({}));
      if (!chRes.ok) {
        throw new Error(chData.error || 'Video chunk upload failed.');
      }
    }

    if (progressBar) progressBar.style.width = '100%';
    if (progressText) progressText.textContent = 'Original MP4 uploaded (100% lossless quality).';
    return '/api/media?id=' + mediaId;
  }

  async function initAuth() {
    try {
      const res = await fetch('/api/auth?action=me', { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.authenticated && data.user) {
        if (authGate) authGate.style.display = 'none';
        if (formWrap) formWrap.style.display = 'block';
        if (signedAsEl) signedAsEl.textContent = '@' + data.user.username;
        return;
      }
    } catch (e) {}
    if (authGate) authGate.style.display = 'block';
    if (formWrap) formWrap.style.display = 'none';
  }

  if (fileInput) {
    fileInput.addEventListener('change', async () => {
      selectedFile = null;
      if (previewVideo) {
        previewVideo.style.display = 'none';
        previewVideo.removeAttribute('src');
      }
      if (progressWrap) progressWrap.style.display = 'none';
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        if (fileNameEl) fileNameEl.textContent = 'No MP4 selected';
        return;
      }
      if (file.type !== 'video/mp4' && !file.name.toLowerCase().endsWith('.mp4')) {
        setStatus('Only .MP4 video files are supported.', '#fca5a5');
        fileInput.value = '';
        return;
      }
      if (file.size > MAX_BYTES) {
        setStatus('File exceeds 45 MB limit. Trim to 1:20 or paste your Medal.tv link instead.', '#fca5a5');
        fileInput.value = '';
        return;
      }
      const dur = await checkDuration(file);
      if (dur > MAX_SECONDS) {
        setStatus('Clip is longer than 1 minute 20 seconds. Please keep edits under 1:20.', '#fca5a5');
        fileInput.value = '';
        return;
      }
      selectedFile = file;
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      if (fileNameEl) fileNameEl.textContent = `${file.name} (${mb} MB - Original Quality)`;
      if (previewVideo) {
        previewVideo.src = URL.createObjectURL(file);
        previewVideo.style.display = 'block';
      }
      setStatus('', '');
    });
  }

  async function executeSubmission(payload) {
    if (!payload) return;
    if (submitBtn) submitBtn.disabled = true;
    setStatus('Preparing submission...', '#93c5fd');

    try {
      let videoUrl = '';
      if (selectedFile) {
        setStatus('Uploading MP4 in original quality (do not close this tab)...', '#93c5fd');
        videoUrl = await uploadLosslessMp4(selectedFile);
      }

      setStatus('Saving contest entry...', '#93c5fd');
      const res = await fetch('/api/contest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: payload.fullName,
          medalUsername: payload.medalUsername,
          contactInfo: payload.contactInfo,
          category: payload.category,
          platform: payload.platform,
          medalUrl: payload.medalUrl,
          videoUrl,
          website_url: payload.hp
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setStatus(data.error || 'Could not submit entry.', '#fca5a5');
      } else {
        setStatus('Entry submitted successfully! Good luck in the $150 Giveaway.', '#4ade80');
        form.reset();
        selectedFile = null;
        if (fileNameEl) fileNameEl.textContent = 'No MP4 selected';
        if (previewVideo) {
          previewVideo.style.display = 'none';
          previewVideo.removeAttribute('src');
        }
        if (progressWrap) progressWrap.style.display = 'none';
      }
    } catch (err) {
      setStatus(err && err.message ? err.message : 'Network error during upload.', '#fca5a5');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
      pendingPayload = null;
    }
  }

  function closeConfirmModal() {
    if (confirmModal) confirmModal.classList.remove('open');
  }

  if (confirmClose) confirmClose.addEventListener('click', closeConfirmModal);
  if (confirmNo) confirmNo.addEventListener('click', closeConfirmModal);
  if (confirmModal) {
    confirmModal.addEventListener('click', (e) => {
      if (e.target === confirmModal) closeConfirmModal();
    });
  }
  if (confirmYes) {
    confirmYes.addEventListener('click', () => {
      const payload = pendingPayload;
      closeConfirmModal();
      executeSubmission(payload);
    });
  }

  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fullName = (document.getElementById('gw-full-name')?.value || '').trim();
      const medalUsername = (document.getElementById('gw-medal-username')?.value || '').trim();
      const contactInfo = (document.getElementById('gw-contact')?.value || '').trim();
      const category = document.getElementById('gw-category')?.value || 'GTA Clips';
      const platform = document.getElementById('gw-platform')?.value || 'PC';
      const medalUrl = (document.getElementById('gw-medal-url')?.value || '').trim();
      const hp = (document.getElementById('gw-hp-field')?.value || '').trim();

      if (!medalUrl || !/^https:\/\/(www\.)?medal\.tv\/.+/i.test(medalUrl)) {
        setStatus('You must import/post your edit or clip on Medal.tv first and paste your https://medal.tv/... link.', '#fca5a5');
        return;
      }

      pendingPayload = { fullName, medalUsername, contactInfo, category, platform, medalUrl, hp };
      if (cfName) cfName.textContent = fullName;
      if (cfMedal) cfMedal.textContent = medalUsername;
      if (cfContact) cfContact.textContent = contactInfo;
      if (confirmModal) {
        confirmModal.classList.add('open');
      } else {
        executeSubmission(pendingPayload);
      }
    });
  }

  initAuth();
})();
