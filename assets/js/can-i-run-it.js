document.addEventListener('DOMContentLoaded', () => {
  let hardwareData = { gpus: [], cpus: [] };

  const gpuSelect = document.getElementById('gpu-select');
  const cpuSelect = document.getElementById('cpu-select');
  const gpuSearch = document.getElementById('gpu-search');
  const cpuSearch = document.getElementById('cpu-search');
  const gpuChipsContainer = document.getElementById('gpu-suggestions-chips');
  const cpuChipsContainer = document.getElementById('cpu-suggestions-chips');
  const ramSelect = document.getElementById('ram-select');
  const storageSelect = document.getElementById('storage-select');
  const resSelect = document.getElementById('resolution-select');
  const presetSelect = document.getElementById('preset-select');
  const upscalerSelect = document.getElementById('upscaler-select');

  const resultContainer = document.getElementById('estimator-result');
  const fpsNumber = document.getElementById('fps-number');
  const fpsRange = document.getElementById('fps-range');
  const verdictPill = document.getElementById('verdict-pill');
  const verdictSummary = document.getElementById('verdict-summary');

  const gpuStatusText = document.getElementById('gpu-status-text');
  const cpuStatusText = document.getElementById('cpu-status-text');
  const ramStatusText = document.getElementById('ram-status-text');
  const storageStatusText = document.getElementById('storage-status-text');

  const bottleneckBar = document.getElementById('bottleneck-bar');
  const bottleneckDesc = document.getElementById('bottleneck-desc');

  const presetButtons = document.querySelectorAll('.benchmark-preset-btn');

  const defaultPopularCPUs = [
    { label: '7800X3D', match: '7800x3d' },
    { label: '13600K', match: '13600k' },
    { label: '5600X', match: '5600x' },
    { label: '14700K', match: '14700k' },
    { label: '3600', match: '3600' }
  ];

  const defaultPopularGPUs = [
    { label: 'RTX 4070', match: '4070' },
    { label: 'RTX 3060', match: '3060' },
    { label: 'RX 6700 XT', match: '6700' },
    { label: 'RTX 4060', match: '4060' },
    { label: 'GTX 1660S', match: '1660' }
  ];

  function populateSelect(selectEl, items, placeholder) {
    if (!selectEl) return;
    const currentVal = selectEl.value;
    selectEl.innerHTML = `<option value="">-- ${placeholder} --</option>`;

    const vendors = {};
    items.forEach(item => {
      const v = item.vendor || 'Other';
      if (!vendors[v]) vendors[v] = [];
      vendors[v].push(item);
    });

    Object.keys(vendors).forEach(vendor => {
      const group = document.createElement('optgroup');
      group.label = vendor;
      vendors[vendor].forEach(item => {
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = item.name + (item.vram ? ` (${item.vram}GB)` : '');
        group.appendChild(opt);
      });
      selectEl.appendChild(group);
    });

    if (currentVal && items.some(i => i.id === currentVal)) {
      selectEl.value = currentVal;
    }
  }

  function matchHardware(item, query) {
    if (!query) return true;
    const rawQ = query.toLowerCase().trim();
    const tokens = rawQ.replace(/[-_]/g, ' ').split(/\s+/).filter(Boolean);
    if (!tokens.length) return true;
    const rawSearchable = (item.name + ' ' + item.id + ' ' + (item.vendor || '')).toLowerCase();
    const spaceSearchable = rawSearchable.replace(/[-_]/g, ' ');
    const combined = rawSearchable + ' ' + spaceSearchable;
    return tokens.every(token => combined.includes(token));
  }

  function renderSuggestions(container, defaultList, query, allItems, selectEl, searchInput, placeholder) {
    if (!container) return;
    container.innerHTML = '';
    let chips = [];
    if (query && query.trim().length > 0) {
      const matches = allItems.filter(i => matchHardware(i, query));
      chips = matches.slice(0, 5).map(m => {
        let shortName = m.name
          .replace(/^(NVIDIA GeForce|AMD Radeon|Intel Core|AMD Ryzen)\s+/i, '')
          .replace(/\s+(Desktop Processor|Processor)/i, '');
        return { label: shortName, id: m.id };
      });
    }
    if (chips.length === 0) {
      chips = defaultList.map(def => {
        const found = allItems.find(i => i.id.toLowerCase().includes(def.match) || i.name.toLowerCase().includes(def.match));
        return { label: def.label, id: found ? found.id : null };
      }).filter(c => c.id !== null);
    }

    chips.forEach(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggestion-chip';
      btn.setAttribute('data-id', c.id);
      if (selectEl && selectEl.value === c.id) {
        btn.classList.add('active');
      }
      btn.textContent = c.label;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        if (searchInput) searchInput.value = '';
        populateSelect(selectEl, allItems, placeholder);
        selectEl.value = c.id;
        calculatePerformance();
        renderSuggestions(container, defaultList, '', allItems, selectEl, searchInput, placeholder);
      });
      container.appendChild(btn);
    });
  }

  function filterOptions(selectEl, searchInput, items, placeholder, chipsContainer, defaultList) {
    if (!selectEl || !searchInput) return;
    const q = searchInput.value.toLowerCase().trim();
    if (chipsContainer && defaultList) {
      renderSuggestions(chipsContainer, defaultList, q, items, selectEl, searchInput, placeholder);
    }
    if (!q) {
      populateSelect(selectEl, items, placeholder);
      return;
    }
    const filtered = items.filter(i => matchHardware(i, q));
    populateSelect(selectEl, filtered, placeholder);
    if (filtered.length > 0) {
      selectEl.value = filtered[0].id;
      calculatePerformance();
    }
  }

  function applyPresetConfig(presetKey) {
    if (!hardwareData.gpus.length || !hardwareData.cpus.length) return;

    if (presetKey === 'console') {
      if (gpuSelect) gpuSelect.value = 'rx-6700';
      if (cpuSelect) cpuSelect.value = 'ryzen-7-3700x';
      if (ramSelect) ramSelect.value = '16';
      if (storageSelect) storageSelect.value = 'nvme';
      if (resSelect) resSelect.value = '1440p';
      if (presetSelect) presetSelect.value = 'high';
      if (upscalerSelect) upscalerSelect.value = 'quality';
    } else if (presetKey === 'budget') {
      if (gpuSelect) gpuSelect.value = 'gtx-1660-super';
      if (cpuSelect) cpuSelect.value = 'ryzen-5-3600';
      if (ramSelect) ramSelect.value = '16';
      if (storageSelect) storageSelect.value = 'sata';
      if (resSelect) resSelect.value = '1080p';
      if (presetSelect) presetSelect.value = 'medium';
      if (upscalerSelect) upscalerSelect.value = 'quality';
    } else if (presetKey === 'sweetspot') {
      if (gpuSelect) gpuSelect.value = 'rtx-4070';
      if (cpuSelect) cpuSelect.value = 'ryzen-5-7600x';
      if (ramSelect) ramSelect.value = '32';
      if (storageSelect) storageSelect.value = 'nvme';
      if (resSelect) resSelect.value = '1440p';
      if (presetSelect) presetSelect.value = 'high';
      if (upscalerSelect) upscalerSelect.value = 'quality';
    } else if (presetKey === 'enthusiast') {
      if (gpuSelect) gpuSelect.value = 'rtx-4080-super';
      if (cpuSelect) cpuSelect.value = 'ryzen-7-7800x3d';
      if (ramSelect) ramSelect.value = '32';
      if (storageSelect) storageSelect.value = 'nvme';
      if (resSelect) resSelect.value = '4k';
      if (presetSelect) presetSelect.value = 'ultra-rt';
      if (upscalerSelect) upscalerSelect.value = 'quality';
    }

    presetButtons.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.preset === presetKey);
    });

    calculatePerformance();
  }

  function calculatePerformance() {
    const gpuId = gpuSelect ? gpuSelect.value : '';
    const cpuId = cpuSelect ? cpuSelect.value : '';

    if (gpuChipsContainer) {
      gpuChipsContainer.querySelectorAll('.suggestion-chip').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-id') === gpuId);
      });
    }
    if (cpuChipsContainer) {
      cpuChipsContainer.querySelectorAll('.suggestion-chip').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-id') === cpuId);
      });
    }

    if (!gpuId || !cpuId) {
      if (resultContainer) resultContainer.style.display = 'none';
      return;
    }

    const gpu = hardwareData.gpus.find(g => g.id === gpuId);
    const cpu = hardwareData.cpus.find(c => c.id === cpuId);

    if (!gpu || !cpu) return;

    const ramGb = ramSelect ? parseInt(ramSelect.value, 10) : 16;
    const storage = storageSelect ? storageSelect.value : 'nvme';
    const resolution = resSelect ? resSelect.value : '1440p';
    const preset = presetSelect ? presetSelect.value : 'high';
    const upscaler = upscalerSelect ? upscalerSelect.value : 'quality';

    const resMultipliers = {
      '1080p': 1.0,
      '1440p': 0.75,
      '4k': 0.48
    };

    const presetMultipliers = {
      'low': 1.35,
      'medium': 1.18,
      'high': 1.0,
      'ultra': 0.84,
      'ultra-rt': 0.68
    };

    const upscalerMultipliers = {
      'native': 1.0,
      'quality': 1.30,
      'balanced': 1.45,
      'performance': 1.65
    };

    const vramDemands = {
      '1080p': { 'low': 4, 'medium': 6, 'high': 6, 'ultra': 8, 'ultra-rt': 8 },
      '1440p': { 'low': 6, 'medium': 8, 'high': 8, 'ultra': 10, 'ultra-rt': 12 },
      '4k': { 'low': 8, 'medium': 10, 'high': 12, 'ultra': 14, 'ultra-rt': 16 }
    };

    const gpuBaseFps = gpu.score * 0.62;
    const resFactor = resMultipliers[resolution] || 0.75;
    const presetFactor = presetMultipliers[preset] || 1.0;
    const upscalerFactor = upscalerMultipliers[upscaler] || 1.30;

    let gpuDemandFps = gpuBaseFps * resFactor * presetFactor * upscalerFactor;

    const cpuMaxFps = cpu.score * 0.65;
    let finalFps = gpuDemandFps;
    let bottleneckPct = 0;
    let bottleneckText = '';

    if (gpuDemandFps > cpuMaxFps) {
      const overshoot = gpuDemandFps - cpuMaxFps;
      finalFps = cpuMaxFps + (overshoot * 0.12);
      bottleneckPct = Math.min(65, Math.round(((gpuDemandFps - cpuMaxFps) / gpuDemandFps) * 100));
      bottleneckText = `CPU bottleneck: Processor will limit frame rates in dense city scenes (${bottleneckPct}% CPU bound).`;
    } else {
      finalFps = gpuDemandFps;
      bottleneckPct = Math.min(55, Math.round(((cpuMaxFps - gpuDemandFps) / cpuMaxFps) * 55));
      if (bottleneckPct > 20) {
        bottleneckText = `GPU bound: Graphics card operating at full capacity while processor has headroom (${bottleneckPct}% headroom).`;
      } else {
        bottleneckText = 'Balanced system: CPU and GPU workloads are evenly matched.';
      }
    }

    let ramPenalty = 1.0;
    let ramNotice = 'Optimal RAM';
    if (ramGb < 12) {
      ramPenalty = 0.85;
      ramNotice = 'Warning: Severe stuttering expected below 16GB RAM.';
    } else if (ramGb < 16) {
      ramPenalty = 0.92;
      ramNotice = '12GB RAM may experience occasional hitching.';
    } else if (ramGb === 16 && resolution === '4k') {
      ramPenalty = 0.95;
      ramNotice = '16GB RAM: High capacity for 1080p/1440p; 32GB recommended for 4K.';
    } else if (ramGb >= 32) {
      ramNotice = '32GB+ RAM: Flawless background headroom.';
    } else {
      ramNotice = '16GB RAM: Standard baseline for GTA 6.';
    }

    let storagePenalty = 1.0;
    let storageNotice = 'DirectStorage Ready';
    if (storage === 'hdd') {
      storagePenalty = 0.94;
      storageNotice = 'Warning: Mechanical HDD causes texture pop-in & heavy 1% low stutter.';
    } else if (storage === 'sata') {
      storagePenalty = 0.98;
      storageNotice = 'SATA SSD: Adequate streaming speeds.';
    } else {
      storageNotice = 'NVMe SSD: Rapid direct asset streaming.';
    }

    const requiredVram = vramDemands[resolution][preset] || 8;
    let vramNotice = `${gpu.vram}GB VRAM`;
    if (gpu.vram < requiredVram) {
      const vramDeficit = requiredVram - gpu.vram;
      const vramPenalty = Math.max(0.75, 1.0 - (vramDeficit * 0.05));
      finalFps *= vramPenalty;
      vramNotice = `Warning: ${requiredVram}GB VRAM needed. Texture drops likely.`;
    }

    finalFps = finalFps * ramPenalty * storagePenalty;
    const avgFps = Math.max(14, Math.round(finalFps));

    const lowMultiplier = storage === 'hdd' ? 0.52 : (ramGb < 16 ? 0.65 : 0.80);
    const minFps = Math.max(8, Math.round(avgFps * lowMultiplier));
    const maxFps = Math.round(avgFps * 1.15);

    if (fpsNumber) {
      fpsNumber.textContent = `${avgFps} FPS`;
    }

    if (fpsRange) {
      fpsRange.textContent = `Expected 1% Lows ~${minFps} FPS &bull; Peak ~${maxFps} FPS`;
    }

    if (verdictPill && verdictSummary) {
      verdictPill.className = 'verdict-pill';
      if (avgFps >= 80) {
        verdictPill.classList.add('ultra');
        verdictPill.textContent = 'Enthusiast Tier (80+ FPS)';
        verdictSummary.textContent = 'Silky smooth high-refresh gameplay with maximum visual fidelity.';
      } else if (avgFps >= 60) {
        verdictPill.classList.add('recommended');
        verdictPill.textContent = '60+ FPS Recommended';
        verdictSummary.textContent = 'Comfortable competitive console-surpassing performance.';
      } else if (avgFps >= 40) {
        verdictPill.classList.add('playable');
        verdictPill.textContent = 'Playable (40 - 59 FPS)';
        verdictSummary.textContent = 'Solid playable performance on par with current-gen base consoles.';
      } else {
        verdictPill.classList.add('struggle');
        verdictPill.textContent = 'Below 40 FPS';
        verdictSummary.textContent = 'Significant frame drops expected. Lower resolution or set upscaler to Performance.';
      }
    }

    if (bottleneckBar) {
      bottleneckBar.style.width = `${Math.min(100, Math.max(8, bottleneckPct))}%`;
    }

    if (bottleneckDesc) {
      bottleneckDesc.textContent = bottleneckText;
    }

    if (gpuStatusText) {
      gpuStatusText.textContent = `${gpu.name} &bull; ${vramNotice}`;
    }

    if (cpuStatusText) {
      cpuStatusText.textContent = `${cpu.name} &bull; Tier Score ${cpu.score}`;
    }

    if (ramStatusText) {
      ramStatusText.textContent = `${ramGb}GB System Memory &bull; ${ramNotice}`;
    }

    if (storageStatusText) {
      storageStatusText.textContent = `${storage.toUpperCase()} Drive &bull; ${storageNotice}`;
    }

    if (resultContainer) {
      resultContainer.style.display = 'block';
    }
  }

  fetch('assets/data/hardware.json?v=1.0')
    .then(r => r.ok ? r.json() : { gpus: [], cpus: [] })
    .then(data => {
      hardwareData = data;
      populateSelect(gpuSelect, hardwareData.gpus, 'Select Graphics Card (GPU)');
      populateSelect(cpuSelect, hardwareData.cpus, 'Select Processor (CPU)');

      renderSuggestions(gpuChipsContainer, defaultPopularGPUs, '', hardwareData.gpus, gpuSelect, gpuSearch, 'Select Graphics Card (GPU)');
      renderSuggestions(cpuChipsContainer, defaultPopularCPUs, '', hardwareData.cpus, cpuSelect, cpuSearch, 'Select Processor (CPU)');

      if (gpuSelect) gpuSelect.value = 'rtx-4070';
      if (cpuSelect) cpuSelect.value = 'ryzen-5-7600x';
      if (ramSelect) ramSelect.value = '32';
      if (storageSelect) storageSelect.value = 'nvme';
      if (resSelect) resSelect.value = '1440p';
      if (presetSelect) presetSelect.value = 'high';
      if (upscalerSelect) upscalerSelect.value = 'quality';

      calculatePerformance();
    })
    .catch(() => {});

  if (gpuSearch) {
    gpuSearch.addEventListener('input', () => {
      filterOptions(gpuSelect, gpuSearch, hardwareData.gpus, 'Select Graphics Card (GPU)', gpuChipsContainer, defaultPopularGPUs);
    });
    gpuSearch.addEventListener('focus', () => {
      if (!gpuSearch.value.trim()) {
        renderSuggestions(gpuChipsContainer, defaultPopularGPUs, '', hardwareData.gpus, gpuSelect, gpuSearch, 'Select Graphics Card (GPU)');
      }
    });
  }

  if (cpuSearch) {
    cpuSearch.addEventListener('input', () => {
      filterOptions(cpuSelect, cpuSearch, hardwareData.cpus, 'Select Processor (CPU)', cpuChipsContainer, defaultPopularCPUs);
    });
    cpuSearch.addEventListener('focus', () => {
      if (!cpuSearch.value.trim()) {
        renderSuggestions(cpuChipsContainer, defaultPopularCPUs, '', hardwareData.cpus, cpuSelect, cpuSearch, 'Select Processor (CPU)');
      }
    });
  }

  const triggers = [gpuSelect, cpuSelect, ramSelect, storageSelect, resSelect, presetSelect, upscalerSelect];
  triggers.forEach(el => {
    if (el) el.addEventListener('change', calculatePerformance);
  });

  presetButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      applyPresetConfig(btn.dataset.preset);
    });
  });
});
