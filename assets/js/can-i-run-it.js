document.addEventListener('DOMContentLoaded', () => {
  let hardwareData = { gpus: [], cpus: [] };
  const trackedFpsCombos = new Set();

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
  const framegenSelect = document.getElementById('framegen-select');

  const resultContainer = document.getElementById('estimator-result');
  const fpsNumber = document.getElementById('fps-number');
  const fpsRange = document.getElementById('fps-range');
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
    avgFps: 65,
    baseFps: 65,
    lowFps: 52,
    gpuName: 'NVIDIA GeForce RTX 4070',
    cpuName: 'AMD Ryzen 5 7600X',
    ram: 32,
    storage: 'NVMe SSD',
    res: '1440P',
    preset: 'High',
    upscaler: 'DLSS/FSR Quality',
    framegen: 'No Frame Gen',
    fgActive: false,
    summary: 'Smooth 60+ FPS experience with strong frame pacing.'
  };

  const gpuStatusText = document.getElementById('gpu-status-text');
  const cpuStatusText = document.getElementById('cpu-status-text');
  const ramStatusText = document.getElementById('ram-status-text');
  const storageStatusText = document.getElementById('storage-status-text');

  const bottleneckBar = document.getElementById('bottleneck-bar');
  const upgradeCtaTitle = document.getElementById('upgrade-cta-title');
  const upgradeCtaDesc = document.getElementById('upgrade-cta-desc');
  const btnUpgradePc = document.getElementById('btn-upgrade-pc');
  const btnModalUpgradePc = document.getElementById('btn-modal-upgrade-pc');
  const sponsorModal = document.getElementById('sponsor-upgrade-modal');
  const closeSponsorModal = document.getElementById('close-sponsor-modal');
  const dismissSponsorModal = document.getElementById('dismiss-sponsor-modal');
  const bottleneckDesc = document.getElementById('bottleneck-desc');

  const defaultPopularCPUs = [
    { label: '9800X3D', match: '9800x3d' },
    { label: '7800X3D', match: '7800x3d' },
    { label: '14700K', match: '14700k' },
    { label: '5600X', match: '5600x' },
    { label: '3600', match: '3600' }
  ];

  const defaultPopularGPUs = [
    { label: 'RTX 5070', match: 'rtx-5070' },
    { label: 'RTX 4070', match: 'rtx-4070' },
    { label: 'RX 9070 XT', match: 'rx-9070-xt' },
    { label: 'RTX 3060', match: 'rtx-3060' },
    { label: 'GTX 1660S', match: 'gtx-1660-super' }
  ];

  function populateSelect(selectEl, items, placeholder) {
    if (!selectEl) return;
    const currentVal = selectEl.value;
    const frag = document.createDocumentFragment();
    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = `-- ${placeholder} --`;
    frag.appendChild(defaultOpt);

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
      frag.appendChild(group);
    });

    selectEl.textContent = '';
    selectEl.appendChild(frag);

    if (currentVal && items.some(i => i.id === currentVal)) {
      selectEl.value = currentVal;
    }
  }

  function prepareSearchIndex(list) {
    if (!Array.isArray(list)) return;
    list.forEach(item => {
      const raw = (item.name + ' ' + item.id + ' ' + (item.vendor || '')).toLowerCase();
      item._search = raw + ' ' + raw.replace(/[-_]/g, ' ');
    });
  }

  function matchHardware(item, query) {
    if (!query) return true;
    const rawQ = query.toLowerCase().trim();
    const tokens = rawQ.replace(/[-_]/g, ' ').split(/\s+/).filter(Boolean);
    if (!tokens.length) return true;
    const combined = item._search || ((item.name + ' ' + item.id + ' ' + (item.vendor || '')).toLowerCase());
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
        const found = allItems.find(i => i.id === def.match) || allItems.find(i => i.id.toLowerCase().includes(def.match) || i.name.toLowerCase().includes(def.match));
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
        calculatePerformance(true);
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

  function getShortGpuName(name) {
    return name.replace(/^(NVIDIA GeForce|AMD Radeon|Intel)\s+/i, '');
  }

  function getShortCpuName(name) {
    return name.replace(/^(AMD Ryzen \d|Intel Core(?: Ultra)?(?: i\d)?)\s+/i, '');
  }

  function calculatePerformance(isUserInteraction) {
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

    const cmpLink = document.getElementById('btn-compare-build');
    if (cmpLink) {
      const cmpParams = new URLSearchParams({
        agpu: gpu.id,
        acpu: cpu.id,
        aram: String(ramSelect ? ramSelect.value : '16'),
        astorage: String(storageSelect ? storageSelect.value : 'nvme')
      });
      cmpLink.href = '/pc-compare?' + cmpParams.toString();
    }

    const ramGb = ramSelect ? parseInt(ramSelect.value, 10) : 32;
    const storage = storageSelect ? storageSelect.value : 'nvme';
    const resolution = resSelect ? resSelect.value : '1440p';
    const preset = presetSelect ? presetSelect.value : 'high';
    const upscaler = upscalerSelect ? upscalerSelect.value : 'quality';
    const framegen = framegenSelect ? framegenSelect.value : 'off';

    const resMultipliers = {
      '1080p': 1.0,
      '1440p': 0.67,
      '4k': 0.39
    };

    const presetMultipliers = {
      'low': 1.38,
      'medium': 1.16,
      'high': 1.0,
      'ultra': 0.78,
      'ultra-rt': 0.56 * (gpu.rt || 0.90)
    };

    const presetCpuMultipliers = {
      'low': 1.08,
      'medium': 1.04,
      'high': 1.0,
      'ultra': 0.92,
      'ultra-rt': 0.80
    };

    const upscalerMultipliers = {
      'native': 1.0,
      'quality': 1.28,
      'balanced': 1.48,
      'performance': 1.72
    };

    const vramDemands = {
      '1080p': { 'low': 5, 'medium': 6, 'high': 8, 'ultra': 10, 'ultra-rt': 11 },
      '1440p': { 'low': 6, 'medium': 8, 'high': 10, 'ultra': 12, 'ultra-rt': 14 },
      '4k': { 'low': 8, 'medium': 10, 'high': 12, 'ultra': 15, 'ultra-rt': 18 }
    };

    const fgCap = gpu.fg || 'none';
    let fgBaseFactor = 1.0;
    let fgOutputMultiplier = 1.0;
    let fgVramExtra = 0;
    let fgActive = false;
    let dlss5Active = false;
    let fgNote = '';
    let fgLabel = 'No Frame Gen';

    if (framegen === 'fsr-fg') {
      if (fgCap === 'none') {
        fgNote = 'FSR 3/4 FG unsupported on legacy GPU - showing base FPS';
      } else {
        fgBaseFactor = 0.88;
        fgOutputMultiplier = 1.88;
        fgVramExtra = 1;
        fgActive = true;
        fgLabel = 'FSR 3/4 Frame Gen (2x)';
      }
    } else if (framegen === 'dlss-fg') {
      if (fgCap === 'dlss3' || fgCap === 'dlss4') {
        fgBaseFactor = 0.90;
        fgOutputMultiplier = 1.91;
        fgVramExtra = 1;
        fgActive = true;
        fgLabel = 'DLSS 3/4 Frame Gen (2x)';
      } else {
        fgNote = 'DLSS FG requires RTX 40/50 - showing base FPS';
      }
    } else if (framegen === 'dlss-mfg-3x') {
      if (fgCap === 'dlss4') {
        fgBaseFactor = 0.87;
        fgOutputMultiplier = 2.70;
        fgVramExtra = 1;
        fgActive = true;
        fgLabel = 'DLSS 4 MFG (3x)';
      } else {
        fgNote = 'DLSS 4 MFG requires RTX 50 series - showing base FPS';
      }
    } else if (framegen === 'dlss-mfg-4x') {
      if (fgCap === 'dlss4') {
        fgBaseFactor = 0.85;
        fgOutputMultiplier = 3.47;
        fgVramExtra = 2;
        fgActive = true;
        fgLabel = 'DLSS 4 MFG (4x)';
      } else {
        fgNote = 'DLSS 4 MFG requires RTX 50 series - showing base FPS';
      }
    } else if (framegen === 'dlss5-nr') {
      if (fgCap === 'dlss4') {
        fgBaseFactor = 0.76;
        fgOutputMultiplier = 1.0;
        fgVramExtra = 2;
        dlss5Active = true;
        fgLabel = 'DLSS 5 Neural Rendering';
      } else {
        fgNote = 'DLSS 5 Neural Rendering requires RTX 50 series - showing base FPS';
      }
    } else if (framegen === 'dlss5-nr-mfg') {
      if (fgCap === 'dlss4') {
        fgBaseFactor = 0.67;
        fgOutputMultiplier = 2.70;
        fgVramExtra = 3;
        fgActive = true;
        dlss5Active = true;
        fgLabel = 'DLSS 5 Neural + MFG 3x';
      } else {
        fgNote = 'DLSS 5 Neural + MFG requires RTX 50 series - showing base FPS';
      }
    }

    let effectiveGpuScore = gpu.score;
    if (gpu.id === 'no-gpu') {
      const cname = (cpu.name || '').toLowerCase();
      if (/8700g|8600g|8945|8845|7840|ai 9/.test(cname)) effectiveGpuScore = 34;
      else if (/7640|6800h|7735|260|250|240|170|150|ultra 7 155|ultra 9 185|ultra 7 255|ultra 9 285/.test(cname)) effectiveGpuScore = 26;
      else if (/5700g|5600g|5600gt|5500gt|4600g|5800h|5600h/.test(cname)) effectiveGpuScore = 18;
      else effectiveGpuScore = 12;
    }
    const gpuBaseFps = effectiveGpuScore * 0.45;
    const resFactor = resMultipliers[resolution] || 0.67;
    const presetFactor = presetMultipliers[preset] || 1.0;
    const upscalerFactor = upscalerMultipliers[upscaler] || 1.28;
    const cpuPresetFactor = presetCpuMultipliers[preset] || 1.0;

    const gpuDemandFps = gpuBaseFps * resFactor * presetFactor * upscalerFactor;
    const cpuMaxFps = cpu.score * 0.48 * cpuPresetFactor;

    let renderedFps = gpuDemandFps;
    let bottleneckPct = 0;
    let bottleneckText = '';
    let cpuLimitedUpscaler = false;

    const shortGpu = getShortGpuName(gpu.name);
    const shortCpu = getShortCpuName(cpu.name);

    if (gpuDemandFps > cpuMaxFps * 1.05) {
      const overshoot = gpuDemandFps - cpuMaxFps;
      renderedFps = cpuMaxFps + (overshoot * 0.08);
      bottleneckPct = Math.min(75, Math.max(12, Math.round(((gpuDemandFps - cpuMaxFps) / gpuDemandFps) * 100)));
      cpuLimitedUpscaler = upscaler !== 'native';
      bottleneckText = `CPU Bottleneck (${bottleneckPct}%): ${shortCpu} caps ${shortGpu} in dense scenes.${cpuLimitedUpscaler ? ' Higher upscaling yields minimal gain.' : ''}`;
    } else {
      if (gpuDemandFps > cpuMaxFps * 0.92) {
        renderedFps = gpuDemandFps * 0.96;
      } else {
        renderedFps = gpuDemandFps;
      }
      const headroomPct = Math.min(85, Math.max(0, Math.round(((cpuMaxFps - gpuDemandFps) / cpuMaxFps) * 100)));
      const tierGap = cpu.score - gpu.score;

      if (headroomPct >= 35 || (tierGap >= 85 && headroomPct >= 22)) {
        bottleneckPct = Math.min(85, Math.max(35, headroomPct));
        bottleneckText = `Heavy GPU Bound: ${shortGpu} at 100% load while ${shortCpu} has ~${headroomPct}% unused headroom.`;
      } else if (headroomPct >= 18) {
        bottleneckPct = headroomPct;
        bottleneckText = `GPU Bound: ${shortGpu} drives frame pacing with ${headroomPct}% CPU headroom.`;
      } else {
        bottleneckPct = Math.max(10, headroomPct);
        bottleneckText = `Balanced System: ${shortCpu} and ${shortGpu} workloads are closely matched here.`;
      }
    }

    let ramPenalty = 1.0;
    let ramNotice = 'Optimal RAM';
    if (ramGb < 12) {
      ramPenalty = 0.78;
      ramNotice = 'Warning: Severe stuttering and hitching below 16GB RAM.';
    } else if (ramGb < 16) {
      ramPenalty = 0.88;
      ramNotice = '12GB RAM causes noticeable open-world streaming stutters.';
    } else if (ramGb === 16 && (resolution === '4k' || preset === 'ultra' || preset === 'ultra-rt')) {
      ramPenalty = 0.94;
      ramNotice = '16GB RAM: Tight for Ultra/4K; 32GB recommended.';
    } else if (ramGb >= 32) {
      ramNotice = '32GB+ RAM: Ideal headroom for Leonida streaming.';
    } else {
      ramNotice = '16GB RAM: Meets minimum baseline for 1080p/1440p.';
    }

    let storagePenalty = 1.0;
    let storageNotice = 'DirectStorage Ready';
    if (storage === 'hdd') {
      storagePenalty = 0.90;
      storageNotice = 'Warning: Mechanical HDD causes severe texture pop-in and 1% low drops.';
    } else if (storage === 'sata') {
      storagePenalty = 0.98;
      storageNotice = 'SATA SSD: Playable, slightly slower asset streaming than NVMe.';
    } else {
      storageNotice = 'NVMe SSD: Fast DirectStorage asset streaming.';
    }

    const upscalerVramSave = {
      'native': 0,
      'quality': 1,
      'balanced': 2,
      'performance': 3
    };
    const baseVramReq = (vramDemands[resolution] && vramDemands[resolution][preset]) || 8;
    const vramReduction = upscalerVramSave[upscaler] || 0;
    const requiredVram = Math.max(6, baseVramReq - vramReduction) + fgVramExtra;
    let vramPenalty = 1.0;
    let vramDeficit = 0;
    let vramNotice = `${gpu.vram}GB VRAM (${requiredVram}GB est. used)`;

    if (gpu.vram < requiredVram) {
      vramDeficit = requiredVram - gpu.vram;
      vramPenalty = Math.max(0.50, 1.0 - (vramDeficit * 0.09));
      if (gpu.vram <= 4) {
        vramPenalty *= 0.72;
      }
      vramNotice = `VRAM Warning: ${gpu.vram}GB installed vs ~${requiredVram}GB needed (-${Math.round((1 - vramPenalty) * 100)}% FPS).`;
    }

    const rawPreFgFps = renderedFps * ramPenalty * storagePenalty * vramPenalty;
    const effectiveBaseRaw = rawPreFgFps * fgBaseFactor;
    const baseFps = Math.max(8, Math.round(effectiveBaseRaw));
    const avgFps = fgActive ? Math.max(baseFps + 4, Math.round(effectiveBaseRaw * fgOutputMultiplier)) : baseFps;

    const lowFactor = vramDeficit >= 2 ? 0.54 : (storage === 'hdd' ? 0.55 : (ramGb < 16 ? 0.64 : 0.78));
    const lowFps = Math.max(5, Math.round(baseFps * lowFactor));

    if (fpsNumber) {
      fpsNumber.textContent = `${avgFps} FPS`;
    }

    if (fpsRange) {
      if (fgActive) {
        const latencyWarn = baseFps < 40 ? ' - High FG Latency (<40 Base)' : '';
        const modeTag = dlss5Active ? 'DLSS 5 Base' : 'Base Rendered';
        fpsRange.textContent = `${modeTag}: ${baseFps} FPS | 1% Low: ${lowFps} FPS${latencyWarn}`;
      } else if (dlss5Active) {
        fpsRange.textContent = `DLSS 5 Neural Cost (-24% FPS) | 1% Low: ${lowFps} FPS`;
      } else if (fgNote) {
        fpsRange.textContent = `1% Low: ${lowFps} FPS | ${fgNote}`;
      } else {
        fpsRange.textContent = `1% Low: ${lowFps} FPS | True Rendered FPS (No Frame Gen)`;
      }
    }

    if (verdictSummary) {
      if (fgActive && baseFps < 38) {
        verdictSummary.textContent = `Output looks smoother at ${avgFps} FPS, but ${baseFps} base FPS feels sluggish with Frame Gen. Lower preset or raise upscaling first.`;
      } else if (avgFps >= 90) {
        verdictSummary.textContent = 'High-refresh experience with smooth frame pacing across dense Vice City streets.';
      } else if (avgFps >= 60) {
        verdictSummary.textContent = 'Solid 60+ FPS performance, cleanly surpassing current-gen console targets.';
      } else if (avgFps >= 40) {
        verdictSummary.textContent = 'Playable 40-59 FPS range. Drop one preset step or enable Quality upscaling for 60 FPS.';
      } else if (avgFps >= 28) {
        verdictSummary.textContent = 'Console-like 30 FPS experience. Lower resolution, preset, or switch upscaler to Performance for smoother gameplay.';
      } else {
        verdictSummary.textContent = 'Heavy frame drops expected at these settings. Lower resolution/preset or reduce VRAM usage.';
      }
    }

    const presetLabels = {
      'low': 'Low',
      'medium': 'Medium',
      'high': 'High',
      'ultra': 'Ultra',
      'ultra-rt': 'Ultra + RT'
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
      baseFps: baseFps,
      lowFps: lowFps,
      gpuName: gpu.name,
      cpuName: cpu.name,
      ram: ramGb,
      storage: storageLabels[storage] || 'NVMe SSD',
      res: resolution.toUpperCase(),
      preset: presetLabels[preset] || 'High',
      upscaler: upscalerLabels[upscaler] || 'Native',
      framegen: fgLabel,
      fgActive: fgActive,
      dlss5Active: dlss5Active,
      summary: verdictSummary ? verdictSummary.textContent : 'Estimated benchmark performance for Grand Theft Auto VI.'
    };

    if (bottleneckBar) {
      bottleneckBar.style.width = `${Math.min(100, Math.max(10, bottleneckPct))}%`;
    }

    if (bottleneckDesc) {
      bottleneckDesc.textContent = bottleneckText;
    }

    if (gpuStatusText) {
      gpuStatusText.textContent = `${gpu.name} - ${vramNotice}`;
    }

    if (cpuStatusText) {
      cpuStatusText.textContent = `${cpu.name} - Est. CPU Ceiling ~${Math.round(cpuMaxFps)} FPS`;
    }

    if (ramStatusText) {
      ramStatusText.textContent = `${ramGb}GB System Memory - ${ramNotice}`;
    }

    if (storageStatusText) {
      storageStatusText.textContent = `${storage.toUpperCase()} Drive - ${storageNotice}`;
    }

    if (upgradeCtaTitle && upgradeCtaDesc) {
      if (vramDeficit > 0) {
        upgradeCtaTitle.textContent = 'VRAM Bottleneck Detected -- Upgrade Your GPU';
        upgradeCtaDesc.textContent = `Your ${gpu.vram}GB GPU is short for ${resolution.toUpperCase()} ${presetLabels[preset] || 'High'}. Explore 12GB-16GB+ GPU upgrades.`;
      } else if (gpuDemandFps > cpuMaxFps * 1.05) {
        upgradeCtaTitle.textContent = 'CPU Bottleneck Detected -- Upgrade Your Processor';
        upgradeCtaDesc.textContent = `${shortCpu} is limiting your ${shortGpu}. See top gaming CPU upgrades for GTA 6.`;
      } else if (avgFps < 60) {
        upgradeCtaTitle.textContent = `Want 60+ FPS in GTA 6 at ${resolution.toUpperCase()}?`;
        upgradeCtaDesc.textContent = 'Explore recommended GPU, CPU & NVMe SSD upgrades for smoother gameplay.';
      } else {
        upgradeCtaTitle.textContent = 'Planning a Next-Gen GTA 6 PC Upgrade?';
        upgradeCtaDesc.textContent = 'Check featured GPU, CPU & PC gaming hardware upgrades.';
      }
    }

    if (resultContainer) {
      resultContainer.style.display = 'block';
    }

    if (isUserInteraction) {
      const comboKey = `${gpu.id}|${cpu.id}`;
      if (!trackedFpsCombos.has(comboKey)) {
        trackedFpsCombos.add(comboKey);
        try {
          if (typeof window.vchTrack === 'function') {
            window.vchTrack('fps_check_run', {
              gpu: gpu.name || gpu.id,
              cpu: cpu.name || cpu.id,
              resolution: resolution
            });
          } else if (typeof window.gtag === 'function') {
            window.gtag('event', 'fps_check_run', {
              gpu: gpu.name || gpu.id,
              cpu: cpu.name || cpu.id,
              resolution: resolution
            });
          }
        } catch (e) {}
      }
    }
  }

  fetch('assets/data/hardware.json?v=3.4')
    .then(r => r.ok ? r.json() : { gpus: [], cpus: [] })
    .then(data => {
      hardwareData = data;
      prepareSearchIndex(hardwareData.gpus);
      prepareSearchIndex(hardwareData.cpus);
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
      const qFg = urlParams.get('fg');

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

      if (qRam && ['8', '12', '16', '24', '32', '64'].includes(qRam)) {
        if (ramSelect) ramSelect.value = qRam;
      } else if (ramSelect) {
        ramSelect.value = '32';
      }

      if (qStorage && ['nvme', 'sata', 'hdd'].includes(qStorage)) {
        if (storageSelect) storageSelect.value = qStorage;
      } else if (storageSelect) {
        storageSelect.value = 'nvme';
      }

      if (qRes && ['1080p', '1440p', '4k'].includes(qRes)) {
        if (resSelect) resSelect.value = qRes;
      } else if (resSelect) {
        resSelect.value = '1440p';
      }

      if (qPreset && ['low', 'medium', 'high', 'ultra', 'ultra-rt'].includes(qPreset)) {
        if (presetSelect) presetSelect.value = qPreset;
      } else if (presetSelect) {
        presetSelect.value = 'high';
      }

      if (qUpscaler && ['native', 'quality', 'balanced', 'performance'].includes(qUpscaler)) {
        if (upscalerSelect) upscalerSelect.value = qUpscaler;
      } else if (upscalerSelect) {
        upscalerSelect.value = 'quality';
      }

      if (qFg && ['off', 'fsr-fg', 'dlss-fg', 'dlss-mfg-3x', 'dlss-mfg-4x', 'dlss5-nr', 'dlss5-nr-mfg'].includes(qFg)) {
        if (framegenSelect) framegenSelect.value = qFg;
      } else if (framegenSelect) {
        framegenSelect.value = 'off';
      }

      calculatePerformance();
    })
    .catch(() => {});

  let gpuSearchTimer = null;
  if (gpuSearch) {
    gpuSearch.addEventListener('input', () => {
      if (gpuSearchTimer) clearTimeout(gpuSearchTimer);
      gpuSearchTimer = setTimeout(() => {
        filterOptions(gpuSelect, gpuSearch, hardwareData.gpus, 'Select Graphics Card (GPU)', gpuChipsContainer, defaultPopularGPUs);
      }, 120);
    });
    gpuSearch.addEventListener('focus', () => {
      if (!gpuSearch.value.trim()) {
        renderSuggestions(gpuChipsContainer, defaultPopularGPUs, '', hardwareData.gpus, gpuSelect, gpuSearch, 'Select Graphics Card (GPU)');
      }
    });
  }

  let cpuSearchTimer = null;
  if (cpuSearch) {
    cpuSearch.addEventListener('input', () => {
      if (cpuSearchTimer) clearTimeout(cpuSearchTimer);
      cpuSearchTimer = setTimeout(() => {
        filterOptions(cpuSelect, cpuSearch, hardwareData.cpus, 'Select Processor (CPU)', cpuChipsContainer, defaultPopularCPUs);
      }, 120);
    });
    cpuSearch.addEventListener('focus', () => {
      if (!cpuSearch.value.trim()) {
        renderSuggestions(cpuChipsContainer, defaultPopularCPUs, '', hardwareData.cpus, cpuSelect, cpuSearch, 'Select Processor (CPU)');
      }
    });
  }

  let calcRafId = null;
  function scheduleCalculatePerformance() {
    if (calcRafId) cancelAnimationFrame(calcRafId);
    calcRafId = requestAnimationFrame(() => {
      calcRafId = null;
      calculatePerformance(true);
    });
  }

  const triggers = [gpuSelect, cpuSelect, ramSelect, storageSelect, resSelect, presetSelect, upscalerSelect, framegenSelect];
  triggers.forEach(el => {
    if (el) el.addEventListener('change', scheduleCalculatePerformance);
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
      const fgPart = lastBenchmarkData.fgActive
        ? ` + ${lastBenchmarkData.framegen} (${lastBenchmarkData.baseFps} Base FPS)`
        : (lastBenchmarkData.dlss5Active ? ` + ${lastBenchmarkData.framegen} (No FG)` : ' (No Frame Gen)');
      modalSpecsSummary.textContent = `${lastBenchmarkData.gpuName} | ${lastBenchmarkData.cpuName} | ${lastBenchmarkData.ram}GB RAM | ${lastBenchmarkData.storage} | ${lastBenchmarkData.res} ${lastBenchmarkData.preset} - ${lastBenchmarkData.upscaler}${fgPart} | 1% Low: ${lastBenchmarkData.lowFps} FPS`;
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
    const fg = framegenSelect ? framegenSelect.value : 'off';
    return `${base}?gpu=${encodeURIComponent(g)}&cpu=${encodeURIComponent(c)}&ram=${encodeURIComponent(ram)}&storage=${encodeURIComponent(st)}&res=${encodeURIComponent(r)}&preset=${encodeURIComponent(p)}&upscaler=${encodeURIComponent(u)}&fg=${encodeURIComponent(fg)}`;
  }

  function getBenchmarkShareText(includeUrl) {
    const d = lastBenchmarkData;
    const shareUrl = getBenchmarkShareUrl();
    const fgSuffix = d.fgActive
      ? ` + ${d.framegen}, ${d.baseFps} Base`
      : (d.dlss5Active ? ` + ${d.framegen}` : ' - No FG');
    const baseText = `My PC runs GTA 6 at ~${d.avgFps} AVG FPS (${d.res} - ${d.preset} - ${d.upscaler}${fgSuffix}) | Specs: ${d.gpuName}, ${d.cpuName}, ${d.ram}GB RAM, ${d.storage}. Test your PC on ViceCityHub:`;
    return includeUrl ? `${baseText} ${shareUrl}` : baseText;
  }

  if (shareWaBtn) {
    shareWaBtn.addEventListener('click', () => {
      const text = getBenchmarkShareText(true);
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    });
  }

  if (shareXBtn) {
    shareXBtn.addEventListener('click', () => {
      const shareUrl = getBenchmarkShareUrl();
      const text = getBenchmarkShareText(false);
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`, '_blank', 'noopener,noreferrer');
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

  function openSponsorModal() {
    if (!sponsorModal) return;
    sponsorModal.classList.add('active');
    document.body.style.overflow = 'hidden';
  }

  function hideSponsorModal() {
    if (!sponsorModal) return;
    sponsorModal.classList.remove('active');
    document.body.style.overflow = '';
  }

  if (btnUpgradePc) {
    btnUpgradePc.addEventListener('click', openSponsorModal);
  }
  if (btnModalUpgradePc) {
    btnModalUpgradePc.addEventListener('click', () => {
      closeResultsModal();
      openSponsorModal();
    });
  }
  if (closeSponsorModal) {
    closeSponsorModal.addEventListener('click', hideSponsorModal);
  }
  if (dismissSponsorModal) {
    dismissSponsorModal.addEventListener('click', hideSponsorModal);
  }
  if (sponsorModal) {
    sponsorModal.addEventListener('click', (e) => {
      if (e.target === sponsorModal) hideSponsorModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sponsorModal && sponsorModal.classList.contains('active')) {
      hideSponsorModal();
    }
  });

  if (btnCalculate) {
    btnCalculate.addEventListener('click', () => {
      btnCalculate.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Calculating...';
      btnCalculate.disabled = true;
      setTimeout(() => {
        calculatePerformance(true);
        btnCalculate.innerHTML = '<i class="fa-solid fa-calculator"></i> Calculate Performance';
        btnCalculate.disabled = false;
        openResultsModal();
      }, 360);
    });
  }
});
