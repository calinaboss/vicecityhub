document.addEventListener('DOMContentLoaded', () => {
  const mapHeightEl = document.getElementById('map-embed-height');
  const mapStyleEl = document.getElementById('map-embed-style');
  const mapCodeEl = document.getElementById('map-embed-code');
  const mapPreviewEl = document.getElementById('map-live-preview');
  const btnCopyMap = document.getElementById('btn-copy-map-embed');

  const fpsResEl = document.getElementById('fps-embed-res');
  const fpsHeightEl = document.getElementById('fps-embed-height');
  const fpsCodeEl = document.getElementById('fps-embed-code');
  const btnCopyFps = document.getElementById('btn-copy-fps-embed');

  const badgeFmtEl = document.getElementById('badge-format-select');
  const badgeVarEl = document.getElementById('badge-variant-select');
  const badgeCodeEl = document.getElementById('badge-embed-code');
  const btnCopyBadge = document.getElementById('btn-copy-badge-code');

  const apiCodeEl = document.getElementById('api-example-code');
  const btnCopyApi = document.getElementById('btn-copy-api-code');

  const toastEl = document.getElementById('toast-notification');
  const toastTextEl = document.getElementById('toast-text');

  function notify(msg) {
    if (!toastEl || !toastTextEl) return;
    toastTextEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove('show'), 2400);
  }

  function copyCode(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => notify(label)).catch(() => {
        prompt('Copy code:', text);
      });
    } else {
      prompt('Copy code:', text);
    }
  }

  const ALLOWED_MAP_HEIGHTS = new Set(['500', '600', '720']);
  const ALLOWED_MAP_STYLES = new Set(['night', 'day']);
  const ALLOWED_FPS_RES = new Set(['1080p', '1440p', '4k']);
  const ALLOWED_FPS_HEIGHTS = new Set(['680', '780']);

  function updateMapEmbed() {
    const h = ALLOWED_MAP_HEIGHTS.has(mapHeightEl?.value) ? mapHeightEl.value : '600';
    const s = ALLOWED_MAP_STYLES.has(mapStyleEl?.value) ? mapStyleEl.value : 'night';
    const src = `https://map.vicecityhub.eu/?style=${s}`;
    const snippet =
      `<iframe src="${src}" width="100%" height="${h}" style="border:0;border-radius:10px;" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups" title="GTA 6 Interactive Leonida Map"></iframe>\n` +
      `<p style="font-size:12px;margin-top:6px;">Interactive GTA 6 Map by <a href="https://vicecityhub.eu/" target="_blank" rel="noopener noreferrer">ViceCityHub.eu</a> &bull; <a href="https://vicecityhub.eu/guesser" target="_blank" rel="noopener noreferrer">GTA 6 Guesser (GeoGuessr)</a> &bull; <a href="https://vicecityhub.eu/can-i-run-it" target="_blank" rel="noopener noreferrer">GTA 6 FPS Test</a></p>`;
    if (mapCodeEl) mapCodeEl.textContent = snippet;
    if (mapPreviewEl && mapPreviewEl.src !== src) mapPreviewEl.src = src;
  }

  function updateFpsEmbed() {
    const r = ALLOWED_FPS_RES.has(fpsResEl?.value) ? fpsResEl.value : '1440p';
    const h = ALLOWED_FPS_HEIGHTS.has(fpsHeightEl?.value) ? fpsHeightEl.value : '780';
    const src = `https://vicecityhub.eu/can-i-run-it?embed=1&res=${r}`;
    const snippet =
      `<iframe src="${src}" width="100%" height="${h}" style="border:0;border-radius:10px;" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups" title="GTA 6 FPS Test & Can My PC Run It Calculator"></iframe>\n` +
      `<p style="font-size:12px;margin-top:6px;">Powered by <a href="https://vicecityhub.eu/can-i-run-it" target="_blank" rel="noopener noreferrer">GTA 6 FPS Test &amp; PC Calculator - ViceCityHub.eu</a></p>`;
    if (fpsCodeEl) fpsCodeEl.textContent = snippet;
  }

  const BADGE_VARIANTS = {
    discord: {
      url: 'https://vicecityhub.eu/discords',
      label: 'Verified GTA 6 Discord on ViceCityHub.eu'
    },
    guesser: {
      url: 'https://vicecityhub.eu/guesser',
      label: 'Play GTA 6 Guesser (GeoGuessr) on ViceCityHub.eu'
    },
    fps: {
      url: 'https://vicecityhub.eu/can-i-run-it',
      label: 'GTA 6 FPS Test - Can My PC Run It? | ViceCityHub.eu'
    },
    map: {
      url: 'https://map.vicecityhub.eu/',
      label: 'GTA 6 Interactive Leonida Map by ViceCityHub.eu'
    }
  };

  function updateBadgeEmbed() {
    const fmt = badgeFmtEl?.value === 'markdown' ? 'markdown' : 'html';
    const v = BADGE_VARIANTS[badgeVarEl?.value] || BADGE_VARIANTS.discord;
    let snippet = '';
    if (fmt === 'markdown') {
      snippet = `[${v.label}](${v.url})`;
    } else {
      snippet = `<a href="${v.url}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:8px;background:#161b22;border:1px solid #30363d;color:#f0f6fc;font-family:sans-serif;font-size:13px;font-weight:700;text-decoration:none;"><span style="width:8px;height:8px;border-radius:50%;background:#ff2a85;display:inline-block;"></span>${v.label}</a>`;
    }
    if (badgeCodeEl) badgeCodeEl.textContent = snippet;
  }

  if (apiCodeEl) {
    apiCodeEl.textContent =
      `const res = await fetch('https://vicecityhub.eu/assets/data/hardware.json');\n` +
      `const data = await res.json();\n` +
      `console.log('GPUs:', data.gpus.length, 'CPUs:', data.cpus.length);`;
  }

  if (mapHeightEl) mapHeightEl.addEventListener('change', updateMapEmbed);
  if (mapStyleEl) mapStyleEl.addEventListener('change', updateMapEmbed);
  if (fpsResEl) fpsResEl.addEventListener('change', updateFpsEmbed);
  if (fpsHeightEl) fpsHeightEl.addEventListener('change', updateFpsEmbed);
  if (badgeFmtEl) badgeFmtEl.addEventListener('change', updateBadgeEmbed);
  if (badgeVarEl) badgeVarEl.addEventListener('change', updateBadgeEmbed);

  if (btnCopyMap) btnCopyMap.addEventListener('click', () => copyCode(mapCodeEl?.textContent || '', 'Map embed code copied!'));
  if (btnCopyFps) btnCopyFps.addEventListener('click', () => copyCode(fpsCodeEl?.textContent || '', 'FPS widget code copied!'));
  if (btnCopyBadge) btnCopyBadge.addEventListener('click', () => copyCode(badgeCodeEl?.textContent || '', 'Badge code copied!'));
  if (btnCopyApi) btnCopyApi.addEventListener('click', () => copyCode(apiCodeEl?.textContent || '', 'Fetch snippet copied!'));

  updateMapEmbed();
  updateFpsEmbed();
  updateBadgeEmbed();
});
