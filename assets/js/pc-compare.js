(function () {
  const CONSOLE_PROFILES = {
    ps5: {
      label: 'PlayStation 5',
      gpu: { id: 'ps5-gpu', name: 'PlayStation 5 (RDNA 2 36CU)', score: 96, vram: 12, rt: 0.86, fg: 'fsr3' },
      cpu: { id: 'ps5-cpu', name: 'PlayStation 5 (Zen 2 8-Core)', score: 112 },
      ram: 16,
      storage: 'nvme'
    },
    ps5pro: {
      label: 'PlayStation 5 Pro',
      gpu: { id: 'ps5pro-gpu', name: 'PlayStation 5 Pro (RDNA 3.5 + PSSR)', score: 148, vram: 16, rt: 1.0, fg: 'fsr3' },
      cpu: { id: 'ps5pro-cpu', name: 'PlayStation 5 Pro (Zen 2 Boost)', score: 122 },
      ram: 16,
      storage: 'nvme'
    }
  };

  let hardwareData = { gpus: [], cpus: [] };
  let activeRes = '1440p';
  let activeMode = 'high';
  let consolePresetB = null;

  const els = {
    aGpuSearch: document.getElementById('cmp-a-gpu-search'),
    aGpu: document.getElementById('cmp-a-gpu'),
    aCpuSearch: document.getElementById('cmp-a-cpu-search'),
    aCpu: document.getElementById('cmp-a-cpu'),
    aRam: document.getElementById('cmp-a-ram'),
    aStorage: document.getElementById('cmp-a-storage'),
    aSummary: document.getElementById('cmp-a-summary'),
    bGpuSearch: document.getElementById('cmp-b-gpu-search'),
    bGpu: document.getElementById('cmp-b-gpu'),
    bCpuSearch: document.getElementById('cmp-b-cpu-search'),
    bCpu: document.getElementById('cmp-b-cpu'),
    bRam: document.getElementById('cmp-b-ram'),
    bStorage: document.getElementById('cmp-b-storage'),
    bSummary: document.getElementById('cmp-b-summary'),
    bSub: document.getElementById('cmp-b-sub'),
    swapBtn: document.getElementById('cmp-swap-btn'),
    swapBtn2: document.getElementById('cmp-swap-btn-2'),
    copyBtn: document.getElementById('cmp-copy-link'),
    winnerKicker: document.getElementById('cmp-winner-kicker'),
    winnerTitle: document.getElementById('cmp-winner-title'),
    winnerSub: document.getElementById('cmp-winner-sub'),
    aName: document.getElementById('cmp-res-a-name'),
    bName: document.getElementById('cmp-res-b-name'),
    aFps: document.getElementById('cmp-res-a-fps'),
    bFps: document.getElementById('cmp-res-b-fps'),
    aBar: document.getElementById('cmp-res-a-bar'),
    bBar: document.getElementById('cmp-res-b-bar'),
    aMeta: document.getElementById('cmp-res-a-meta'),
    bMeta: document.getElementById('cmp-res-b-meta'),
    aVram: document.getElementById('cmp-stat-a-vram'),
    bVram: document.getElementById('cmp-stat-b-vram'),
    aBn: document.getElementById('cmp-stat-a-bn'),
    bBn: document.getElementById('cmp-stat-b-bn'),
    aTier: document.getElementById('cmp-stat-a-tier'),
    bTier: document.getElementById('cmp-stat-b-tier')
  };

  function shortGpu(name) {
    return String(name || '').replace(/^(NVIDIA GeForce|AMD Radeon|Intel)\s+/i, '');
  }

  function shortCpu(name) {
    return String(name || '').replace(/^(AMD Ryzen \d|Intel Core(?: Ultra)?(?: i\d)?)\s+/i, '');
  }

  function matchQuery(item, q) {
    if (!q) return true;
    const tokens = q.toLowerCase().trim().replace(/[-_]/g, ' ').split(/\s+/).filter(Boolean);
    const hay = ((item.name || '') + ' ' + (item.id || '') + ' ' + (item.vendor || '')).toLowerCase().replace(/[-_]/g, ' ');
    return tokens.every(t => hay.includes(t));
  }

  function populateSelect(selectEl, items, selectedId) {
    if (!selectEl) return;
    selectEl.innerHTML = '';
    items.forEach(item => {
      const opt = document.createElement('option');
      opt.value = item.id;
      const hasGbInName = /\b\d+\s*gb\b/i.test(item.name || '');
      opt.textContent = item.vram && !hasGbInName ? `${item.name} (${item.vram}GB)` : item.name;
      selectEl.appendChild(opt);
    });
    if (selectedId && items.some(i => i.id === selectedId)) {
      selectEl.value = selectedId;
    } else if (items.length > 0) {
      selectEl.value = items[0].id;
    }
  }

  function evaluateBuild(gpu, cpu, ramGb, storage, res, mode) {
    const engine = window.VchFpsEngine;
    const preset = mode === 'ultra' ? 'ultra' : 'high';
    const frameGen = mode === 'high-fg' ? 'auto-fg' : 'off';
    const r = engine.computeFps({
      gpu,
      cpu,
      resolution: res,
      preset,
      upscaling: 'quality',
      frameGen,
      ramGb,
      storage
    });

    let bnLabel = 'Balanced';
    if (r.noIgpu) {
      bnLabel = 'No iGPU';
    } else if (r.bottleneckType === 'cpu') {
      bnLabel = `CPU Bottleneck (${r.bottleneckPct}%)`;
    } else if (r.bottleneckType === 'heavy-gpu' || r.bottleneckType === 'gpu') {
      bnLabel = 'GPU Bound';
    }

    const fps = r.avgFps;
    const low1 = r.lowFps;
    const vram = r.effectiveVram != null ? r.effectiveVram : Number(gpu.vram || 8);
    let tier = 'Unplayable';
    if (r.noIgpu) tier = 'Discrete GPU Required';
    else if (r.hwRtMissing) tier = 'No HW RT (Below Min)';
    else if (fps >= 90) tier = 'Ultra Smooth';
    else if (fps >= 60) tier = '60+ Smooth';
    else if (fps >= 40) tier = 'Playable';
    else if (fps >= 30) tier = '30 FPS Console';

    return {
      fps,
      baseFps: r.baseFps,
      low1,
      vram,
      vramOk: !r.noIgpu && r.vramDeficit === 0,
      bnLabel,
      tier,
      fgActive: r.fgActive,
      fgHighLatency: r.fgHighLatency,
      hwRtMissing: r.hwRtMissing,
      noIgpu: r.noIgpu,
      ramGb,
      storage
    };
  }

  function getBuildA() {
    const gpu = hardwareData.gpus.find(g => g.id === els.aGpu.value) || hardwareData.gpus[0];
    const cpu = hardwareData.cpus.find(c => c.id === els.aCpu.value) || hardwareData.cpus[0];
    return {
      label: `${shortGpu(gpu.name)} + ${shortCpu(cpu.name)}`,
      gpu,
      cpu,
      ram: parseInt(els.aRam.value, 10) || 16,
      storage: els.aStorage.value || 'nvme'
    };
  }

  function getBuildB() {
    if (consolePresetB && CONSOLE_PROFILES[consolePresetB]) {
      const c = CONSOLE_PROFILES[consolePresetB];
      return { label: c.label, gpu: c.gpu, cpu: c.cpu, ram: c.ram, storage: c.storage, isConsole: true };
    }
    const gpu = hardwareData.gpus.find(g => g.id === els.bGpu.value) || hardwareData.gpus[0];
    const cpu = hardwareData.cpus.find(c => c.id === els.bCpu.value) || hardwareData.cpus[0];
    return {
      label: `${shortGpu(gpu.name)} + ${shortCpu(cpu.name)}`,
      gpu,
      cpu,
      ram: parseInt(els.bRam.value, 10) || 32,
      storage: els.bStorage.value || 'nvme',
      isConsole: false
    };
  }

  function updateSummaryLabels() {
    const stMap = { nvme: 'NVMe SSD', sata: 'SATA SSD', hdd: 'HDD' };
    if (els.aSummary) els.aSummary.textContent = `${els.aRam.value}GB / ${stMap[els.aStorage.value] || 'NVMe'}`;
    if (els.bSummary) els.bSummary.textContent = `${els.bRam.value}GB / ${stMap[els.bStorage.value] || 'NVMe'}`;
  }

  function setFpsDisplay(el, fpsVal) {
    if (!el) return;
    el.textContent = '';
    el.appendChild(document.createTextNode(String(fpsVal)));
    const unit = document.createElement('span');
    unit.textContent = 'FPS';
    el.appendChild(unit);
  }

  function renderComparison() {
    if (!hardwareData.gpus.length || !hardwareData.cpus.length) return;
    updateSummaryLabels();
    const bA = getBuildA();
    const bB = getBuildB();
    const resA = evaluateBuild(bA.gpu, bA.cpu, bA.ram, bA.storage, activeRes, activeMode);
    const resB = evaluateBuild(bB.gpu, bB.cpu, bB.ram, bB.storage, activeRes, activeMode);

    if (els.aName) els.aName.textContent = bA.label;
    if (els.bName) els.bName.textContent = bB.label;
    setFpsDisplay(els.aFps, resA.fps);
    setFpsDisplay(els.bFps, resB.fps);

    const maxFps = Math.max(resA.fps, resB.fps, 60);
    if (els.aBar) els.aBar.style.width = `${Math.min(100, Math.round((resA.fps / maxFps) * 100))}%`;
    if (els.bBar) els.bBar.style.width = `${Math.min(100, Math.round((resB.fps / maxFps) * 100))}%`;

    const modeTag = activeMode === 'high-fg' ? 'High + Frame Gen' : (activeMode === 'ultra' ? 'Ultra' : 'High');
    const formatMeta = (r) => {
      if (r.noIgpu) return `Discrete GPU required • ${activeRes.toUpperCase()} ${modeTag}`;
      const fgBit = r.fgActive ? `Base: ~${r.baseFps} FPS • ` : '';
      const rtBit = r.hwRtMissing ? ' • No HW RT' : '';
      return `${fgBit}1% Low: ~${r.low1} FPS • ${activeRes.toUpperCase()} ${modeTag}${rtBit}`;
    };
    if (els.aMeta) els.aMeta.textContent = formatMeta(resA);
    if (els.bMeta) els.bMeta.textContent = formatMeta(resB);

    if (els.aVram) {
      els.aVram.textContent = resA.noIgpu ? '0 GB (No iGPU)' : `${resA.vram} GB ${resA.vramOk ? '(OK)' : '(Tight)'}`;
      els.aVram.style.color = resA.vramOk ? '#4ade80' : '#fbbf24';
    }
    if (els.bVram) {
      els.bVram.textContent = resB.noIgpu ? '0 GB (No iGPU)' : `${resB.vram} GB ${resB.vramOk ? '(OK)' : '(Tight)'}`;
      els.bVram.style.color = resB.vramOk ? '#4ade80' : '#fbbf24';
    }
    if (els.aBn) els.aBn.textContent = resA.bnLabel;
    if (els.bBn) els.bBn.textContent = resB.bnLabel;
    if (els.aTier) els.aTier.textContent = resA.tier;
    if (els.bTier) els.bTier.textContent = resB.tier;

    const diff = resB.fps - resA.fps;
    const absDiff = Math.abs(diff);
    const base = Math.max(1, Math.min(resA.fps, resB.fps));
    const pct = Math.round((absDiff / base) * 100);

    if (absDiff <= 2) {
      els.winnerKicker.textContent = `${activeRes.toUpperCase()} • ${modeTag.toUpperCase()}`;
      els.winnerTitle.textContent = 'EVEN MATCH';
      els.winnerTitle.style.color = '#fbbf24';
      els.winnerSub.textContent = 'Both builds deliver nearly identical frame rates in GTA 6.';
    } else if (diff > 0) {
      const winnerLabel = bB.isConsole ? bB.label.toUpperCase() : 'BUILD B';
      els.winnerKicker.textContent = `${activeRes.toUpperCase()} • ${modeTag.toUpperCase()}`;
      els.winnerTitle.textContent = `${winnerLabel} WINS (+${absDiff} FPS)`;
      els.winnerTitle.style.color = '#38bdf8';
      els.winnerSub.textContent = `${bB.label} is ~${pct}% faster than Build A here.`;
    } else {
      els.winnerKicker.textContent = `${activeRes.toUpperCase()} • ${modeTag.toUpperCase()}`;
      els.winnerTitle.textContent = `BUILD A WINS (+${absDiff} FPS)`;
      els.winnerTitle.style.color = '#ff5ca1';
      els.winnerSub.textContent = `${bA.label} is ~${pct}% faster than ${bB.isConsole ? bB.label : 'Build B'} here.`;
    }

    if (window.VCHSmartUpgrades && bA.gpu && bA.cpu) {
      const stripEl = document.getElementById('cmp-smart-upgrade-strip');
      if (stripEl) {
        const smartPlan = window.VCHSmartUpgrades.getSmartUpgrades({
          gpu: bA.gpu,
          cpu: bA.cpu,
          ramGb: bA.ram,
          storage: bA.storage,
          resolution: activeRes,
          avgFps: resA.fps,
          vramDeficit: resA.vramOk ? 0 : 2,
          hwRtMissing: resA.hwRtMissing,
          bottleneckType: /cpu/i.test(resA.bnLabel) ? 'cpu' : 'gpu'
        });
        window.VCHSmartUpgrades.renderCompactStrip(stripEl, smartPlan);
      }
    }
  }

  function clearConsolePreset() {
    consolePresetB = null;
    if (els.bSub) els.bSub.textContent = 'PC Build';
    document.querySelectorAll('.cmp-preset-btn').forEach(b => b.classList.remove('active'));
  }

  function applyPreset(presetKey) {
    document.querySelectorAll('.cmp-preset-btn').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-preset') === presetKey);
    });
    if (presetKey === 'ps5' || presetKey === 'ps5pro') {
      consolePresetB = presetKey;
      if (els.bSub) els.bSub.textContent = CONSOLE_PROFILES[presetKey].label;
      renderComparison();
      return;
    }
    consolePresetB = null;
    if (els.bSub) els.bSub.textContent = 'PC Build';
    const map = {
      rtx4060: { gpu: 'rtx-4060', cpu: 'i5-12400f', ram: '16', storage: 'nvme' },
      rtx5070: { gpu: 'rtx-5070', cpu: 'ryzen-7-7800x3d', ram: '32', storage: 'nvme' }
    };
    const p = map[presetKey];
    if (!p) return;
    if (els.bGpuSearch) els.bGpuSearch.value = '';
    if (els.bCpuSearch) els.bCpuSearch.value = '';
    populateSelect(els.bGpu, hardwareData.gpus, p.gpu);
    populateSelect(els.bCpu, hardwareData.cpus, p.cpu);
    els.bRam.value = p.ram;
    els.bStorage.value = p.storage;
    renderComparison();
  }

  function swapBuilds() {
    clearConsolePreset();
    const tmpGpu = els.aGpu.value;
    const tmpCpu = els.aCpu.value;
    const tmpRam = els.aRam.value;
    const tmpStorage = els.aStorage.value;
    populateSelect(els.aGpu, hardwareData.gpus, els.bGpu.value);
    populateSelect(els.aCpu, hardwareData.cpus, els.bCpu.value);
    els.aRam.value = els.bRam.value;
    els.aStorage.value = els.bStorage.value;
    populateSelect(els.bGpu, hardwareData.gpus, tmpGpu);
    populateSelect(els.bCpu, hardwareData.cpus, tmpCpu);
    els.bRam.value = tmpRam;
    els.bStorage.value = tmpStorage;
    renderComparison();
  }

  function bindSearch(searchEl, selectEl, itemsKey, isBuildB) {
    if (!searchEl || !selectEl) return;
    let t = null;
    searchEl.addEventListener('input', () => {
      if (isBuildB) clearConsolePreset();
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        const list = hardwareData[itemsKey].filter(i => matchQuery(i, searchEl.value));
        populateSelect(selectEl, list.length ? list : hardwareData[itemsKey], selectEl.value);
        renderComparison();
      }, 120);
    });
  }

  function bindEvents() {
    bindSearch(els.aGpuSearch, els.aGpu, 'gpus', false);
    bindSearch(els.aCpuSearch, els.aCpu, 'cpus', false);
    bindSearch(els.bGpuSearch, els.bGpu, 'gpus', true);
    bindSearch(els.bCpuSearch, els.bCpu, 'cpus', true);

    [els.aGpu, els.aCpu, els.aRam, els.aStorage].forEach(el => {
      if (el) el.addEventListener('change', renderComparison);
    });
    [els.bGpu, els.bCpu, els.bRam, els.bStorage].forEach(el => {
      if (el) el.addEventListener('change', () => {
        clearConsolePreset();
        renderComparison();
      });
    });

    document.querySelectorAll('[data-cmp-res]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeRes = btn.getAttribute('data-cmp-res') || '1440p';
        document.querySelectorAll('[data-cmp-res]').forEach(b => b.classList.toggle('active', b === btn));
        renderComparison();
      });
    });

    document.querySelectorAll('[data-cmp-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeMode = btn.getAttribute('data-cmp-mode') || 'high';
        document.querySelectorAll('[data-cmp-mode]').forEach(b => b.classList.toggle('active', b === btn));
        renderComparison();
      });
    });

    document.querySelectorAll('.cmp-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => applyPreset(btn.getAttribute('data-preset')));
    });

    if (els.swapBtn) els.swapBtn.addEventListener('click', swapBuilds);
    if (els.swapBtn2) els.swapBtn2.addEventListener('click', swapBuilds);

    if (els.copyBtn) {
      els.copyBtn.addEventListener('click', async () => {
        const u = new URL(window.location.origin + '/pc-compare');
        u.searchParams.set('agpu', els.aGpu.value);
        u.searchParams.set('acpu', els.aCpu.value);
        u.searchParams.set('aram', els.aRam.value);
        u.searchParams.set('astorage', els.aStorage.value);
        if (consolePresetB) {
          u.searchParams.set('bpreset', consolePresetB);
        } else {
          u.searchParams.set('bgpu', els.bGpu.value);
          u.searchParams.set('bcpu', els.bCpu.value);
          u.searchParams.set('bram', els.bRam.value);
          u.searchParams.set('bstorage', els.bStorage.value);
        }
        u.searchParams.set('res', activeRes);
        u.searchParams.set('mode', activeMode);
        try {
          await navigator.clipboard.writeText(u.toString());
          els.copyBtn.textContent = 'Link Copied!';
          setTimeout(() => {
            els.copyBtn.textContent = '';
            const ic = document.createElement('i');
            ic.className = 'fa-solid fa-link';
            els.copyBtn.appendChild(ic);
            els.copyBtn.appendChild(document.createTextNode(' Copy Share Link'));
          }, 1800);
        } catch (e) {}
      });
    }
  }

  fetch('/assets/data/hardware.json?v=3.5')
    .then(r => r.ok ? r.json() : { gpus: [], cpus: [] })
    .then(data => {
      hardwareData = data;
      const p = new URLSearchParams(window.location.search);
      const aGpuId = p.get('agpu') || 'rtx-4060';
      const aCpuId = p.get('acpu') || 'i5-12400f';
      const bGpuId = p.get('bgpu') || 'rtx-5070';
      const bCpuId = p.get('bcpu') || 'ryzen-7-7800x3d';

      populateSelect(els.aGpu, hardwareData.gpus, aGpuId);
      populateSelect(els.aCpu, hardwareData.cpus, aCpuId);
      populateSelect(els.bGpu, hardwareData.gpus, bGpuId);
      populateSelect(els.bCpu, hardwareData.cpus, bCpuId);

      const validRam = ['8', '12', '16', '24', '32', '64'];
      const validStorage = ['nvme', 'sata', 'hdd'];
      if (validRam.includes(p.get('aram'))) els.aRam.value = p.get('aram');
      if (validStorage.includes(p.get('astorage'))) els.aStorage.value = p.get('astorage');
      if (validRam.includes(p.get('bram'))) els.bRam.value = p.get('bram');
      if (validStorage.includes(p.get('bstorage'))) els.bStorage.value = p.get('bstorage');

      const qRes = p.get('res');
      if (qRes && ['1080p', '1440p', '4k'].includes(qRes)) {
        activeRes = qRes;
        document.querySelectorAll('[data-cmp-res]').forEach(b => b.classList.toggle('active', b.getAttribute('data-cmp-res') === activeRes));
      }
      const qMode = p.get('mode');
      if (qMode && ['high', 'ultra', 'high-fg'].includes(qMode)) {
        activeMode = qMode;
        document.querySelectorAll('[data-cmp-mode]').forEach(b => b.classList.toggle('active', b.getAttribute('data-cmp-mode') === activeMode));
      }

      bindEvents();
      const bPreset = p.get('bpreset');
      if (bPreset && CONSOLE_PROFILES[bPreset]) {
        applyPreset(bPreset);
      } else {
        renderComparison();
      }
    })
    .catch(() => {});
})();
