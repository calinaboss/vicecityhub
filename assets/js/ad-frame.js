(function () {
  var SLOTS = {
    '300x250': { key: '1c621653caea3717bf09c35a2445dee5', format: 'iframe', height: 250, width: 300, params: {} },
    '728x90': { key: 'ee7325b7996951f5aa753f3c98ebdea7', format: 'iframe', height: 90, width: 728, params: {} },
    '160x300': { key: 'a79ead3d8cf24de1faa2448a10bb9dc3', format: 'iframe', height: 300, width: 160, params: {} },
    '160x600': { key: 'd05303352c6265ca4afbd8cb3dfab373', format: 'iframe', height: 600, width: 160, params: {} }
  };
  var params = new URLSearchParams(window.location.search);
  var slot = params.get('slot') || '';
  var cfg = SLOTS[slot];
  if (!cfg) return;
  window.atOptions = cfg;
  document.write('<scr' + 'ipt data-cfasync="false" src="https://bauval.org/22/' + cfg.key + '"></scr' + 'ipt>');
})();
