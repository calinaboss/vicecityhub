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

  var consentDeclined = false;
  try {
    consentDeclined = localStorage.getItem('vch_cookie_consent') === 'declined';
  } catch (e) {}

  if (consentDeclined) {
    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied'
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
    setTimeout(loadDeferredGtm, 350);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleDeferredGtm, { once: true });
  } else {
    scheduleDeferredGtm();
  }
  window.addEventListener('load', loadDeferredGtm, { once: true });
  ['pointerdown', 'keydown', 'scroll'].forEach(function (ev) {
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
      } catch (e) {}
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdSenseUnits);
  } else {
    initAdSenseUnits();
  }
  window.addEventListener('load', initAdSenseUnits);
})();
