(function () {
  var AMAZON_TAG = 'vicecityhub0e-21';

  function buildAmazonUrl(query) {
    return 'https://www.amazon.it/s?k=' + encodeURIComponent(query) + '&tag=' + AMAZON_TAG;
  }

  function isLaptopHardware(gpu, cpu) {
    var gName = String((gpu && gpu.name) || '') + ' ' + String((gpu && gpu.id) || '');
    var cName = String((cpu && cpu.name) || '') + ' ' + String((cpu && cpu.id) || '');
    if (/laptop|mobile|max-q|iris xe|uhd graphics|radeon 780m|radeon 890m|radeon 680m|apple m|vega [0-9]/i.test(gName)) return true;
    if (/laptop|\b\d{4,5}(hx|hs|h|u|p|g\d)\b|apple m/i.test(cName)) return true;
    return false;
  }

  function detectCpuPlatform(cpu) {
    var name = String((cpu && cpu.name) || '');
    var id = String((cpu && cpu.id) || '');
    var combo = name + ' ' + id;
    if (/apple m/i.test(combo)) return { socket: 'Apple Silicon', ddr: 'Unified', upgradeable: false };
    if (/ryzen/i.test(combo)) {
      if (/\b(7\d{3}|8\d{3}|9\d{3})/i.test(combo)) return { socket: 'AM5', ddr: 'DDR5', upgradeable: true };
      return { socket: 'AM4', ddr: 'DDR4', upgradeable: true };
    }
    if (/core ultra\s*2\d{2}/i.test(combo)) return { socket: 'LGA 1851', ddr: 'DDR5', upgradeable: true };
    if (/core ultra\s*1\d{2}/i.test(combo)) return { socket: 'Mobile', ddr: 'DDR5', upgradeable: false };
    if (/i[3579]-1[234]\d{3}/i.test(combo)) {
      var is12thBudget = /i[35]-12[14]00/i.test(combo);
      return { socket: 'LGA 1700', ddr: is12thBudget ? 'DDR4/DDR5' : 'DDR5', upgradeable: true };
    }
    if (/i[3579]-(10|11)\d{3}/i.test(combo)) return { socket: 'LGA 1200 (Legacy)', ddr: 'DDR4', upgradeable: false };
    return { socket: 'Legacy Desktop', ddr: 'DDR4', upgradeable: false };
  }

  function pickDesktopGpuUpgrade(gpu, cpu, resolution) {
    var cpuScore = Number((cpu && cpu.score) || 220);
    var gpuScore = Number((gpu && gpu.score) || 100);
    if (resolution === '4k' && cpuScore >= 255) {
      return {
        category: 'GPU Upgrade (4K)',
        badge: 'Zero CPU Bottleneck',
        title: 'NVIDIA GeForce RTX 5080 (16GB)',
        reason: 'Matches your high-end CPU for 4K High/Ultra + DLSS 4 without VRAM overflow.',
        query: 'RTX 5080 16GB scheda video'
      };
    }
    if ((resolution === '1440p' || resolution === '4k') && cpuScore >= 225 && gpuScore < 260) {
      return {
        category: 'GPU Upgrade (1440p)',
        badge: '16GB VRAM Sweet Spot',
        title: 'AMD Radeon RX 9070 XT 16GB / RTX 5070 Ti',
        reason: 'Balanced for your CPU at 1440p High/Ultra with 16GB VRAM for mandatory RTGI.',
        query: 'RX 9070 XT 16GB scheda video'
      };
    }
    if (cpuScore >= 195) {
      return {
        category: 'GPU Upgrade (1080p/1440p)',
        badge: 'Solves 8GB VRAM Limit',
        title: 'NVIDIA RTX 5060 Ti 16GB / RTX 5070',
        reason: 'Pairs cleanly with your processor without severe CPU bottleneck while clearing the 8GB VRAM cliff.',
        query: 'RTX 5060 Ti 16GB scheda video'
      };
    }
    return {
      category: 'Balanced GPU Upgrade',
      badge: 'Matched to Your CPU',
      title: 'AMD Radeon RX 9060 XT (16GB)',
      reason: 'Avoids overspending on a GPU your current CPU would bottleneck, while giving 16GB VRAM + hardware RT.',
      query: 'RX 9060 XT 16GB scheda video'
    };
  }

  function pickDesktopCpuUpgrade(cpu, platform) {
    if (platform.socket === 'AM4') {
      return {
        category: 'Compatible CPU (AM4)',
        badge: 'Drop-in AM4 Upgrade',
        title: 'AMD Ryzen 7 5700X3D (AM4)',
        reason: 'Fits your existing AM4 motherboard (no new board/RAM needed) and boosts downtown GTA 6 1% lows.',
        query: 'AMD Ryzen 7 5700X3D AM4'
      };
    }
    if (platform.socket === 'AM5') {
      return {
        category: 'Compatible CPU (AM5)',
        badge: 'Drop-in AM5 Upgrade',
        title: 'AMD Ryzen 7 9800X3D / 7800X3D (AM5)',
        reason: 'Fits your AM5 motherboard directly and delivers the highest RAGE 9 traffic & AI frame ceiling.',
        query: 'AMD Ryzen 7 7800X3D AM5'
      };
    }
    if (platform.socket === 'LGA 1700') {
      return {
        category: 'Compatible CPU (LGA 1700)',
        badge: 'Drop-in LGA 1700',
        title: 'Intel Core i5-14600K / i7-14700K',
        reason: 'Direct socket LGA 1700 upgrade to eliminate CPU bottlenecks in dense Vice City intersections.',
        query: 'Intel Core i5-14600K LGA 1700'
      };
    }
    if (platform.socket === 'LGA 1851') {
      return {
        category: 'Compatible CPU (LGA 1851)',
        badge: 'Drop-in LGA 1851',
        title: 'Intel Core Ultra 7 265K',
        reason: 'Direct LGA 1851 upgrade with strong multi-core headroom for GTA 6 pedestrian simulation.',
        query: 'Intel Core Ultra 7 265K'
      };
    }
    return {
      category: 'Platform Upgrade',
      badge: 'Modern AM5 Value',
      title: 'AMD Ryzen 5 7600X + B650 AM5 Bundle',
      reason: 'Your older socket limits modern GPUs; jumping to AM5 unlocks DDR5 + future X3D upgrades.',
      query: 'AMD Ryzen 5 7600X B650 scheda madre'
    };
  }

  function getSmartUpgrades(ctx) {
    var gpu = ctx.gpu || {};
    var cpu = ctx.cpu || {};
    var ramGb = Number(ctx.ramGb || 16);
    var storage = String(ctx.storage || 'nvme');
    var resolution = String(ctx.resolution || '1440p');
    var avgFps = Number(ctx.avgFps || 60);
    var vramDeficit = Number(ctx.vramDeficit || 0);
    var hwRtMissing = Boolean(ctx.hwRtMissing || gpu.hwRt === false);
    var bottleneckType = String(ctx.bottleneckType || 'gpu');
    var effVram = Number(gpu.vram != null ? gpu.vram : 8);

    var laptop = isLaptopHardware(gpu, cpu);
    var platform = detectCpuPlatform(cpu);
    var items = [];

    if (laptop) {
      if (hwRtMissing || effVram <= 6 || avgFps < 48) {
        items.push({
          category: 'Laptop Upgrade',
          badge: 'Laptop GPU Not Swappable',
          title: 'RTX 4060 / RTX 5060 Gaming Laptop (16GB+)',
          reason: 'Laptop GPUs are soldered. Upgrading to a modern RTX 4060/5060 laptop gives hardware RTGI and DLSS Frame Gen.',
          query: 'notebook gaming RTX 4060 16GB'
        });
        items.push({
          category: 'Best Value Alternative',
          badge: 'Play GTA 6 Today',
          title: 'PlayStation 5 Slim / PS5 Pro Console',
          reason: 'Often costs less than a new gaming laptop and runs the official GTA 6 release right now.',
          query: 'PlayStation 5 Slim console'
        });
      }
      if (ramGb < 32) {
        var sodimmType = platform.ddr === 'DDR4' ? 'DDR4' : 'DDR5';
        items.push({
          category: 'Laptop RAM Upgrade',
          badge: 'SO-DIMM Compatible',
          title: 'Crucial 32GB (2x16GB) ' + sodimmType + ' SO-DIMM',
          reason: 'Compatible laptop memory kit to stop pagefile stutter in dense Vice City streets (check free SO-DIMM slots first).',
          query: 'Crucial 32GB ' + sodimmType + ' SODIMM laptop'
        });
      }
      items.push({
        category: 'Laptop SSD (250GB+)',
        badge: 'M.2 2280 NVMe',
        title: 'WD_BLACK SN850X / Samsung 990 EVO Plus 2TB NVMe',
        reason: 'GTA 6 needs 220-250 GB on fast NVMe storage; single-sided M.2 2280 fits thin gaming laptops.',
        query: 'Samsung 990 EVO Plus 2TB NVMe M.2'
      });
      items.push({
        category: 'Thermal Boost',
        badge: 'Stops FPS Drops',
        title: 'High-Pressure Gaming Laptop Cooling Pad',
        reason: 'Cuts laptop GPU/CPU temps by 8-14C to stop RAGE 9 thermal throttling during long sessions.',
        query: 'base raffreddamento laptop gaming alta pressione'
      });
    } else {
      var needsGpu = hwRtMissing || vramDeficit > 0 || effVram <= 8 || (bottleneckType === 'gpu' && avgFps < 65) || gpu.id === 'no-gpu';
      var needsCpu = bottleneckType === 'cpu' || Number(cpu.score || 220) < 205;

      if (needsGpu) {
        items.push(pickDesktopGpuUpgrade(gpu, cpu, resolution));
      }
      if (needsCpu) {
        items.push(pickDesktopCpuUpgrade(cpu, platform));
      }
      if (!needsGpu && !needsCpu) {
        items.push({
          category: 'Visual Upgrade',
          badge: 'Rig Already Strong',
          title: '27" 1440p 180Hz IPS / OLED Gaming Monitor',
          reason: 'Your GPU & CPU already handle GTA 6 smoothly; unlock sharper Leonida visuals and smoother motion.',
          query: 'monitor gaming 27 pollici 1440p 180Hz'
        });
      }
      if (ramGb < 32) {
        var ramSpec = platform.ddr === 'DDR4' ? 'DDR4 3600MHz' : 'DDR5 6000MHz CL30';
        items.push({
          category: 'Compatible RAM (' + platform.ddr + ')',
          badge: 'Matched to ' + platform.socket,
          title: '32GB (2x16GB) ' + ramSpec + ' Kit',
          reason: 'Prevents streaming hitches and VRAM spill stutter when crossing Vice City bridges.',
          query: '32GB 2x16GB ' + ramSpec + ' RAM'
        });
      }
      if (storage !== 'nvme') {
        items.push({
          category: 'Critical SSD Upgrade',
          badge: 'Required for 250GB Install',
          title: 'Samsung 990 PRO / WD_BLACK SN850X 2TB NVMe',
          reason: 'Replaces HDD/SATA bottlenecks so dense Vice City textures and roads load without pop-in.',
          query: 'Samsung 990 PRO 2TB NVMe SSD'
        });
      } else {
        items.push({
          category: '2TB NVMe Storage',
          badge: '250GB GTA 6 Headroom',
          title: 'WD_BLACK SN850X 2TB PCIe 4.0 NVMe SSD',
          reason: 'Keep GTA 6 (220-250 GB) plus your library on fast PCIe 4.0 storage without filling your OS drive.',
          query: 'WD_BLACK SN850X 2TB NVMe SSD'
        });
      }
      if (needsGpu) {
        items.push({
          category: 'Power Supply Safety',
          badge: 'ATX 3.1 / PCIe 5.1',
          title: '750W / 850W 80+ Gold Modular PSU',
          reason: 'Ensures clean power delivery and native 12V-2x6 cable support when upgrading to RTX 50 / RX 9000 GPUs.',
          query: 'alimentatore 850W 80 Plus Gold ATX 3.1 modulare'
        });
      } else if (needsCpu) {
        items.push({
          category: 'CPU Cooling',
          badge: 'Quiet & Cool',
          title: 'Thermalright Peerless Assassin 120 SE Cooler',
          reason: 'Keeps Ryzen X3D and Intel K processors boosting at max clocks without noise.',
          query: 'Thermalright Peerless Assassin 120 SE'
        });
      } else {
        items.push({
          category: 'Controller Upgrade',
          badge: 'Haptic Triggers',
          title: 'Sony DualSense Wireless Controller',
          reason: 'Ideal for precision GTA 6 driving, shooting, and adaptive trigger support on PC & PS5.',
          query: 'Sony DualSense Controller PS5'
        });
      }
    }

    return {
      isLaptop: laptop,
      platform: platform,
      headline: laptop
        ? 'Laptop-Compatible Upgrades (No Incompatible Desktop Parts)'
        : 'Smart Anti-Bottleneck Picks for ' + platform.socket + ' (' + platform.ddr + ')',
      items: items.slice(0, 5).map(function (it) {
        return {
          category: it.category,
          badge: it.badge,
          title: it.title,
          reason: it.reason,
          url: buildAmazonUrl(it.query)
        };
      })
    };
  }

  function renderUpgradeModal(container, plan) {
    if (!container || !plan) return;
    container.textContent = '';

    var sub = document.createElement('div');
    sub.style.cssText = 'font-size:0.78rem;font-weight:700;color:#38bdf8;margin-bottom:10px;';
    sub.textContent = plan.headline;
    container.appendChild(sub);

    var list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:9px;';

    plan.items.forEach(function (item) {
      var a = document.createElement('a');
      a.href = item.url;
      a.target = '_blank';
      a.rel = 'sponsored noopener noreferrer';
      a.style.cssText = 'display:block;padding:11px 13px;border-radius:10px;background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.1);text-decoration:none;transition:border-color 0.15s ease;';

      var top = document.createElement('div');
      top.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;';

      var cat = document.createElement('span');
      cat.style.cssText = 'font-size:0.69rem;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#ff5ca1;';
      cat.textContent = item.category;

      var badge = document.createElement('span');
      badge.style.cssText = 'font-size:0.69rem;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(56,189,248,0.12);color:#7dd3fc;';
      badge.textContent = item.badge;

      top.appendChild(cat);
      top.appendChild(badge);

      var titleRow = document.createElement('div');
      titleRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:0.88rem;font-weight:800;color:#ffffff;margin-bottom:3px;';
      var titleSpan = document.createElement('span');
      titleSpan.textContent = item.title;
      var arrow = document.createElement('span');
      arrow.style.cssText = 'font-size:0.74rem;font-weight:700;color:#fbbf24;white-space:nowrap;';
      arrow.textContent = 'Check Amazon ->';
      titleRow.appendChild(titleSpan);
      titleRow.appendChild(arrow);

      var reason = document.createElement('div');
      reason.style.cssText = 'font-size:0.76rem;color:#94a3b8;line-height:1.45;';
      reason.textContent = item.reason;

      a.appendChild(top);
      a.appendChild(titleRow);
      a.appendChild(reason);
      list.appendChild(a);
    });

    container.appendChild(list);
  }

  function renderCompactStrip(container, plan) {
    if (!container || !plan || !plan.items || plan.items.length === 0) return;
    container.textContent = '';

    var head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;';

    var title = document.createElement('span');
    title.style.cssText = 'font-size:0.76rem;font-weight:800;color:#e2e8f0;';
    title.textContent = 'Compatible Hardware Picks (' + (plan.isLaptop ? 'Laptop Safe' : plan.platform.socket + ' / ' + plan.platform.ddr) + '):';

    var disc = document.createElement('span');
    disc.style.cssText = 'font-size:0.68rem;color:#64748b;';
    disc.textContent = 'Amazon Associate links';

    head.appendChild(title);
    head.appendChild(disc);
    container.appendChild(head);

    var row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:7px;';

    plan.items.slice(0, 3).forEach(function (item) {
      var a = document.createElement('a');
      a.href = item.url;
      a.target = '_blank';
      a.rel = 'sponsored noopener noreferrer';
      a.style.cssText = 'display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);color:#e2e8f0;font-size:0.74rem;font-weight:700;text-decoration:none;';
      a.textContent = item.category + ': ' + item.title + ' ->';
      row.appendChild(a);
    });

    container.appendChild(row);
    container.style.display = 'block';
  }

  window.VCHSmartUpgrades = {
    AMAZON_TAG: AMAZON_TAG,
    buildAmazonUrl: buildAmazonUrl,
    getSmartUpgrades: getSmartUpgrades,
    renderUpgradeModal: renderUpgradeModal,
    renderCompactStrip: renderCompactStrip
  };
})();
