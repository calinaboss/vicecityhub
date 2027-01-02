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
        const hasGbInName = /\b\d+\s*gb\b/i.test(item.name || '');
        opt.textContent = item.name + (item.vram && !hasGbInName ? ` (${item.vram}GB)` : '');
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

    const engine = window.VchFpsEngine;
    if (!engine || typeof engine.computeFps !== 'function') return;

    const res = engine.computeFps({
      gpu,
      cpu,
      resolution,
      preset,
      upscaling: upscaler,
      frameGen: framegen,
      ramGb,
      storage
    });

    const shortGpu = getShortGpuName(gpu.name);
    const shortCpu = getShortCpuName(cpu.name);
    const cpuLimitedUpscaler = res.bottleneckType === 'cpu' && upscaler !== 'native';

    let bottleneckText = '';
    if (res.noIgpu) {
      bottleneckText = `Discrete GPU Required: ${shortCpu} has no integrated graphics (iGPU).`;
    } else if (res.bottleneckType === 'cpu') {
      bottleneckText = `CPU Bottleneck (${res.bottleneckPct}%): ${shortCpu} caps ${shortGpu} in dense scenes.${cpuLimitedUpscaler ? ' Higher upscaling yields minimal gain.' : ''}`;
    } else if (res.bottleneckType === 'heavy-gpu') {
      bottleneckText = `Heavy GPU Bound: ${shortGpu} at 100% load while ${shortCpu} has ~${res.headroomPct}% unused headroom.`;
    } else if (res.bottleneckType === 'gpu') {
      bottleneckText = `GPU Bound: ${shortGpu} drives frame pacing with ${res.headroomPct}% CPU headroom.`;
    } else {
      bottleneckText = `Balanced System: ${shortCpu} and ${shortGpu} workloads are closely matched here.`;
    }

    let ramNotice = 'Optimal RAM';
    if (ramGb < 12) {
      ramNotice = 'Warning: Severe stuttering and hitching below 16GB RAM.';
    } else if (ramGb < 16) {
      ramNotice = '12GB RAM causes noticeable open-world streaming stutters.';
    } else if (ramGb === 16 && (resolution === '4k' || preset === 'ultra' || preset === 'ultra-rt')) {
      ramNotice = '16GB RAM: Tight for Ultra/4K; 32GB recommended.';
    } else if (ramGb >= 32) {
      ramNotice = '32GB+ RAM: Ideal headroom for Leonida streaming.';
    } else if (ramGb === 24) {
      ramNotice = '24GB RAM: Solid headroom above the 16GB baseline for 1080p/1440p.';
    } else {
      ramNotice = '16GB RAM: Meets minimum baseline for 1080p/1440p.';
    }

    let storageNotice = 'DirectStorage Ready';
    if (storage === 'hdd') {
      storageNotice = 'Warning: Mechanical HDD causes severe texture pop-in and 1% low drops.';
    } else if (storage === 'sata') {
      storageNotice = 'SATA SSD: Playable, slightly slower asset streaming than NVMe.';
    } else {
      storageNotice = 'NVMe SSD: Fast DirectStorage asset streaming.';
    }

    const effVram = res.effectiveVram != null ? res.effectiveVram : gpu.vram;
    let vramNotice = `${effVram}GB VRAM (${res.requiredVram}GB est. used)`;
    if (res.noIgpu) {
      vramNotice = `Discrete GPU required - ${cpu.name} has no integrated graphics.`;
    } else if (res.vramDeficit > 0) {
      vramNotice = `VRAM Warning: ${effVram}GB installed vs ~${res.requiredVram}GB needed (-${Math.round((1 - res.vramPenalty) * 100)}% FPS).`;
    }
    if (!res.noIgpu && res.hwRtMissing) {
      vramNotice = `No Hardware RT Cores - GTA 6 uses mandatory RTGI; software fallback or launch issues likely. ${vramNotice}`;
    }

    const avgFps = res.avgFps;
    const baseFps = res.baseFps;
    const lowFps = res.lowFps;
    const fgActive = res.fgActive;
    const dlss5Active = res.dlss5Active;
    const fgNote = res.fgNote;
    const fgLabel = res.fgLabel;

    if (fpsNumber) {
      fpsNumber.textContent = `${avgFps} FPS`;
    }

    if (fpsRange) {
      if (res.noIgpu) {
        fpsRange.textContent = 'Discrete GPU required - selected CPU has no integrated graphics (iGPU)';
      } else if (fgActive) {
        const latencyWarn = res.fgHighLatency ? ' - High FG Latency (<40 Base)' : '';
        const modeTag = dlss5Active ? 'DLSS 5 Base' : 'Base Rendered';
        fpsRange.textContent = `${modeTag}: ${baseFps} FPS | 1% Low: ${lowFps} FPS${latencyWarn}`;
      } else if (dlss5Active) {
        fpsRange.textContent = `DLSS 5 Neural Cost (-24% FPS) | 1% Low: ${lowFps} FPS`;
      } else if (res.hwRtMissing) {
        fpsRange.textContent = `1% Low: ${lowFps} FPS | No Hardware RT Cores (Mandatory RTGI Penalty)`;
      } else if (fgNote) {
        fpsRange.textContent = `1% Low: ${lowFps} FPS | ${fgNote}`;
      } else {
        fpsRange.textContent = `1% Low: ${lowFps} FPS | True Rendered FPS (No Frame Gen)`;
      }
    }

    if (verdictSummary) {
      if (res.noIgpu) {
        verdictSummary.textContent = `Discrete GPU required: ${cpu.name} has no integrated graphics. Pair it with a hardware RT-capable dedicated GPU (8GB-16GB+ VRAM) to run GTA 6.`;
      } else if (res.hwRtMissing) {
        verdictSummary.textContent = `No Hardware RT Cores - GTA 6 uses mandatory RTGI; software fallback or launch issues likely (~${avgFps} FPS estimated). Upgrade to an RTX 2060 / RX 6600 or newer.`;
      } else if (res.fgHighLatency) {
        verdictSummary.textContent = `Output looks smoother at ${avgFps} FPS, but ${baseFps} base FPS feels sluggish with Frame Gen (<40 base). Lower preset or raise upscaling first.`;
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
    const upName = res.upscalerName && res.upscalerName !== 'None' ? res.upscalerName : 'FSR / XeSS';
    const upscalerLabels = {
      'native': 'Native',
      'quality': `${upName} Quality`,
      'balanced': `${upName} Balanced`,
      'performance': `${upName} Performance`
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
      bottleneckBar.style.width = `${Math.min(100, Math.max(10, res.bottleneckPct))}%`;
    }

    if (bottleneckDesc) {
      bottleneckDesc.textContent = bottleneckText;
    }

    if (gpuStatusText) {
      const gpuLabel = gpu.id === 'no-gpu' && res.igpuName && !res.noIgpu ? `${gpu.name} (${res.igpuName})` : gpu.name;
      gpuStatusText.textContent = `${gpuLabel} - ${vramNotice}`;
    }

    if (cpuStatusText) {
      cpuStatusText.textContent = `${cpu.name} - Est. CPU Ceiling ~${Math.round(res.cpuMaxFps)} FPS`;
    }

    if (ramStatusText) {
      ramStatusText.textContent = `${ramGb}GB System Memory - ${ramNotice}`;
    }

    if (storageStatusText) {
      storageStatusText.textContent = `${storage.toUpperCase()} Drive - ${storageNotice}`;
    }

    if (upgradeCtaTitle && upgradeCtaDesc) {
      if (res.noIgpu) {
        upgradeCtaTitle.textContent = 'Discrete GPU Required for GTA 6';
        upgradeCtaDesc.textContent = `${cpu.name} has no integrated graphics. Explore RT-capable 8GB-16GB+ GPUs.`;
      } else if (res.hwRtMissing) {
        upgradeCtaTitle.textContent = 'No Hardware RT Cores -- Upgrade Your GPU';
        upgradeCtaDesc.textContent = `${shortGpu} lacks hardware RTGI support required by GTA 6. Explore modern RTX / RX / Arc GPUs.`;
      } else if (res.vramDeficit > 0) {
        upgradeCtaTitle.textContent = 'VRAM Bottleneck Detected -- Upgrade Your GPU';
        upgradeCtaDesc.textContent = `Your ${effVram}GB GPU is short for ${resolution.toUpperCase()} ${presetLabels[preset] || 'High'}. Explore 12GB-16GB+ GPU upgrades.`;
      } else if (res.bottleneckType === 'cpu') {
        upgradeCtaTitle.textContent = 'CPU Bottleneck Detected -- Upgrade Your Processor';
        upgradeCtaDesc.textContent = `${shortCpu} is limiting your ${shortGpu}. See top gaming CPU upgrades for GTA 6.`;
      } else if (avgFps < 60) {
        upgradeCtaTitle.textContent = `Want 60+ FPS in GTA 6 at ${resolution.toUpperCase()}?`;
        upgradeCtaDesc.textContent = 'Explore recommended GPU, CPU & NVMe SSD upgrades for smoother gameplay.';
      } else {
        upgradeCtaTitle.textContent = 'Planning a Next-Gen GTA 6 PC Upgrade?';
        upgradeCtaDesc.textContent = 'Check compatible GPU, CPU & PC gaming hardware upgrades.';
      }
    }

    if (window.VCHSmartUpgrades) {
      const smartPlan = window.VCHSmartUpgrades.getSmartUpgrades({
        gpu: gpu,
        cpu: cpu,
        ramGb: ramGb,
        storage: storage,
        resolution: resolution,
        avgFps: avgFps,
        vramDeficit: res.vramDeficit,
        hwRtMissing: res.hwRtMissing,
        bottleneckType: res.bottleneckType
      });
      const stripEl = document.getElementById('smart-upgrade-strip');
      const modalListEl = document.getElementById('smart-upgrade-modal-list');
      window.VCHSmartUpgrades.renderCompactStrip(stripEl, smartPlan);
      window.VCHSmartUpgrades.renderUpgradeModal(modalListEl, smartPlan);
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

  fetch('/assets/data/hardware.json?v=3.5')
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
      loadSavedPcRigAndSurvey(Boolean(qGpu || qCpu));
    })
    .catch(() => {});

  const btnSavePcRig = document.getElementById('btn-save-pc-rig');
  const savedRigBanner = document.getElementById('saved-rig-banner');
  const surveyTextEl = document.getElementById('community-survey-text');
  const LOCAL_RIG_KEY = 'vch_saved_pc_rig_v1';
  let telemetryTimer = null;

  function buildTelemetryPayload() {
    return {
      gpuId: gpuSelect ? gpuSelect.value : '',
      cpuId: cpuSelect ? cpuSelect.value : '',
      ramGb: ramSelect ? parseInt(ramSelect.value, 10) : 32,
      storage: storageSelect ? storageSelect.value : 'nvme',
      resolution: resSelect ? resSelect.value : '1440p',
      preset: presetSelect ? presetSelect.value : 'high',
      upscaler: upscalerSelect ? upscalerSelect.value : 'quality',
      framegen: framegenSelect ? framegenSelect.value : 'off',
      estFps: Number(lastBenchmarkData.avgFps) || 60,
      lowFps: Number(lastBenchmarkData.lowFps) || 48
    };
  }

  function recordAnonymousTelemetry(payload, force) {
    if (!payload.gpuId || !payload.cpuId) return;
    const key = `${payload.gpuId}|${payload.cpuId}|${payload.ramGb}|${payload.resolution}`;
    if (!force && trackedFpsCombos.has(key)) return;
    trackedFpsCombos.add(key);
    fetch('/api/pc-builds?action=record', {
      method: 'POST',
      credentials: 'omit',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).catch(() => {});
  }

  function scheduleTelemetryRecord() {
    if (telemetryTimer) clearTimeout(telemetryTimer);
    telemetryTimer = setTimeout(() => {
      recordAnonymousTelemetry(buildTelemetryPayload(), false);
    }, 2200);
  }

  function showSavedRigBanner(gpuName) {
    if (!savedRigBanner) return;
    savedRigBanner.textContent = '';
    const left = document.createElement('span');
    left.textContent = 'Saved PC Rig loaded on this device: ' + gpuName;
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.style.cssText = 'background:none;border:none;padding:0;color:#f87171;font-weight:700;font-size:0.76rem;cursor:pointer;font-family:inherit;white-space:nowrap;';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', () => {
      try { localStorage.removeItem(LOCAL_RIG_KEY); } catch (e) {}
      savedRigBanner.style.display = 'none';
      showToast('Saved PC rig cleared from this browser.');
    });
    savedRigBanner.appendChild(left);
    savedRigBanner.appendChild(clearBtn);
    savedRigBanner.style.display = 'flex';
  }

  function loadSavedPcRigAndSurvey(hasQueryOverride) {
    if (!hasQueryOverride) {
      try {
        const raw = localStorage.getItem(LOCAL_RIG_KEY);
        if (raw) {
          const b = JSON.parse(raw);
          if (b && typeof b === 'object') {
            if (gpuSelect && hardwareData.gpus.some(g => g.id === b.gpuId)) gpuSelect.value = b.gpuId;
            if (cpuSelect && hardwareData.cpus.some(c => c.id === b.cpuId)) cpuSelect.value = b.cpuId;
            if (ramSelect && ['8', '12', '16', '24', '32', '64'].includes(String(b.ramGb))) ramSelect.value = String(b.ramGb);
            if (storageSelect && ['nvme', 'sata', 'hdd'].includes(b.storage)) storageSelect.value = b.storage;
            if (resSelect && ['1080p', '1440p', '4k'].includes(b.resolution)) resSelect.value = b.resolution;
            if (presetSelect && ['low', 'medium', 'high', 'ultra', 'ultra-rt'].includes(b.preset)) presetSelect.value = b.preset;
            if (upscalerSelect && ['native', 'quality', 'balanced', 'performance'].includes(b.upscaler)) upscalerSelect.value = b.upscaler;
            if (framegenSelect && ['off', 'fsr-fg', 'dlss-fg', 'dlss-mfg-3x', 'dlss-mfg-4x', 'dlss5-nr', 'dlss5-nr-mfg'].includes(b.framegen)) framegenSelect.value = b.framegen;
            calculatePerformance(false);
            showSavedRigBanner(b.gpuName || b.gpuId || 'Custom Rig');
          }
        }
      } catch (e) {}
    }

    fetch('/api/pc-builds?action=summary&v=2', { credentials: 'omit' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!data || !data.ok || !surveyTextEl) return;
        const total = Number(data.totalTests || 0);
        if (total > 0 && data.metrics) {
          const topGpu = Array.isArray(data.topGpus) && data.topGpus[0] ? ' · #1 GPU: ' + data.topGpus[0].gpuName : '';
          surveyTextEl.textContent = total.toLocaleString() + ' builds tracked · ' + Number(data.metrics.vramLe8Pct || 0).toFixed(0) + '% on <=8GB VRAM · ' + Number(data.metrics.ready60Pct || 0).toFixed(0) + '% hit 60+ FPS' + topGpu;
        }
      })
      .catch(() => {});
  }

  if (btnSavePcRig) {
    btnSavePcRig.addEventListener('click', () => {
      const payload = buildTelemetryPayload();
      if (!payload.gpuId || !payload.cpuId) return;
      const gpuObj = hardwareData.gpus.find(g => g.id === payload.gpuId);
      const gpuName = gpuObj ? gpuObj.name : (lastBenchmarkData.gpuName || payload.gpuId);
      try {
        localStorage.setItem(LOCAL_RIG_KEY, JSON.stringify({ ...payload, gpuName }));
      } catch (e) {}
      recordAnonymousTelemetry(payload, false);
      showToast('PC Rig saved on this device & counted in the live survey!');
      showSavedRigBanner(gpuName);
      btnSavePcRig.disabled = true;
      btnSavePcRig.textContent = 'Rig Saved!';
      setTimeout(() => {
        btnSavePcRig.disabled = false;
        btnSavePcRig.textContent = '';
        const ic = document.createElement('i');
        ic.className = 'fa-solid fa-bookmark';
        btnSavePcRig.appendChild(ic);
        btnSavePcRig.appendChild(document.createTextNode(' Save My PC Rig'));
      }, 1800);
    });
  }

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
      scheduleTelemetryRecord();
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

  const btnShareCard = document.getElementById('btn-share-fps-card');
  const btnShareX = document.getElementById('btn-share-fps-x');

  function getShareSummaryData() {
    const gpuSel = document.getElementById('gpu-select');
    const cpuSel = document.getElementById('cpu-select');
    const ramSel = document.getElementById('ram-select');
    const resSel = document.getElementById('resolution-select');
    const presetSel = document.getElementById('preset-select');
    const fpsEl = document.getElementById('fps-number');
    const rangeEl = document.getElementById('fps-range');
    const verdictEl = document.getElementById('verdict-summary');

    const pickText = (sel, fb) => (sel && sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text.trim() : fb);
    return {
      gpu: pickText(gpuSel, 'Desktop GPU'),
      cpu: pickText(cpuSel, 'Desktop CPU'),
      ram: pickText(ramSel, '32 GB RAM'),
      res: pickText(resSel, '1080p'),
      preset: pickText(presetSel, 'High'),
      fps: (fpsEl ? fpsEl.textContent.trim() : '--') || '--',
      range: (rangeEl ? rangeEl.textContent.trim() : '') || '',
      verdict: (verdictEl ? verdictEl.textContent.trim() : '') || ''
    };
  }

  function renderAndDownloadFpsCard() {
    const d = getShareSummaryData();
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, 1200, 630);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, 1128, 558);

    ctx.fillStyle = '#ff2a85';
    ctx.fillRect(36, 36, 1128, 6);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('VICECITYHUB.EU  |  GTA 6 PC BENCHMARK RESULT', 74, 102);

    const fpsNum = parseInt(d.fps, 10);
    ctx.fillStyle = fpsNum >= 60 ? '#4ade80' : (fpsNum >= 35 ? '#fbbf24' : '#f87171');
    ctx.font = '900 132px system-ui, -apple-system, sans-serif';
    ctx.fillText(d.fps + ' FPS', 72, 245);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 26px system-ui, -apple-system, sans-serif';
    ctx.fillText((d.res + '  ·  ' + d.preset + (d.range ? '  ·  ' + d.range : '')).slice(0, 68), 74, 294);

    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(72, 330, 1056, 152);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeRect(72, 330, 1056, 152);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillText('GRAPHICS CARD (GPU)', 100, 368);
    ctx.fillText('PROCESSOR (CPU)', 620, 368);
    ctx.fillText('MEMORY', 100, 434);
    ctx.fillText('VERDICT', 340, 434);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(d.gpu.slice(0, 34), 100, 398);
    ctx.fillText(d.cpu.slice(0, 34), 620, 398);
    ctx.fillText(d.ram.slice(0, 18), 100, 464);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 19px system-ui, -apple-system, sans-serif';
    ctx.fillText(d.verdict.slice(0, 62), 340, 464);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('Test your own PC free at https://vicecityhub.eu/can-i-run-it', 74, 548);

    const a = document.createElement('a');
    a.download = 'gta6-fps-result-vicecityhub.png';
    a.href = canvas.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  if (btnShareCard) {
    btnShareCard.addEventListener('click', () => {
      renderAndDownloadFpsCard();
      const prev = btnShareCard.textContent;
      btnShareCard.textContent = 'Card Saved!';
      setTimeout(() => {
        btnShareCard.textContent = '';
        const ic = document.createElement('i');
        ic.className = 'fa-solid fa-image';
        btnShareCard.appendChild(ic);
        btnShareCard.appendChild(document.createTextNode(' Share FPS Card'));
      }, 1800);
    });
  }

  if (btnShareX) {
    btnShareX.addEventListener('click', () => {
      const d = getShareSummaryData();
      const txt = 'My PC (' + d.gpu + ') gets ~' + d.fps + ' FPS in GTA 6 (' + d.res + ' ' + d.preset + ') on ViceCityHub! Check your PC free:';
      const url = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(txt) + '&url=' + encodeURIComponent('https://vicecityhub.eu/can-i-run-it');
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  }

  if (btnCalculate) {
    btnCalculate.addEventListener('click', () => {
      btnCalculate.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Calculating...';
      btnCalculate.disabled = true;
      setTimeout(() => {
        calculatePerformance(true);
        scheduleTelemetryRecord();
        btnCalculate.innerHTML = '<i class="fa-solid fa-calculator"></i> Calculate Performance';
        btnCalculate.disabled = false;
        openResultsModal();
      }, 360);
    });
  }
});
