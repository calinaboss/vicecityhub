(function () {
  const BANNERS = {
    '300x250': { key: '1c621653caea3717bf09c35a2445dee5', format: 'iframe', height: 250, width: 300 },
    '728x90': { key: 'ee7325b7996951f5aa753f3c98ebdea7', format: 'iframe', height: 90, width: 728 },
    '160x300': { key: 'a79ead3d8cf24de1faa2448a10bb9dc3', format: 'iframe', height: 300, width: 160 },
    '160x600': { key: 'd05303352c6265ca4afbd8cb3dfab373', format: 'iframe', height: 600, width: 160 }
  };

  const NATIVE_ID = 'container-910a55685e20fa72d78b0cafc73b8320';
  const NATIVE_SRC = 'https://bauval.org/21/910a55685e20fa72d78b0cafc73b8320';

  const queue = [];
  let running = false;

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return el.offsetParent !== null || style.position === 'fixed';
  }

  function resolveConfig(type) {
    const w = window.innerWidth;
    if (type === 'responsive') return w >= 768 ? BANNERS['728x90'] : BANNERS['300x250'];
    if (type === '728x90') return w >= 768 ? BANNERS['728x90'] : null;
    if (type === '160x600') return w >= 1200 ? BANNERS['160x600'] : null;
    if (type === '160x300') return w >= 1024 ? BANNERS['160x300'] : null;
    return BANNERS[type] || null;
  }

  function loadBannerInto(el, cfg) {
    return new Promise((resolve) => {
      if (!el || el.dataset.vchLoaded === '1') {
        resolve();
        return;
      }
      el.dataset.vchLoaded = '1';
      el.style.width = cfg.width + 'px';
      el.style.minHeight = cfg.height + 'px';
      window.atOptions = {
        key: cfg.key,
        format: cfg.format,
        height: cfg.height,
        width: cfg.width,
        params: {}
      };
      const s = document.createElement('script');
      s.setAttribute('data-cfasync', 'false');
      s.src = 'https://bauval.org/22/' + cfg.key;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      s.onload = done;
      s.onerror = done;
      setTimeout(done, 3500);
      el.appendChild(s);
    });
  }

  async function drainQueue() {
    if (running) return;
    running = true;
    while (queue.length > 0) {
      const item = queue.shift();
      await loadBannerInto(item.el, item.cfg);
    }
    running = false;
  }

  function enqueueBanner(el, cfg) {
    if (!el || !cfg || el.dataset.vchQueued === '1' || el.dataset.vchLoaded === '1') return;
    el.dataset.vchQueued = '1';
    queue.push({ el, cfg });
    drainQueue();
  }

  function loadNativeInto(el) {
    if (!el || el.dataset.vchLoaded === '1') return;
    if (document.getElementById(NATIVE_ID)) return;
    el.dataset.vchLoaded = '1';
    const box = document.createElement('div');
    box.id = NATIVE_ID;
    el.appendChild(box);
    const s = document.createElement('script');
    s.async = true;
    s.setAttribute('data-cfasync', 'false');
    s.src = NATIVE_SRC;
    el.appendChild(s);
  }

  function scanSlots() {
    const slots = document.querySelectorAll('[data-vch-ad]');
    slots.forEach((slot) => {
      if (slot.dataset.vchLoaded === '1' || slot.dataset.vchQueued === '1') return;
      if (!isVisible(slot)) return;
      const type = slot.getAttribute('data-vch-ad');
      if (type === 'native') {
        loadNativeInto(slot);
      } else {
        const cfg = resolveConfig(type);
        if (cfg) enqueueBanner(slot, cfg);
      }
    });
  }

  function initAds() {
    scanSlots();
    if ('MutationObserver' in window) {
      let timer = null;
      const mo = new MutationObserver(() => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          scanSlots();
        }, 300);
      });
      mo.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'], subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAds);
  } else {
    initAds();
  }
})();
