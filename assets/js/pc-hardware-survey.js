document.addEventListener('DOMContentLoaded', () => {
  const totalEl = document.getElementById('sv-total-tests');
  const liveEl = document.getElementById('sv-live-tests');
  const savedEl = document.getElementById('sv-saved-rigs');
  const vram8El = document.getElementById('sv-vram-8');
  const ram32El = document.getElementById('sv-ram-32');
  const ram16El = document.getElementById('sv-ram-16');
  const ready60El = document.getElementById('sv-ready-60');
  const statusEl = document.getElementById('sv-status-line');
  const gpuListEl = document.getElementById('sv-top-gpus');
  const cpuListEl = document.getElementById('sv-top-cpus');

  function renderBarList(container, items, isGpu) {
    if (!container || !Array.isArray(items) || items.length === 0) return;
    container.textContent = '';
    const maxCount = Math.max(1, Number(items[0].tests || 1));
    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'sv-row';

      const head = document.createElement('div');
      head.className = 'sv-row-head';

      if (isGpu && item.gpuId) {
        const a = document.createElement('a');
        a.className = 'sv-row-name';
        a.href = '/can-i-run-it/' + encodeURIComponent(item.gpuId);
        a.textContent = item.gpuName + (item.vramGb && !/\d+\s*gb/i.test(item.gpuName) ? ' (' + item.vramGb + 'GB)' : '');
        head.appendChild(a);
      } else {
        const s = document.createElement('span');
        s.className = 'sv-row-name';
        s.textContent = item.cpuName || 'CPU';
        head.appendChild(s);
      }

      const meta = document.createElement('span');
      meta.className = 'sv-row-meta';
      const fpsPart = isGpu && item.avgFps ? ' · ~' + item.avgFps + ' FPS' : '';
      meta.textContent = Number(item.sharePct || 0).toFixed(1) + '% (' + Number(item.tests || 0).toLocaleString() + ')' + fpsPart;
      head.appendChild(meta);

      const track = document.createElement('div');
      track.className = 'sv-bar-track';
      const fill = document.createElement('div');
      fill.className = 'sv-bar-fill';
      const widthPct = Math.max(6, Math.min(100, Math.round((Number(item.tests || 0) / maxCount) * 100)));
      fill.style.width = widthPct + '%';
      track.appendChild(fill);

      row.appendChild(head);
      row.appendChild(track);
      container.appendChild(row);
    });
  }

  fetch('/api/pc-builds?action=summary&v=2', { credentials: 'omit' })
    .then(r => r.ok ? r.json() : null)
    .then(data => {
      if (!data || !data.ok) return;
      const total = Number(data.totalTests || 0);
      const live = Number(data.liveTests || 0);
      const saved = Number(data.savedRigs || 0);
      const m = data.metrics || {};

      if (totalEl && total > 0) totalEl.textContent = total.toLocaleString();
      if (liveEl) liveEl.textContent = live.toLocaleString() + ' live';
      if (savedEl) savedEl.textContent = saved.toLocaleString();
      if (vram8El && total > 0) vram8El.textContent = Number(m.vramLe8Pct || 0).toFixed(1) + '%';
      if (ram32El && total > 0) ram32El.textContent = Number(m.ramGe32Pct || 0).toFixed(1) + '%';
      if (ram16El && total > 0) ram16El.textContent = Number(m.ramLe16Pct || 0).toFixed(1) + '%';
      if (ready60El && total > 0) ready60El.textContent = Number(m.ready60Pct || 0).toFixed(1) + '%';
      if (statusEl && total > 0) {
        const updated = String(data.updatedAt || '').slice(0, 16).replace('T', ' ');
        statusEl.textContent = 'Live Turso telemetry synced · NVMe SSD: ' + Number(m.nvmePct || 0).toFixed(1) + '% · HDD: ' + Number(m.hddPct || 0).toFixed(1) + '% · Updated ' + updated + ' UTC';
      }
      renderBarList(gpuListEl, data.topGpus || [], true);
      renderBarList(cpuListEl, data.topCpus || [], false);
    })
    .catch(() => {});
});
