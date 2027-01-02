document.addEventListener('DOMContentLoaded', () => {
  const DAILY_ROUNDS = 5;
  const MAP_SCALE_METERS = 10000;

  let allSpots = [];
  let currentMode = 'daily';
  let sessionSpots = [];
  let roundIndex = 0;
  let totalScore = 0;
  let roundHistory = [];
  let currentGuess = null;
  let roundLocked = false;
  let hintUsed = false;
  let currentUser = null;
  let leaderboardData = { daily: [], endless: [], allTime: [], contributors: [], dayKey: '' };
  let activeLbTab = 'alltime';

  let mapZoom = 1;
  let mapPanX = 0;
  let mapPanY = 0;
  let isDragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let panStartX = 0;
  let panStartY = 0;
  let clearMapPointers = () => {};

  let pickerCoords = null;
  let uploadedImageUrl = '';

  const hudRound = document.getElementById('geo-hud-round');
  const hudScore = document.getElementById('geo-hud-score');
  const hudTimer = document.getElementById('geo-hud-timer');
  const timerPillEl = document.getElementById('geo-timer-pill');
  const hudStreak = document.getElementById('geo-hud-streak');
  const hudSpots = document.getElementById('geo-hud-spots');

  const roundFlashEl = document.getElementById('geo-round-flash');
  const roundFlashPts = document.getElementById('geo-round-flash-pts');
  const roundFlashDist = document.getElementById('geo-round-flash-dist');
  let roundFlashTimer = null;

  const introOverlay = document.getElementById('geo-intro-overlay');
  const introKicker = document.getElementById('geo-intro-kicker');
  const introTitle = document.getElementById('geo-intro-title');
  const introCount = document.getElementById('geo-intro-count');
  const outOverlay = document.getElementById('geo-out-overlay');
  const outContinueBtn = document.getElementById('geo-out-continue');
  const summaryMetaLine = document.getElementById('geo-summary-meta-line');

  const ROUND_DURATION_SEC = 180;
  let roundTimeLeft = ROUND_DURATION_SEC;
  let sessionStartMs = 0;
  let elapsedSec = 0;
  let timerInterval = null;
  let autoNextTimer = null;
  let outLevelsTimer = null;
  let introTimerIds = [];
  let sessionSeenIds = new Set();

  const landingEl = document.getElementById('geo-landing');
  const gameShellEl = document.getElementById('geo-game-shell');
  const btnDaily = document.getElementById('geo-btn-daily');
  const btnEndless = document.getElementById('geo-btn-endless');
  const btnBackMenu = document.getElementById('geo-back-menu');
  const btnLandingSubmit = document.getElementById('geo-landing-submit');
  const authBoxEl = document.getElementById('geo-auth-box');

  const arenaEl = document.getElementById('geo-arena');
  const summaryCardEl = document.getElementById('geo-summary-card');
  const minimapDock = document.getElementById('geo-minimap-dock');
  const btnMobileMap = document.getElementById('geo-mobile-map-btn');
  const btnMapPinSize = document.getElementById('geo-map-pin-size');
  const btnMapFullscreen = document.getElementById('geo-map-fullscreen');
  const btnBackToPhoto = document.getElementById('geo-back-to-photo');

  const videoWrapEl = document.getElementById('geo-video-wrap');
  const video360El = document.getElementById('geo-video-360');
  const stageLoaderEl = document.getElementById('geo-stage-loader');
  const panoViewerEl = document.getElementById('geo-pano-viewer');
  const singleImgEl = document.getElementById('geo-single-img');

  const preloadedBlobs = new Map();
  const preloadingUrls = new Set();
  const isInAppOrIOS = /iPad|iPhone|iPod|Twitter|X\/|FBAN|FBAV|Instagram|TikTok|BytedanceWebview/i.test(navigator.userAgent || '');
  const isFirefox = /Firefox\//i.test(navigator.userAgent || '');
  const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  let vidLastSeekMs = 0;
  let vidSeekStartMs = 0;

  function getSpotVideoUrl(spot) {
    if (!spot) return '';
    const candidate = spot.videoUrl || (/\.mp4|\.webm|\/api\/media/i.test(spot.imageUrl || '') ? spot.imageUrl : '');
    return safeSpotMediaUrl(candidate);
  }

  function preloadSpotVideo(spot) {
    if (isInAppOrIOS) return;
    const url = getSpotVideoUrl(spot);
    if (!url || preloadedBlobs.has(url) || preloadingUrls.has(url)) return;
    preloadingUrls.add(url);
    fetch(url)
      .then(res => res.ok ? res.blob() : null)
      .then(blob => {
        preloadingUrls.delete(url);
        if (!blob) return;
        const objUrl = URL.createObjectURL(blob);
        preloadedBlobs.set(url, objUrl);
        if (preloadedBlobs.size > 4) {
          const oldestKey = preloadedBlobs.keys().next().value;
          const oldestVal = preloadedBlobs.get(oldestKey);
          if (oldestVal) URL.revokeObjectURL(oldestVal);
          preloadedBlobs.delete(oldestKey);
        }
      })
      .catch(() => {
        preloadingUrls.delete(url);
      });
  }

  let vidDuration = 0;
  let vidTime = 0;
  let vidAppliedTime = -1;
  let vidDualRing = false;
  let vidRing = 0;
  let vidYaw = 0;
  let vidLastY = 0;
  let vidPitchAcc = 0;
  let vidZoom = 1;
  let vidOriginX = 50;
  let vidOriginY = 50;
  let vidDragging = false;
  let vidPointerId = null;
  let vidLastX = 0;
  let vidVel = 0;
  let vidRaf = null;
  let currentSpotDirectUrl = '';
  const btnSkipRound = document.getElementById('geo-skip-round');
  const btnEndGame = document.getElementById('geo-end-game');
  const btnPlayAgain = document.getElementById('geo-play-again');
  const summaryLabelEl = document.getElementById('geo-summary-label');
  const photoCredit = document.getElementById('geo-photo-credit');

  let panoInstance = null;
  const photoDiff = document.getElementById('geo-photo-diff');
  const hintBtn = document.getElementById('geo-btn-hint');
  const hintText = document.getElementById('geo-hint-text');

  const mapViewport = document.getElementById('geo-map-viewport');
  const leafletContainer = document.getElementById('geo-leaflet-map');
  const guessBtn = document.getElementById('geo-btn-guess');

  const LF_MIN_LAT = -760;
  const LF_MAX_LAT = -195;
  const LF_MIN_LNG = 195;
  const LF_MAX_LNG = 795;
  let leafletMap = null;
  let leafletBounds = null;
  let guessMarker = null;
  let actualMarker = null;
  let resultLine = null;
  const roundResultBox = document.getElementById('geo-round-result');
  const resultTitle = document.getElementById('geo-result-title');
  const resultScore = document.getElementById('geo-result-score');
  const resultMeta = document.getElementById('geo-result-meta');

  const btnZoomIn = document.getElementById('geo-zoom-in');
  const btnZoomOut = document.getElementById('geo-zoom-out');
  const btnZoomReset = document.getElementById('geo-zoom-reset');

  const modeDailyBtn = document.getElementById('geo-mode-daily');
  const modeEndlessBtn = document.getElementById('geo-mode-endless');

  const summaryScoreEl = document.getElementById('geo-summary-score');
  const summaryAuthNote = document.getElementById('geo-summary-auth-note');
  const summaryRoundsEl = document.getElementById('geo-summary-rounds');
  const summaryBreakdownEl = document.getElementById('geo-summary-breakdown');
  const btnViewZoomIn = document.getElementById('geo-view-zoom-in');
  const btnViewZoomOut = document.getElementById('geo-view-zoom-out');
  const btnShareCopy = document.getElementById('geo-share-copy');
  const btnShareX = document.getElementById('geo-share-x');
  const btnPlayEndless = document.getElementById('geo-play-endless');

  const lbBody = document.getElementById('geo-lb-body');
  const lbHead = document.getElementById('geo-lb-head');
  const lbMyRankEl = document.getElementById('geo-lb-my-rank');
  const contribCallout = document.getElementById('geo-contrib-callout');
  const lbTabs = document.querySelectorAll('[data-lb-tab]');

  const btnOpenSubmit = document.getElementById('geo-open-submit');
  const btnEmptySubmit = document.getElementById('geo-empty-submit');
  const submitModal = document.getElementById('geo-submit-modal');
  const btnCloseSubmit = document.getElementById('geo-close-submit');
  const spotFileInput = document.getElementById('geo-spot-file');
  const spotPreview = document.getElementById('geo-spot-preview');
  const spotUploadStatus = document.getElementById('geo-upload-status');
  const spotPicker = document.getElementById('geo-picker-wrap');
  const spotPickerPin = document.getElementById('geo-picker-pin');
  const spotPickerCoords = document.getElementById('geo-picker-coords');
  const spotTitleInput = document.getElementById('geo-spot-title');
  const spotRegionInput = document.getElementById('geo-spot-region');
  const spotDiffInput = document.getElementById('geo-spot-diff');
  const spotHintInput = document.getElementById('geo-spot-hint');
  const spotSubmitBtn = document.getElementById('geo-spot-submit-btn');
  const spotSubmitMsg = document.getElementById('geo-spot-submit-msg');

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function safeAvatarSrc(url) {
    const raw = String(url || '').trim();
    if (!raw || /[\s"'<>\\\u0000-\u001F]/.test(raw)) return '/assets/brand/favicon-64x64.webp';
    if (/^\/api\/avatar\?u=[a-zA-Z0-9_.-]{1,40}$/.test(raw)) return raw;
    if (/^\/?assets\/[a-zA-Z0-9/_.-]+$/.test(raw) && !raw.includes('..') && !raw.includes('//')) return raw;
    if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(raw) && raw.length < 150000) return raw;
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' ? u.href : '/assets/brand/favicon-64x64.webp';
    } catch (e) {
      return '/assets/brand/favicon-64x64.webp';
    }
  }

  function safeSpotMediaUrl(url) {
    const raw = String(url || '').trim();
    if (!raw || /[\s"'<>\\\u0000-\u001F]/.test(raw)) return '';
    if (/^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(raw)) return raw;
    if (/^\/?assets\/[a-zA-Z0-9/_.?=&%-]+$/.test(raw) && !raw.includes('..') && !raw.includes('//')) return raw;
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' ? u.href : '';
    } catch (e) {
      return '';
    }
  }

  function getUtcDayKey() {
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  }

  function seededRandom(seedStr) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return function () {
      h += 0x6D2B79F5;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function getDailyStreak() {
    try {
      return parseInt(localStorage.getItem('vch_geo_streak') || '0', 10) || 0;
    } catch (e) {
      return 0;
    }
  }

  function bumpDailyStreak(dayKey) {
    try {
      const lastDay = localStorage.getItem('vch_geo_last_day') || '';
      if (lastDay === dayKey) return getDailyStreak();
      const prevDate = new Date(dayKey + 'T00:00:00Z');
      prevDate.setUTCDate(prevDate.getUTCDate() - 1);
      const yKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}-${String(prevDate.getUTCDate()).padStart(2, '0')}`;
      const nextStreak = lastDay === yKey ? getDailyStreak() + 1 : 1;
      localStorage.setItem('vch_geo_last_day', dayKey);
      localStorage.setItem('vch_geo_streak', String(nextStreak));
      return nextStreak;
    } catch (e) {
      return 1;
    }
  }

  function pctToLatLng(xPct, yPct) {
    const lat = LF_MAX_LAT - (yPct / 100) * (LF_MAX_LAT - LF_MIN_LAT);
    const lng = LF_MIN_LNG + (xPct / 100) * (LF_MAX_LNG - LF_MIN_LNG);
    return L.latLng(lat, lng);
  }

  function latLngToPct(latlng) {
    const x = ((latlng.lng - LF_MIN_LNG) / (LF_MAX_LNG - LF_MIN_LNG)) * 100;
    const y = ((LF_MAX_LAT - latlng.lat) / (LF_MAX_LAT - LF_MIN_LAT)) * 100;
    return { x, y };
  }

  function getCoverMinZoom() {
    if (!leafletContainer) return 0.55;
    const isFs = Boolean(minimapDock && (minimapDock.classList.contains('fullscreen') || minimapDock.classList.contains('result-view')));
    const w = isFs ? (leafletContainer.clientWidth || 760) : Math.max(leafletContainer.clientWidth || 360, Math.min(760, window.innerWidth * 0.56));
    const h = isFs ? (leafletContainer.clientHeight || 420) : Math.max(leafletContainer.clientHeight || 220, 420);
    const spanLng = LF_MAX_LNG - LF_MIN_LNG;
    const spanLat = LF_MAX_LAT - LF_MIN_LAT;
    const zW = Math.log2(w / spanLng);
    const zH = Math.log2(h / spanLat);
    return Math.max(0.45, zW, zH);
  }

  let mapResizeObs = null;

  function syncLeafletBoundsAndZoom(resetToStart) {
    if (!leafletMap || !leafletBounds) return;
    leafletMap.invalidateSize({ animate: false, pan: false });
    const minZ = getCoverMinZoom();
    leafletMap.setMinZoom(minZ);
    if (resetToStart) {
      const center = L.latLng((LF_MIN_LAT + LF_MAX_LAT) / 2, (LF_MIN_LNG + LF_MAX_LNG) / 2);
      const isMobileFs = window.innerWidth <= 768 && minimapDock && minimapDock.classList.contains('fullscreen');
      const startZ = Math.min(2.2, minZ + (isMobileFs ? 0.35 : 0.15));
      leafletMap.setView(center, startZ, { animate: false });
    } else if (leafletMap.getZoom() < minZ) {
      leafletMap.setZoom(minZ, { animate: false });
    }
  }

  const LEONIDA_MAP_LABELS = {
    counties: [
      { name: 'Vice-Dale County', x: 508, y: 462 },
      { name: 'Leonard County', x: 486.8, y: 395.5 },
      { name: 'Kelly County', x: 351.2, y: 398.2 },
      { name: 'Lummox County', x: 412.7, y: 293 },
      { name: 'Mariana County', x: 372.7, y: 640.4 },
      { name: 'Grassrivers', x: 395, y: 545 },
      { name: 'Leonida Keys', x: 437, y: 716 }
    ],
    cities: [
      { name: 'Vice City', x: 503.9, y: 489.7 },
      { name: 'Vice Beach', x: 558.6, y: 485.3 },
      { name: 'Port Gellhorn', x: 305.8, y: 379.8 },
      { name: 'Ambrosia', x: 415.8, y: 380.8 },
      { name: 'Waning Sands', x: 503.1, y: 387.4 },
      { name: 'Hamlet', x: 421.4, y: 610.6 },
      { name: 'Capri', x: 289.3, y: 506.8 },
      { name: 'Key Lento', x: 437, y: 700.4 },
      { name: 'Watson Bay', x: 358.9, y: 619.5 },
      { name: 'Gloriana Key', x: 533.3, y: 557 },
      { name: 'Millport', x: 483.9, y: 308.6 }
    ],
    districts: [
      { name: 'Ocean Beach', x: 569.6, y: 488.3 },
      { name: 'Washington Beach', x: 566.2, y: 442.5 },
      { name: 'Downtown', x: 491.6, y: 514.4 },
      { name: 'Crosstown', x: 492.8, y: 473.5 },
      { name: 'Rockridge', x: 470.9, y: 487.1 },
      { name: 'Little Cuba', x: 474.3, y: 511.9 },
      { name: 'Stockyard', x: 500.3, y: 456.1 },
      { name: 'Southside', x: 454, y: 581.6 },
      { name: 'Catalan Key', x: 511, y: 569.3 },
      { name: 'Salton', x: 462.4, y: 518 },
      { name: 'Tequesta', x: 484.8, y: 546.8 },
      { name: 'Vice Decor District', x: 506.1, y: 443.4 },
      { name: 'Port Vice City', x: 545.9, y: 530.1 },
      { name: 'Vice City Airport', x: 435.5, y: 531.8 },
      { name: 'La Perle', x: 482.2, y: 466.8 },
      { name: 'Belville', x: 479.2, y: 424.5 },
      { name: 'Bayside', x: 499.8, y: 481.1 },
      { name: 'Rialto Islands', x: 523.1, y: 474 },
      { name: 'Peregrine Bay', x: 460.9, y: 621.7 },
      { name: 'Balsero', x: 447.3, y: 488.6 },
      { name: 'Allied Crystal', x: 423.5, y: 396.8 },
      { name: 'Gellhorn Raceway', x: 310.4, y: 450.5 }
    ]
  };

  function syncLabelTiers() {
    if (!leafletMap || !leafletContainer) return;
    const z = leafletMap.getZoom();
    leafletContainer.classList.toggle('geo-show-cities', z >= 1.25);
    leafletContainer.classList.toggle('geo-show-districts', z >= 2.25);
  }

  let labelsAdded = false;

  function addLeonidaLabels() {
    if (!leafletMap || labelsAdded) return;
    labelsAdded = true;
    const addGroup = (list, cls) => {
      list.forEach(item => {
        L.marker([-item.y, item.x], {
          interactive: false,
          keyboard: false,
          icon: L.divIcon({
            className: `geo-map-lbl ${cls}`,
            html: item.name,
            iconSize: null
          })
        }).addTo(leafletMap);
      });
    };
    addGroup(LEONIDA_MAP_LABELS.counties, 'geo-map-lbl-county');
    addGroup(LEONIDA_MAP_LABELS.cities, 'geo-map-lbl-city');
    addGroup(LEONIDA_MAP_LABELS.districts, 'geo-map-lbl-district');
    leafletMap.on('zoomend', syncLabelTiers);
    syncLabelTiers();
  }

  function initLeafletMap() {
    if (leafletMap || !leafletContainer || typeof window.L === 'undefined') return;
    leafletBounds = L.latLngBounds([LF_MIN_LAT, LF_MIN_LNG], [LF_MAX_LAT, LF_MAX_LNG]);
    const initialMinZ = getCoverMinZoom();
    leafletMap = L.map(leafletContainer, {
      crs: L.CRS.Simple,
      preferCanvas: true,
      minZoom: initialMinZ,
      maxZoom: 7,
      zoomSnap: 0,
      zoomDelta: 1,
      wheelDebounceTime: 10,
      wheelPxPerZoomLevel: 28,
      bounceAtZoomLimits: false,
      fadeAnimation: false,
      inertia: true,
      inertiaDeceleration: 2800,
      tapTolerance: 15,
      zoomControl: false,
      attributionControl: false,
      maxBounds: leafletBounds,
      maxBoundsViscosity: 1.0,
      doubleClickZoom: false
    });

    L.tileLayer(window.VCH_DISCORD_ACTIVITY ? '/api/map-tile?p=night/{z}/{z},{y},{x}.webp' : 'https://gta6.fbritoferreira.com/tiles/night/{z}/{z},{y},{x}.webp', {
      tileSize: 256,
      minZoom: -1,
      minNativeZoom: 0,
      maxNativeZoom: 5,
      maxZoom: 7,
      noWrap: true,
      keepBuffer: isTouchDevice ? 2 : 5,
      updateWhenIdle: isTouchDevice,
      updateWhenZooming: false,
      bounds: L.latLngBounds([-800, 160], [-160, 832])
    }).addTo(leafletMap);

    if (typeof ResizeObserver !== 'undefined' && !mapResizeObs) {
      mapResizeObs = new ResizeObserver(() => {
        if (leafletMap) leafletMap.invalidateSize({ animate: false, pan: false });
      });
      mapResizeObs.observe(leafletContainer);
    }

    leafletMap.on('click', (e) => {
      if (roundLocked) return;
      const pct = latLngToPct(e.latlng);
      if (pct.x < 0 || pct.x > 100 || pct.y < 0 || pct.y > 100) return;
      currentGuess = { x: pct.x, y: pct.y };
      placeGuessMarker(pct.x, pct.y);
      if (guessBtn) {
        guessBtn.disabled = false;
        guessBtn.innerHTML = '<i class="fa-solid fa-check"></i> Lock In Guess';
      }
    });

    addLeonidaLabels();
    syncLeafletBoundsAndZoom(true);
  }

  function applyMapTransform() {
    if (!leafletMap) {
      initLeafletMap();
      return;
    }
    syncLeafletBoundsAndZoom(false);
  }

  function resetMapView() {
    initLeafletMap();
    if (!leafletMap || !leafletBounds) return;
    syncLeafletBoundsAndZoom(true);
  }

  function setMapZoom(nextZoom) {
    initLeafletMap();
    if (!leafletMap) return;
    const minZ = getCoverMinZoom();
    const clamped = Math.max(minZ, Math.min(7, nextZoom));
    leafletMap.setZoom(clamped);
  }

  function fitMapToPins(x1, y1, x2, y2) {
    initLeafletMap();
    if (!leafletMap) return;
    leafletMap.invalidateSize({ animate: false, pan: false });
    const minZ = getCoverMinZoom();
    leafletMap.setMinZoom(minZ);
    const p1 = pctToLatLng(x1, y1);
    const p2 = pctToLatLng(x2, y2);
    const b = L.latLngBounds([p1, p2]);
    leafletMap.fitBounds(b, { padding: [70, 70], maxZoom: 4.2, animate: true, duration: 0.45 });
  }

  function clearPinsAndLine() {
    if (guessMarker && leafletMap) {
      leafletMap.removeLayer(guessMarker);
      guessMarker = null;
    }
    if (actualMarker && leafletMap) {
      leafletMap.removeLayer(actualMarker);
      actualMarker = null;
    }
    if (resultLine && leafletMap) {
      leafletMap.removeLayer(resultLine);
      resultLine = null;
    }
  }

  function placeGuessMarker(xPct, yPct) {
    initLeafletMap();
    if (!leafletMap) return;
    const ll = pctToLatLng(xPct, yPct);
    if (guessMarker) {
      guessMarker.setLatLng(ll);
    } else {
      const icon = L.divIcon({
        className: 'geo-lf-pin-icon',
        html: '<div class="geo-lf-pin-guess"></div>',
        iconSize: [30, 30],
        iconAnchor: [15, 15]
      });
      guessMarker = L.marker(ll, { icon, interactive: false }).addTo(leafletMap);
    }
  }

  function placeActualMarker(xPct, yPct) {
    initLeafletMap();
    if (!leafletMap) return;
    const ll = pctToLatLng(xPct, yPct);
    if (actualMarker) {
      actualMarker.setLatLng(ll);
    } else {
      const icon = L.divIcon({
        className: 'geo-lf-pin-icon',
        html: '<div class="geo-lf-pin-actual"></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });
      actualMarker = L.marker(ll, { icon, interactive: false }).addTo(leafletMap);
    }
  }

  function drawLine(x1, y1, x2, y2) {
    initLeafletMap();
    if (!leafletMap) return;
    if (resultLine) leafletMap.removeLayer(resultLine);
    resultLine = L.polyline([pctToLatLng(x1, y1), pctToLatLng(x2, y2)], {
      color: '#ff2a85',
      weight: 1.8,
      dashArray: '6, 5',
      opacity: 0.92
    }).addTo(leafletMap);
  }

  function computeRoundScore(guessX, guessY, targetX, targetY) {
    const dx = guessX - targetX;
    const dy = guessY - targetY;
    const distPct = Math.sqrt(dx * dx + dy * dy);
    const distMeters = Math.round((distPct / 100) * MAP_SCALE_METERS);
    const pts = distPct <= 0.65 ? 10000 : Math.max(1, Math.round(10000 * Math.exp(-distPct / 8.5)));
    return { pts, distMeters };
  }

  let roundFlashRaf = null;

  function showRoundFlash(pts, distLabel) {
    if (!roundFlashEl || !roundFlashPts || !roundFlashDist) return;
    if (roundFlashTimer) clearTimeout(roundFlashTimer);
    if (roundFlashRaf) cancelAnimationFrame(roundFlashRaf);
    roundFlashEl.classList.remove('visible', 'good', 'mid', 'low');
    const tier = pts >= 5000 ? 'good' : 'mid';
    roundFlashEl.classList.add(tier);
    roundFlashPts.textContent = '+0 PTS';
    roundFlashDist.textContent = `${distLabel} away`;
    requestAnimationFrame(() => {
      roundFlashEl.classList.add('visible');
    });
    const dur = 700;
    const start = performance.now();
    function step(now) {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const val = Math.round(pts * eased);
      roundFlashPts.textContent = `+${val.toLocaleString()} PTS`;
      if (p < 1) {
        roundFlashRaf = requestAnimationFrame(step);
      } else {
        roundFlashPts.textContent = `+${pts.toLocaleString()} PTS`;
        roundFlashRaf = null;
      }
    }
    roundFlashRaf = requestAnimationFrame(step);
    roundFlashTimer = setTimeout(() => {
      roundFlashEl.classList.remove('visible');
    }, 2100);
  }

  function formatTimer(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function resetRoundTimer() {
    roundTimeLeft = ROUND_DURATION_SEC;
    if (hudTimer) hudTimer.textContent = formatTimer(roundTimeLeft);
    if (timerPillEl) timerPillEl.classList.remove('is-warning');
  }

  function startSessionTimer() {
    stopSessionTimer();
    sessionStartMs = Date.now();
    elapsedSec = 0;
    resetRoundTimer();
    timerInterval = setInterval(() => {
      elapsedSec = Math.floor((Date.now() - sessionStartMs) / 1000);
      if (roundLocked) return;
      roundTimeLeft = Math.max(0, roundTimeLeft - 1);
      if (hudTimer) hudTimer.textContent = formatTimer(roundTimeLeft);
      if (timerPillEl) timerPillEl.classList.toggle('is-warning', roundTimeLeft <= 30);
      if (roundTimeLeft === 0) {
        if (currentGuess) {
          submitGuess();
        } else if (btnSkipRound) {
          btnSkipRound.click();
        }
      }
    }, 1000);
  }

  function stopSessionTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    if (sessionStartMs > 0) {
      elapsedSec = Math.max(elapsedSec, Math.floor((Date.now() - sessionStartMs) / 1000));
    }
  }

  function clearIntroTimers() {
    introTimerIds.forEach(id => clearTimeout(id));
    introTimerIds = [];
    if (introOverlay) introOverlay.classList.remove('active');
  }

  function getPersistedSeenIds() {
    try {
      const arr = JSON.parse(localStorage.getItem('vch_guesser_seen_v1') || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (e) {
      return new Set();
    }
  }

  function markSpotSeen(id) {
    if (!id) return;
    sessionSeenIds.add(id);
    try {
      const seen = getPersistedSeenIds();
      seen.add(id);
      const totalAvailable = allSpots.filter(s => Boolean(s.videoUrl)).length || allSpots.length;
      if (seen.size >= totalAvailable) {
        localStorage.setItem('vch_guesser_seen_v1', JSON.stringify([id]));
      } else {
        localStorage.setItem('vch_guesser_seen_v1', JSON.stringify([...seen]));
      }
    } catch (e) {}
  }

  function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      let r = Math.random();
      if (window.crypto && window.crypto.getRandomValues) {
        const buf = new Uint32Array(1);
        window.crypto.getRandomValues(buf);
        r = buf[0] / 4294967296;
      }
      const j = Math.floor(r * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function buildSessionSpots(mode) {
    if (!allSpots.length) return [];
    const videoSpots = allSpots.filter(s => Boolean(getSpotVideoUrl(s)));
    const basePool = videoSpots.length > 0 ? videoSpots.slice() : allSpots.slice();
    const persisted = getPersistedSeenIds();
    const fresh = shuffleArray(basePool.filter(s => !sessionSeenIds.has(s.id) && !persisted.has(s.id)));
    const rest = shuffleArray(basePool.filter(s => !fresh.includes(s)));

    if (mode === 'daily') {
      const combined = [...fresh, ...rest];
      return combined.slice(0, Math.min(DAILY_ROUNDS, combined.length));
    }

    if (fresh.length > 0) return fresh;
    const sessionFresh = shuffleArray(basePool.filter(s => !sessionSeenIds.has(s.id)));
    if (sessionFresh.length > 0) return sessionFresh;
    sessionSeenIds.clear();
    return shuffleArray(basePool.slice());
  }

  function animateScoreCountUp(targetScore, maxPts) {
    if (!summaryScoreEl) return;
    summaryScoreEl.classList.remove('pop');
    if (targetScore <= 0) {
      summaryScoreEl.innerHTML = `0 <span>/ ${maxPts.toLocaleString()}</span>`;
      return;
    }
    const duration = 950;
    const start = performance.now();
    function frame(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(targetScore * eased);
      summaryScoreEl.innerHTML = `${current.toLocaleString()} <span>/ ${maxPts.toLocaleString()}</span>`;
      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        summaryScoreEl.innerHTML = `${targetScore.toLocaleString()} <span>/ ${maxPts.toLocaleString()}</span>`;
        summaryScoreEl.classList.add('pop');
        setTimeout(() => summaryScoreEl.classList.remove('pop'), 260);
      }
    }
    requestAnimationFrame(frame);
  }

  function destroyPano() {
    if (vidRaf) {
      cancelAnimationFrame(vidRaf);
      vidRaf = null;
    }
    if (video360El) {
      video360El.pause();
      video360El.removeAttribute('src');
      video360El.load();
    }
    if (videoWrapEl) videoWrapEl.style.display = 'none';
    if (panoInstance) {
      try { panoInstance.destroy(); } catch (e) {}
      panoInstance = null;
    }
    if (panoViewerEl) panoViewerEl.innerHTML = '';
  }

  function startMode(mode) {
    currentMode = mode;
    clearIntroTimers();
    stopSessionTimer();
    if (summaryCardEl) summaryCardEl.classList.remove('visible');

    if (!allSpots.length) {
      alert('No GTA 6 locations mapped yet!');
      return;
    }

    sessionSeenIds.clear();
    document.body.classList.add('geo-playing');
    if (landingEl) landingEl.style.display = 'none';
    if (gameShellEl) gameShellEl.style.display = 'block';
    if (arenaEl) arenaEl.style.display = 'block';

    sessionSpots = buildSessionSpots(mode);
    roundIndex = 0;
    preloadSpotVideo(sessionSpots[0]);
    preloadSpotVideo(sessionSpots[1]);
    totalScore = 0;
    roundHistory = [];
    loadRound();

    if (hudTimer) hudTimer.textContent = '00:00';

    if (introOverlay && introKicker && introTitle && introCount) {
      introKicker.textContent = mode === 'daily' ? 'DAILY CHALLENGE' : 'ENDLESS MODE';
      introTitle.textContent = mode === 'daily'
        ? '5 Leonida locations. Score up to 50,000!'
        : 'Guess all the locations you want!';
      introCount.textContent = '';
      introOverlay.classList.add('active');
      const steps = [
        { label: '3', delay: 950 },
        { label: '2', delay: 1800 },
        { label: '1', delay: 2650 },
        { label: 'GO!', delay: 3500 }
      ];
      steps.forEach((s) => {
        const tid = setTimeout(() => {
          introCount.textContent = s.label;
          introCount.classList.add('pop');
          setTimeout(() => introCount.classList.remove('pop'), 300);
        }, s.delay);
        introTimerIds.push(tid);
      });
      const endTid = setTimeout(() => {
        introOverlay.classList.remove('active');
        startSessionTimer();
        setTimeout(applyMapTransform, 60);
      }, 4100);
      introTimerIds.push(endTid);
    } else {
      startSessionTimer();
      setTimeout(applyMapTransform, 80);
    }
  }

  function clearAutoNextTimer() {
    if (autoNextTimer) {
      clearInterval(autoNextTimer);
      autoNextTimer = null;
    }
  }

  function startAutoNextTimer(isLastDaily) {
    clearAutoNextTimer();
    let secs = 10;
    const renderBtn = () => {
      if (!guessBtn) return;
      guessBtn.innerHTML = isLastDaily
        ? `<i class="fa-solid fa-trophy"></i> View Final Score (${secs}s)`
        : `<i class="fa-solid fa-arrow-right"></i> Next Location (${secs}s)`;
    };
    renderBtn();
    autoNextTimer = setInterval(() => {
      if (!roundLocked) {
        clearAutoNextTimer();
        return;
      }
      secs -= 1;
      if (secs <= 0) {
        clearAutoNextTimer();
        if (isLastDaily) {
          finishDailyGame();
        } else {
          roundIndex += 1;
          loadRound();
        }
        return;
      }
      renderBtn();
    }, 1000);
  }

  function clearOutLevelsTimer() {
    if (outLevelsTimer) {
      clearInterval(outLevelsTimer);
      outLevelsTimer = null;
    }
  }

  function showOutOfLevels() {
    clearOutLevelsTimer();
    stopSessionTimer();
    destroyPano();
    if (!outOverlay) {
      finishDailyGame(false);
      return;
    }
    let secs = 5;
    if (outContinueBtn) outContinueBtn.textContent = `View Final Score (${secs}s)`;
    outOverlay.classList.add('visible');
    outLevelsTimer = setInterval(() => {
      secs -= 1;
      if (secs <= 0) {
        clearOutLevelsTimer();
        outOverlay.classList.remove('visible');
        finishDailyGame(false);
        return;
      }
      if (outContinueBtn) outContinueBtn.textContent = `View Final Score (${secs}s)`;
    }, 1000);
  }

  function backToMenu() {
    clearIntroTimers();
    clearAutoNextTimer();
    clearOutLevelsTimer();
    stopSessionTimer();
    if (outOverlay) outOverlay.classList.remove('visible');
    destroyPano();
    document.body.classList.remove('geo-playing');
    if (summaryCardEl) summaryCardEl.classList.remove('visible');
    if (gameShellEl) gameShellEl.style.display = 'none';
    if (landingEl) landingEl.style.display = 'flex';
  }

  function loadRound() {
    clearAutoNextTimer();
    if (roundIndex >= sessionSpots.length) {
      if (currentMode === 'endless') {
        showOutOfLevels();
        return;
      } else {
        finishDailyGame();
        return;
      }
    }

    const spot = sessionSpots[roundIndex];
    markSpotSeen(spot.id);
    currentGuess = null;
    roundLocked = false;
    hintUsed = false;
    resetRoundTimer();

    if (hudRound) {
      hudRound.textContent = currentMode === 'daily'
        ? `${roundIndex + 1} / ${sessionSpots.length}`
        : `${roundHistory.length + 1}`;
    }
    if (hudScore) hudScore.textContent = totalScore.toLocaleString();
    if (hudStreak) hudStreak.textContent = `${getDailyStreak()} days`;

    initStreetView(spot);
    if (sessionSpots[roundIndex + 1]) preloadSpotVideo(sessionSpots[roundIndex + 1]);
    if (sessionSpots[roundIndex + 2]) preloadSpotVideo(sessionSpots[roundIndex + 2]);

    if (photoCredit) {
      const u = spot.username || 'vicecityhub';
      photoCredit.href = `/profile?u=${encodeURIComponent(u)}`;
      photoCredit.innerHTML = `<i class="fa-solid fa-camera"></i> Photo by @${escapeHtml(spot.author || u)}`;
    }
    if (photoDiff) {
      photoDiff.textContent = (spot.difficulty || 'medium').toUpperCase();
    }
    if (hintText) {
      hintText.textContent = '';
      hintText.classList.remove('visible');
    }
    if (hintBtn) {
      hintBtn.disabled = false;
      hintBtn.textContent = 'Hint (-1,000)';
    }
    if (minimapDock) {
      minimapDock.classList.remove('fullscreen', 'result-view');
      if (!btnMapPinSize || !btnMapPinSize.classList.contains('active')) {
        minimapDock.classList.remove('expanded');
      }
    }

    clearMapPointers();
    clearPinsAndLine();
    resetMapView();
    if (roundResultBox) roundResultBox.classList.remove('visible');
    if (guessBtn) {
      guessBtn.disabled = true;
      guessBtn.innerHTML = '<i class="fa-solid fa-location-dot"></i> Click the Leonida Map to Place Pin';
    }
  }

  function submitGuess() {
    if (roundLocked || !currentGuess) return;
    if (currentMode === 'multiplayer') {
      mpSubmitGuess();
      return;
    }
    const spot = sessionSpots[roundIndex];
    if (!spot) return;

    roundLocked = true;
    const { pts, distMeters } = computeRoundScore(currentGuess.x, currentGuess.y, Number(spot.x), Number(spot.y), hintUsed);
    totalScore += pts;
    roundHistory.push({
      title: spot.title,
      region: spot.region,
      pts,
      distMeters
    });
    try {
      if (typeof window.vchTrack === 'function') {
        window.vchTrack('guesser_round_complete', {
          mode: currentMode,
          score: pts,
          round: roundHistory.length,
          distance_m: distMeters
        });
      }
    } catch (e) {}

    if (minimapDock) {
      minimapDock.classList.remove('fullscreen');
      minimapDock.classList.add('result-view');
    }
    placeGuessMarker(currentGuess.x, currentGuess.y);
    placeActualMarker(Number(spot.x), Number(spot.y));
    drawLine(currentGuess.x, currentGuess.y, Number(spot.x), Number(spot.y));
    requestAnimationFrame(() => {
      fitMapToPins(currentGuess.x, currentGuess.y, Number(spot.x), Number(spot.y));
    });

    if (hudScore) hudScore.textContent = totalScore.toLocaleString();

    const distLabel = distMeters >= 1000 ? `${(distMeters / 1000).toFixed(2)} km` : `${distMeters} m`;
    if (resultTitle) resultTitle.textContent = `${spot.title} (${spot.region})`;
    if (resultScore) resultScore.textContent = `+${pts.toLocaleString()} pts`;
    if (resultMeta) resultMeta.textContent = `${distLabel} away`;
    if (roundResultBox) roundResultBox.classList.add('visible');
    showRoundFlash(pts, distLabel);

    const isLastDaily = currentMode === 'daily' && roundIndex === sessionSpots.length - 1;
    if (guessBtn) {
      guessBtn.disabled = false;
    }
    startAutoNextTimer(isLastDaily);
  }

  async function finishDailyGame(endedEarly) {
    clearIntroTimers();
    clearAutoNextTimer();
    stopSessionTimer();
    destroyPano();
    document.body.classList.remove('geo-playing');
    const dayKey = getUtcDayKey();
    if (!endedEarly && currentMode === 'daily' && roundHistory.length > 0) {
      const newStreak = bumpDailyStreak(dayKey);
      if (hudStreak) hudStreak.textContent = `${newStreak}d`;
    }
    if (arenaEl) arenaEl.style.display = 'none';
    if (summaryCardEl) summaryCardEl.classList.add('visible');
    if (roundHistory.length > 0) {
      try {
        if (typeof window.vchTrack === 'function') {
          window.vchTrack('guesser_game_complete', {
            mode: currentMode,
            score: totalScore,
            rounds: roundHistory.length,
            ended_early: Boolean(endedEarly)
          });
        }
      } catch (e) {}
    }
    try {
      if (!sessionStorage.getItem('vch_guesser_fb_prompted')) {
        sessionStorage.setItem('vch_guesser_fb_prompted', '1');
        setTimeout(() => {
          if (summaryCardEl && summaryCardEl.classList.contains('visible')) {
            openFeedbackModal();
          }
        }, 1300);
      }
    } catch (e) {}

    if (summaryLabelEl) {
      summaryLabelEl.textContent = endedEarly
        ? 'Session Ended'
        : (currentMode === 'daily' ? 'Daily Challenge Complete' : 'Endless Session Complete');
    }

    const roundsCount = Math.max(1, roundHistory.length);
    const maxPts = (currentMode === 'daily' ? sessionSpots.length : roundsCount) * 10000;
    animateScoreCountUp(totalScore, maxPts);

    const playedRounds = roundHistory.filter(r => !r.skipped);
    const avgDist = playedRounds.length
      ? Math.round(playedRounds.reduce((acc, r) => acc + r.distMeters, 0) / playedRounds.length)
      : 0;
    const avgLabel = avgDist >= 1000 ? `${(avgDist / 1000).toFixed(2)} km` : `${avgDist} m`;
    if (summaryMetaLine) {
      summaryMetaLine.textContent = `Rounds: ${roundHistory.length}  |  Time: ${formatTimer(elapsedSec)}${playedRounds.length ? '  |  Avg Distance: ' + avgLabel : ''}`;
    }

    if (summaryBreakdownEl) {
      if (!roundHistory.length) {
        summaryBreakdownEl.innerHTML = '';
      } else {
        summaryBreakdownEl.innerHTML = roundHistory.map((r, idx) => {
          const dLabel = r.skipped
            ? 'Skipped'
            : (r.distMeters >= 1000 ? `${(r.distMeters / 1000).toFixed(2)} km` : `${r.distMeters} m`);
          const pLabel = r.skipped ? '0 pts' : `+${Number(r.pts || 0).toLocaleString()} pts`;
          return `<div class="geo-sb-row"><span class="geo-sb-round">Round ${idx + 1}</span><span class="geo-sb-dist">${escapeHtml(dLabel)}</span><span class="geo-sb-pts">${pLabel}</span></div>`;
        }).join('');
      }
    }

    if (currentUser && roundHistory.length > 0) {
      if (summaryAuthNote) {
        summaryAuthNote.innerHTML = 'Saving your score to the Global Leaderboard...';
      }
      try {
        const res = await fetch('/api/guesser?action=submit_score', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: currentMode,
            score: totalScore,
            rounds: roundHistory.length,
            avgDistanceM: avgDist,
            elapsedSec
          })
        });
        const data = await res.json();
        if (data && data.ok) {
          if (summaryAuthNote) {
            summaryAuthNote.innerHTML = data.alreadySubmitted
              ? `Your first Daily run today (${Number(data.savedScore).toLocaleString()} pts) is locked on the Global Leaderboard for <a href="/profile?u=${encodeURIComponent(currentUser.username)}" style="color:#34d399;font-weight:700;">@${escapeHtml(currentUser.username)}</a>.`
              : `Saved to the Global Leaderboard as <a href="/profile?u=${encodeURIComponent(currentUser.username)}" style="color:#34d399;font-weight:700;">@${escapeHtml(currentUser.username)}</a>.`;
          }
          loadLeaderboard(true);
        }
      } catch (e) {}
    } else if (summaryAuthNote) {
      summaryAuthNote.innerHTML = `<a href="/login" style="color:#ffffff;text-decoration:underline;">Log in or create a free account</a> to rank on the Global Leaderboard.`;
    }
  }

  function buildShareText() {
    const dayKey = getUtcDayKey();
    const roundsCount = Math.max(1, roundHistory.length);
    const maxPts = (currentMode === 'daily' ? sessionSpots.length : roundsCount) * 10000;
    const modeLabel = currentMode === 'daily' ? `Daily (${dayKey})` : `Endless (${roundHistory.length} rounds)`;
    return `GTA 6 Guesser ${modeLabel} - ${totalScore.toLocaleString()} / ${maxPts.toLocaleString()} pts in ${formatTimer(elapsedSec)}. Can you beat my score on Leonida? https://vicecityhub.eu/guesser`;
  }

  function getActiveUsernameLower() {
    if (currentUser && currentUser.username) return String(currentUser.username).toLowerCase();
    try {
      const cached = JSON.parse(localStorage.getItem('vicecityhub_user') || 'null');
      if (cached && cached.username) return String(cached.username).toLowerCase();
    } catch (e) {}
    return '';
  }

  function renderMyRankBanner(rows, statFn) {
    if (!lbMyRankEl) return;
    const myU = getActiveUsernameLower();
    if (!myU) {
      lbMyRankEl.style.display = 'none';
      return;
    }
    const idx = rows.findIndex(r => String(r.username || '').toLowerCase() === myU);
    lbMyRankEl.style.display = 'flex';
    if (idx === -1) {
      lbMyRankEl.innerHTML = `<div class="geo-lb-my-rank-left"><i class="fa-solid fa-ranking-star" style="color:#ff5ca1;"></i><span>Your Rank: <span class="geo-lb-my-rank-num">Unranked</span></span><span style="color:#cbd5e1;font-weight:600;font-size:0.82rem;">Play this mode to get on the board!</span></div>`;
      return;
    }
    const row = rows[idx];
    const statText = statFn ? statFn(row) : '';
    lbMyRankEl.innerHTML = `
      <div class="geo-lb-my-rank-left">
        <i class="fa-solid fa-ranking-star" style="color:#ff5ca1;"></i>
        <span>Your Rank: <span class="geo-lb-my-rank-num">#${idx + 1}</span> <span style="color:#94a3b8;font-weight:600;">of ${rows.length.toLocaleString()}</span></span>
        ${statText ? `<span style="color:#64748b;">&bull;</span><span class="geo-lb-my-rank-stat">${statText}</span>` : ''}
      </div>
      <button type="button" class="geo-lb-jump-btn" id="geo-lb-jump-me"><i class="fa-solid fa-crosshairs"></i> Find Me</button>
    `;
    const jumpBtn = document.getElementById('geo-lb-jump-me');
    if (jumpBtn) {
      jumpBtn.addEventListener('click', () => {
        const meRow = document.getElementById('geo-lb-me-row');
        if (meRow) meRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }

  function renderLeaderboard() {
    if (!lbBody || !lbHead) return;
    if (contribCallout) {
      contribCallout.style.display = activeLbTab === 'contributors' ? 'flex' : 'none';
    }
    const myU = getActiveUsernameLower();
    if (activeLbTab === 'daily') {
      lbHead.innerHTML = '<tr><th>#</th><th>Player</th><th>Daily Score</th><th>Avg Distance</th></tr>';
      const rows = leaderboardData.daily || [];
      renderMyRankBanner(rows, r => `${Number(r.score).toLocaleString()} pts`);
      if (!rows.length) {
        lbBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#8b949e;padding:20px;">No Daily scores yet today. Complete the 5-round Daily Challenge to claim #1!</td></tr>';
        return;
      }
      lbBody.innerHTML = rows.map((r, idx) => {
        const isMe = myU && String(r.username || '').toLowerCase() === myU;
        const avgDistNum = Number(r.avgDistanceM);
        const safeAvgDist = Number.isFinite(avgDistNum) && avgDistNum >= 0 ? avgDistNum : 0;
        const avgDistLabel = safeAvgDist >= 1000 ? `${(safeAvgDist / 1000).toFixed(2)} km` : `${Math.round(safeAvgDist)} m`;
        return `
        <tr${isMe ? ' class="geo-lb-row-me" id="geo-lb-me-row"' : ''}>
          <td style="font-weight:800;color:${isMe ? '#ff5ca1' : (idx === 0 ? '#fbbf24' : '#8b949e')};">#${idx + 1}</td>
          <td>
            <a class="geo-lb-user-link" href="/profile?u=${encodeURIComponent(r.username)}">
              <img class="geo-lb-avatar" src="${escapeHtml(safeAvatarSrc(r.avatarUrl))}" alt="${escapeHtml(r.username)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
              <span>@${escapeHtml(r.username)}</span>${isMe ? '<span class="geo-lb-you-pill">YOU</span>' : ''}
            </a>
          </td>
          <td style="font-weight:800;color:#34d399;">${Number(r.score).toLocaleString()} pts</td>
          <td style="color:#c9d1d9;">${avgDistLabel}</td>
        </tr>`;
      }).join('');
    } else if (activeLbTab === 'endless') {
      lbHead.innerHTML = '<tr><th>#</th><th>Player</th><th>Best Endless</th><th>Rounds</th></tr>';
      const rows = leaderboardData.endless || [];
      renderMyRankBanner(rows, r => `${Number(r.score).toLocaleString()} pts (${Number(r.rounds || 0)} rounds)`);
      if (!rows.length) {
        lbBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#8b949e;padding:20px;">No Endless runs recorded yet. Play Endless Mode to set the first record!</td></tr>';
        return;
      }
      lbBody.innerHTML = rows.map((r, idx) => {
        const isMe = myU && String(r.username || '').toLowerCase() === myU;
        return `
        <tr${isMe ? ' class="geo-lb-row-me" id="geo-lb-me-row"' : ''}>
          <td style="font-weight:800;color:${isMe ? '#ff5ca1' : (idx === 0 ? '#fbbf24' : '#8b949e')};">#${idx + 1}</td>
          <td>
            <a class="geo-lb-user-link" href="/profile?u=${encodeURIComponent(r.username)}">
              <img class="geo-lb-avatar" src="${escapeHtml(safeAvatarSrc(r.avatarUrl))}" alt="${escapeHtml(r.username)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
              <span>@${escapeHtml(r.username)}</span>${isMe ? '<span class="geo-lb-you-pill">YOU</span>' : ''}
            </a>
          </td>
          <td style="font-weight:800;color:#34d399;">${Number(r.score).toLocaleString()} pts</td>
          <td style="color:#c9d1d9;">${Number(r.rounds || 0)} rounds</td>
        </tr>`;
      }).join('');
    } else if (activeLbTab === 'alltime') {
      lbHead.innerHTML = '<tr><th>#</th><th>Player</th><th>Total Points</th><th>Rounds Played</th></tr>';
      const rows = leaderboardData.allTime || [];
      renderMyRankBanner(rows, r => `${Number(r.totalScore || r.bestScore || 0).toLocaleString()} pts`);
      if (!rows.length) {
        lbBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#8b949e;padding:20px;">No all-time scores recorded yet.</td></tr>';
        return;
      }
      lbBody.innerHTML = rows.map((r, idx) => {
        const isMe = myU && String(r.username || '').toLowerCase() === myU;
        return `
        <tr${isMe ? ' class="geo-lb-row-me" id="geo-lb-me-row"' : ''}>
          <td style="font-weight:800;color:${isMe ? '#ff5ca1' : (idx === 0 ? '#fbbf24' : '#8b949e')};">#${idx + 1}</td>
          <td>
            <a class="geo-lb-user-link" href="/profile?u=${encodeURIComponent(r.username)}">
              <img class="geo-lb-avatar" src="${escapeHtml(safeAvatarSrc(r.avatarUrl))}" alt="${escapeHtml(r.username)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
              <span>@${escapeHtml(r.username)}</span>${isMe ? '<span class="geo-lb-you-pill">YOU</span>' : ''}
            </a>
          </td>
          <td style="font-weight:800;color:#34d399;">${Number(r.totalScore || r.bestScore || 0).toLocaleString()} pts</td>
          <td style="color:#c9d1d9;">${Number(r.totalRounds || (r.gamesPlayed * 5) || 0).toLocaleString()} rounds</td>
        </tr>`;
      }).join('');
    } else {
      lbHead.innerHTML = '<tr><th>#</th><th>Contributor</th><th>Approved Spots</th><th>Profile</th></tr>';
      const rows = leaderboardData.contributors || [];
      renderMyRankBanner(rows, r => {
        const cnt = Number(r.spotsCount);
        const safeCnt = Number.isFinite(cnt) && cnt >= 0 ? Math.round(cnt) : 0;
        return `${safeCnt} spots`;
      });
      if (!rows.length) {
        lbBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#8b949e;padding:20px;">No community spots approved yet. Submit a GTA 6 screenshot to be featured!</td></tr>';
        return;
      }
      lbBody.innerHTML = rows.map((r, idx) => {
        const isMe = myU && String(r.username || '').toLowerCase() === myU;
        const cnt = Number(r.spotsCount);
        const safeSpotsCount = Number.isFinite(cnt) && cnt >= 0 ? Math.round(cnt) : 0;
        return `
        <tr${isMe ? ' class="geo-lb-row-me" id="geo-lb-me-row"' : ''}>
          <td style="font-weight:800;color:${isMe ? '#ff5ca1' : (idx === 0 ? '#fbbf24' : '#8b949e')};">#${idx + 1}</td>
          <td>
            <a class="geo-lb-user-link" href="/profile?u=${encodeURIComponent(r.username)}">
              <img class="geo-lb-avatar" src="${escapeHtml(safeAvatarSrc(r.avatarUrl))}" alt="${escapeHtml(r.username)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
              <span>@${escapeHtml(r.username)}</span>${isMe ? '<span class="geo-lb-you-pill">YOU</span>' : ''}
            </a>
          </td>
          <td style="font-weight:800;color:#38bdf8;">${safeSpotsCount} spots</td>
          <td><a href="/profile?u=${encodeURIComponent(r.username)}" style="color:#ff2a85;font-weight:700;text-decoration:none;">View Profile &rarr;</a></td>
        </tr>`;
      }).join('');
    }
  }

  if (lbBody) {
    lbBody.addEventListener('error', (e) => {
      const img = e.target;
      if (img && img.tagName === 'IMG' && !img.dataset.fbApplied) {
        img.dataset.fbApplied = '1';
        img.src = '/assets/brand/favicon-64x64.webp';
      }
    }, true);
  }

  async function loadLeaderboard(forceRefresh = false) {
    const cacheKey = 'vch_guesser_lb_v4';
    if (!forceRefresh) {
      try {
        const raw = sessionStorage.getItem(cacheKey);
        if (raw) {
          const cached = JSON.parse(raw);
          if (cached && cached.ts && Date.now() - cached.ts < 30000 && cached.data) {
            leaderboardData = cached.data;
            renderLeaderboard();
            return;
          }
        }
      } catch (e) {}
    }
    try {
      const lbUrl = forceRefresh ? `/api/guesser?action=leaderboard&_r=${Date.now()}` : '/api/guesser?action=leaderboard';
      const res = await fetch(lbUrl, forceRefresh ? { cache: 'no-store' } : {});
      if (res.ok) {
        leaderboardData = await res.json();
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data: leaderboardData }));
        } catch (e) {}
        renderLeaderboard();
      }
    } catch (e) {}
  }

  async function loadCurrentUser() {
    let mayBeSignedIn = false;
    try {
      mayBeSignedIn = /(?:^|;\s*)vch_auth=1(?:;|$)/.test(document.cookie || '') || Boolean(localStorage.getItem('vicecityhub_user'));
    } catch (e) {}
    if (!mayBeSignedIn) return;
    try {
      const res = await fetch('/api/auth?action=me', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        if (data && data.authenticated && data.user) {
          currentUser = data.user;
          if (authBoxEl) {
            authBoxEl.innerHTML = `
              <h2 style="color:#ff5ca1;"><i class="fa-solid fa-circle-check"></i> Ranked as @${escapeHtml(currentUser.username)}</h2>
              <p>Your Daily Challenge scores and approved spots are linked directly to your public ViceCityHub profile.</p>
              <div class="geo-auth-stack">
                <button type="button" class="geo-auth-btn-primary" id="geo-auth-play-now" style="border:none;cursor:pointer;font-family:inherit;">
                  <i class="fa-solid fa-play"></i> Play Ranked Daily
                </button>
                <a href="/profile?u=${encodeURIComponent(currentUser.username)}" class="geo-auth-btn-secondary">
                  <i class="fa-solid fa-user"></i> View My Profile
                </a>
              </div>
              <div class="geo-auth-note">Current Daily Streak: ${getDailyStreak()} days</div>
            `;
            const authPlayBtn = document.getElementById('geo-auth-play-now');
            if (authPlayBtn) authPlayBtn.addEventListener('click', () => startMode('daily'));
          }
          renderLeaderboard();
        }
      }
    } catch (e) {}
  }

  async function loadAllSpots() {
    const merged = [];
    const seen = new Set();
    try {
      const staticRes = await fetch('assets/data/guesser.json?v=3.1');
      if (staticRes.ok) {
        const staticData = await staticRes.json();
        (staticData.spots || []).forEach(s => {
          if (s && s.id && !seen.has(s.id)) {
            seen.add(s.id);
            merged.push(s);
          }
        });
      }
    } catch (e) {}

    const spotsCacheKey = 'vch_guesser_spots_v4';
    let apiSpots = null;
    try {
      const raw = localStorage.getItem(spotsCacheKey);
      if (raw) {
        const cached = JSON.parse(raw);
        if (cached && cached.ts && Date.now() - cached.ts < 1800000 && Array.isArray(cached.spots)) {
          apiSpots = cached.spots;
        }
      }
    } catch (e) {}

    if (apiSpots) {
      apiSpots.forEach(s => {
        if (s && s.id && !seen.has(s.id)) {
          seen.add(s.id);
          merged.push(s);
        }
      });
    } else {
      try {
        const apiRes = await fetch('/api/guesser?action=spots');
        if (apiRes.ok) {
          const apiData = await apiRes.json();
          const list = apiData.spots || [];
          try {
            localStorage.setItem(spotsCacheKey, JSON.stringify({ ts: Date.now(), spots: list }));
          } catch (e) {}
          list.forEach(s => {
            if (s && s.id && !seen.has(s.id)) {
              seen.add(s.id);
              merged.push(s);
            }
          });
        }
      } catch (e) {}
    }

    allSpots = merged;
    if (hudSpots) hudSpots.textContent = String(allSpots.length);
  }

  function normalizeVidTime(t) {
    if (!vidDuration) return 0;
    if (vidDualRing) {
      const half = vidDuration * 0.5;
      const minT = vidRing === 0 ? 0.04 : (half + 0.08);
      const maxT = vidRing === 0 ? Math.max(minT + 0.2, half - 0.15) : Math.max(minT + 0.2, vidDuration - 0.08);
      const span = maxT - minT;
      let offset = (t - minT) % span;
      if (offset < 0) offset += span;
      vidYaw = offset / span;
      return minT + offset;
    }
    const minT = 0.02;
    const maxT = Math.max(minT + 0.1, vidDuration - 0.04);
    const span = maxT - minT;
    let offset = (t - minT) % span;
    if (offset < 0) offset += span;
    return minT + offset;
  }

  function setDualRingLevel(nextRing) {
    if (!vidDualRing || !vidDuration) return;
    const clamped = nextRing ? 1 : 0;
    if (clamped === vidRing) return;
    vidRing = clamped;
    const half = vidDuration * 0.5;
    const minT = vidRing === 0 ? 0.04 : (half + 0.08);
    const maxT = vidRing === 0 ? Math.max(minT + 0.2, half - 0.15) : Math.max(minT + 0.2, vidDuration - 0.08);
    vidTime = minT + vidYaw * (maxT - minT);
    vidVel = 0;
    ensureVideoLoop();
  }

  function flushVideoSeek(forceNow) {
    if (!video360El || !vidDuration) return;
    vidTime = normalizeVidTime(vidTime);
    const now = performance.now();
    const minInterval = isFirefox ? 32 : (isTouchDevice ? 22 : 16);
    const stuckSeeking = video360El.seeking && vidSeekStartMs > 0 && (now - vidSeekStartMs > 220);
    if (!forceNow && video360El.seeking && !stuckSeeking) return;
    if (!forceNow && (now - vidLastSeekMs) < minInterval) return;
    const diff = Math.abs(vidTime - vidAppliedTime);
    if (forceNow || diff > 0.012) {
      vidAppliedTime = vidTime;
      vidLastSeekMs = now;
      vidSeekStartMs = now;
      video360El.currentTime = vidTime;
    }
  }

  function revealStageVideo() {
    if (!video360El) return;
    video360El.removeAttribute('poster');
    video360El.classList.add('is-ready');
    if (stageLoaderEl) stageLoaderEl.classList.add('is-hidden');
  }

  if (video360El) {
    video360El.addEventListener('seeked', () => {
      vidSeekStartMs = 0;
      revealStageVideo();
      if (vidDuration && Math.abs(vidTime - vidAppliedTime) > 0.012) {
        ensureVideoLoop();
      }
    });
    video360El.addEventListener('loadeddata', revealStageVideo);
    video360El.addEventListener('canplay', revealStageVideo);
    video360El.addEventListener('playing', revealStageVideo);
    video360El.addEventListener('error', () => {
      if (currentSpotDirectUrl && video360El.src && video360El.src.startsWith('blob:')) {
        video360El.src = currentSpotDirectUrl;
        video360El.load();
      }
    });
  }

  function tickVideoLoop() {
    if (!vidDuration || !videoWrapEl || videoWrapEl.style.display === 'none') {
      vidRaf = null;
      return;
    }
    if (!vidDragging && Math.abs(vidVel) > 0.0005) {
      vidTime = normalizeVidTime(vidTime + vidVel);
      vidVel *= 0.90;
    } else if (!vidDragging) {
      vidVel = 0;
    }
    flushVideoSeek(false);
    if (vidDragging || Math.abs(vidVel) > 0.0005 || Math.abs(vidTime - vidAppliedTime) > 0.012) {
      vidRaf = requestAnimationFrame(tickVideoLoop);
    } else {
      vidRaf = null;
    }
  }

  function ensureVideoLoop() {
    if (!vidRaf) vidRaf = requestAnimationFrame(tickVideoLoop);
  }

  function initStreetView(spot) {
    destroyPano();
    const resolvedVideo = getSpotVideoUrl(spot);
    if (resolvedVideo && videoWrapEl && video360El) {
      if (panoViewerEl) panoViewerEl.style.display = 'none';
      if (singleImgEl) singleImgEl.style.display = 'none';
      videoWrapEl.style.display = 'block';
      video360El.classList.remove('is-ready');
      video360El.removeAttribute('poster');
      if (stageLoaderEl) stageLoaderEl.classList.remove('is-hidden');
      vidDuration = 0;
      vidDualRing = Boolean(spot.dualRing);
      vidRing = 0;
      vidYaw = 0;
      vidPitchAcc = 0;
      vidTime = 0.04;
      vidAppliedTime = -1;
      vidZoom = 1;
      vidOriginX = 50;
      vidOriginY = 50;
      vidVel = 0;
      video360El.style.transformOrigin = '50% 50%';
      video360El.style.transform = 'scale(1)';
      video360El.muted = true;
      video360El.playsInline = true;
      video360El.setAttribute('playsinline', '');
      video360El.setAttribute('webkit-playsinline', 'true');
      video360El.preload = 'auto';
      currentSpotDirectUrl = resolvedVideo;
      video360El.onloadedmetadata = () => {
        vidDuration = video360El.duration || 4;
        vidTime = vidDuration * 0.5;
        vidAppliedTime = -1;
        const p = video360El.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            video360El.pause();
            flushVideoSeek(true);
            revealStageVideo();
          }).catch(() => {
            video360El.pause();
            flushVideoSeek(true);
            revealStageVideo();
          });
        } else {
          video360El.pause();
          flushVideoSeek(true);
          revealStageVideo();
        }
      };
      const blobUrl = isInAppOrIOS ? '' : preloadedBlobs.get(resolvedVideo);
      video360El.src = blobUrl || resolvedVideo;
      video360El.load();
      return;
    }
    const safeCube = Array.isArray(spot.cubeMap) && spot.cubeMap.length === 6
      ? spot.cubeMap.map(u => safeSpotMediaUrl(u)).filter(Boolean)
      : [];
    const hasCube = safeCube.length === 6 && typeof window.pannellum !== 'undefined';
    if (hasCube && panoViewerEl) {
      if (singleImgEl) singleImgEl.style.display = 'none';
      panoViewerEl.style.display = 'block';
      panoInstance = window.pannellum.viewer('geo-pano-viewer', {
        type: 'cubemap',
        cubeMap: safeCube.map(u => `${u}?v=2`),
        autoLoad: true,
        showControls: true,
        showZoomCtrl: true,
        showFullscreenCtrl: false,
        compass: true,
        hfov: 92,
        minHfov: 40,
        maxHfov: 108,
        pitch: 0,
        minPitch: -26,
        maxPitch: 32,
        yaw: 0,
        friction: 0.14
      });
    } else if (singleImgEl) {
      if (panoViewerEl) panoViewerEl.style.display = 'none';
      singleImgEl.style.display = 'block';
      singleImgEl.src = safeSpotMediaUrl(spot.imageUrl || (Array.isArray(spot.views) ? spot.views[0] : '') || '');
    }
  }

  if (videoWrapEl && video360El) {
    videoWrapEl.addEventListener('pointerdown', (e) => {
      if (video360El.readyState < 2) {
        const up = video360El.play();
        if (up && typeof up.then === 'function') {
          up.then(() => { video360El.pause(); revealStageVideo(); }).catch(() => {});
        }
      }
      if (!vidDuration || vidDragging) return;
      vidDragging = true;
      vidPointerId = e.pointerId;
      vidVel = 0;
      vidLastX = e.clientX;
      vidLastY = e.clientY;
      vidPitchAcc = 0;
      videoWrapEl.classList.add('dragging');
      try { videoWrapEl.setPointerCapture(e.pointerId); } catch (err) {}
      ensureVideoLoop();
    });

    videoWrapEl.addEventListener('pointermove', (e) => {
      if (!vidDragging || e.pointerId !== vidPointerId || !vidDuration) return;
      const dx = e.clientX - vidLastX;
      const dy = e.clientY - vidLastY;
      vidLastX = e.clientX;
      vidLastY = e.clientY;
      if (vidDualRing) {
        vidPitchAcc += dy;
        if (vidPitchAcc > 55 && vidRing === 0) {
          vidPitchAcc = 0;
          setDualRingLevel(1);
        } else if (vidPitchAcc < -55 && vidRing === 1) {
          vidPitchAcc = 0;
          setDualRingLevel(0);
        }
      }
      const w = videoWrapEl.clientWidth || 1000;
      const ringDur = vidDualRing ? (vidDuration * 0.5) : vidDuration;
      const sens = (e.pointerType === 'touch' || w < 768) ? 1.55 : 1.35;
      const deltaT = -(dx / w) * ringDur * sens;
      vidTime = normalizeVidTime(vidTime + deltaT);
      vidVel = vidVel * 0.45 + deltaT * 0.55;
      ensureVideoLoop();
    });

    const endVidDrag = (e) => {
      if (!vidDragging || (e && e.pointerId !== undefined && e.pointerId !== vidPointerId)) return;
      vidDragging = false;
      vidPointerId = null;
      videoWrapEl.classList.remove('dragging');
      ensureVideoLoop();
    };

    videoWrapEl.addEventListener('pointerup', endVidDrag);
    videoWrapEl.addEventListener('pointercancel', endVidDrag);
    videoWrapEl.addEventListener('lostpointercapture', endVidDrag);
    window.addEventListener('blur', () => endVidDrag(null));

    videoWrapEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = videoWrapEl.getBoundingClientRect();
      const targetX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
      const targetY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
      const nextZoom = Math.max(1, Math.min(2.6, vidZoom * (e.deltaY < 0 ? 1.15 : 0.87)));
      if (nextZoom <= 1.02) {
        vidZoom = 1;
        vidOriginX = 50;
        vidOriginY = 50;
      } else {
        if (e.deltaY < 0) {
          vidOriginX = vidZoom === 1 ? targetX : (vidOriginX * 0.72 + targetX * 0.28);
          vidOriginY = vidZoom === 1 ? targetY : (vidOriginY * 0.72 + targetY * 0.28);
        }
        vidZoom = nextZoom;
      }
      video360El.style.transformOrigin = `${vidOriginX.toFixed(1)}% ${vidOriginY.toFixed(1)}%`;
      video360El.style.transform = `scale(${vidZoom.toFixed(3)})`;
    }, { passive: false });
  }

  function applyViewZoom(nextZoom) {
    if (!video360El) return;
    const clamped = Math.max(1, Math.min(2.6, nextZoom));
    if (clamped <= 1.02) {
      vidZoom = 1;
      vidOriginX = 50;
      vidOriginY = 50;
    } else {
      vidZoom = clamped;
    }
    video360El.style.transformOrigin = `${vidOriginX.toFixed(1)}% ${vidOriginY.toFixed(1)}%`;
    video360El.style.transform = `scale(${vidZoom.toFixed(3)})`;
  }

  if (btnViewZoomIn) btnViewZoomIn.addEventListener('click', () => applyViewZoom(vidZoom * 1.3));
  if (btnViewZoomOut) btnViewZoomOut.addEventListener('click', () => applyViewZoom(vidZoom / 1.3));

  window.addEventListener('pagehide', () => {
    if (!mpRoomCode || !mpPlayerId || !mpPlayerToken) return;
    try {
      const payload = JSON.stringify({
        roomCode: mpRoomCode,
        playerId: mpPlayerId,
        playerToken: mpPlayerToken
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/guesser-room?action=leave', new Blob([payload], { type: 'application/json' }));
      }
    } catch (e) {}
  });

  document.addEventListener('keydown', (e) => {
    if (!vidDuration || !videoWrapEl || videoWrapEl.style.display === 'none') return;
    if (e.key === 'ArrowLeft') {
      vidVel = -(vidDualRing ? vidDuration * 0.5 : vidDuration) * 0.016;
      ensureVideoLoop();
    } else if (e.key === 'ArrowRight') {
      vidVel = (vidDualRing ? vidDuration * 0.5 : vidDuration) * 0.016;
      ensureVideoLoop();
    } else if (e.key === 'ArrowUp' && vidDualRing) {
      setDualRingLevel(1);
    } else if (e.key === 'ArrowDown' && vidDualRing) {
      setDualRingLevel(0);
    }
  });

  if (btnSkipRound) {
    btnSkipRound.addEventListener('click', () => {
      if (!sessionSpots.length) return;
      roundHistory.push({ title: '', region: '', pts: 0, distMeters: 0, skipped: true });
      roundIndex += 1;
      loadRound();
    });
  }

  if (btnEndGame) {
    btnEndGame.addEventListener('click', () => {
      finishDailyGame(true);
    });
  }

  if (outContinueBtn) {
    outContinueBtn.addEventListener('click', () => {
      clearOutLevelsTimer();
      if (outOverlay) outOverlay.classList.remove('visible');
      finishDailyGame(false);
    });
  }

  if (btnPlayAgain) {
    btnPlayAgain.addEventListener('click', () => {
      startMode(currentMode);
    });
  }

  if (hintBtn) {
    hintBtn.addEventListener('click', () => {
      const spot = sessionSpots[roundIndex];
      if (!spot || hintUsed || roundLocked) return;
      hintUsed = true;
      hintBtn.disabled = true;
      const extra = spot.hint ? ` - ${spot.hint}` : '';
      if (hintText) {
        hintText.textContent = `Region: ${spot.region}${extra}`;
        hintText.classList.add('visible');
      }
    });
  }

  function toggleFullscreenMap(forceState) {
    if (!minimapDock) return;
    const next = typeof forceState === 'boolean' ? forceState : !minimapDock.classList.contains('fullscreen');
    minimapDock.classList.toggle('fullscreen', next);
    if (btnMapFullscreen) {
      btnMapFullscreen.classList.toggle('active', next);
      btnMapFullscreen.innerHTML = next ? '<i class="fa-solid fa-compress"></i>' : '<i class="fa-solid fa-expand"></i>';
    }
    setTimeout(() => {
      initLeafletMap();
      if (leafletMap) {
        syncLeafletBoundsAndZoom(next && !currentGuess);
      }
    }, 60);
  }

  if (btnMapFullscreen) btnMapFullscreen.addEventListener('click', () => toggleFullscreenMap());
  if (btnMobileMap) btnMobileMap.addEventListener('click', () => toggleFullscreenMap(true));
  if (btnBackToPhoto) btnBackToPhoto.addEventListener('click', () => toggleFullscreenMap(false));
  function applyViewZoom(nextZoom) {
    if (!video360El) return;
    const clamped = Math.max(1, Math.min(2.6, nextZoom));
    if (clamped <= 1.02) {
      vidZoom = 1;
      vidOriginX = 50;
      vidOriginY = 50;
    } else {
      vidZoom = clamped;
    }
    video360El.style.transformOrigin = `${vidOriginX.toFixed(1)}% ${vidOriginY.toFixed(1)}%`;
    video360El.style.transform = `scale(${vidZoom.toFixed(3)})`;
  }

  if (btnViewZoomIn) btnViewZoomIn.addEventListener('click', () => applyViewZoom(vidZoom * 1.3));
  if (btnViewZoomOut) btnViewZoomOut.addEventListener('click', () => applyViewZoom(vidZoom / 1.3));

  window.addEventListener('pagehide', () => {
    if (!mpRoomCode || !mpPlayerId || !mpPlayerToken) return;
    try {
      const payload = JSON.stringify({
        roomCode: mpRoomCode,
        playerId: mpPlayerId,
        playerToken: mpPlayerToken
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/guesser-room?action=leave', new Blob([payload], { type: 'application/json' }));
      }
    } catch (e) {}
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && minimapDock && minimapDock.classList.contains('fullscreen')) {
      toggleFullscreenMap(false);
    }
  });

  if (btnMapPinSize && minimapDock) {
    btnMapPinSize.addEventListener('click', () => {
      const active = btnMapPinSize.classList.toggle('active');
      minimapDock.classList.toggle('expanded', active);
    });
  }
  if (btnZoomIn) btnZoomIn.addEventListener('click', () => { initLeafletMap(); if (leafletMap) leafletMap.zoomIn(0.75); });
  if (btnZoomOut) btnZoomOut.addEventListener('click', () => { initLeafletMap(); if (leafletMap) leafletMap.zoomOut(0.75); });
  if (btnZoomReset) btnZoomReset.addEventListener('click', resetMapView);

  if (guessBtn) {
    guessBtn.addEventListener('click', () => {
      if (!roundLocked) {
        submitGuess();
      } else {
        roundIndex += 1;
        loadRound();
      }
    });
  }

  if (btnDaily) btnDaily.addEventListener('click', () => startMode('daily'));
  if (btnEndless) btnEndless.addEventListener('click', () => startMode('endless'));
  if (btnBackMenu) btnBackMenu.addEventListener('click', backToMenu);
  if (btnPlayEndless) btnPlayEndless.addEventListener('click', () => startMode('endless'));

  if (btnShareCopy) {
    btnShareCopy.addEventListener('click', () => {
      const txt = buildShareText();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => {
          btnShareCopy.textContent = 'Copied to Clipboard!';
          setTimeout(() => { btnShareCopy.textContent = 'Copy Score for Discord'; }, 2000);
        });
      } else {
        prompt('Copy your score:', txt);
      }
    });
  }

  if (btnShareX) {
    btnShareX.addEventListener('click', () => {
      const txt = buildShareText();
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(txt)}`, '_blank', 'noopener,noreferrer');
    });
  }

  const btnShareCard = document.getElementById('geo-share-card');
  function renderAndDownloadGuesserCard() {
    const scoreText = (document.getElementById('geo-summary-score')?.textContent || '0 / 50,000').replace(/\s+/g, ' ').trim();
    const modeLabel = (document.getElementById('geo-summary-label')?.textContent || 'GTA 6 Guesser Complete').trim();
    const metaLine = (document.getElementById('geo-summary-meta-line')?.textContent || '').trim();
    const playerTag = currentUser && currentUser.username ? `@${currentUser.username}` : 'Guest Player';

    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, 1200, 630);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, 1128, 558);

    const grad = ctx.createLinearGradient(36, 36, 1164, 36);
    grad.addColorStop(0, '#ff2a85');
    grad.addColorStop(1, '#38bdf8');
    ctx.fillStyle = grad;
    ctx.fillRect(36, 36, 1128, 7);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('VICECITYHUB.EU  |  GTA 6 360 GUESSER RESULT', 74, 102);

    ctx.fillStyle = '#ff5ca1';
    ctx.font = '800 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(modeLabel.toUpperCase().slice(0, 48), 74, 152);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 108px system-ui, -apple-system, sans-serif';
    ctx.fillText(scoreText.slice(0, 22), 72, 276);

    ctx.fillStyle = '#4ade80';
    ctx.font = '700 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(metaLine.slice(0, 68), 74, 336);

    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fillRect(72, 376, 1056, 104);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeRect(72, 376, 1056, 104);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillText('PLAYER', 100, 414);
    ctx.fillText('CHALLENGE LINK', 480, 414);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(playerTag.slice(0, 28), 100, 452);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('https://vicecityhub.eu/guesser', 480, 452);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('Can you beat this Leonida score? Play free at vicecityhub.eu/guesser', 74, 548);

    const a = document.createElement('a');
    a.download = 'gta6-guesser-score-vicecityhub.png';
    a.href = canvas.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  if (btnShareCard) {
    btnShareCard.addEventListener('click', () => {
      renderAndDownloadGuesserCard();
      btnShareCard.textContent = 'Card Saved!';
      setTimeout(() => {
        btnShareCard.textContent = '';
        const ic = document.createElement('i');
        ic.className = 'fa-solid fa-image';
        btnShareCard.appendChild(ic);
        btnShareCard.appendChild(document.createTextNode(' Share Result Card'));
      }, 1800);
    });
  }

  lbTabs.forEach(btn => {
    btn.addEventListener('click', () => {
      activeLbTab = btn.getAttribute('data-lb-tab') || 'alltime';
      lbTabs.forEach(b => b.classList.toggle('active', b === btn));
      renderLeaderboard();
    });
  });

  function openSubmitModal() {
    if (!currentUser) {
      window.location.href = '/login';
      return;
    }
    if (submitModal) submitModal.classList.add('active');
  }

  function closeSubmitModal() {
    if (submitModal) submitModal.classList.remove('active');
  }

  if (btnLandingSubmit) btnLandingSubmit.addEventListener('click', openSubmitModal);

  const sponsorModal = document.getElementById('geo-sponsor-modal');
  const btnCloseSponsor = document.getElementById('geo-close-sponsor');

  function openSponsorModal() {
    if (sponsorModal) sponsorModal.classList.add('active');
  }

  function closeSponsorModal() {
    if (sponsorModal) sponsorModal.classList.remove('active');
  }

  document.querySelectorAll('[data-open-sponsor="true"]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      openSponsorModal();
    });
  });

  if (btnCloseSponsor) btnCloseSponsor.addEventListener('click', closeSponsorModal);
  if (sponsorModal) {
    sponsorModal.addEventListener('click', (e) => {
      if (e.target === sponsorModal) closeSponsorModal();
    });
  }

  function applyViewZoom(nextZoom) {
    if (!video360El) return;
    const clamped = Math.max(1, Math.min(2.6, nextZoom));
    if (clamped <= 1.02) {
      vidZoom = 1;
      vidOriginX = 50;
      vidOriginY = 50;
    } else {
      vidZoom = clamped;
    }
    video360El.style.transformOrigin = `${vidOriginX.toFixed(1)}% ${vidOriginY.toFixed(1)}%`;
    video360El.style.transform = `scale(${vidZoom.toFixed(3)})`;
  }

  if (btnViewZoomIn) btnViewZoomIn.addEventListener('click', () => applyViewZoom(vidZoom * 1.3));
  if (btnViewZoomOut) btnViewZoomOut.addEventListener('click', () => applyViewZoom(vidZoom / 1.3));

  window.addEventListener('pagehide', () => {
    if (!mpRoomCode || !mpPlayerId || !mpPlayerToken) return;
    try {
      const payload = JSON.stringify({
        roomCode: mpRoomCode,
        playerId: mpPlayerId,
        playerToken: mpPlayerToken
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/guesser-room?action=leave', new Blob([payload], { type: 'application/json' }));
      }
    } catch (e) {}
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sponsorModal && sponsorModal.classList.contains('active')) {
      closeSponsorModal();
    }
  });

  const fbModal = document.getElementById('geo-feedback-modal');
  const btnOpenFb = document.getElementById('geo-open-feedback');
  const btnCloseFb = document.getElementById('geo-close-feedback');
  const btnLaterFb = document.getElementById('geo-feedback-later');
  const starBtns = document.querySelectorAll('.geo-star');
  const fbNoteInput = document.getElementById('geo-feedback-note');
  const fbSubmitBtn = document.getElementById('geo-feedback-submit');
  const fbMsgEl = document.getElementById('geo-feedback-msg');
  let selectedRating = 0;

  function openFeedbackModal() {
    if (fbModal) fbModal.classList.add('active');
  }

  function closeFeedbackModal() {
    if (fbModal) fbModal.classList.remove('active');
  }

  if (btnOpenFb) btnOpenFb.addEventListener('click', openFeedbackModal);
  if (btnCloseFb) btnCloseFb.addEventListener('click', closeFeedbackModal);
  if (btnLaterFb) btnLaterFb.addEventListener('click', closeFeedbackModal);
  if (fbModal) {
    fbModal.addEventListener('click', (e) => {
      if (e.target === fbModal) closeFeedbackModal();
    });
  }

  starBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      selectedRating = parseInt(btn.getAttribute('data-star'), 10) || 0;
      starBtns.forEach(b => {
        const val = parseInt(b.getAttribute('data-star'), 10) || 0;
        b.classList.toggle('active', val <= selectedRating);
      });
      if (fbSubmitBtn) fbSubmitBtn.disabled = selectedRating < 1;
    });
  });

  if (fbSubmitBtn) {
    const fbLoadedAt = Date.now();
    fbSubmitBtn.addEventListener('click', async () => {
      if (selectedRating < 1) return;
      fbSubmitBtn.disabled = true;
      if (fbMsgEl) fbMsgEl.textContent = 'Sending feedback...';
      try {
        const res = await fetch('/api/guesser?action=submit_feedback', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rating: selectedRating,
            note: fbNoteInput ? fbNoteInput.value.trim() : '',
            website_url_hp: document.getElementById('geo-feedback-hp')?.value || '',
            form_loaded_at: fbLoadedAt
          })
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          if (fbMsgEl) fbMsgEl.textContent = 'Thanks for your feedback!';
          if (fbNoteInput) fbNoteInput.value = '';
          setTimeout(() => closeFeedbackModal(), 1200);
        } else {
          if (fbMsgEl) fbMsgEl.textContent = data.error || 'Could not send feedback.';
          fbSubmitBtn.disabled = false;
        }
      } catch (e) {
        if (fbMsgEl) fbMsgEl.textContent = 'Network error. Please try again.';
        fbSubmitBtn.disabled = false;
      }
    });
  }

  if (btnOpenSubmit) btnOpenSubmit.addEventListener('click', openSubmitModal);
  if (btnEmptySubmit) btnEmptySubmit.addEventListener('click', openSubmitModal);
  if (btnCloseSubmit) btnCloseSubmit.addEventListener('click', closeSubmitModal);
  if (submitModal) {
    submitModal.addEventListener('click', (e) => {
      if (e.target === submitModal) closeSubmitModal();
    });
  }

  async function compressAndUploadImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = async () => {
          const maxW = 1440;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/webp', 0.82);
          try {
            const res = await fetch('/api/media', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ dataUrl, mimeType: 'image/webp' })
            });
            const out = await res.json();
            if (!res.ok || !out.url) {
              reject(new Error(out.error || 'Upload failed'));
            } else {
              resolve(out.url);
            }
          } catch (err) {
            reject(err);
          }
        };
        img.onerror = () => reject(new Error('Invalid image file'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsDataURL(file);
    });
  }

  if (spotFileInput) {
    spotFileInput.addEventListener('change', async () => {
      const file = spotFileInput.files && spotFileInput.files[0];
      if (!file) return;
      if (file.size > 15 * 1024 * 1024) {
        if (spotUploadStatus) spotUploadStatus.textContent = 'Clip must be under 15 MB (5-7s MP4 or WebM).';
        return;
      }
      uploadedImageUrl = '';
      if (spotUploadStatus) spotUploadStatus.textContent = 'Uploading 360 clip...';
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Could not read video file'));
          reader.readAsDataURL(file);
        });
        const res = await fetch('/api/media', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl, mimeType: file.type || 'video/mp4' })
        });
        const out = await res.json();
        if (!res.ok || !out.url) {
          throw new Error(out.error || 'Upload failed');
        }
        uploadedImageUrl = out.url;
        if (spotPreview) {
          spotPreview.src = out.url;
          spotPreview.style.display = 'block';
        }
        if (spotUploadStatus) spotUploadStatus.textContent = '360 clip uploaded! Now click the exact pin on the map.';
      } catch (err) {
        if (spotUploadStatus) spotUploadStatus.textContent = err.message || 'Upload failed.';
      }
    });
  }

  if (spotPicker) {
    spotPicker.addEventListener('click', (e) => {
      const rect = spotPicker.getBoundingClientRect();
      const xPct = Math.round(((e.clientX - rect.left) / rect.width) * 10000) / 100;
      const yPct = Math.round(((e.clientY - rect.top) / rect.height) * 10000) / 100;
      pickerCoords = { x: xPct, y: yPct };
      if (spotPickerPin) {
        spotPickerPin.style.left = `${xPct}%`;
        spotPickerPin.style.top = `${yPct}%`;
        spotPickerPin.style.display = 'block';
      }
      if (spotPickerCoords) {
        spotPickerCoords.textContent = `Pinned at X: ${xPct.toFixed(1)}%, Y: ${yPct.toFixed(1)}%`;
      }
    });
  }

  if (spotSubmitBtn) {
    spotSubmitBtn.addEventListener('click', async () => {
      if (!uploadedImageUrl) {
        if (spotSubmitMsg) spotSubmitMsg.textContent = 'Please upload your 5-7s 360 clip first.';
        return;
      }
      if (!pickerCoords) {
        if (spotSubmitMsg) spotSubmitMsg.textContent = 'Please click the exact location on the Leonida map.';
        return;
      }

      spotSubmitBtn.disabled = true;
      if (spotSubmitMsg) spotSubmitMsg.textContent = 'Submitting clip for admin approval...';

      try {
        const res = await fetch('/api/guesser?action=submit_spot', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            region: 'Leonida',
            imageUrl: uploadedImageUrl,
            x: pickerCoords.x,
            y: pickerCoords.y
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          if (spotSubmitMsg) spotSubmitMsg.textContent = data.error || 'Submission failed.';
        } else {
          if (spotSubmitMsg) spotSubmitMsg.textContent = data.message || 'Submitted!';
          uploadedImageUrl = '';
          pickerCoords = null;
          if (spotPreview) spotPreview.style.display = 'none';
          if (spotPickerPin) spotPickerPin.style.display = 'none';
          if (data.status === 'approved') {
            loadAllSpots();
            loadLeaderboard();
          }
        }
      } catch (err) {
        if (spotSubmitMsg) spotSubmitMsg.textContent = 'Network error. Please try again.';
      } finally {
        spotSubmitBtn.disabled = false;
      }
    });
  }

  window.addEventListener('resize', () => {
    applyMapTransform();
    if (panoInstance && typeof panoInstance.resize === 'function') {
      panoInstance.resize();
    }
  });

  const mpBtnOpen = document.getElementById('geo-btn-multiplayer');
  const mpModal = document.getElementById('geo-mp-modal');
  const mpCloseBtn = document.getElementById('geo-close-mp');
  const mpEntryView = document.getElementById('geo-mp-entry');
  const mpLobbyView = document.getElementById('geo-mp-lobby');
  const mpIdentityBox = document.getElementById('geo-mp-identity-box');
  const mpGuestInput = document.getElementById('geo-mp-guest-name');
  const mpNickModal = document.getElementById('geo-mp-nick-modal');
  const mpNickClose = document.getElementById('geo-mp-nick-close');
  const mpNickCancel = document.getElementById('geo-mp-nick-cancel');
  const mpNickConfirm = document.getElementById('geo-mp-nick-confirm');
  const mpNickErr = document.getElementById('geo-mp-nick-err');
  const mpTabCreate = document.getElementById('geo-mp-tab-create');
  const mpTabJoin = document.getElementById('geo-mp-tab-join');
  const mpPanelCreate = document.getElementById('geo-mp-panel-create');
  const mpPanelJoin = document.getElementById('geo-mp-panel-join');
  const mpCreateBtn = document.getElementById('geo-mp-create-btn');
  const mpJoinBtn = document.getElementById('geo-mp-join-btn');
  const mpCodeInput = document.getElementById('geo-mp-code-input');
  const mpEntryErr = document.getElementById('geo-mp-entry-err');
  const mpLobbyCodeEl = document.getElementById('geo-mp-lobby-code');
  const mpToggleCodeBtn = document.getElementById('geo-mp-toggle-code');
  const mpCopyCodeBtn = document.getElementById('geo-mp-copy-code');
  const mpLobbyRoundsEl = document.getElementById('geo-mp-lobby-rounds');
  const mpLobbyTimerEl = document.getElementById('geo-mp-lobby-timer');
  const mpInviteUrlEl = document.getElementById('geo-mp-invite-url');
  const mpCopyInviteBtn = document.getElementById('geo-mp-copy-invite');
  const mpPlayerCountEl = document.getElementById('geo-mp-player-count');
  const mpLobbyStatusEl = document.getElementById('geo-mp-lobby-status');
  const mpRosterEl = document.getElementById('geo-mp-roster');
  const mpStartBtn = document.getElementById('geo-mp-start-btn');
  const mpLeaveBtn = document.getElementById('geo-mp-leave-btn');
  const mpLobbyErr = document.getElementById('geo-mp-lobby-err');
  const mpWaitBanner = document.getElementById('geo-mp-wait-banner');
  const mpWaitText = document.getElementById('geo-mp-wait-text');
  const mpVoteToast = document.getElementById('geo-mp-vote-toast');
  const mpRevealModal = document.getElementById('geo-mp-reveal-modal');
  const mpRevealKicker = document.getElementById('geo-mp-reveal-kicker');
  const mpRevealTimer = document.getElementById('geo-mp-reveal-timer');
  const mpRevealMapEl = document.getElementById('geo-mp-reveal-map');
  const mpScoreboardList = document.getElementById('geo-mp-scoreboard-list');
  const mpNextBtn = document.getElementById('geo-mp-next-btn');
  const mpPodiumModal = document.getElementById('geo-mp-podium-modal');
  const mpPodiumClose = document.getElementById('geo-mp-podium-close');
  const mpPodiumTop3 = document.getElementById('geo-mp-podium-top3');
  const mpPodiumList = document.getElementById('geo-mp-podium-list');
  const mpDownloadPngBtn = document.getElementById('geo-mp-download-png');
  const mpShareXBtn = document.getElementById('geo-mp-share-x');
  const mpCopyResultsBtn = document.getElementById('geo-mp-copy-results');
  const mpRematchBtn = document.getElementById('geo-mp-rematch-btn');

  let mpSelectedRounds = 5;
  let mpSelectedSec = 60;
  let mpRoomCode = '';
  let mpPlayerId = '';
  let mpPlayerToken = '';
  let mpState = null;
  let mpPollTimer = null;
  let mpCountdownTimer = null;
  let mpLoadedRoundKey = '';
  let mpRevealedRoundKey = '';
  let mpLastRenderedPlayers = [];
  let mpLastAnsweredCount = 0;
  let mpVoteToastTimer = null;
  let mpKnownQuitIds = new Set();
  let mpCodeVisible = false;
  let mpPendingAction = null;
  let mpSavedGuestNick = '';
  let mpRevealLeaflet = null;
  let mpRevealLayerGroup = null;

  function mpRenderRevealMap(state) {
    if (!mpRevealMapEl || typeof window.L === 'undefined') return;
    const spot = state.currentSpot;
    if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.y)) return;

    if (!mpRevealLeaflet) {
      const bounds = L.latLngBounds([LF_MIN_LAT, LF_MIN_LNG], [LF_MAX_LAT, LF_MAX_LNG]);
      mpRevealLeaflet = L.map(mpRevealMapEl, {
        crs: L.CRS.Simple,
        preferCanvas: true,
        minZoom: 0.2,
        maxZoom: 6,
        zoomSnap: 0.25,
        fadeAnimation: false,
        zoomControl: false,
        attributionControl: false,
        maxBounds: bounds,
        maxBoundsViscosity: 1.0
      });
      L.tileLayer(window.VCH_DISCORD_ACTIVITY ? '/api/map-tile?p=night/{z}/{z},{y},{x}.webp' : 'https://gta6.fbritoferreira.com/tiles/night/{z}/{z},{y},{x}.webp', {
        tileSize: 256,
        minZoom: -1,
        minNativeZoom: 0,
        maxNativeZoom: 5,
        maxZoom: 6,
        noWrap: true,
        bounds: L.latLngBounds([-800, 160], [-160, 832])
      }).addTo(mpRevealLeaflet);
      mpRevealLayerGroup = L.layerGroup().addTo(mpRevealLeaflet);
    }

    mpRevealLayerGroup.clearLayers();
    const actualLL = pctToLatLng(Number(spot.x), Number(spot.y));
    const fitPts = [actualLL];

    const actualIcon = L.divIcon({
      className: 'geo-lf-pin-icon',
      html: '<div style="width:28px;height:28px;border-radius:50%;background:#10b981;border:3px solid #ffffff;box-shadow:0 0 18px rgba(16,185,129,0.95);display:flex;align-items:center;justify-content:center;color:#fff;font-size:13px;"><i class="fa-solid fa-flag-checkered"></i></div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
    L.marker(actualLL, { icon: actualIcon, zIndexOffset: 500 })
      .bindTooltip('Actual Location', { direction: 'top', offset: [0, -14] })
      .addTo(mpRevealLayerGroup);

    (state.players || []).forEach(p => {
      if (!Number.isFinite(p.guessX) || !Number.isFinite(p.guessY)) return;
      const gLL = pctToLatLng(Number(p.guessX), Number(p.guessY));
      fitPts.push(gLL);
      const isMe = p.id === mpPlayerId;
      L.polyline([gLL, actualLL], {
        color: isMe ? '#ff2a85' : '#94a3b8',
        weight: isMe ? 2.4 : 1.5,
        opacity: isMe ? 0.92 : 0.6,
        dashArray: '5 5'
      }).addTo(mpRevealLayerGroup);

      const borderCol = isMe ? '#ff2a85' : '#ffffff';
      const av = escapeHtml(safeAvatarSrc(p.avatarUrl));
      const pIcon = L.divIcon({
        className: 'geo-lf-pin-icon',
        html: `<div style="width:26px;height:26px;border-radius:50%;overflow:hidden;border:2px solid ${borderCol};box-shadow:0 2px 10px rgba(0,0,0,0.85);background:#0d1117;"><img src="${av}" alt="" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;display:block;"></div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });
      const distTxt = p.roundDistM !== null && p.roundDistM !== undefined
        ? (p.roundDistM >= 1000 ? `${(p.roundDistM / 1000).toFixed(2)} km` : `${p.roundDistM} m`)
        : '';
      L.marker(gLL, { icon: pIcon, zIndexOffset: isMe ? 400 : 200 })
        .bindTooltip(`${escapeHtml(p.displayName)}${distTxt ? ' (' + escapeHtml(distTxt) + ')' : ''}`, { direction: 'top', offset: [0, -12] })
        .addTo(mpRevealLayerGroup);
    });

    setTimeout(() => {
      if (!mpRevealLeaflet) return;
      mpRevealLeaflet.invalidateSize({ animate: false });
      if (fitPts.length > 1) {
        mpRevealLeaflet.fitBounds(L.latLngBounds(fitPts), { padding: [36, 36], maxZoom: 3.5, animate: false });
      } else {
        mpRevealLeaflet.setView(actualLL, 2.5, { animate: false });
      }
    }, 60);
  }

  function mpMaskCode(code) {
    const raw = String(code || '').trim();
    if (raw.length <= 3) return '***';
    return '***' + raw.slice(3);
  }

  function mpRenderCodePrivacy() {
    const realCode = (mpState && mpState.roomCode) || mpRoomCode || '';
    if (!realCode) return;
    const shownCode = mpCodeVisible ? realCode : mpMaskCode(realCode);
    if (mpLobbyCodeEl) mpLobbyCodeEl.textContent = shownCode;
    if (mpInviteUrlEl) {
      mpInviteUrlEl.value = `${window.location.origin}/guesser?room=${shownCode}`;
    }
    if (mpToggleCodeBtn) {
      mpToggleCodeBtn.innerHTML = mpCodeVisible
        ? '<i class="fa-regular fa-eye-slash"></i> Hide'
        : '<i class="fa-regular fa-eye"></i> Show';
    }
  }

  function mpOpenNickModal(onConfirmed) {
    mpPendingAction = onConfirmed;
    if (mpNickErr) mpNickErr.textContent = '';
    if (mpGuestInput) {
      mpGuestInput.value = mpSavedGuestNick || '';
      setTimeout(() => mpGuestInput.focus(), 60);
    }
    if (mpNickModal) mpNickModal.classList.add('open');
  }

  function mpCloseNickModal() {
    mpPendingAction = null;
    if (mpNickModal) mpNickModal.classList.remove('open');
  }

  function mpShowNoticeToast(text) {
    if (!mpVoteToast || !text) return;
    mpVoteToast.textContent = text;
    mpVoteToast.classList.add('visible');
    if (mpVoteToastTimer) clearTimeout(mpVoteToastTimer);
    mpVoteToastTimer = setTimeout(() => {
      if (mpVoteToast) mpVoteToast.classList.remove('visible');
    }, 2800);
  }

  function mpShowVoteToast(answered, total) {
    if (!total || answered <= 0) return;
    mpShowNoticeToast(`${answered}/${total} voted`);
  }

  function mpBuildQuitSectionHtml(quitPlayers) {
    if (!Array.isArray(quitPlayers) || !quitPlayers.length) return '';
    const rows = quitPlayers.map(p => `
      <div class="geo-mp-sb-row is-quit">
        <div class="geo-mp-player-left">
          <span class="geo-mp-sb-rank" style="color:#64748b;">-</span>
          <img src="${escapeHtml(safeAvatarSrc(p.avatarUrl))}" alt="" referrerpolicy="no-referrer">
          <span class="geo-mp-player-name">${p.isGuest ? '' : '@'}${escapeHtml(p.displayName)}</span>
          <span class="geo-mp-quit-badge">Quit</span>
        </div>
        <div class="geo-mp-sb-right">
          <span class="geo-mp-sb-total" style="color:#cbd5e1;">${Number(p.totalScore || 0).toLocaleString()} pts</span>
        </div>
      </div>
    `).join('');
    return `<div class="geo-mp-quit-header">Players Quit</div>${rows}`;
  }

  function mpMarkRoomKicked(code) {
    try {
      const list = JSON.parse(sessionStorage.getItem('vch_mp_kicked_codes') || '[]');
      if (code && !list.includes(code)) {
        list.push(code);
        sessionStorage.setItem('vch_mp_kicked_codes', JSON.stringify(list));
      }
    } catch (e) {}
  }

  function mpIsRoomKicked(code) {
    try {
      const list = JSON.parse(sessionStorage.getItem('vch_mp_kicked_codes') || '[]');
      return Boolean(code && list.includes(code));
    } catch (e) {
      return false;
    }
  }

  function mpStopTimers() {
    if (mpPollTimer) {
      clearTimeout(mpPollTimer);
      mpPollTimer = null;
    }
    if (mpCountdownTimer) {
      clearInterval(mpCountdownTimer);
      mpCountdownTimer = null;
    }
  }

  function mpSaveSession() {
    try {
      if (mpRoomCode && mpPlayerId && mpPlayerToken) {
        sessionStorage.setItem('vch_mp_session', JSON.stringify({
          roomCode: mpRoomCode,
          playerId: mpPlayerId,
          playerToken: mpPlayerToken
        }));
      } else {
        sessionStorage.removeItem('vch_mp_session');
      }
    } catch (e) {}
  }

  function mpRefreshIdentityUi() {
    if (!mpIdentityBox) return;
    if (currentUser && currentUser.username) {
      const av = currentUser.avatar_url && currentUser.avatar_url.startsWith('data:')
        ? `/api/avatar?u=${encodeURIComponent(currentUser.username)}`
        : safeAvatarSrc(currentUser.avatar_url);
      mpIdentityBox.style.display = 'flex';
      mpIdentityBox.innerHTML = `<img src="${escapeHtml(av)}" alt="" referrerpolicy="no-referrer"><span>Playing as <strong>@${escapeHtml(currentUser.username)}</strong> (Account + Avatar)</span>`;
    } else {
      mpIdentityBox.style.display = 'none';
    }
  }

  function mpSwitchTab(tab) {
    const isJoin = tab === 'join';
    if (mpTabCreate) {
      mpTabCreate.classList.toggle('active', !isJoin);
      mpTabCreate.setAttribute('aria-selected', String(!isJoin));
    }
    if (mpTabJoin) {
      mpTabJoin.classList.toggle('active', isJoin);
      mpTabJoin.setAttribute('aria-selected', String(isJoin));
    }
    if (mpPanelCreate) mpPanelCreate.style.display = isJoin ? 'none' : 'block';
    if (mpPanelJoin) mpPanelJoin.style.display = isJoin ? 'block' : 'none';
    if (mpEntryErr) mpEntryErr.textContent = '';
  }

  function mpOpenModal(preferTab, prefillCode) {
    mpRefreshIdentityUi();
    if (mpEntryErr) mpEntryErr.textContent = '';
    if (mpRoomCode && mpState && mpState.status === 'lobby') {
      if (mpEntryView) mpEntryView.style.display = 'none';
      if (mpLobbyView) mpLobbyView.style.display = 'block';
    } else {
      if (mpCodeInput) mpCodeInput.value = prefillCode || '';
      if (mpEntryView) mpEntryView.style.display = 'block';
      if (mpLobbyView) mpLobbyView.style.display = 'none';
      mpSwitchTab(preferTab || 'create');
    }
    if (mpModal) mpModal.classList.add('open');
  }

  function mpClearRoomUrlParam() {
    try {
      if (window.history && window.history.replaceState && window.location.search.includes('room=')) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch (e) {}
  }

  function mpCloseModal() {
    if (mpModal) mpModal.classList.remove('open');
    mpClearRoomUrlParam();
  }

  function mpRenderLobby(state) {
    if (!state) return;
    if (mpEntryView) mpEntryView.style.display = 'none';
    if (mpLobbyView) mpLobbyView.style.display = 'block';
    if (mpModal) mpModal.classList.add('open');
    mpRenderCodePrivacy();
    if (mpLobbyRoundsEl) mpLobbyRoundsEl.textContent = `${state.totalRounds} Rounds`;
    if (mpLobbyTimerEl) mpLobbyTimerEl.textContent = `${state.roundSeconds}s / round`;
    const players = state.players || [];
    if (mpPlayerCountEl) mpPlayerCountEl.textContent = String(players.length);
    const isHost = state.hostPlayerId === mpPlayerId;
    const canStart = isHost && players.length >= 2;
    if (mpLobbyStatusEl) {
      if (!isHost) {
        mpLobbyStatusEl.textContent = 'Waiting for Host to start...';
      } else if (players.length < 2) {
        mpLobbyStatusEl.textContent = 'Invite at least 1 friend to start (min. 2 players)';
      } else {
        mpLobbyStatusEl.textContent = 'You are Host - press Start when ready';
      }
    }
    if (mpStartBtn) {
      mpStartBtn.style.display = isHost ? 'inline-flex' : 'none';
      mpStartBtn.disabled = !canStart;
      mpStartBtn.style.opacity = canStart ? '' : '0.45';
      mpStartBtn.style.cursor = canStart ? 'pointer' : 'not-allowed';
    }
    if (mpRosterEl) {
      mpRosterEl.innerHTML = players.map(p => {
        const isMe = p.id === mpPlayerId;
        const canKick = isHost && !isMe;
        return `
          <div class="geo-mp-player-row${isMe ? ' is-me' : ''}">
            <div class="geo-mp-player-left">
              <img src="${escapeHtml(safeAvatarSrc(p.avatarUrl))}" alt="" referrerpolicy="no-referrer">
              <span class="geo-mp-player-name">${p.isGuest ? '' : '@'}${escapeHtml(p.displayName)}</span>
              ${p.isHost ? '<span class="geo-mp-host-badge">Host</span>' : ''}
              ${isMe ? '<span class="geo-lb-you-pill">YOU</span>' : ''}
            </div>
            ${canKick ? `<button type="button" class="geo-mp-kick-btn" data-mp-kick="${escapeHtml(p.id)}">Kick</button>` : ''}
          </div>
        `;
      }).join('');
    }
  }

  function mpStartRoundView(state) {
    const spot = state.currentSpot;
    if (!spot) return;
    currentMode = 'multiplayer';
    if (mpModal) mpModal.classList.remove('open');
    if (mpRevealModal) mpRevealModal.classList.remove('open');
    if (mpPodiumModal) mpPodiumModal.classList.remove('open');
    if (landingEl) landingEl.style.display = 'none';
    if (gameShellEl) gameShellEl.style.display = 'flex';
    if (arenaEl) arenaEl.style.display = 'block';
    if (summaryCardEl) summaryCardEl.classList.remove('visible');
    document.body.classList.add('geo-playing');
    if (btnSkipRound) btnSkipRound.style.display = 'none';
    if (btnEndGame) btnEndGame.style.display = 'none';
    if (hintBtn) hintBtn.style.display = 'none';

    const roundKey = `${state.roomCode}_${state.currentRound}`;
    if (mpLoadedRoundKey !== roundKey) {
      mpLoadedRoundKey = roundKey;
      mpRevealedRoundKey = '';
      mpLastAnsweredCount = 0;
      if (mpVoteToast) mpVoteToast.classList.remove('visible');
      currentGuess = null;
      roundLocked = Boolean(state.viewerHasGuessed);
      if (hudRound) hudRound.textContent = `${state.currentRound + 1} / ${state.totalRounds}`;
      const me = (state.players || []).find(p => p.id === mpPlayerId);
      if (hudScore) hudScore.textContent = Number(me ? me.totalScore : 0).toLocaleString();
      initStreetView(spot);
      if (photoCredit) {
        const u = spot.username || 'vicecityhub';
        photoCredit.href = `/profile?u=${encodeURIComponent(u)}`;
        photoCredit.innerHTML = `<i class="fa-solid fa-camera"></i> Photo by @${escapeHtml(spot.author || u)}`;
      }
      if (minimapDock) {
        minimapDock.classList.remove('fullscreen', 'result-view');
      }
      clearMapPointers();
      clearPinsAndLine();
      resetMapView();
      if (roundResultBox) roundResultBox.classList.remove('visible');
      if (guessBtn) {
        guessBtn.disabled = true;
        guessBtn.innerHTML = roundLocked
          ? '<i class="fa-solid fa-hourglass-half"></i> Waiting for Players...'
          : '<i class="fa-solid fa-location-dot"></i> Click Leonida Map to Place Pin';
      }
    }

    const ansNow = Number(state.answeredCount) || 0;
    const totNow = Number(state.totalPlayers) || 1;
    if (ansNow > mpLastAnsweredCount && ansNow < totNow) {
      mpShowVoteToast(ansNow, totNow);
    }
    mpLastAnsweredCount = ansNow;

    if (mpWaitBanner && mpWaitText) {
      if (state.viewerHasGuessed) {
        roundLocked = true;
        mpWaitBanner.style.display = 'flex';
        mpWaitText.textContent = `Pin locked! Waiting for players (${state.answeredCount}/${state.totalPlayers} answered) - ${state.remainingSec}s`;
        if (guessBtn) {
          guessBtn.disabled = true;
          guessBtn.innerHTML = `<i class="fa-solid fa-hourglass-half"></i> Waiting (${state.answeredCount}/${state.totalPlayers})`;
        }
      } else {
        mpWaitBanner.style.display = 'none';
      }
    }

    if (mpCountdownTimer) clearInterval(mpCountdownTimer);
    let localRem = Math.max(0, Number(state.remainingSec) || 0);
    const paintTimer = () => {
      if (hudTimer) hudTimer.textContent = formatTimer(localRem);
      if (timerPillEl) timerPillEl.classList.toggle('is-warning', localRem <= 10);
      if (state.viewerHasGuessed && mpWaitText) {
        mpWaitText.textContent = `Pin locked! Waiting for players (${state.answeredCount}/${state.totalPlayers} answered) - ${localRem}s`;
      }
    };
    paintTimer();
    mpCountdownTimer = setInterval(() => {
      if (localRem > 0) localRem -= 1;
      paintTimer();
    }, 1000);
  }

  function mpAnimateScoreCount(el, fromVal, toVal, durationMs) {
    if (!el) return;
    const start = performance.now();
    const diff = toVal - fromVal;
    const step = (now) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = Math.round(fromVal + diff * eased);
      el.textContent = `${val.toLocaleString()} pts`;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function mpRenderAnimatedScoreboard(state) {
    if (!mpScoreboardList) return;
    const players = (state.players || []).slice();
    const prevOrder = players.slice().sort((a, b) => (a.prevRank || a.rank) - (b.prevRank || b.rank));

    const nodeMap = new Map();
    mpScoreboardList.innerHTML = '';

    prevOrder.forEach(p => {
      const isMe = p.id === mpPlayerId;
      const startRank = p.prevRank || p.rank;
      const distTxt = p.roundDistM !== null && p.roundDistM !== undefined
        ? (p.roundDistM >= 1000 ? `${(p.roundDistM / 1000).toFixed(2)} km` : `${p.roundDistM} m`)
        : 'No guess';
      const row = document.createElement('div');
      row.className = `geo-mp-sb-row${isMe ? ' is-me' : ''}`;
      row.setAttribute('data-mp-pid', p.id);
      row.innerHTML = `
        <div class="geo-mp-player-left">
          <span class="geo-mp-sb-rank" style="color:${startRank === 1 ? '#fbbf24' : '#94a3b8'};">#${startRank}</span>
          <img src="${escapeHtml(safeAvatarSrc(p.avatarUrl))}" alt="" referrerpolicy="no-referrer">
          <span class="geo-mp-player-name">${p.isGuest ? '' : '@'}${escapeHtml(p.displayName)}</span>
          ${isMe ? '<span class="geo-lb-you-pill">YOU</span>' : ''}
          <span class="geo-mp-sb-delta-slot"></span>
        </div>
        <div class="geo-mp-sb-right">
          <span class="geo-mp-sb-total">${Number(p.prevScore || 0).toLocaleString()} pts</span>
          <span class="geo-mp-sb-add">+${Number(p.roundScore || 0).toLocaleString()} (${escapeHtml(distTxt)})</span>
        </div>
      `;
      mpScoreboardList.appendChild(row);
      nodeMap.set(p.id, row);
    });

    const quitHtml = mpBuildQuitSectionHtml(state.quitPlayers);
    let quitWrap = null;
    if (quitHtml) {
      quitWrap = document.createElement('div');
      quitWrap.innerHTML = quitHtml;
      mpScoreboardList.appendChild(quitWrap);
    }

    setTimeout(() => {
      if (!mpScoreboardList) return;
      const firstTops = new Map();
      nodeMap.forEach((el, pid) => {
        firstTops.set(pid, el.getBoundingClientRect().top);
      });

      players.forEach(p => {
        const el = nodeMap.get(p.id);
        if (!el) return;
        if (quitWrap) {
          mpScoreboardList.insertBefore(el, quitWrap);
        } else {
          mpScoreboardList.appendChild(el);
        }
        const rankEl = el.querySelector('.geo-mp-sb-rank');
        if (rankEl) {
          rankEl.textContent = `#${p.rank}`;
          rankEl.style.color = p.rank === 1 ? '#fbbf24' : '#94a3b8';
        }
        const move = (p.prevRank || p.rank) - p.rank;
        const deltaSlot = el.querySelector('.geo-mp-sb-delta-slot');
        if (move > 0) {
          el.classList.add('mp-rank-up');
          if (deltaSlot) deltaSlot.innerHTML = `<span class="geo-mp-sb-delta up"><i class="fa-solid fa-arrow-up"></i>+${move}</span>`;
        } else if (move < 0) {
          el.classList.add('mp-rank-down');
          if (deltaSlot) deltaSlot.innerHTML = `<span class="geo-mp-sb-delta down"><i class="fa-solid fa-arrow-down"></i>${move}</span>`;
        }
        const scoreEl = el.querySelector('.geo-mp-sb-total');
        if (scoreEl) mpAnimateScoreCount(scoreEl, Number(p.prevScore || 0), Number(p.totalScore || 0), 700);
      });

      nodeMap.forEach((el, pid) => {
        const oldTop = firstTops.get(pid);
        const newTop = el.getBoundingClientRect().top;
        if (typeof oldTop === 'number' && Math.abs(oldTop - newTop) > 1) {
          el.style.transition = 'none';
          el.style.transform = `translateY(${oldTop - newTop}px)`;
        }
      });

      void mpScoreboardList.offsetHeight;
      requestAnimationFrame(() => {
        nodeMap.forEach(el => {
          el.style.transition = 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1), background 0.35s ease, border-color 0.35s ease, box-shadow 0.35s ease';
          el.style.transform = 'translateY(0)';
        });
      });
    }, 280);
  }

  function mpShowReveal(state) {
    if (mpWaitBanner) mpWaitBanner.style.display = 'none';
    if (mpCountdownTimer) clearInterval(mpCountdownTimer);
    roundLocked = true;
    const revKey = `${state.roomCode}_${state.currentRound}`;
    if (mpRevealedRoundKey !== revKey) {
      mpRevealedRoundKey = revKey;
      const spot = state.currentSpot;
      const me = (state.players || []).find(p => p.id === mpPlayerId);
      if (spot && Number.isFinite(spot.x) && Number.isFinite(spot.y)) {
        placeActualMarker(spot.x, spot.y);
        if (me && Number.isFinite(me.guessX) && Number.isFinite(me.guessY)) {
          placeGuessMarker(me.guessX, me.guessY);
          drawLine(me.guessX, me.guessY, spot.x, spot.y);
        }
      }
      if (hudScore && me) hudScore.textContent = Number(me.totalScore).toLocaleString();
      try {
        if (typeof window.vchTrack === 'function') {
          window.vchTrack('guesser_round_complete', {
            mode: 'multiplayer',
            score: Number(me ? me.roundScore : 0),
            round: (state.currentRound || 0) + 1
          });
        }
      } catch (e) {}
      if (mpRevealKicker) {
        mpRevealKicker.textContent = `ROUND ${state.currentRound + 1} / ${state.totalRounds} COMPLETE`;
      }
      if (mpNextBtn) {
        mpNextBtn.style.display = state.hostPlayerId === mpPlayerId ? 'inline-flex' : 'none';
        mpNextBtn.textContent = (state.currentRound + 1 >= state.totalRounds) ? 'View Final Podium' : 'Next Round Now';
      }
      mpRenderAnimatedScoreboard(state);
      if (mpRevealModal) mpRevealModal.classList.add('open');
      mpRenderRevealMap(state);
    }
    if (mpRevealTimer) {
      mpRevealTimer.textContent = (state.currentRound + 1 >= state.totalRounds)
        ? `Final podium in ${state.revealRemainingSec}s`
        : `Next round in ${state.revealRemainingSec}s`;
    }
  }

  function mpShowPodium(state) {
    if (mpWaitBanner) mpWaitBanner.style.display = 'none';
    if (mpRevealModal) mpRevealModal.classList.remove('open');
    if (mpCountdownTimer) clearInterval(mpCountdownTimer);
    document.body.classList.remove('geo-playing');
    const players = state.players || [];
    mpLastRenderedPlayers = players;

    if (mpPodiumTop3) {
      const top3 = players.slice(0, 3);
      const medals = ['1st Place', '2nd Place', '3rd Place'];
      mpPodiumTop3.innerHTML = top3.map((p, i) => `
        <div class="geo-mp-podium-slot p${i + 1}">
          <span style="font-size:0.72rem;font-weight:900;text-transform:uppercase;color:${i === 0 ? '#fbbf24' : (i === 1 ? '#e2e8f0' : '#f59e0b')};">${medals[i]}</span>
          <img src="${escapeHtml(safeAvatarSrc(p.avatarUrl))}" alt="" referrerpolicy="no-referrer">
          <strong style="color:#ffffff;font-size:0.9rem;">${p.isGuest ? '' : '@'}${escapeHtml(p.displayName)}</strong>
          <span style="color:#34d399;font-weight:900;font-size:0.92rem;">${Number(p.totalScore).toLocaleString()} pts</span>
        </div>
      `).join('');
    }
    if (mpPodiumList) {
      mpPodiumList.innerHTML = players.map(p => {
        const isMe = p.id === mpPlayerId;
        return `
          <div class="geo-mp-sb-row${isMe ? ' is-me' : ''}">
            <div class="geo-mp-player-left">
              <span class="geo-mp-sb-rank" style="color:${p.rank === 1 ? '#fbbf24' : '#94a3b8'};">#${p.rank}</span>
              <img src="${escapeHtml(safeAvatarSrc(p.avatarUrl))}" alt="" referrerpolicy="no-referrer">
              <span class="geo-mp-player-name">${p.isGuest ? '' : '@'}${escapeHtml(p.displayName)}</span>
              ${isMe ? '<span class="geo-lb-you-pill">YOU</span>' : ''}
            </div>
            <span class="geo-mp-sb-total">${Number(p.totalScore).toLocaleString()} pts</span>
          </div>
        `;
      }).join('') + mpBuildQuitSectionHtml(state.quitPlayers);
    }
    if (mpRematchBtn) {
      mpRematchBtn.style.display = state.hostPlayerId === mpPlayerId ? 'inline-flex' : 'none';
    }
    if (mpPodiumModal) mpPodiumModal.classList.add('open');
  }

  function mpDownloadResultPng() {
    if (!mpState) return;
    const players = (mpState.players || []).slice(0, 8);
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 675;
    const ctx = canvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 1200, 675);
    bg.addColorStop(0, '#0b111c');
    bg.addColorStop(0.55, '#131826');
    bg.addColorStop(1, '#1f0d22');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1200, 675);

    ctx.strokeStyle = 'rgba(255,42,133,0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, 1152, 627);

    ctx.fillStyle = '#ff5ca1';
    ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`GTA 6 GUESSER MULTIPLAYER PARTY  |  ${mpState.totalRounds} ROUNDS  |  ${mpState.roundSeconds}S`, 64, 84);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 48px "Outfit", sans-serif';
    ctx.fillText('FINAL STANDINGS', 64, 142);

    players.forEach((p, idx) => {
      const y = 186 + idx * 54;
      ctx.fillStyle = idx === 0 ? 'rgba(251,191,36,0.18)' : (p.id === mpPlayerId ? 'rgba(255,42,133,0.22)' : 'rgba(255,255,255,0.05)');
      ctx.fillRect(64, y, 1072, 44);
      ctx.fillStyle = idx === 0 ? '#fbbf24' : '#94a3b8';
      ctx.font = '900 24px "Outfit", sans-serif';
      ctx.fillText(`#${p.rank}`, 84, y + 30);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 23px "Plus Jakarta Sans", sans-serif';
      const label = `${p.isGuest ? '' : '@'}${p.displayName}${p.id === mpPlayerId ? ' (YOU)' : ''}`;
      ctx.fillText(label.slice(0, 32), 156, y + 30);
      ctx.fillStyle = '#34d399';
      ctx.font = '900 24px "Outfit", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${Number(p.totalScore).toLocaleString()} pts`, 1112, y + 30);
      ctx.textAlign = 'left';
    });

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Play free at https://vicecityhub.eu/guesser', 64, 626);

    const a = document.createElement('a');
    a.download = `vicecityhub-guesser-${mpState.roomCode || 'party'}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  }

  function mpHandleState(state) {
    if (!state) return;
    if (state.kicked) {
      const kickedCode = state.roomCode || mpRoomCode;
      mpMarkRoomKicked(kickedCode);
      mpStopTimers();
      mpRoomCode = '';
      mpPlayerId = '';
      mpPlayerToken = '';
      mpState = null;
      mpSaveSession();
      if (mpCodeInput) mpCodeInput.value = '';
      try {
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch (e) {}
      if (mpWaitBanner) mpWaitBanner.style.display = 'none';
      if (mpVoteToast) mpVoteToast.classList.remove('visible');
      if (mpRevealModal) mpRevealModal.classList.remove('open');
      if (mpPodiumModal) mpPodiumModal.classList.remove('open');
      backToMenu();
      mpOpenModal('join');
      if (mpEntryErr) mpEntryErr.textContent = 'You were removed from the lobby by the host.';
      return;
    }
    mpState = state;
    if (Array.isArray(state.quitPlayers)) {
      state.quitPlayers.forEach(qp => {
        if (qp && qp.id && !mpKnownQuitIds.has(qp.id)) {
          mpKnownQuitIds.add(qp.id);
          mpShowNoticeToast(`${qp.isGuest ? '' : '@'}${qp.displayName} left the game`);
        }
      });
    }
    if (state.status === 'lobby') {
      mpKnownQuitIds = new Set();
      if (mpRevealModal) mpRevealModal.classList.remove('open');
      if (mpPodiumModal) mpPodiumModal.classList.remove('open');
      if (mpWaitBanner) mpWaitBanner.style.display = 'none';
      mpLoadedRoundKey = '';
      mpRevealedRoundKey = '';
      mpRenderLobby(state);
    } else if (state.status === 'playing') {
      mpStartRoundView(state);
    } else if (state.status === 'reveal') {
      mpShowReveal(state);
    } else if (state.status === 'finished') {
      mpShowPodium(state);
    }
    mpSchedulePoll();
  }

  function mpSchedulePoll() {
    if (mpPollTimer) clearTimeout(mpPollTimer);
    if (!mpRoomCode || !mpPlayerId || !mpPlayerToken) return;
    let delay = 2500;
    if (mpState && mpState.status === 'playing') {
      delay = mpState.viewerHasGuessed ? 2200 : 3500;
    } else if (mpState && mpState.status === 'reveal') {
      delay = 1600;
    } else if (mpState && mpState.status === 'finished') {
      delay = 4000;
    }
    mpPollTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/guesser-room?action=state&code=${encodeURIComponent(mpRoomCode)}&pid=${encodeURIComponent(mpPlayerId)}`, {
          cache: 'no-store',
          headers: mpPlayerToken ? { 'X-Player-Token': mpPlayerToken } : {}
        });
        if (res.ok) {
          const data = await res.json();
          mpHandleState(data);
        } else if (res.status === 404) {
          mpStopTimers();
          mpRoomCode = '';
          mpSaveSession();
        } else {
          mpSchedulePoll();
        }
      } catch (e) {
        mpSchedulePoll();
      }
    }, delay);
  }

  async function mpSubmitGuess() {
    if (!mpRoomCode || !mpPlayerId || !mpPlayerToken || !currentGuess || !mpState) return;
    roundLocked = true;
    if (guessBtn) {
      guessBtn.disabled = true;
      guessBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Locking In...';
    }
    try {
      const res = await fetch('/api/guesser-room?action=guess', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: mpRoomCode,
          playerId: mpPlayerId,
          playerToken: mpPlayerToken,
          roundIndex: mpState.currentRound,
          x: currentGuess.x,
          y: currentGuess.y
        })
      });
      const data = await res.json();
      if (res.ok && data.state) {
        mpHandleState(data.state);
      } else {
        roundLocked = false;
        if (guessBtn) {
          guessBtn.disabled = false;
          guessBtn.innerHTML = '<i class="fa-solid fa-check"></i> Lock In Guess';
        }
      }
    } catch (e) {
      roundLocked = false;
      if (guessBtn) {
        guessBtn.disabled = false;
        guessBtn.innerHTML = '<i class="fa-solid fa-check"></i> Lock In Guess';
      }
    }
  }

  document.querySelectorAll('[data-mp-rounds]').forEach(btn => {
    btn.addEventListener('click', () => {
      mpSelectedRounds = Number(btn.getAttribute('data-mp-rounds')) === 10 ? 10 : 5;
      document.querySelectorAll('[data-mp-rounds]').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  document.querySelectorAll('[data-mp-sec]').forEach(btn => {
    btn.addEventListener('click', () => {
      mpSelectedSec = Number(btn.getAttribute('data-mp-sec')) === 30 ? 30 : 60;
      document.querySelectorAll('[data-mp-sec]').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  if (mpTabCreate) mpTabCreate.addEventListener('click', () => mpSwitchTab('create'));
  if (mpTabJoin) mpTabJoin.addEventListener('click', () => mpSwitchTab('join'));
  if (mpBtnOpen) mpBtnOpen.addEventListener('click', () => mpOpenModal('create'));
  if (mpCloseBtn) mpCloseBtn.addEventListener('click', mpCloseModal);

  async function mpExecuteCreate(guestName) {
    if (mpEntryErr) mpEntryErr.textContent = '';
    if (mpCreateBtn) mpCreateBtn.disabled = true;
    try {
      const res = await fetch('/api/guesser-room?action=create', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: guestName || '',
          totalRounds: mpSelectedRounds,
          roundSeconds: mpSelectedSec
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (mpEntryErr) mpEntryErr.textContent = data.error || 'Could not create party.';
      } else {
        mpCodeVisible = false;
        mpRoomCode = data.roomCode;
        mpPlayerId = data.playerId;
        mpPlayerToken = data.playerToken;
        mpSaveSession();
        mpHandleState(data.state);
      }
    } catch (e) {
      if (mpEntryErr) mpEntryErr.textContent = 'Network error. Try again.';
    } finally {
      if (mpCreateBtn) mpCreateBtn.disabled = false;
    }
  }

  async function mpExecuteJoin(code, guestName) {
    if (mpEntryErr) mpEntryErr.textContent = '';
    if (mpJoinBtn) mpJoinBtn.disabled = true;
    try {
      const res = await fetch('/api/guesser-room?action=join', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode: code, displayName: guestName || '' })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (mpEntryErr) mpEntryErr.textContent = data.error || 'Could not join party.';
      } else {
        mpCodeVisible = false;
        mpRoomCode = data.roomCode;
        mpPlayerId = data.playerId;
        mpPlayerToken = data.playerToken;
        mpSaveSession();
        mpHandleState(data.state);
      }
    } catch (e) {
      if (mpEntryErr) mpEntryErr.textContent = 'Network error. Try again.';
    } finally {
      if (mpJoinBtn) mpJoinBtn.disabled = false;
    }
  }

  if (mpNickClose) mpNickClose.addEventListener('click', mpCloseNickModal);
  if (mpNickCancel) mpNickCancel.addEventListener('click', mpCloseNickModal);
  if (mpNickConfirm) {
    mpNickConfirm.addEventListener('click', () => {
      const nick = mpGuestInput ? mpGuestInput.value.trim() : '';
      if (nick.length < 2) {
        if (mpNickErr) mpNickErr.textContent = 'Enter a nickname with at least 2 characters.';
        return;
      }
      mpSavedGuestNick = nick;
      const fn = mpPendingAction;
      mpCloseNickModal();
      if (typeof fn === 'function') fn(nick);
    });
  }
  if (mpGuestInput) {
    mpGuestInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && mpNickConfirm) {
        e.preventDefault();
        mpNickConfirm.click();
      }
    });
  }

  if (mpCreateBtn) {
    mpCreateBtn.addEventListener('click', () => {
      if (mpEntryErr) mpEntryErr.textContent = '';
      if (currentUser && currentUser.username) {
        mpExecuteCreate('');
      } else {
        mpOpenNickModal((nick) => mpExecuteCreate(nick));
      }
    });
  }

  if (mpJoinBtn) {
    mpJoinBtn.addEventListener('click', () => {
      if (mpEntryErr) mpEntryErr.textContent = '';
      const code = mpCodeInput ? mpCodeInput.value.trim().toUpperCase() : '';
      if (code.length < 4) {
        if (mpEntryErr) mpEntryErr.textContent = 'Enter a valid 6-character party code.';
        return;
      }
      if (mpIsRoomKicked(code)) {
        if (mpEntryErr) mpEntryErr.textContent = 'You were removed from this lobby by the host.';
        return;
      }
      if (currentUser && currentUser.username) {
        mpExecuteJoin(code, '');
      } else {
        mpOpenNickModal((nick) => mpExecuteJoin(code, nick));
      }
    });
  }

  if (mpToggleCodeBtn) {
    mpToggleCodeBtn.addEventListener('click', () => {
      mpCodeVisible = !mpCodeVisible;
      mpRenderCodePrivacy();
    });
  }

  if (mpCopyCodeBtn) {
    mpCopyCodeBtn.addEventListener('click', () => {
      const code = (mpState && mpState.roomCode) || mpRoomCode || '';
      if (!code) return;
      navigator.clipboard.writeText(code).then(() => {
        mpCopyCodeBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
        setTimeout(() => {
          mpCopyCodeBtn.innerHTML = '<i class="fa-regular fa-copy"></i> Copy Code';
        }, 1600);
      }).catch(() => {});
    });
  }

  if (mpCopyInviteBtn) {
    mpCopyInviteBtn.addEventListener('click', () => {
      const code = (mpState && mpState.roomCode) || mpRoomCode || '';
      if (!code) return;
      const fullUrl = `${window.location.origin}/guesser?room=${encodeURIComponent(code)}`;
      navigator.clipboard.writeText(fullUrl).then(() => {
        mpCopyInviteBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
        setTimeout(() => {
          mpCopyInviteBtn.innerHTML = '<i class="fa-solid fa-link"></i> Copy Link';
        }, 1800);
      }).catch(() => {});
    });
  }

  if (mpRosterEl) {
    mpRosterEl.addEventListener('click', async (e) => {
      const kickBtn = e.target.closest('[data-mp-kick]');
      if (!kickBtn || !mpRoomCode) return;
      const targetId = kickBtn.getAttribute('data-mp-kick');
      kickBtn.disabled = true;
      try {
        const res = await fetch('/api/guesser-room?action=kick', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomCode: mpRoomCode,
            playerId: mpPlayerId,
            playerToken: mpPlayerToken,
            targetPlayerId: targetId
          })
        });
        const data = await res.json();
        if (res.ok && data.state) mpHandleState(data.state);
      } catch (err) {}
    });
  }

  if (mpStartBtn) {
    mpStartBtn.addEventListener('click', async () => {
      if (!mpRoomCode) return;
      mpStartBtn.disabled = true;
      if (mpLobbyErr) mpLobbyErr.textContent = '';
      try {
        const res = await fetch('/api/guesser-room?action=start', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomCode: mpRoomCode,
            playerId: mpPlayerId,
            playerToken: mpPlayerToken
          })
        });
        const data = await res.json();
        if (res.ok && data.state) {
          mpHandleState(data.state);
        } else if (mpLobbyErr) {
          mpLobbyErr.textContent = data.error || 'Could not start match.';
        }
      } catch (e) {
        if (mpLobbyErr) mpLobbyErr.textContent = 'Network error.';
      } finally {
        const activePlayers = mpState && Array.isArray(mpState.players) ? mpState.players.length : 0;
        const canStillStart = activePlayers >= 2;
        mpStartBtn.disabled = !canStillStart;
        mpStartBtn.style.opacity = canStillStart ? '' : '0.45';
        mpStartBtn.style.cursor = canStillStart ? 'pointer' : 'not-allowed';
      }
    });
  }

  if (mpLeaveBtn) {
    mpLeaveBtn.addEventListener('click', async () => {
      const c = mpRoomCode;
      const p = mpPlayerId;
      const t = mpPlayerToken;
      mpStopTimers();
      mpRoomCode = '';
      mpPlayerId = '';
      mpPlayerToken = '';
      mpState = null;
      mpSaveSession();
      mpCloseModal();
      if (c && p && t) {
        fetch('/api/guesser-room?action=leave', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomCode: c, playerId: p, playerToken: t })
        }).catch(() => {});
      }
    });
  }

  if (mpNextBtn) {
    mpNextBtn.addEventListener('click', async () => {
      if (!mpRoomCode) return;
      mpNextBtn.disabled = true;
      try {
        const res = await fetch('/api/guesser-room?action=next_round', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomCode: mpRoomCode, playerId: mpPlayerId, playerToken: mpPlayerToken })
        });
        const data = await res.json();
        if (res.ok && data.state) mpHandleState(data.state);
      } catch (e) {} finally {
        mpNextBtn.disabled = false;
      }
    });
  }

  if (mpDownloadPngBtn) mpDownloadPngBtn.addEventListener('click', mpDownloadResultPng);

  if (mpShareXBtn) {
    mpShareXBtn.addEventListener('click', () => {
      const winner = mpLastRenderedPlayers[0];
      const me = mpLastRenderedPlayers.find(p => p.id === mpPlayerId);
      const txt = `Just finished a ${mpState ? mpState.totalRounds : 5}-round GTA 6 Guesser Multiplayer Party on ViceCityHub!${me ? ` I placed #${me.rank} with ${Number(me.totalScore).toLocaleString()} pts.` : ''}${winner ? ` Winner: ${winner.displayName} (${Number(winner.totalScore).toLocaleString()} pts)` : ''} Play free: https://vicecityhub.eu/guesser`;
      window.open(`https://x.com/intent/tweet?text=${encodeURIComponent(txt)}`, '_blank', 'noopener,noreferrer');
    });
  }

  if (mpCopyResultsBtn) {
    mpCopyResultsBtn.addEventListener('click', () => {
      const lines = (mpLastRenderedPlayers || []).map(p => `#${p.rank} ${p.displayName} - ${Number(p.totalScore).toLocaleString()} pts`);
      const text = `GTA 6 Guesser Party Results (${mpState ? mpState.totalRounds : 5} rounds):\n${lines.join('\n')}\nhttps://vicecityhub.eu/guesser`;
      navigator.clipboard.writeText(text).then(() => {
        mpCopyResultsBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
        setTimeout(() => {
          mpCopyResultsBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy';
        }, 1600);
      }).catch(() => {});
    });
  }

  if (mpRematchBtn) {
    mpRematchBtn.addEventListener('click', async () => {
      if (!mpRoomCode) return;
      mpRematchBtn.disabled = true;
      try {
        const res = await fetch('/api/guesser-room?action=rematch', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomCode: mpRoomCode, playerId: mpPlayerId, playerToken: mpPlayerToken })
        });
        const data = await res.json();
        if (res.ok && data.state) mpHandleState(data.state);
      } catch (e) {} finally {
        mpRematchBtn.disabled = false;
      }
    });
  }

  if (mpPodiumClose) {
    mpPodiumClose.addEventListener('click', () => {
      if (mpPodiumModal) mpPodiumModal.classList.remove('open');
      mpStopTimers();
      mpRoomCode = '';
      mpPlayerId = '';
      mpPlayerToken = '';
      mpState = null;
      mpSaveSession();
      currentMode = 'daily';
      if (btnSkipRound) btnSkipRound.style.display = '';
      if (btnEndGame) btnEndGame.style.display = '';
      if (hintBtn) hintBtn.style.display = '';
      backToMenu();
    });
  }

  window.addEventListener('pagehide', () => {
    if (!mpRoomCode || !mpPlayerId || !mpPlayerToken) return;
    try {
      const payload = JSON.stringify({
        roomCode: mpRoomCode,
        playerId: mpPlayerId,
        playerToken: mpPlayerToken
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/guesser-room?action=leave', new Blob([payload], { type: 'application/json' }));
      }
    } catch (e) {}
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mpModal && mpModal.classList.contains('open') && (!mpState || mpState.status === 'lobby')) {
      mpCloseModal();
    }
  });

  function mpCheckInviteParam() {
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (roomParam.length >= 4) {
        mpClearRoomUrlParam();
        if (!mpIsRoomKicked(roomParam)) {
          mpOpenModal('join', roomParam);
        }
      }
    } catch (e) {}
  }

  loadCurrentUser().then(() => {
    loadAllSpots();
    loadLeaderboard();
    mpRefreshIdentityUi();
    mpCheckInviteParam();
  });
});
