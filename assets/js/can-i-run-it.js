document.addEventListener('DOMContentLoaded', () => {
  let hardwareData = { gpus: [], cpus: [] };

  const gpuSelect = document.getElementById('gpu-select');
  const cpuSelect = document.getElementById('cpu-select');
  const gpuSearch = document.getElementById('gpu-search');
  const cpuSearch = document.getElementById('cpu-search');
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

  function filterOptions(selectEl, searchInput, items, placeholder) {
    if (!selectEl || !searchInput) return;
    const q = searchInput.value.toLowerCase().trim();
    if (!q) {
      populateSelect(selectEl, items, placeholder);
      return;
    }
    const filtered = items.filter(i => i.name.toLowerCase().includes(q) || (i.vendor && i.vendor.toLowerCase().includes(q)));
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
      if (gpuSelect) gpuSelect.value = 'rtx-4090';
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
    const ramGb = parseInt(ramSelect ? ramSelect.value : '16', 10);
    const storage = storageSelect ? storageSelect.value : 'nvme';
    const resolution = resSelect ? resSelect.value : '1080p';
    const preset = presetSelect ? presetSelect.value : 'high';
    const upscaler = upscalerSelect ? upscalerSelect.value : 'quality';

    if (!gpuId || !cpuId) {
      if (resultContainer) resultContainer.style.display = 'none';
      return;
    }

    const gpu = hardwareData.gpus.find(g => g.id === gpuId);
    const cpu = hardwareData.cpus.find(c => c.id === cpuId);

    if (!gpu || !cpu) return;

    let resMult = 1.0;
    let vramRequirement = 6;
    if (resolution === '1440p') {
      resMult = 0.68;
      vramRequirement = 8;
    } else if (resolution === '4k') {
      resMult = 0.38;
      vramRequirement = 12;
    }

    let presetMult = 1.0;
    if (preset === 'low') presetMult = 1.35;
    else if (preset === 'medium') presetMult = 1.15;
    else if (preset === 'high') presetMult = 1.0;
    else if (preset === 'ultra') {
      presetMult = 0.82;
      vramRequirement += 2;
    } else if (preset === 'ultra-rt') {
      presetMult = 0.58;
      vramRequirement += 4;
    }

    let upscalerMult = 1.0;
    if (upscaler === 'quality') upscalerMult = 1.25;
    else if (upscaler === 'balanced') upscalerMult = 1.40;
    else if (upscaler === 'performance') upscalerMult = 1.62;

    const baseGpuFps = (gpu.score / 175) * 62 * resMult * presetMult * upscalerMult;
    const maxCpuFps = (cpu.score / 160) * 82;

    let calculatedFps = baseGpuFps;
    let cpuBottleneckFactor = 0;

    if (baseGpuFps > maxCpuFps) {
      const diff = baseGpuFps - maxCpuFps;
      cpuBottleneckFactor = Math.min(Math.round((diff / baseGpuFps) * 100), 65);
      calculatedFps = maxCpuFps + (diff * 0.25);
    }

    let ramPenalty = 1.0;
    let ramNotice = 'Optimal for smooth multi-tasking and background apps.';
    if (ramGb < 12) {
      ramPenalty = 0.75;
      ramNotice = 'Severe RAM bottleneck. 8GB will experience micro-stuttering and asset load pauses in Leonida.';
    } else if (ramGb < 16) {
      ramPenalty = 0.90;
      ramNotice = 'Minimum playable RAM capacity. Occasional paging under dense urban traffic.';
    } else if (ramGb === 16) {
      ramNotice = 'Meets recommended specifications. Solid baseline performance.';
    }

    let storagePenalty = 1.0;
    let storageNotice = 'Blazing NVMe DirectStorage streaming. Zero hitching when speeding through Vice Beach.';
    if (storage === 'hdd') {
      storagePenalty = 0.82;
      storageNotice = 'Mechanical HDD detected. High risk of pop-in textures, delayed vehicle spawns, and stuttering.';
    } else if (storage === 'sata') {
      storageNotice = 'SATA SSD meets general requirements. Fast loading with minimal texture delay.';
    }

    calculatedFps = calculatedFps * ramPenalty * storagePenalty;

    let vramShortage = false;
    if (gpu.vram && gpu.vram < vramRequirement) {
      vramShortage = true;
      calculatedFps = calculatedFps * 0.84;
    }

    const avgFps = Math.max(Math.round(calculatedFps), 12);
    const lowFps = Math.max(Math.round(avgFps * 0.88), 10);
    const highFps = Math.round(avgFps * 1.12);

    if (fpsNumber) fpsNumber.textContent = `${avgFps}`;
    if (fpsRange) fpsRange.textContent = `Estimated Range: ${lowFps} - ${highFps} FPS`;

    let verdictClass = 'verdict-pass';
    let verdictTitle = 'Pass: Smooth 60+ FPS';
    let summaryText = 'Your rig is well-equipped to experience Grand Theft Auto VI with excellent fluidity and responsiveness.';

    if (avgFps >= 100) {
      verdictClass = 'verdict-enthusiast';
      verdictTitle = 'Enthusiast Tier - High Refresh Rate';
      summaryText = 'Outstanding gaming performance. High frame rates guarantee ultra-fluid gunplay and high-speed driving.';
    } else if (avgFps >= 60) {
      verdictClass = 'verdict-pass';
      verdictTitle = 'Recommended Spec - Solid 60 FPS';
      summaryText = 'Meets the golden PC gaming standard of stable 60 frames per second at chosen settings.';
    } else if (avgFps >= 45) {
      verdictClass = 'verdict-playable';
      verdictTitle = 'Playable Experience (45 - 55 FPS)';
      summaryText = 'Very playable frame rates. Consider enabling DLSS/FSR Balanced or dropping shadows to hit locked 60 FPS.';
    } else if (avgFps >= 30) {
      verdictClass = 'verdict-console';
      verdictTitle = 'Console Equivalent (30 - 40 FPS)';
      summaryText = 'Meets base playability standards equivalent to current-gen console performance mode.';
    } else {
      verdictClass = 'verdict-fail';
      verdictTitle = 'Below Recommended Minimum';
      summaryText = 'This hardware configuration will struggle to maintain playable frame rates at the selected preset. Lowering resolution or upgrading the GPU is strongly advised.';
    }

    if (verdictPill) {
      verdictPill.className = `verdict-pill ${verdictClass}`;
      verdictPill.textContent = verdictTitle;
    }

    if (verdictSummary) {
      verdictSummary.textContent = summaryText;
    }

    if (bottleneckBar && bottleneckDesc) {
      if (cpuBottleneckFactor > 15) {
        bottleneckBar.style.width = `${cpuBottleneckFactor}%`;
        bottleneckBar.style.background = '#f59e0b';
        bottleneckDesc.textContent = `CPU Bottleneck: approximately ${cpuBottleneckFactor}%. The GPU has more headroom than the processor can feed.`;
      } else {
        bottleneckBar.style.width = '10%';
        bottleneckBar.style.background = 'var(--accent-pink)';
        bottleneckDesc.textContent = 'Balanced configuration: CPU and GPU are well matched with under 10% bottleneck.';
      }
    }

    if (gpuStatusText) {
      const vramStr = gpu.vram ? `${gpu.vram}GB VRAM` : 'Integrated / Shared';
      const warningStr = vramShortage ? ` [VRAM Warning: ${vramRequirement}GB recommended for ${resolution} ${preset}]` : '';
      gpuStatusText.textContent = `${gpu.name} &bull; ${vramStr} &bull; Tier: ${gpu.tier}${warningStr}`;
    }

    if (cpuStatusText) {
      const coreStr = `${cpu.cores} Cores / ${cpu.threads} Threads`;
      cpuStatusText.textContent = `${cpu.name} &bull; ${coreStr} &bull; Rating: ${cpu.score}/300`;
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
      filterOptions(gpuSelect, gpuSearch, hardwareData.gpus, 'Select Graphics Card (GPU)');
    });
  }

  if (cpuSearch) {
    cpuSearch.addEventListener('input', () => {
      filterOptions(cpuSelect, cpuSearch, hardwareData.cpus, 'Select Processor (CPU)');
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
