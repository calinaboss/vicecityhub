(function () {
  const DIMS = {
    '300x250': { width: 300, height: 250 },
    '728x90': { width: 728, height: 90 },
    '160x300': { width: 160, height: 300 },
    '160x600': { width: 160, height: 600 }
  };

  const NATIVE_ID = 'container-910a55685e20fa72d78b0cafc73b8320';
  const NATIVE_SRC = 'https://bauval.org/21/910a55685e20fa72d78b0cafc73b8320';
  const SOCIAL_BAR_SRC = 'https://bauval.org/14/5c8cdeaefa0d5af2e4b42b39563f5abf';
  const SMARTLINK_URL = 'https://asiafilm.org/4/1e80c8af3eff0ccbaabb847e120f040e';
  const SMARTLINK_KEY = 'vch_sl_last_ts';
  const SMARTLINK_COOLDOWN_MS = 12 * 60 * 60 * 1000;
  const SMARTLINK_TRIGGERS = '#btn-calculate, #geo-btn-multiplayer, #geo-play-again';

  const SMARTLINK2_URL = 'https://asiafilm.org/4/afb326eacde3392cc6bdfdb5a6f360c7';
  const SMARTLINK2_KEY = 'vch_sl2_last_ts';
  const SMARTLINK2_TRIGGERS = 'a[href^="/d/"], a[href*="discussion"], .post-title, .btn-comment, .post-card-link, a[href^="/guides/"], [data-cheat-cat], [data-platform]';

  function triggerSmartlink(url, storageKey) {
    try {
      const now = Date.now();
      const last = Number(localStorage.getItem(storageKey) || '0');
      if (last && (now - last) < SMARTLINK_COOLDOWN_MS) return;
      localStorage.setItem(storageKey, String(now));
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {}
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return el.offsetParent !== null || style.position === 'fixed';
  }

  function resolveSlotName(type) {
    const w = window.innerWidth;
    if (type === 'responsive') return w >= 768 ? '728x90' : '300x250';
    if (type === '728x90') return w >= 768 ? '728x90' : null;
    if (type === '160x600') return w >= 1200 ? '160x600' : null;
    if (type === '160x300') return w >= 1024 ? '160x300' : null;
    return DIMS[type] ? type : null;
  }

  function mountBannerFrame(el, slotName) {
    if (!el || el.dataset.vchLoaded === '1') return;
    const dim = DIMS[slotName];
    if (!dim) return;
    el.dataset.vchLoaded = '1';
    el.style.width = dim.width + 'px';
    el.style.height = dim.height + 'px';
    const iframe = document.createElement('iframe');
    iframe.src = '/ad-frame?slot=' + encodeURIComponent(slotName);
    iframe.width = String(dim.width);
    iframe.height = String(dim.height);
    iframe.setAttribute('scrolling', 'no');
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('loading', 'lazy');
    iframe.setAttribute('title', 'Advertisement');
    iframe.style.border = '0';
    iframe.style.width = dim.width + 'px';
    iframe.style.height = dim.height + 'px';
    iframe.style.overflow = 'hidden';
    iframe.style.display = 'block';
    iframe.style.background = 'transparent';
    el.appendChild(iframe);
  }

  function mountNative(el) {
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
      if (slot.dataset.vchLoaded === '1') return;
      if (!isVisible(slot)) return;
      const type = slot.getAttribute('data-vch-ad');
      if (type === 'native') {
        mountNative(slot);
      } else {
        const slotName = resolveSlotName(type);
        if (slotName) mountBannerFrame(slot, slotName);
      }
    });
  }

  function mountSocialBar() {
    if (window.__vchSocialBarLoaded) return;
    if (document.body && document.body.classList.contains('geo-playing')) return;
    window.__vchSocialBarLoaded = true;
    const s = document.createElement('script');
    s.async = true;
    s.setAttribute('data-cfasync', 'false');
    s.src = SOCIAL_BAR_SRC;
    document.body.appendChild(s);
  }

  function initAds() {
    scanSlots();
    setTimeout(mountSocialBar, 2500);
    document.addEventListener('click', (e) => {
      if (!e.target || !e.target.closest) return;
      if (e.target.closest(SMARTLINK_TRIGGERS)) {
        triggerSmartlink(SMARTLINK_URL, SMARTLINK_KEY);
      } else if (e.target.closest(SMARTLINK2_TRIGGERS)) {
        triggerSmartlink(SMARTLINK2_URL, SMARTLINK2_KEY);
      }
    });
    if ('MutationObserver' in window) {
      let timer = null;
      const mo = new MutationObserver(() => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          scanSlots();
        }, 250);
      });
      mo.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'], childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAds);
  } else {
    initAds();
  }
})();
