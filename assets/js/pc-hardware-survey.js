document.addEventListener('DOMContentLoaded', () => {
  const totalEl = document.getElementById('sv-total-tests');
  const savedEl = document.getElementById('sv-saved-rigs');
  const vram8El = document.getElementById('sv-vram-8');
  const ram32El = document.getElementById('sv-ram-32');
  const ready60El = document.getElementById('sv-ready-60');
  const statusEl = document.getElementById('sv-status-line');
  const gpuListEl = document.getElementById('sv-top-gpus');
  const cpuListEl = document.getElementById('sv-top-cpus');

  function renderBarList(container, items, isGpu) {
    if (!container) return;
    container.textContent = '';
    if (!Array.isArray(items) || items.length === 0) {
      const p = document.createElement('p');
      p.style.cssText = 'font-size:0.84rem;color:#94a3b8;margin:0;';
      p.textContent = 'No community builds recorded yet. Run a benchmark on /can-i-run-it to be the first!';
      container.appendChild(p);
      return;
    }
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
        a.textContent = item.gpuName + (item.vramGb ? ' (' + item.vramGb + 'GB)' : '');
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
      meta.textContent = Number(item.tests || 0).toLocaleString() + ' (' + Number(item.sharePct || 0).toFixed(1) + '%)' + fpsPart;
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

  fetch('/api/pc-builds?action=summary', { credentials: 'omit' })
    .then(r => r.ok ? r.json() : null)
    .then(data => {
      if (!data || !data.ok) {
        if (statusEl) statusEl.textContent = 'Live survey data is temporarily unavailable. Please refresh shortly.';
        return;
      }
      const total = Number(data.totalTests || 0);
      const saved = Number(data.savedRigs || 0);
      const m = data.metrics || {};

      if (totalEl) totalEl.textContent = total.toLocaleString();
      if (savedEl) savedEl.textContent = saved.toLocaleString();
      if (vram8El) vram8El.textContent = total > 0 ? Number(m.vramLe8Pct || 0).toFixed(1) + '%' : '--%';
      if (ram32El) ram32El.textContent = total > 0 ? Number(m.ramGe32Pct || 0).toFixed(1) + '%' : '--%';
      if (ready60El) ready60El.textContent = total > 0 ? Number(m.ready60Pct || 0).toFixed(1) + '%' : '--%';
      if (statusEl) {
        const updated = String(data.updatedAt || '').slice(0, 16).replace('T', ' ');
        statusEl.textContent = total > 0
          ? 'Live survey active · NVMe SSD adoption: ' + Number(m.nvmePct || 0).toFixed(1) + '% · Updated ' + updated + ' UTC'
          : 'Live telemetry initialized today. Run your first GTA 6 FPS test on /can-i-run-it to populate the live charts.';
      }
      renderBarList(gpuListEl, data.topGpus || [], true);
      renderBarList(cpuListEl, data.topCpus || [], false);
    })
    .catch(() => {
      if (statusEl) statusEl.textContent = 'Could not connect to telemetry endpoint right now.';
    });
});
