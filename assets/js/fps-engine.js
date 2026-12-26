(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.VchFpsEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  const RES_MULTIPLIERS = {
    '1080p': 1.0,
    '1440p': 0.67,
    '4k': 0.39
  };

  const PRESET_MULTIPLIERS = {
    'low': 1.38,
    'medium': 1.15,
    'high': 1.0,
    'ultra': 0.78,
    'ultra-rt': 0.56
  };

  const PRESET_CPU_MULTIPLIERS = {
    'low': 1.08,
    'medium': 1.04,
    'high': 1.0,
    'ultra': 0.92,
    'ultra-rt': 0.80
  };

  const UPSCALER_MULTIPLIERS = {
    'native': 1.0,
    'quality': 1.28,
    'balanced': 1.48,
    'performance': 1.72
  };

  const VRAM_DEMANDS = {
    '1080p': { 'low': 5, 'medium': 6, 'high': 8, 'ultra': 10, 'ultra-rt': 11 },
    '1440p': { 'low': 6, 'medium': 8, 'high': 10, 'ultra': 12, 'ultra-rt': 14 },
    '4k': { 'low': 8, 'medium': 10, 'high': 12, 'ultra': 15, 'ultra-rt': 18 }
  };

  const UPSCALER_VRAM_SAVE = {
    'native': 0,
    'quality': 1,
    'balanced': 2,
    'performance': 3
  };

  function resolveNoGpuScore(cpu) {
    if (!cpu) {
      return { score: 0, noIgpu: true, vram: 0, rt: 0.42, hwRt: false, fg: 'none', vendor: 'Other', igpuName: 'None' };
    }
    const id = String(cpu.id || '').toLowerCase();
    const name = String(cpu.name || '').toLowerCase();
    const raw = id + ' ' + name;
    const vendor = cpu.vendor || (/amd|ryzen|steam deck/i.test(raw) ? 'AMD' : (/intel|core|xeon/i.test(raw) ? 'Intel' : 'Other'));

    const isFSeries = /\b\d{4,5}k?f\b/i.test(name) || /-\d{4,5}k?f$/i.test(id);
    const isXeon = /\bxeon\b/i.test(raw);
    const isNoIgpuMobile = /\b7435hs\b/i.test(raw);
    const isAm4NonGDesktop = /\bryzen\s+[3579]\s+[12345]\d{3}(?:x3d|xt|x|t)?(?:\s+af)?\b/i.test(name) && !/\b(?:laptop|handheld)\b/i.test(name);

    if (isFSeries || isXeon || isNoIgpuMobile || isAm4NonGDesktop) {
      return { score: 0, noIgpu: true, vram: 0, rt: 0.42, hwRt: false, fg: 'none', vendor, igpuName: 'None' };
    }

    if (/\bai\s*9\s*hx\s*370\b/i.test(name)) {
      return { score: 48, noIgpu: false, vram: 8, rt: 0.68, hwRt: true, fg: 'fsr3', vendor: 'AMD', igpuName: 'AMD Radeon 890M' };
    }
    if (/\b258v\b/i.test(name) || /\bultra\s+[79]\s+(?:285h|255h)\b/i.test(name)) {
      return { score: 44, noIgpu: false, vram: 8, rt: 0.70, hwRt: true, fg: 'fsr3', vendor: 'Intel', igpuName: 'Intel Arc 140V / 140T' };
    }
    if (/\bai\s*9\s*365\b/i.test(name)) {
      return { score: 44, noIgpu: false, vram: 8, rt: 0.68, hwRt: true, fg: 'fsr3', vendor: 'AMD', igpuName: 'AMD Radeon 880M' };
    }
    if (/\b(?:z1\s*extreme|7940hs|7840hs|8945hs|8845hs|8840u|8700g)\b/i.test(name) || /\bryzen\s+(?:9\s+270|7\s+260|7\s+250)\b/i.test(name)) {
      return { score: 40, noIgpu: false, vram: 8, rt: 0.65, hwRt: true, fg: 'fsr3', vendor: 'AMD', igpuName: 'AMD Radeon 780M' };
    }
    if (/\bai\s*7\s*350\b/i.test(name)) {
      return { score: 36, noIgpu: false, vram: 6, rt: 0.64, hwRt: true, fg: 'fsr3', vendor: 'AMD', igpuName: 'AMD Radeon 860M' };
    }
    if (/\bultra\s+[579]\s+(?:185h|155h|125h|225h)\b/i.test(name)) {
      return { score: 36, noIgpu: false, vram: 6, rt: 0.62, hwRt: true, fg: 'fsr3', vendor: 'Intel', igpuName: 'Intel Arc Graphics' };
    }
    if (/\b(?:8600g|8645hs|7640hs)\b/i.test(name) || /\bryzen\s+5\s+240\b/i.test(name)) {
      return { score: 32, noIgpu: false, vram: 6, rt: 0.62, hwRt: true, fg: 'fsr3', vendor: 'AMD', igpuName: 'AMD Radeon 760M' };
    }
    if (/\b(?:6900hx|6800h|7735hs)\b/i.test(name) || /\bryzen\s+7\s+170\b/i.test(name)) {
      return { score: 30, noIgpu: false, vram: 6, rt: 0.60, hwRt: true, fg: 'fsr3', vendor: 'AMD', igpuName: 'AMD Radeon 680M' };
    }
    if (/\bsteam\s*deck\b/i.test(name)) {
      return { score: 28, noIgpu: false, vram: 6, rt: 0.55, hwRt: true, fg: 'fsr3', vendor: 'AMD', igpuName: 'AMD Van Gogh APU' };
    }
    if (/\b(?:6600h|7535hs|8500g)\b/i.test(name) || /\bryzen\s+5\s+(?:220|150|130)\b/i.test(name)) {
      return { score: 24, noIgpu: false, vram: 4, rt: 0.52, hwRt: true, fg: 'fsr3', vendor: 'AMD', igpuName: 'AMD Radeon 660M / 740M' };
    }
    if (/\b(?:5700g|5600g|5600gt|5500gt|4600g|3400g|5900hx|5800h|5600h|4800h|4600h|7730u|5825u|7530u|5625u|5700u|5500u)\b/i.test(name)) {
      return { score: 18, noIgpu: false, vram: 4, rt: 0.45, hwRt: false, fg: 'none', vendor: 'AMD', igpuName: 'AMD Radeon Vega iGPU' };
    }
    if (/\b(?:1165g7|1135g7|1255u|1235u|1355u|1335u|150u|120u|13900h|13700h|13500h|12900h|12700h|12500h)\b/i.test(name)) {
      return { score: 18, noIgpu: false, vram: 4, rt: 0.45, hwRt: false, fg: 'none', vendor: 'Intel', igpuName: 'Intel Iris Xe Graphics' };
    }
    if (/\b(?:9955hx3d|9955hx|8945hx|7945hx3d|7945hx|7845hx|7745hx|7520u)\b/i.test(name) || /\bryzen\s+[579]\s+[79]\d{3}/i.test(name)) {
      return { score: 14, noIgpu: false, vram: 4, rt: 0.42, hwRt: false, fg: 'none', vendor: 'AMD', igpuName: 'AMD Radeon 2-CU iGPU' };
    }
    if (/\b(?:290k|285k|270k|265k|250k|245k|285hx|275hx|255hx)\b/i.test(name)) {
      return { score: 14, noIgpu: false, vram: 4, rt: 0.45, hwRt: false, fg: 'none', vendor: 'Intel', igpuName: 'Intel Xe-LPG 4-Core iGPU' };
    }
    if (/\b(?:14900ks|14900k|14900hx|14700k|14700hx|14650hx|14600k|14500hx|14450hx|14400|14100|13980hx|13950hx|13900ks|13900k|13900hx|13850hx|13700k|13700hx|13700|13650hx|13620h|13600k|13500hx|13500|13450hx|13420h|13400|12900k|12900hx|12700k|12650h|12600k|12500|12450h|12400|12100)\b/i.test(name)) {
      return { score: 12, noIgpu: false, vram: 4, rt: 0.42, hwRt: false, fg: 'none', vendor: 'Intel', igpuName: 'Intel UHD Graphics' };
    }

    return { score: 10, noIgpu: false, vram: 2, rt: 0.40, hwRt: false, fg: 'none', vendor, igpuName: 'Basic Integrated Graphics' };
  }

  function getUpscalerName(gpu) {
    if (!gpu) return 'FSR / XeSS';
    const name = String(gpu.name || '');
    const combined = name + ' ' + String(gpu.vendor || '');
    if (/\brtx\b/i.test(name)) return 'DLSS';
    if (/\bpssr\b/i.test(name)) return 'PSSR';
    if (/amd|radeon|rdna|steam deck|rog ally|van gogh/i.test(combined)) return 'FSR';
    if (/intel|arc|iris/i.test(combined)) return 'XeSS';
    return 'FSR / XeSS';
  }

  function computeFps(opts) {
    const o = opts || {};
    const gpu = o.gpu || {};
    const cpu = o.cpu || {};
    const resolution = RES_MULTIPLIERS[o.resolution] ? o.resolution : '1440p';
    const preset = PRESET_MULTIPLIERS[o.preset] ? o.preset : 'high';
    const rawUp = o.upscaling || o.upscaler || 'quality';
    const upscaling = UPSCALER_MULTIPLIERS[rawUp] ? rawUp : 'quality';
    const frameGen = o.frameGen || o.framegen || 'off';
    const ramGb = Number(o.ramGb != null ? o.ramGb : (o.ram != null ? o.ram : 32));
    const storage = o.storage || 'nvme';

    const cpuScore = Number(cpu.score) || 150;
    const cpuPresetFactor = PRESET_CPU_MULTIPLIERS[preset] || 1.0;
    const cpuMaxFps = cpuScore * 0.48 * cpuPresetFactor;

    const baseVramReq = (VRAM_DEMANDS[resolution] && VRAM_DEMANDS[resolution][preset]) || 8;
    const vramReduction = UPSCALER_VRAM_SAVE[upscaling] || 0;

    let effScore = Number(gpu.score) || 0;
    let effVram = Number(gpu.vram != null ? gpu.vram : 8);
    let effRt = Number(gpu.rt) || 0.90;
    let effHwRt = gpu.hwRt !== false;
    let effFgCap = gpu.fg || 'none';
    let effVendor = gpu.vendor || '';
    let effName = gpu.name || '';
    let noIgpu = false;
    let igpuName = '';

    if (gpu.id === 'no-gpu') {
      const resolved = resolveNoGpuScore(cpu);
      noIgpu = resolved.noIgpu;
      effScore = resolved.score;
      effVram = resolved.vram;
      effRt = resolved.rt;
      effHwRt = resolved.hwRt;
      effFgCap = resolved.fg;
      effVendor = resolved.vendor;
      effName = resolved.igpuName || effName;
      igpuName = resolved.igpuName || '';
    }

    if (noIgpu || effScore <= 0) {
      const reqVramNoIgpu = Math.max(4, baseVramReq - vramReduction);
      return {
        avgFps: 0,
        baseFps: 0,
        lowFps: 0,
        renderedFps: 0,
        gpuDemandFps: 0,
        cpuMaxFps,
        requiredVram: reqVramNoIgpu,
        effectiveVram: 0,
        vramDeficit: reqVramNoIgpu,
        vramPenalty: 0,
        ramPenalty: 1.0,
        storagePenalty: 1.0,
        hwRtMissing: true,
        noIgpu: true,
        igpuName: 'None',
        upscalerName: 'None',
        bottleneckType: 'no-igpu',
        bottleneckPct: 100,
        headroomPct: 0,
        fgActive: false,
        dlss5Active: false,
        fgHighLatency: false,
        fgLabel: 'No Frame Gen',
        fgNote: ''
      };
    }

    const upscalerName = getUpscalerName({ name: effName, vendor: effVendor });
    const hwRtMissing = !effHwRt;
    const rtgiFactor = hwRtMissing ? 0.62 : (preset === 'ultra-rt' ? effRt : (0.78 + 0.22 * effRt));

    let fgBaseFactor = 1.0;
    let fgOutputMultiplier = 1.0;
    let fgVramExtra = 0;
    let fgActive = false;
    let dlss5Active = false;
    let fgNote = '';
    let fgLabel = 'No Frame Gen';

    const effectiveFg = frameGen === 'auto-fg'
      ? (effFgCap === 'dlss3' || effFgCap === 'dlss4' ? 'dlss-fg' : (effFgCap === 'fsr3' ? 'fsr-fg' : 'off'))
      : frameGen;

    if (effectiveFg === 'fsr-fg') {
      if (effFgCap === 'none') {
        fgNote = 'FSR 3/4 FG unsupported on legacy GPU - showing base FPS';
      } else {
        fgBaseFactor = 0.88;
        fgOutputMultiplier = 1.88;
        fgVramExtra = 1;
        fgActive = true;
        fgLabel = 'FSR 3/4 Frame Gen (2x)';
      }
    } else if (effectiveFg === 'dlss-fg') {
      if (effFgCap === 'dlss3' || effFgCap === 'dlss4') {
        fgBaseFactor = 0.90;
        fgOutputMultiplier = 1.91;
        fgVramExtra = 1;
        fgActive = true;
        fgLabel = 'DLSS 3/4 Frame Gen (2x)';
      } else {
        fgNote = 'DLSS FG requires RTX 40/50 - showing base FPS';
      }
    } else if (effectiveFg === 'dlss-mfg-3x') {
      if (effFgCap === 'dlss4') {
        fgBaseFactor = 0.87;
        fgOutputMultiplier = 2.70;
        fgVramExtra = 1;
        fgActive = true;
        fgLabel = 'DLSS 4 MFG (3x)';
      } else {
        fgNote = 'DLSS 4 MFG requires RTX 50 series - showing base FPS';
      }
    } else if (effectiveFg === 'dlss-mfg-4x') {
      if (effFgCap === 'dlss4') {
        fgBaseFactor = 0.85;
        fgOutputMultiplier = 3.47;
        fgVramExtra = 2;
        fgActive = true;
        fgLabel = 'DLSS 4 MFG (4x)';
      } else {
        fgNote = 'DLSS 4 MFG requires RTX 50 series - showing base FPS';
      }
    } else if (effectiveFg === 'dlss5-nr') {
      if (effFgCap === 'dlss4') {
        fgBaseFactor = 0.76;
        fgOutputMultiplier = 1.0;
        fgVramExtra = 2;
        dlss5Active = true;
        fgLabel = 'DLSS 5 Neural Rendering';
      } else {
        fgNote = 'DLSS 5 Neural Rendering requires RTX 50 series - showing base FPS';
      }
    } else if (effectiveFg === 'dlss5-nr-mfg') {
      if (effFgCap === 'dlss4') {
        fgBaseFactor = 0.67;
        fgOutputMultiplier = 2.70;
        fgVramExtra = 3;
        fgActive = true;
        dlss5Active = true;
        fgLabel = 'DLSS 5 Neural + MFG 3x';
      } else {
        fgNote = 'DLSS 5 Neural + MFG requires RTX 50 series - showing base FPS';
      }
    } else if (frameGen === 'auto-fg' && effFgCap === 'none') {
      fgNote = 'Frame Gen unsupported on legacy GPU - showing base FPS';
    }

    const resFactor = RES_MULTIPLIERS[resolution];
    const presetFactor = PRESET_MULTIPLIERS[preset];
    const upscalerFactor = UPSCALER_MULTIPLIERS[upscaling];

    const gpuDemandFps = effScore * 0.45 * rtgiFactor * resFactor * presetFactor * upscalerFactor;
    const renderedFps = (gpuDemandFps > 0 && cpuMaxFps > 0)
      ? 1 / Math.pow(Math.pow(1 / gpuDemandFps, 8) + Math.pow(1 / cpuMaxFps, 8), 1 / 8)
      : 0;

    let bottleneckType = 'balanced';
    let bottleneckPct = 10;
    let headroomPct = 0;

    if (gpuDemandFps > cpuMaxFps * 1.05) {
      bottleneckType = 'cpu';
      bottleneckPct = Math.min(75, Math.max(12, Math.round(((gpuDemandFps - cpuMaxFps) / gpuDemandFps) * 100)));
    } else {
      headroomPct = Math.min(85, Math.max(0, Math.round(((cpuMaxFps - gpuDemandFps) / cpuMaxFps) * 100)));
      const tierGap = cpuScore - effScore;
      if (headroomPct >= 35 || (tierGap >= 85 && headroomPct >= 22)) {
        bottleneckType = 'heavy-gpu';
        bottleneckPct = Math.min(85, Math.max(35, headroomPct));
      } else if (headroomPct >= 18) {
        bottleneckType = 'gpu';
        bottleneckPct = headroomPct;
      } else {
        bottleneckType = 'balanced';
        bottleneckPct = Math.max(10, headroomPct);
      }
    }

    let ramPenalty = 1.0;
    if (ramGb < 12) {
      ramPenalty = 0.78;
    } else if (ramGb < 16) {
      ramPenalty = 0.88;
    } else if (ramGb === 16 && (resolution === '4k' || preset === 'ultra' || preset === 'ultra-rt')) {
      ramPenalty = 0.94;
    }

    let storagePenalty = 1.0;
    if (storage === 'hdd') {
      storagePenalty = 0.90;
    } else if (storage === 'sata') {
      storagePenalty = 0.98;
    }

    const requiredVram = Math.max(4, baseVramReq - vramReduction) + fgVramExtra;
    let vramPenalty = 1.0;
    let vramDeficit = 0;
    if (effVram < requiredVram) {
      vramDeficit = requiredVram - effVram;
      vramPenalty = Math.max(0.50, 1.0 - (vramDeficit * 0.09));
      if (effVram <= 4) {
        vramPenalty *= 0.72;
      }
    }

    const rawPreFgFps = renderedFps * ramPenalty * storagePenalty * vramPenalty;
    const effectiveBaseRaw = rawPreFgFps * fgBaseFactor;
    const baseFps = Math.max(1, Math.min(360, Math.round(effectiveBaseRaw)));
    const avgFps = fgActive
      ? Math.min(360, Math.max(baseFps, Math.round(effectiveBaseRaw * fgOutputMultiplier)))
      : baseFps;

    let lowFactor = 0.78;
    if (vramDeficit >= 2) {
      lowFactor *= 0.72;
    } else if (vramDeficit >= 1) {
      lowFactor *= 0.88;
    }
    if (storage === 'hdd') {
      lowFactor *= 0.78;
    }
    if (ramGb < 12) {
      lowFactor *= 0.80;
    } else if (ramGb < 16) {
      lowFactor *= 0.88;
    }
    lowFactor = Math.max(0.35, lowFactor);
    const lowFps = Math.max(1, Math.min(baseFps, Math.round(baseFps * lowFactor)));
    const fgHighLatency = fgActive && baseFps < 40;

    return {
      avgFps,
      baseFps,
      lowFps,
      renderedFps,
      gpuDemandFps,
      cpuMaxFps,
      requiredVram,
      effectiveVram: effVram,
      vramDeficit,
      vramPenalty,
      ramPenalty,
      storagePenalty,
      hwRtMissing,
      noIgpu: false,
      igpuName,
      upscalerName,
      bottleneckType,
      bottleneckPct,
      headroomPct,
      fgActive,
      dlss5Active,
      fgHighLatency,
      fgLabel,
      fgNote
    };
  }

  return {
    resolveNoGpuScore,
    getUpscalerName,
    computeFps
  };
});
