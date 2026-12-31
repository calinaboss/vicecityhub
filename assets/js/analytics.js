(function () {
  function enableAsyncStyles() {
    document.querySelectorAll('link[data-async-css]').forEach(function (link) {
      if (link.media !== 'all') link.media = 'all';
    });
  }
  enableAsyncStyles();
  document.addEventListener('DOMContentLoaded', enableAsyncStyles);

  var isExcluded = false;

  try {
    var params = new URLSearchParams(window.location.search);
    if (params.has('vch_no_track') || params.has('notrack')) {
      localStorage.setItem('vch_exclude_analytics', '1');
      if (window.history && window.history.replaceState) {
        var cleanUrl = window.location.pathname + (window.location.hash || '');
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } else if (params.has('vch_track')) {
      localStorage.removeItem('vch_exclude_analytics');
      if (window.history && window.history.replaceState) {
        var cleanUrl = window.location.pathname + (window.location.hash || '');
        window.history.replaceState({}, document.title, cleanUrl);
      }
    }
  } catch (e) {}

  try {
    if (localStorage.getItem('vch_exclude_analytics') === '1') {
      isExcluded = true;
    }
    var userRaw = localStorage.getItem('vicecityhub_user');
    if (userRaw) {
      var u = JSON.parse(userRaw);
      if (u && (u.role === 'admin' || u.is_admin || u.isAdmin)) {
        isExcluded = true;
      }
    }
  } catch (e) {}

  var host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host.endsWith('.local')) {
    isExcluded = true;
  }

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;
  window.vchTrack = function (eventName, params) {
    if (window.vch_analytics_excluded) return;
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, params || {});
    }
  };

  if (isExcluded) {
    window['ga-disable-G-VJFSDJ2LRE'] = true;
    window['ga-disable-GTM-576B86L9'] = true;
    window['ga-disable-analytics'] = true;
    window['vch_analytics_excluded'] = true;

    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied'
    });

    window.vchInitAds = function () {};
    window.vchOpenConsentSettings = function () {};
    return;
  }

  var storedConsent = null;
  try {
    storedConsent = localStorage.getItem('vch_cookie_consent');
  } catch (e) {}

  if (storedConsent === 'declined') {
    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied'
    });
  } else if (storedConsent === 'accepted') {
    gtag('consent', 'default', {
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted'
    });
  } else {
    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      wait_for_update: 500,
      region: ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB', 'CH']
    });
    gtag('consent', 'default', {
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted'
    });
  }
  gtag('set', 'url_passthrough', true);
  gtag('set', 'cookie_flags', 'SameSite=Lax;Secure');
  gtag('js', new Date());
  window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });

  function applyConsentChoice(choice) {
    var granted = choice === 'accepted';
    try {
      localStorage.setItem('vch_cookie_consent', granted ? 'accepted' : 'declined');
    } catch (e) {}
    gtag('consent', 'update', {
      ad_storage: granted ? 'granted' : 'denied',
      ad_user_data: granted ? 'granted' : 'denied',
      ad_personalization: granted ? 'granted' : 'denied',
      analytics_storage: granted ? 'granted' : 'denied'
    });
    var bar = document.getElementById('vch-consent-bar');
    if (bar) bar.remove();
  }

  function hasActiveGoogleCmpDom() {
    return Boolean(document.querySelector('.fc-consent-root, .fc-dialog-container, .fc-message-root'));
  }

  function showConsentBanner(forceShow) {
    if (!forceShow) {
      if (hasActiveGoogleCmpDom()) return;
      try {
        var existing = localStorage.getItem('vch_cookie_consent');
        if (existing === 'accepted' || existing === 'declined') return;
      } catch (e) {}
    }
    if (document.getElementById('vch-consent-bar') || !document.body) return;
    var bar = document.createElement('div');
    bar.id = 'vch-consent-bar';
    bar.setAttribute('data-nosnippet', '');
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Cookie and Privacy Preferences');
    var bottomOffset = window.innerWidth <= 900 ? '74px' : '16px';
    bar.style.cssText = 'position:fixed;left:16px;right:16px;bottom:' + bottomOffset + ';max-width:760px;margin:0 auto;z-index:99990;background:#161b22;border:1px solid rgba(255,255,255,0.16);border-radius:14px;padding:14px 16px;box-shadow:0 16px 40px rgba(0,0,0,0.55);color:#e2e8f0;font-family:"Plus Jakarta Sans",system-ui,sans-serif;font-size:13px;line-height:1.5;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;';
    bar.innerHTML = '<div style="flex:1 1 320px;min-width:220px;"><strong style="color:#ffffff;display:block;margin-bottom:2px;">Your Privacy &amp; Cookie Choices</strong>We use cookies for essential security, analytics, and Google AdSense advertising. Read our <a href="/privacy" style="color:#ff5ca1;text-decoration:underline;">Privacy Policy</a> and <a href="/cookies" style="color:#ff5ca1;text-decoration:underline;">Cookie Policy</a>.</div>'
      + '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">'
      + '<button type="button" id="vch-consent-decline" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.22);background:#0d1117;color:#e2e8f0;font-weight:700;font-size:12.5px;cursor:pointer;">Reject Non-Essential</button>'
      + '<button type="button" id="vch-consent-accept" style="padding:8px 14px;border-radius:8px;border:none;background:#c8105f;color:#ffffff;font-weight:800;font-size:12.5px;cursor:pointer;">Accept All</button>'
      + '</div>';
    document.body.appendChild(bar);
    var acc = document.getElementById('vch-consent-accept');
    var dec = document.getElementById('vch-consent-decline');
    if (acc) acc.addEventListener('click', function () { applyConsentChoice('accepted'); });
    if (dec) dec.addEventListener('click', function () { applyConsentChoice('declined'); });
    if (typeof MutationObserver !== 'undefined') {
      var obs = new MutationObserver(function () {
        if (hasActiveGoogleCmpDom()) {
          var existingBar = document.getElementById('vch-consent-bar');
          if (existingBar) existingBar.remove();
          obs.disconnect();
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  function mountFooterConsentButton() {
    var footer = document.querySelector('footer');
    if (!footer || document.getElementById('vch-footer-consent-btn')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'vch-footer-consent-btn';
    btn.textContent = 'Privacy & Cookie Settings';
    btn.style.cssText = 'background:none;border:none;padding:0;margin:8px 0 0;color:#94a3b8;font-size:0.78rem;text-decoration:underline;cursor:pointer;font-family:inherit;display:inline-block;';
    btn.addEventListener('click', function () {
      if (typeof window.vchOpenConsentSettings === 'function') window.vchOpenConsentSettings();
    });
    var bottomBar = footer.querySelector('.footer-bottom-bar') || footer;
    bottomBar.appendChild(btn);
  }

  function loadDeferredGtm() {
    if (window.__vchGtmLoaded) return;
    if (document.querySelector('script[src*="googletagmanager.com/gtm.js"]')) {
      window.__vchGtmLoaded = true;
      return;
    }
    window.__vchGtmLoaded = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-576B86L9';
    document.head.appendChild(s);
  }
  function scheduleDeferredGtm() {
    var fireIdle = function () {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(loadDeferredGtm, { timeout: 2000 });
      } else {
        loadDeferredGtm();
      }
    };
    setTimeout(fireIdle, 5500);
  }
  if (document.readyState === 'complete') {
    scheduleDeferredGtm();
  } else {
    window.addEventListener('load', scheduleDeferredGtm, { once: true });
  }
  ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove'].forEach(function (ev) {
    window.addEventListener(ev, loadDeferredGtm, { once: true, passive: true });
  });

  function initAdSenseUnits() {
    try {
      var units = document.querySelectorAll('ins.adsbygoogle');
      if (!units.length) return;
      window.adsbygoogle = window.adsbygoogle || [];
      units.forEach(function (unit) {
        if (!unit.getAttribute('data-adsbygoogle-status') && !unit.dataset.vchAdReady) {
          unit.dataset.vchAdReady = '1';
          try {
            (window.adsbygoogle = window.adsbygoogle || []).push({});
          } catch (pushErr) {}
        }
      });
    } catch (e) {}
  }

  window.vchInitAds = initAdSenseUnits;
  window.vchOpenConsentSettings = function () {
    if (typeof window.__tcfapi === 'function') {
      try {
        window.__tcfapi('displayConsentUi', 2, function () {});
        return;
      } catch (e) {}
    }
    showConsentBanner(true);
  };

  function bootConsentAndAds() {
    initAdSenseUnits();
    mountFooterConsentButton();
    setTimeout(function () { showConsentBanner(false); }, 600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootConsentAndAds);
  } else {
    bootConsentAndAds();
  }
  window.addEventListener('load', initAdSenseUnits);
})();
