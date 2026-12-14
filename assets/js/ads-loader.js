(function () {
  const BANNER_300 = {
    key: '1c621653caea3717bf09c35a2445dee5',
    format: 'iframe',
    height: 250,
    width: 300,
    params: {}
  };

  const BANNER_728 = {
    key: 'ee7325b7996951f5aa753f3c98ebdea7',
    format: 'iframe',
    height: 90,
    width: 728,
    params: {}
  };

  const NATIVE_ID = 'container-910a55685e20fa72d78b0cafc73b8320';
  const NATIVE_SRC = 'https://bauval.org/21/910a55685e20fa72d78b0cafc73b8320';

  function loadBannerInto(el, cfg) {
    return new Promise((resolve) => {
      if (!el || el.dataset.vchLoaded === '1') {
        resolve();
        return;
      }
      el.dataset.vchLoaded = '1';
      el.style.minWidth = cfg.width + 'px';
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
      const done = () => resolve();
      s.onload = done;
      s.onerror = done;
      setTimeout(done, 4000);
      el.appendChild(s);
    });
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

  async function initAds() {
    const isDesktop = window.innerWidth >= 768;
    const slots = Array.from(document.querySelectorAll('[data-vch-ad]'));
    const bannerQueue = [];

    slots.forEach((slot) => {
      const type = slot.getAttribute('data-vch-ad');
      if (type === 'native') {
        loadNativeInto(slot);
      } else if (type === '300x250') {
        bannerQueue.push({ el: slot, cfg: BANNER_300 });
      } else if (type === '728x90') {
        if (isDesktop) bannerQueue.push({ el: slot, cfg: BANNER_728 });
      } else if (type === 'responsive') {
        bannerQueue.push({ el: slot, cfg: isDesktop ? BANNER_728 : BANNER_300 });
      }
    });

    for (const item of bannerQueue) {
      await loadBannerInto(item.el, item.cfg);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAds);
  } else {
    initAds();
  }
})();
