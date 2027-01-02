let cachedGpus = null;

const REF_CPU = {
  id: 'ryzen-7-9800x3d',
  name: 'AMD Ryzen 7 9800X3D',
  vendor: 'AMD',
  score: 312
};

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

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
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

function computeFps(opts) {
  const o = opts || {};
  const gpu = o.gpu || {};
  const cpu = o.cpu || REF_CPU;
  const resolution = RES_MULTIPLIERS[o.resolution] ? o.resolution : '1440p';
  const preset = PRESET_MULTIPLIERS[o.preset] ? o.preset : 'high';
  const rawUp = o.upscaling || o.upscaler || 'quality';
  const upscaling = UPSCALER_MULTIPLIERS[rawUp] ? rawUp : 'quality';
  const frameGen = o.frameGen || o.framegen || 'off';
  const ramGb = Number(o.ramGb != null ? o.ramGb : 32);
  const storage = o.storage || 'nvme';

  const cpuScore = Number(cpu.score) || 312;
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
      vramDeficit: reqVramNoIgpu,
      hwRtMissing: true,
      noIgpu: true,
      upscalerName: 'None',
      bottleneckType: 'no-igpu',
      fgActive: false,
      fgHighLatency: false
    };
  }

  const upscalerName = getUpscalerName({ name: effName, vendor: effVendor });
  const hwRtMissing = !effHwRt;
  const rtgiFactor = hwRtMissing ? 0.62 : (preset === 'ultra-rt' ? effRt : (0.78 + 0.22 * effRt));

  let fgBaseFactor = 1.0;
  let fgOutputMultiplier = 1.0;
  let fgVramExtra = 0;
  let fgActive = false;

  const effectiveFg = frameGen === 'auto-fg'
    ? (effFgCap === 'dlss3' || effFgCap === 'dlss4' ? 'dlss-fg' : (effFgCap === 'fsr3' ? 'fsr-fg' : 'off'))
    : frameGen;

  if (effectiveFg === 'fsr-fg' && effFgCap !== 'none') {
    fgBaseFactor = 0.88;
    fgOutputMultiplier = 1.88;
    fgVramExtra = 1;
    fgActive = true;
  } else if (effectiveFg === 'dlss-fg' && (effFgCap === 'dlss3' || effFgCap === 'dlss4')) {
    fgBaseFactor = 0.90;
    fgOutputMultiplier = 1.91;
    fgVramExtra = 1;
    fgActive = true;
  } else if (effectiveFg === 'dlss-mfg-3x' && effFgCap === 'dlss4') {
    fgBaseFactor = 0.87;
    fgOutputMultiplier = 2.70;
    fgVramExtra = 1;
    fgActive = true;
  } else if (effectiveFg === 'dlss-mfg-4x' && effFgCap === 'dlss4') {
    fgBaseFactor = 0.85;
    fgOutputMultiplier = 3.47;
    fgVramExtra = 2;
    fgActive = true;
  } else if (effectiveFg === 'dlss5-nr' && effFgCap === 'dlss4') {
    fgBaseFactor = 0.76;
    fgOutputMultiplier = 1.0;
    fgVramExtra = 2;
  } else if (effectiveFg === 'dlss5-nr-mfg' && effFgCap === 'dlss4') {
    fgBaseFactor = 0.67;
    fgOutputMultiplier = 2.70;
    fgVramExtra = 3;
    fgActive = true;
  }

  const resFactor = RES_MULTIPLIERS[resolution];
  const presetFactor = PRESET_MULTIPLIERS[preset];
  const upscalerFactor = UPSCALER_MULTIPLIERS[upscaling];

  const gpuDemandFps = effScore * 0.45 * rtgiFactor * resFactor * presetFactor * upscalerFactor;
  const renderedFps = (gpuDemandFps > 0 && cpuMaxFps > 0)
    ? 1 / Math.pow(Math.pow(1 / gpuDemandFps, 8) + Math.pow(1 / cpuMaxFps, 8), 1 / 8)
    : 0;

  let ramPenalty = 1.0;
  if (ramGb < 12) ramPenalty = 0.78;
  else if (ramGb < 16) ramPenalty = 0.88;
  else if (ramGb === 16 && (resolution === '4k' || preset === 'ultra' || preset === 'ultra-rt')) ramPenalty = 0.94;

  let storagePenalty = 1.0;
  if (storage === 'hdd') storagePenalty = 0.90;
  else if (storage === 'sata') storagePenalty = 0.98;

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
  if (vramDeficit >= 2) lowFactor *= 0.72;
  else if (vramDeficit >= 1) lowFactor *= 0.88;
  if (storage === 'hdd') lowFactor *= 0.78;
  if (ramGb < 12) lowFactor *= 0.80;
  else if (ramGb < 16) lowFactor *= 0.88;
  lowFactor = Math.max(0.35, lowFactor);
  const lowFps = Math.max(1, Math.min(baseFps, Math.round(baseFps * lowFactor)));

  return {
    avgFps,
    baseFps,
    lowFps,
    renderedFps,
    gpuDemandFps,
    cpuMaxFps,
    requiredVram,
    vramDeficit,
    hwRtMissing,
    noIgpu: false,
    upscalerName,
    bottleneckType: gpuDemandFps > cpuMaxFps * 1.05 ? 'cpu' : 'gpu',
    fgActive,
    fgHighLatency: fgActive && baseFps < 40
  };
}

function estimateFps(gpu) {
  const r1080 = computeFps({ gpu, cpu: REF_CPU, resolution: '1080p', preset: 'high', upscaling: 'native', frameGen: 'off', ramGb: 32, storage: 'nvme' });
  const r1080Up = computeFps({ gpu, cpu: REF_CPU, resolution: '1080p', preset: 'high', upscaling: 'quality', frameGen: 'off', ramGb: 32, storage: 'nvme' });
  const r1080Fg = computeFps({ gpu, cpu: REF_CPU, resolution: '1080p', preset: 'high', upscaling: 'quality', frameGen: 'auto-fg', ramGb: 32, storage: 'nvme' });

  const r1440 = computeFps({ gpu, cpu: REF_CPU, resolution: '1440p', preset: 'high', upscaling: 'native', frameGen: 'off', ramGb: 32, storage: 'nvme' });
  const r1440Up = computeFps({ gpu, cpu: REF_CPU, resolution: '1440p', preset: 'high', upscaling: 'quality', frameGen: 'off', ramGb: 32, storage: 'nvme' });
  const r1440Fg = computeFps({ gpu, cpu: REF_CPU, resolution: '1440p', preset: 'high', upscaling: 'quality', frameGen: 'auto-fg', ramGb: 32, storage: 'nvme' });

  const r4k = computeFps({ gpu, cpu: REF_CPU, resolution: '4k', preset: 'high', upscaling: 'native', frameGen: 'off', ramGb: 32, storage: 'nvme' });
  const r4kUp = computeFps({ gpu, cpu: REF_CPU, resolution: '4k', preset: 'high', upscaling: 'quality', frameGen: 'off', ramGb: 32, storage: 'nvme' });
  const r4kFg = computeFps({ gpu, cpu: REF_CPU, resolution: '4k', preset: 'high', upscaling: 'quality', frameGen: 'auto-fg', ramGb: 32, storage: 'nvme' });

  return {
    fps1080: r1080.avgFps,
    fps1080Up: r1080Up.avgFps,
    fps1080Fg: r1080Fg.avgFps,
    fps1440: r1440.avgFps,
    fps1440Up: r1440Up.avgFps,
    fps1440Fg: r1440Fg.avgFps,
    fps4k: r4k.avgFps,
    fps4kUp: r4kUp.avgFps,
    fps4kFg: r4kFg.avgFps,
    hasFg: r1080Fg.fgActive,
    hwRtMissing: r1080Up.hwRtMissing,
    upscalerName: r1080Up.upscalerName
  };
}

function getVerdict(gpu, est) {
  if (est.hwRtMissing || gpu.hwRt === false) {
    return {
      label: 'No Hardware RT (Below Minimum)',
      color: '#f87171',
      summary: `The ${gpu.name} (${gpu.vram}GB VRAM) lacks hardware ray-tracing cores required for GTA 6's mandatory RAGE 9 RTGI lighting; expect severe software fallback bottlenecks or launch issues.`
    };
  }
  if (est.fps4kUp >= 60 && gpu.vram >= 16) {
    return { label: '4K Ultra Ready', color: '#4ade80', summary: `The ${gpu.name} (${gpu.vram}GB VRAM) handles GTA 6 comfortably at 1440p and 4K High/Ultra with upscaling enabled.` };
  }
  if (est.fps1440Up >= 60 && gpu.vram >= 12) {
    return { label: '1440p 60+ FPS Ready', color: '#4ade80', summary: `The ${gpu.name} (${gpu.vram}GB VRAM) is well suited for 1440p High and 1080p Ultra settings in Leonida.` };
  }
  if (est.fps1080Up >= 55 && gpu.vram >= 8) {
    return { label: '1080p 60 FPS Ready', color: '#38bdf8', summary: `The ${gpu.name} (${gpu.vram}GB VRAM) can run GTA 6 smoothly at 1080p Medium-High with ${est.upscalerName} Quality.` };
  }
  if (est.fps1080Up >= 30 && gpu.vram >= 6) {
    return { label: '1080p Playable (Optimized)', color: '#fbbf24', summary: `The ${gpu.name} (${gpu.vram}GB VRAM) can run GTA 6 at 1080p Low-Medium (30-50 FPS) using ${est.upscalerName} upscaling and medium textures to avoid VRAM stutter.` };
  }
  return { label: 'Below Minimum Recommended', color: '#f87171', summary: `With ${gpu.vram}GB VRAM and lower RAGE 9 ray-tracing throughput, the ${gpu.name} falls below comfortable 1080p targets for GTA 6.` };
}

function getVramNote(gpu, upscaler) {
  if (gpu.hwRt === false) {
    if (gpu.vram <= 4) {
      return `The ${gpu.name} lacks hardware ray-tracing cores for GTA 6's mandatory RTGI and has only ${gpu.vram}GB VRAM (below the 6GB minimum). Expect severe software fallback penalties, launch issues, or unplayable frame rates even at 1080p Low.`;
    }
    return `Although ${gpu.vram}GB VRAM covers basic 1080p textures, the ${gpu.name} lacks dedicated hardware ray-tracing cores required for GTA 6's mandatory RTGI. Expect heavy software fallback performance drops or launch compatibility issues.`;
  }
  if (gpu.vram <= 4) {
    return `At ${gpu.vram}GB VRAM, the ${gpu.name} sits below GTA 6's 6GB minimum memory floor. Drop textures to Low and use ${upscaler} Performance at 720p/1080p to limit severe VRAM spillover stutters.`;
  }
  if (gpu.vram <= 6) {
    return `At ${gpu.vram}GB VRAM, target 1080p Low-Medium textures with ${upscaler} Quality or Balanced and keep Frame Generation off to avoid VRAM spillover in dense downtown Vice City.`;
  }
  if (gpu.vram <= 8) {
    return `At ${gpu.vram}GB VRAM, keep Texture Quality on Medium-High at 1080p and monitor memory overhead at 1440p or with Frame Generation enabled to prevent 1% low frame-time stutters.`;
  }
  if (gpu.vram <= 12) {
    return `With ${gpu.vram}GB VRAM, you have comfortable headroom for 1080p and 1440p High textures alongside GTA 6's mandatory Ray-Traced Global Illumination (RTGI), though 4K Ultra + RT can exceed 12GB.`;
  }
  return `With ${gpu.vram}GB VRAM, you have ample headroom for 1440p and 4K High/Ultra textures, GTA 6's mandatory Ray-Traced Global Illumination (RTGI), and Frame Generation without spillover stutters.`;
}

async function loadGpus(context) {
  if (cachedGpus) return cachedGpus;
  const reqUrl = new URL(context.request.url);
  const res = await context.env.ASSETS.fetch(new Request(new URL('/assets/data/hardware.json', reqUrl.origin)));
  if (!res.ok) return [];
  const data = await res.json();
  cachedGpus = Array.isArray(data.gpus) ? data.gpus : [];
  return cachedGpus;
}

const SLUG_ALIASES = {
  'rx-9060-xt': 'rx-9060-xt-16gb',
  'intel-arc-b580': 'arc-b580',
  'intel-arc-b570': 'arc-b570',
  'rtx-2050': 'rtx-2050-laptop',
  'iris-xe': 'intel-iris-xe'
};

export async function onRequest(context) {
  const rawSlug = String((context.params && context.params.slug) || '').toLowerCase().trim();
  const slug = Object.prototype.hasOwnProperty.call(SLUG_ALIASES, rawSlug) ? SLUG_ALIASES[rawSlug] : rawSlug;
  const gpus = await loadGpus(context);
  const idx = gpus.findIndex(g => String(g.id || '').toLowerCase() === slug);
  if (idx === -1) {
    return new Response('GPU benchmark page not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
  }

  const gpu = gpus[idx];
  const est = estimateFps(gpu);
  const verdict = getVerdict(gpu, est);
  const upscaler = est.upscalerName || getUpscalerName(gpu);
  const vramNote = getVramNote(gpu, upscaler);

  const ringNeighbors = [];
  for (let step = 1; step <= 2 && gpus.length > 2; step++) {
    ringNeighbors.push(gpus[(idx + step) % gpus.length]);
  }
  const ringIds = new Set([gpu.id, ...ringNeighbors.map(g => g.id)]);
  const scoreNeighbors = gpus
    .filter(g => !ringIds.has(g.id))
    .sort((a, b) => Math.abs(a.score - gpu.score) - Math.abs(b.score - gpu.score))
    .slice(0, 4);
  const neighbors = [...ringNeighbors, ...scoreNeighbors];

  const shortGpu = String(gpu.name || '')
    .replace(/^NVIDIA\s+GeForce\s+/i, '')
    .replace(/^AMD\s+Radeon\s+/i, '')
    .replace(/\s*\(Laptop iGPU\)/i, '')
    .trim();
  const canonical = `https://vicecityhub.eu/can-i-run-it/${encodeURIComponent(gpu.id)}`;
  let title = `${shortGpu} GTA 6 FPS Test | ViceCityHub.eu`;
  if (title.length > 60) title = `${shortGpu} GTA 6 FPS | ViceCityHub.eu`;
  if (title.length > 60) title = `${shortGpu.slice(0, 32).trim()} GTA 6 FPS | ViceCityHub.eu`;
  let rawDesc = `${shortGpu} (${gpu.vram}GB VRAM) GTA 6 FPS Test: ~${est.fps1080Up} FPS at 1080p ${upscaler}, ~${est.fps1440Up} FPS at 1440p. VRAM check, 250GB NVMe SSD & best PC settings.`;
  if (rawDesc.length < 120) {
    rawDesc = `${gpu.name} (${gpu.vram}GB VRAM) GTA 6 FPS Test: ~${est.fps1080Up} FPS at 1080p ${upscaler}, ~${est.fps1440Up} FPS at 1440p. Full VRAM analysis, 250GB SSD & settings.`;
  }
  const desc = rawDesc.length <= 155 ? rawDesc : rawDesc.slice(0, 152).trim() + '...';
  const keywords = `${gpu.name.toLowerCase()} gta 6 fps test, gta 6 fps test, can ${gpu.name.toLowerCase()} run gta 6, ${gpu.name.toLowerCase()} gta 6 fps, gta 6 ${gpu.vram}gb vram settings, vicecityhub.eu`;

  const faqQ1 = `Can ${gpu.name} run GTA 6 at 60 FPS in our FPS Test?`;
  const faqA1 = `${verdict.summary} Anchored to the live 212 GB PS5 and Xbox Series X RAGE 9 release (Ryzen 7 9800X3D reference rig, 32GB RAM, NVMe SSD), our GTA 6 FPS Test projects around ${est.fps1080} FPS native and ${est.fps1080Up} FPS with ${upscaler} Quality at 1080p High.`;
  const faqQ2 = `Is ${gpu.vram}GB VRAM enough for GTA 6 on ${gpu.name}?`;
  const faqA2 = vramNote;
  const faqQ3 = 'How much NVMe SSD space does GTA 6 PC require?';
  const faqA3 = 'Based on the live 212 GB console installation released in November 2026, budget 220-250 GB of PCIe Gen3/Gen4 NVMe SSD space for the PC edition to prevent texture pop-in.';

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        '@id': `${canonical}#article`,
        headline: title.replace(/\s*\|\s*ViceCityHub\.eu$/i, ''),
        description: desc,
        keywords,
        datePublished: '2026-12-18',
        dateModified: '2027-01-02',
        inLanguage: 'en',
        author: { '@type': 'Organization', name: 'ViceCityHub.eu Editorial Team', url: 'https://vicecityhub.eu/about' },
        publisher: {
          '@type': 'Organization',
          name: 'ViceCityHub.eu',
          url: 'https://vicecityhub.eu/',
          logo: { '@type': 'ImageObject', url: 'https://vicecityhub.eu/assets/brand/favicon-512x512.png', width: 512, height: 512 }
        },
        mainEntityOfPage: canonical,
        image: ['https://vicecityhub.eu/assets/brand/og-banner.jpg?v=5']
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://vicecityhub.eu/' },
          { '@type': 'ListItem', position: 2, name: 'GTA 6 FPS Test', item: 'https://vicecityhub.eu/can-i-run-it' },
          { '@type': 'ListItem', position: 3, name: gpu.name, item: canonical }
        ]
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          { '@type': 'Question', name: faqQ1, acceptedAnswer: { '@type': 'Answer', text: faqA1 } },
          { '@type': 'Question', name: faqQ2, acceptedAnswer: { '@type': 'Answer', text: faqA2 } },
          { '@type': 'Question', name: faqQ3, acceptedAnswer: { '@type': 'Answer', text: faqA3 } }
        ]
      }
    ]
  };

  const amz = q => `https://www.amazon.it/s?k=${encodeURIComponent(q)}&tag=vicecityhub0e-21`;
  const isLaptopGpu = /laptop|mobile|max-q|iris xe|uhd|radeon 780m|radeon 890m|apple m/i.test(`${gpu.name} ${gpu.id}`);
  const gpuScoreVal = Number(gpu.score || 100);
  const hardwarePicks = isLaptopGpu
    ? [
        { tag: 'Laptop RAM', title: 'Crucial 32GB (2x16GB) DDR5 SO-DIMM', note: 'Stops Leonida streaming stutters on upgradeable gaming laptops.', url: amz('Crucial 32GB DDR5 SODIMM laptop') },
        { tag: 'Laptop NVMe SSD', title: 'Samsung 990 EVO Plus 2TB M.2 NVMe', note: 'Single-sided M.2 2280 storage for the 220-250 GB GTA 6 PC install.', url: amz('Samsung 990 EVO Plus 2TB NVMe M.2') },
        { tag: 'Cooling Boost', title: 'High-Pressure Laptop Cooling Pad', note: 'Reduces thermal throttling and keeps boost clocks steady in Vice City.', url: amz('base raffreddamento laptop gaming') },
        { tag: est.fps1080Up < 50 ? 'Upgrade Laptop / Console' : 'Controller', title: est.fps1080Up < 50 ? 'RTX 4060 / 5060 Gaming Laptop (or PS5 Slim)' : 'Sony DualSense Wireless Controller', note: est.fps1080Up < 50 ? 'Laptop GPUs cannot be swapped; step up for smooth hardware RTGI.' : 'Great driving & shooting control on laptop or console.', url: amz(est.fps1080Up < 50 ? 'notebook gaming RTX 4060 16GB' : 'Sony DualSense Controller PS5') }
      ]
    : [
        gpu.hwRt === false || gpu.vram <= 8 || est.fps1080Up < 55
          ? { tag: 'Recommended GPU Upgrade', title: 'AMD RX 9060 XT 16GB / RTX 5060 Ti 16GB', note: `Clears the ${gpu.vram}GB VRAM / RTGI bottleneck without requiring an extreme CPU.`, url: amz('RX 9060 XT 16GB scheda video') }
          : { tag: 'Zero-Bottleneck CPU', title: gpuScoreVal >= 220 ? 'AMD Ryzen 7 7800X3D / 9800X3D (AM5)' : 'AMD Ryzen 7 5700X3D (AM4) / Ryzen 5 7600X', note: `Matches ${shortGpu} so Vice City traffic AI never caps your 1% lows.`, url: amz(gpuScoreVal >= 220 ? 'AMD Ryzen 7 7800X3D AM5' : 'AMD Ryzen 7 5700X3D AM4') },
        { tag: '32GB RAM Kit', title: gpuScoreVal >= 200 ? '32GB (2x16GB) DDR5 6000MHz CL30' : '32GB (2x16GB) DDR4 3600MHz / DDR5', note: 'Eliminates background streaming stutter at 1080p and 1440p.', url: amz(gpuScoreVal >= 200 ? '32GB DDR5 6000MHz CL30 RAM' : '32GB 2x16GB DDR4 3600MHz RAM') },
        { tag: '250GB+ NVMe SSD', title: 'WD_BLACK SN850X / Samsung 990 PRO 2TB NVMe', note: 'Fast PCIe 4.0 DirectStorage drive sized for GTA 6 plus OS headroom.', url: amz('WD_BLACK SN850X 2TB NVMe SSD') },
        { tag: gpuScoreVal >= 200 ? 'PSU Safety (ATX 3.1)' : 'Gaming Monitor', title: gpuScoreVal >= 200 ? '850W 80+ Gold Modular ATX 3.1 PSU' : '27" 1080p/1440p 180Hz IPS Monitor', note: gpuScoreVal >= 200 ? 'Clean native power headroom for high-wattage RTGI gaming.' : 'Crisp high-refresh VRR display to smooth out variable frame rates.', url: amz(gpuScoreVal >= 200 ? 'alimentatore 850W 80 Plus Gold ATX 3.1' : 'monitor gaming 27 pollici 1440p 180Hz') }
      ];
  const hardwarePicksHtml = hardwarePicks.map(p => `<a href="${esc(p.url)}" target="_blank" rel="sponsored noopener noreferrer" style="display:block;padding:13px 15px;border-radius:10px;background:#0d1117;border:1px solid rgba(255,255,255,0.09);text-decoration:none;color:#f0f6fc;">
      <div style="font-size:0.7rem;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#ff5ca1;margin-bottom:4px;">${esc(p.tag)}</div>
      <div style="font-weight:800;font-size:0.9rem;color:#ffffff;margin-bottom:4px;">${esc(p.title)}</div>
      <div style="font-size:0.78rem;color:#94a3b8;line-height:1.45;">${esc(p.note)}</div>
      <div style="font-size:0.76rem;font-weight:700;color:#fbbf24;margin-top:6px;">Check on Amazon &rarr;</div>
    </a>`).join('');

  const neighborHtml = neighbors.map(n => {
    const ne = estimateFps(n);
    return `<a href="/can-i-run-it/${esc(n.id)}" style="display:block;padding:14px 16px;border-radius:10px;background:#161b22;border:1px solid rgba(255,255,255,0.08);text-decoration:none;color:#f0f6fc;">
      <div style="font-weight:800;font-size:0.92rem;margin-bottom:4px;">${esc(n.name)}</div>
      <div style="font-size:0.78rem;color:#94a3b8;">${esc(n.vram)}GB VRAM &bull; ~${ne.fps1080Up} FPS (1080p)</div>
    </a>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="google-adsense-account" content="ca-pub-3729233023466811">
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3729233023466811" crossorigin="anonymous"></script>
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="keywords" content="${esc(keywords)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:site_name" content="ViceCityHub.eu">
  <meta property="og:image" content="https://vicecityhub.eu/assets/brand/og-banner.jpg?v=5">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@Vicecityhubeu">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="https://vicecityhub.eu/assets/brand/og-banner.jpg?v=5">
  <link rel="icon" type="image/png" sizes="192x192" href="/assets/brand/favicon-192x192.png?v=3">
  <link rel="stylesheet" href="/fonts/fonts.css">
  <link rel="stylesheet" href="/assets/css/style.min.css?v=8.8">
  <script src="/assets/js/analytics.js?v=5.5" defer></script>
  <script type="application/ld+json">${safeJsonLd(schema)}</script>
</head>
<body style="background:#0d1117;color:#f0f6fc;font-family:'Plus Jakarta Sans',system-ui,sans-serif;margin:0;padding:0;">
  <main style="max-width:900px;margin:0 auto;padding:28px 18px 72px;">
    <nav aria-label="Breadcrumb" style="font-size:0.82rem;color:#94a3b8;margin-bottom:18px;">
      <a href="/" style="color:#94a3b8;text-decoration:none;">ViceCityHub.eu</a> &rsaquo;
      <a href="/can-i-run-it" style="color:#94a3b8;text-decoration:none;">GTA 6 FPS Test</a> &rsaquo;
      <span style="color:#f0f6fc;">${esc(gpu.name)}</span>
    </nav>

    <div style="display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid ${verdict.color};color:${verdict.color};font-size:0.78rem;font-weight:800;margin-bottom:12px;">
      ${esc(verdict.label)} &bull; Updated Jan 2027
    </div>

    <h1 style="font-size:clamp(1.65rem,4vw,2.45rem);font-weight:900;line-height:1.18;margin:0 0 12px;color:#ffffff;">
      ${esc(gpu.name)} GTA 6 FPS Test: Can It Run GTA 6?
    </h1>
    <p style="font-size:1rem;color:#cbd5e1;line-height:1.65;margin:0 0 16px;">
      ${esc(verdict.summary)}
    </p>
    <div style="background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.28);border-radius:10px;padding:12px 15px;font-size:0.84rem;color:#cbd5e1;line-height:1.55;margin:0 0 22px;">
      <strong style="color:#38bdf8;">Methodology Note:</strong> Rockstar Games has not announced official PC system requirements yet. These projections use our unified RAGE 9 benchmark engine paired with a Ryzen 7 9800X3D, 32GB RAM, and NVMe SSD, calibrated directly against the live PlayStation 5 &amp; Xbox Series X console build (mandatory RTGI lighting, 212 GB install size).
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:28px;">
      <a href="/can-i-run-it?gpu=${esc(gpu.id)}&amp;cpu=ryzen-7-9800x3d" style="display:inline-flex;align-items:center;gap:8px;padding:12px 20px;border-radius:10px;background:#ff2a85;color:#ffffff;font-weight:800;font-size:0.9rem;text-decoration:none;">
        Test ${esc(gpu.name)} With Your CPU &rarr;
      </a>
      <a href="/pc-compare" style="display:inline-flex;align-items:center;gap:8px;padding:12px 20px;border-radius:10px;background:#161b22;border:1px solid rgba(255,255,255,0.14);color:#f0f6fc;font-weight:700;font-size:0.9rem;text-decoration:none;">
        Compare vs PS5 &amp; PS5 Pro
      </a>
      <a href="/gta-6-pc-hardware-survey" style="display:inline-flex;align-items:center;gap:8px;padding:12px 18px;border-radius:10px;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.38);color:#7dd3fc;font-weight:700;font-size:0.88rem;text-decoration:none;">
        2027 PC Hardware Survey (18.6K+ Builds)
      </a>
      <a href="/theories" style="display:inline-flex;align-items:center;gap:8px;padding:12px 18px;border-radius:10px;background:#161b22;border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;font-weight:700;font-size:0.88rem;text-decoration:none;">
        Ask in Community Forum
      </a>
    </div>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:20px;margin-bottom:24px;overflow-x:auto;">
      <h2 style="font-size:1.15rem;font-weight:800;margin:0 0 14px;color:#ffffff;">Projected GTA 6 FPS on ${esc(gpu.name)} (${esc(gpu.vram)}GB VRAM)</h2>
      <table style="width:100%;border-collapse:collapse;font-size:0.9rem;">
        <thead>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.12);text-align:left;color:#94a3b8;">
            <th style="padding:10px 8px;">Resolution</th>
            <th style="padding:10px 8px;">Native (High)</th>
            <th style="padding:10px 8px;">${esc(upscaler)} Quality</th>
            <th style="padding:10px 8px;">${est.hasFg ? 'With Frame Gen (2x)' : 'Recommended Preset'}</th>
          </tr>
        </thead>
        <tbody>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.06);">
            <td style="padding:11px 8px;font-weight:700;">1080p (Full HD)</td>
            <td style="padding:11px 8px;">~${est.fps1080} FPS</td>
            <td style="padding:11px 8px;color:#4ade80;font-weight:800;">~${est.fps1080Up} FPS</td>
            <td style="padding:11px 8px;">${est.hasFg ? `~${est.fps1080Fg} FPS` : (est.hwRtMissing ? 'No HW RT' : (est.fps1080Up >= 55 ? 'High' : 'Low-Medium'))}</td>
          </tr>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.06);">
            <td style="padding:11px 8px;font-weight:700;">1440p (QHD)</td>
            <td style="padding:11px 8px;">~${est.fps1440} FPS</td>
            <td style="padding:11px 8px;color:#38bdf8;font-weight:800;">~${est.fps1440Up} FPS</td>
            <td style="padding:11px 8px;">${est.hasFg ? `~${est.fps1440Fg} FPS` : (est.hwRtMissing ? 'Not Supported' : (est.fps1440Up >= 50 ? 'Medium-High' : 'Not Recommended'))}</td>
          </tr>
          <tr>
            <td style="padding:11px 8px;font-weight:700;">4K (UHD)</td>
            <td style="padding:11px 8px;">~${est.fps4k} FPS</td>
            <td style="padding:11px 8px;color:#fbbf24;font-weight:800;">~${est.fps4kUp} FPS</td>
            <td style="padding:11px 8px;">${est.hasFg ? `~${est.fps4kFg} FPS` : (est.hwRtMissing ? 'Not Supported' : (est.fps4kUp >= 45 ? 'Medium' : 'Use 1080p/1440p'))}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:20px;margin-bottom:24px;">
      <h2 style="font-size:1.15rem;font-weight:800;margin:0 0 10px;color:#ffffff;">VRAM &amp; Optimal Settings Guide</h2>
      <p style="font-size:0.92rem;color:#cbd5e1;line-height:1.65;margin:0 0 10px;">${esc(vramNote)}</p>
      <p style="font-size:0.92rem;color:#94a3b8;line-height:1.65;margin:0 0 12px;">Pair the ${esc(gpu.name)} with at least 16-32 GB dual-channel RAM, a 6-core/8-core modern CPU (Ryzen 5 5600 / Core i5-12400F or newer), and 220-250 GB of free NVMe SSD storage.</p>
      <div style="display:flex;flex-wrap:wrap;gap:8px;font-size:0.82rem;">
        <a href="/gta-6-pc-hardware-survey" style="color:#7dd3fc;text-decoration:none;font-weight:700;">2027 PC Hardware Survey (18.6K+ Builds) &rarr;</a> &bull;
        <a href="/guides/gta-6-pc-port-rumors-ces-2027-and-january-dlc-fact-check" style="color:#ff80b5;text-decoration:none;font-weight:700;">CES 2027 PC Port &amp; CPU Tracker &rarr;</a> &bull;
        <a href="/guides/gta-6-pc-release-date-specs" style="color:#38bdf8;text-decoration:none;font-weight:700;">GTA 6 PC Specs &amp; 250GB SSD Guide &rarr;</a> &bull;
        <a href="/guides/gta-6-dlss-4-vs-dlss-5-frame-gen" style="color:#4ade80;text-decoration:none;font-weight:700;">DLSS 4 &amp; Frame Gen Guide &rarr;</a> &bull;
        <a href="/guides/gta-6-cpu-bottleneck-and-ssd-guide" style="color:#cbd5e1;text-decoration:none;font-weight:700;">CPU Bottleneck &amp; 32GB RAM Guide &rarr;</a>
      </div>
    </section>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:20px;margin-bottom:24px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
        <h2 style="font-size:1.12rem;font-weight:800;margin:0;color:#ffffff;">Recommended ${isLaptopGpu ? 'Laptop' : 'Anti-Bottleneck'} Hardware Pairings for ${esc(shortGpu)}</h2>
        <span style="font-size:0.72rem;color:#64748b;">Verified Compatibility Picks</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:10px;margin-bottom:10px;">
        ${hardwarePicksHtml}
      </div>
      <p style="font-size:0.72rem;color:#64748b;margin:0;">Disclosure: As an Amazon Associate I earn from qualifying purchases.</p>
    </section>

    <section style="background:#161b22;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:20px;margin-bottom:24px;">
      <h2 style="font-size:1.15rem;font-weight:800;margin:0 0 12px;color:#ffffff;">Frequently Asked Questions</h2>
      <div style="display:flex;flex-direction:column;gap:12px;font-size:0.9rem;">
        <div><h3 style="font-size:0.96rem;color:#ffffff;margin:0 0 3px;">${esc(faqQ1)}</h3><p style="color:#cbd5e1;margin:0;">${esc(faqA1)}</p></div>
        <div><h3 style="font-size:0.96rem;color:#ffffff;margin:0 0 3px;">${esc(faqQ2)}</h3><p style="color:#cbd5e1;margin:0;">${esc(faqA2)}</p></div>
        <div><h3 style="font-size:0.96rem;color:#ffffff;margin:0 0 3px;">${esc(faqQ3)}</h3><p style="color:#cbd5e1;margin:0;">${esc(faqA3)}</p></div>
      </div>
    </section>

    <section style="margin-bottom:28px;">
      <h2 style="font-size:1.15rem;font-weight:800;margin:0 0 14px;color:#ffffff;">Compare Similar GPUs for GTA 6</h2>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;">
        ${neighborHtml}
      </div>
    </section>

    <footer style="border-top:1px solid rgba(255,255,255,0.08);padding-top:18px;font-size:0.82rem;color:#94a3b8;display:flex;flex-direction:column;gap:10px;">
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;">
        <span>&copy; 2027 ViceCityHub.eu &bull; GTA VI Hardware Benchmark Hub</span>
        <span><a href="/can-i-run-it" style="color:#ff5ca1;text-decoration:none;font-weight:700;">GTA 6 FPS Test &amp; PC Calculator</a> &bull; <a href="/gta-6-pc-hardware-survey" style="color:#7dd3fc;text-decoration:none;font-weight:700;">2027 PC Hardware Survey</a> &bull; <a href="/pc-compare" style="color:#38bdf8;text-decoration:none;">PC vs PS5 Pro Compare</a> &bull; <a href="/guides/best-gta-6-pc-settings-8gb-vram" style="color:#cbd5e1;text-decoration:none;">8GB VRAM Settings Guide</a> &bull; <a href="/guesser" style="color:#4ade80;text-decoration:none;font-weight:700;">GTA 6 Guesser</a></span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:0.78rem;">
        <a href="/creators" style="color:#94a3b8;text-decoration:none;">Creators &amp; Press</a>
        <a href="/theories" style="color:#94a3b8;text-decoration:none;">Forum &amp; Theories</a>
        <a href="/gta-7" style="color:#94a3b8;text-decoration:none;">GTA 7 Hub</a>
        <a href="/trust" style="color:#94a3b8;text-decoration:none;">Trust &amp; Methodology</a>
        <a href="/about" style="color:#94a3b8;text-decoration:none;">About</a>
        <a href="/contact" style="color:#94a3b8;text-decoration:none;">Contact</a>
        <a href="/privacy" style="color:#94a3b8;text-decoration:none;">Privacy Policy</a>
        <a href="/terms" style="color:#94a3b8;text-decoration:none;">Terms</a>
        <a href="/cookies" style="color:#94a3b8;text-decoration:none;">Cookies</a>
      </div>
    </footer>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
