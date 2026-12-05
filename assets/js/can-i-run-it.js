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

  const btnCalculate = document.getElementById('btn-calculate');
  const calcModal = document.getElementById('calc-modal-backdrop');
  const closeCalcModal = document.getElementById('close-calc-modal');
  const modalFpsNum = document.getElementById('modal-fps-num');
  const modalVerdictSummary = document.getElementById('modal-verdict-summary');
  const modalSpecsSummary = document.getElementById('modal-specs-summary');
  const shareWaBtn = document.getElementById('share-wa-btn');
  const shareXBtn = document.getElementById('share-x-btn');
  const shareCopyBtn = document.getElementById('share-copy-btn');
  const toastNotification = document.getElementById('toast-notification');
  const toastText = document.getElementById('toast-text');

  let lastBenchmarkData = {
    avgFps: 85,
    gpuName: 'NVIDIA GeForce RTX 4070',
    cpuName: 'AMD Ryzen 5 7600X',
    ram: 32,
    storage: 'NVMe SSD',
    res: '1440P',
    preset: 'High',
    upscaler: 'Quality Upscaling',
    summary: 'Silky smooth high-refresh gameplay with maximum visual fidelity.'
  };

  const gpuStatusText = document.getElementById('gpu-status-text');
  const cpuStatusText = document.getElementById('cpu-status-text');
  const ramStatusText = document.getElementById('ram-status-text');
  const storageStatusText = document.getElementById('storage-status-text');

  const bottleneckBar = document.getElementById('bottleneck-bar');
  const bottleneckDesc = document.getElementById('bottleneck-desc');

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

    if (verdictSummary) {
      if (avgFps >= 80) {
        verdictSummary.textContent = 'Silky smooth high-refresh gameplay with maximum visual fidelity.';
      } else if (avgFps >= 60) {
        verdictSummary.textContent = 'Comfortable competitive console-surpassing 60+ FPS performance.';
      } else if (avgFps >= 40) {
        verdictSummary.textContent = 'Solid playable performance on par with current-gen base consoles.';
      } else {
        verdictSummary.textContent = 'Significant frame drops expected. Lower resolution or set upscaler to Performance.';
      }
    }

    const presetLabels = {
      'low': 'Low',
      'medium': 'Medium',
      'high': 'High',
      'ultra': 'Ultra',
      'ultra-rt': 'Ultra + Ray Tracing'
    };
    const upscalerLabels = {
      'native': 'Native',
      'quality': 'DLSS/FSR Quality',
      'balanced': 'DLSS/FSR Balanced',
      'performance': 'DLSS/FSR Performance'
    };
    const storageLabels = {
      'nvme': 'NVMe SSD',
      'sata': 'SATA SSD',
      'hdd': 'HDD'
    };

    lastBenchmarkData = {
      avgFps: avgFps,
      gpuName: gpu.name,
      cpuName: cpu.name,
      ram: ramGb,
      storage: storageLabels[storage] || 'NVMe SSD',
      res: resolution.toUpperCase(),
      preset: presetLabels[preset] || 'High',
      upscaler: upscalerLabels[upscaler] || 'Native',
      summary: verdictSummary ? verdictSummary.textContent : 'Estimated benchmark performance for Grand Theft Auto VI.'
    };

    if (bottleneckBar) {
      bottleneckBar.style.width = `${Math.min(100, Math.max(8, bottleneckPct))}%`;
    }

    if (bottleneckDesc) {
      bottleneckDesc.textContent = bottleneckText;
    }

    if (gpuStatusText) {
      gpuStatusText.textContent = `${gpu.name} • ${vramNotice}`;
    }

    if (cpuStatusText) {
      cpuStatusText.textContent = `${cpu.name} • Tier Score ${cpu.score}`;
    }

    if (ramStatusText) {
      ramStatusText.textContent = `${ramGb}GB System Memory • ${ramNotice}`;
    }

    if (storageStatusText) {
      storageStatusText.textContent = `${storage.toUpperCase()} Drive • ${storageNotice}`;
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

      const urlParams = new URLSearchParams(window.location.search);
      const qGpu = urlParams.get('gpu');
      const qCpu = urlParams.get('cpu');
      const qRam = urlParams.get('ram');
      const qStorage = urlParams.get('storage');
      const qRes = urlParams.get('res');
      const qPreset = urlParams.get('preset');
      const qUpscaler = urlParams.get('upscaler');

      if (qGpu && hardwareData.gpus.some(g => g.id === qGpu)) {
        if (gpuSelect) gpuSelect.value = qGpu;
      } else if (gpuSelect) {
        gpuSelect.value = 'rtx-4070';
      }

      if (qCpu && hardwareData.cpus.some(c => c.id === qCpu)) {
        if (cpuSelect) cpuSelect.value = qCpu;
      } else if (cpuSelect) {
        cpuSelect.value = 'ryzen-5-7600x';
      }

      if (qRam && ['8','12','16','24','32','64'].includes(qRam)) {
        if (ramSelect) ramSelect.value = qRam;
      } else if (ramSelect) {
        ramSelect.value = '32';
      }

      if (qStorage && ['nvme','sata','hdd'].includes(qStorage)) {
        if (storageSelect) storageSelect.value = qStorage;
      } else if (storageSelect) {
        storageSelect.value = 'nvme';
      }

      if (qRes && ['1080p','1440p','4k'].includes(qRes)) {
        if (resSelect) resSelect.value = qRes;
      } else if (resSelect) {
        resSelect.value = '1440p';
      }

      if (qPreset && ['low','medium','high','ultra','ultra-rt'].includes(qPreset)) {
        if (presetSelect) presetSelect.value = qPreset;
      } else if (presetSelect) {
        presetSelect.value = 'high';
      }

      if (qUpscaler && ['native','quality','balanced','performance'].includes(qUpscaler)) {
        if (upscalerSelect) upscalerSelect.value = qUpscaler;
      } else if (upscalerSelect) {
        upscalerSelect.value = 'quality';
      }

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

  function showToast(message) {
    if (!toastNotification || !toastText) return;
    toastText.textContent = message;
    toastNotification.classList.add('show');
    setTimeout(() => {
      toastNotification.classList.remove('show');
    }, 2800);
  }

  function openResultsModal() {
    if (!calcModal) return;
    if (modalFpsNum) modalFpsNum.textContent = `${lastBenchmarkData.avgFps}`;
    if (modalVerdictSummary) modalVerdictSummary.textContent = lastBenchmarkData.summary;
    if (modalSpecsSummary) {
      modalSpecsSummary.textContent = `${lastBenchmarkData.gpuName} | ${lastBenchmarkData.cpuName} | ${lastBenchmarkData.ram}GB RAM | ${lastBenchmarkData.storage} | ${lastBenchmarkData.res} ${lastBenchmarkData.preset} (${lastBenchmarkData.upscaler})`;
    }
    calcModal.classList.add('active');
    document.body.style.overflow = 'hidden';
  }

  function closeResultsModal() {
    if (!calcModal) return;
    calcModal.classList.remove('active');
    document.body.style.overflow = '';
  }

  if (closeCalcModal) {
    closeCalcModal.addEventListener('click', closeResultsModal);
  }

  if (calcModal) {
    calcModal.addEventListener('click', (e) => {
      if (e.target === calcModal) closeResultsModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && calcModal && calcModal.classList.contains('active')) {
      closeResultsModal();
    }
  });

  function getBenchmarkShareUrl() {
    const base = window.location.origin + window.location.pathname;
    const g = gpuSelect ? gpuSelect.value : 'rtx-4070';
    const c = cpuSelect ? cpuSelect.value : 'ryzen-5-7600x';
    const ram = ramSelect ? ramSelect.value : '32';
    const st = storageSelect ? storageSelect.value : 'nvme';
    const r = resSelect ? resSelect.value : '1440p';
    const p = presetSelect ? presetSelect.value : 'high';
    const u = upscalerSelect ? upscalerSelect.value : 'quality';
    return `${base}?gpu=${encodeURIComponent(g)}&cpu=${encodeURIComponent(c)}&ram=${encodeURIComponent(ram)}&storage=${encodeURIComponent(st)}&res=${encodeURIComponent(r)}&preset=${encodeURIComponent(p)}&upscaler=${encodeURIComponent(u)}`;
  }

  function getBenchmarkShareText(includeUrl) {
    const d = lastBenchmarkData;
    const shareUrl = getBenchmarkShareUrl();
    const baseText = `My PC runs GTA 6 at ~${d.avgFps} AVG FPS (${d.res} - ${d.preset} - ${d.upscaler}) | Specs: ${d.gpuName}, ${d.cpuName}, ${d.ram}GB RAM, ${d.storage}. Test your PC on ViceCityHub:`;
    return includeUrl ? `${baseText} ${shareUrl}` : baseText;
  }

  if (shareWaBtn) {
    shareWaBtn.addEventListener('click', () => {
      const text = getBenchmarkShareText(true);
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
    });
  }

  if (shareXBtn) {
    shareXBtn.addEventListener('click', () => {
      const shareUrl = getBenchmarkShareUrl();
      const text = getBenchmarkShareText(false);
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`, '_blank');
    });
  }

  if (shareCopyBtn) {
    shareCopyBtn.addEventListener('click', () => {
      const text = getBenchmarkShareText(true);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          showToast('Benchmark specs & link copied!');
        }).catch(() => {
          prompt('Copy your benchmark:', text);
        });
      } else {
        prompt('Copy your benchmark:', text);
      }
    });
  }

  if (btnCalculate) {
    btnCalculate.addEventListener('click', () => {
      btnCalculate.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Calculating...';
      btnCalculate.disabled = true;
      setTimeout(() => {
        calculatePerformance();
        btnCalculate.innerHTML = '<i class="fa-solid fa-calculator"></i> Calculate Performance';
        btnCalculate.disabled = false;
        openResultsModal();
      }, 420);
    });
  }
});
