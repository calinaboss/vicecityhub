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
  let leaderboardData = { daily: [], allTime: [], contributors: [], dayKey: '' };
  let activeLbTab = 'daily';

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

  function getSpotVideoUrl(spot) {
    if (!spot) return '';
    return spot.videoUrl || (/\.mp4|\.webm|\/api\/media/i.test(spot.imageUrl || '') ? spot.imageUrl : '');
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
  const mapCanvas = document.getElementById('geo-map-canvas');
  const mapSvg = document.getElementById('geo-map-svg');
  const pinGuess = document.getElementById('geo-pin-guess');
  const pinActual = document.getElementById('geo-pin-actual');
  const guessBtn = document.getElementById('geo-btn-guess');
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
  const btnShareCopy = document.getElementById('geo-share-copy');
  const btnShareX = document.getElementById('geo-share-x');
  const btnPlayEndless = document.getElementById('geo-play-endless');

  const lbBody = document.getElementById('geo-lb-body');
  const lbHead = document.getElementById('geo-lb-head');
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

  function getMinMapZoom() {
    if (!mapViewport || !mapCanvas) return 1.2;
    const vw = mapViewport.clientWidth || 360;
    const vh = mapViewport.clientHeight || 360;
    const baseW = mapCanvas.offsetWidth || vw;
    const baseH = mapCanvas.offsetHeight || baseW;
    return Math.max(1.18, vw / baseW, vh / baseH);
  }

  function applyMapTransform() {
    if (!mapViewport || !mapCanvas) return;
    const vw = mapViewport.clientWidth || 360;
    const vh = mapViewport.clientHeight || 360;
    const baseW = mapCanvas.offsetWidth || vw;
    const baseH = mapCanvas.offsetHeight || baseW;
    const minZ = getMinMapZoom();
    if (mapZoom < minZ) mapZoom = minZ;
    const cw = baseW * mapZoom;
    const ch = baseH * mapZoom;
    const minX = Math.min(0, vw - cw);
    const minY = Math.min(0, vh - ch);
    mapPanX = Math.max(minX, Math.min(0, mapPanX));
    mapPanY = Math.max(minY, Math.min(0, mapPanY));
    mapCanvas.style.transform = `translate(${mapPanX}px, ${mapPanY}px) scale(${mapZoom})`;
    const invScale = `translate(-50%, -50%) scale(${1 / mapZoom})`;
    if (pinGuess) pinGuess.style.transform = invScale;
    if (pinActual) pinActual.style.transform = invScale;
  }

  function resetMapView() {
    if (!mapViewport || !mapCanvas) return;
    const vw = mapViewport.clientWidth || 360;
    const vh = mapViewport.clientHeight || 360;
    const baseW = mapCanvas.offsetWidth || vw;
    const baseH = mapCanvas.offsetHeight || baseW;
    mapZoom = getMinMapZoom();
    mapPanX = (vw - baseW * mapZoom) / 2;
    mapPanY = (vh - baseH * mapZoom) / 2;
    applyMapTransform();
  }

  function setMapZoom(nextZoom, anchorX, anchorY) {
    const minZ = getMinMapZoom();
    const clamped = Math.max(minZ, Math.min(14, nextZoom));
    if (clamped === mapZoom) return;
    const vw = mapViewport.clientWidth || 360;
    const vh = mapViewport.clientHeight || 360;
    const ax = anchorX !== undefined ? anchorX : vw / 2;
    const ay = anchorY !== undefined ? anchorY : vh / 2;
    const worldX = (ax - mapPanX) / mapZoom;
    const worldY = (ay - mapPanY) / mapZoom;
    mapZoom = clamped;
    mapPanX = ax - worldX * mapZoom;
    mapPanY = ay - worldY * mapZoom;
    applyMapTransform();
  }

  function fitMapToPins(x1, y1, x2, y2) {
    if (!mapViewport || !mapCanvas) return;
    const vw = mapViewport.clientWidth || 600;
    const vh = mapViewport.clientHeight || 420;
    const baseW = mapCanvas.offsetWidth || vw;
    const baseH = mapCanvas.offsetHeight || baseW;

    const px1 = (x1 / 100) * baseW;
    const py1 = (y1 / 100) * baseH;
    const px2 = (x2 / 100) * baseW;
    const py2 = (y2 / 100) * baseH;

    const midX = (px1 + px2) / 2;
    const midY = (py1 + py2) / 2;
    const spanX = Math.max(Math.abs(px2 - px1), baseW * 0.08);
    const spanY = Math.max(Math.abs(py2 - py1), baseH * 0.08);

    const minZ = getMinMapZoom();
    const desiredZ = Math.min((vw * 0.58) / spanX, (vh * 0.58) / spanY);
    mapZoom = Math.max(minZ, Math.min(5.5, desiredZ));
    mapPanX = vw / 2 - midX * mapZoom;
    mapPanY = vh / 2 - midY * mapZoom;
    applyMapTransform();
  }

  function clearPinsAndLine() {
    if (pinGuess) pinGuess.style.display = 'none';
    if (pinActual) pinActual.style.display = 'none';
    if (mapSvg) mapSvg.innerHTML = '';
  }

  function placePin(el, xPct, yPct) {
    if (!el) return;
    el.style.left = `${xPct}%`;
    el.style.top = `${yPct}%`;
    el.style.display = 'block';
  }

  function drawLine(x1, y1, x2, y2) {
    if (!mapSvg) return;
    mapSvg.innerHTML = `<line class="geo-line-anim" pathLength="200" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%" stroke="#ff2a85" stroke-width="2.5" vector-effect="non-scaling-stroke" />`;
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

    if (minimapDock) {
      minimapDock.classList.remove('fullscreen');
      minimapDock.classList.add('result-view');
    }
    placePin(pinGuess, currentGuess.x, currentGuess.y);
    placePin(pinActual, Number(spot.x), Number(spot.y));
    drawLine(currentGuess.x, currentGuess.y, Number(spot.x), Number(spot.y));
    requestAnimationFrame(() => {
      fitMapToPins(currentGuess.x, currentGuess.y, Number(spot.x), Number(spot.y));
    });
    setTimeout(() => {
      fitMapToPins(currentGuess.x, currentGuess.y, Number(spot.x), Number(spot.y));
    }, 180);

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

  function renderLeaderboard() {
    if (!lbBody || !lbHead) return;
    if (contribCallout) {
      contribCallout.style.display = activeLbTab === 'contributors' ? 'flex' : 'none';
    }
    if (activeLbTab === 'daily') {
      lbHead.innerHTML = '<tr><th>#</th><th>Player</th><th>Daily Score</th><th>Avg Distance</th></tr>';
      const rows = leaderboardData.daily || [];
      if (!rows.length) {
        lbBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#8b949e;padding:20px;">No Daily scores yet today. Complete the 5-round Daily Challenge to claim #1!</td></tr>';
        return;
      }
      lbBody.innerHTML = rows.map((r, idx) => `
        <tr>
          <td style="font-weight:800;color:${idx === 0 ? '#fbbf24' : '#8b949e'};">#${idx + 1}</td>
          <td>
            <a class="geo-lb-user-link" href="/profile?u=${encodeURIComponent(r.username)}">
              <img class="geo-lb-avatar" src="${escapeHtml(r.avatarUrl)}" alt="${escapeHtml(r.username)}" loading="lazy">
              <span>@${escapeHtml(r.username)}</span>
            </a>
          </td>
          <td style="font-weight:800;color:#34d399;">${Number(r.score).toLocaleString()} pts</td>
          <td style="color:#c9d1d9;">${r.avgDistanceM >= 1000 ? (r.avgDistanceM / 1000).toFixed(2) + ' km' : r.avgDistanceM + ' m'}</td>
        </tr>
      `).join('');
    } else if (activeLbTab === 'alltime') {
      lbHead.innerHTML = '<tr><th>#</th><th>Player</th><th>Best Daily</th><th>Games Played</th></tr>';
      const rows = leaderboardData.allTime || [];
      if (!rows.length) {
        lbBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#8b949e;padding:20px;">No all-time scores recorded yet.</td></tr>';
        return;
      }
      lbBody.innerHTML = rows.map((r, idx) => `
        <tr>
          <td style="font-weight:800;color:${idx === 0 ? '#fbbf24' : '#8b949e'};">#${idx + 1}</td>
          <td>
            <a class="geo-lb-user-link" href="/profile?u=${encodeURIComponent(r.username)}">
              <img class="geo-lb-avatar" src="${escapeHtml(r.avatarUrl)}" alt="${escapeHtml(r.username)}" loading="lazy">
              <span>@${escapeHtml(r.username)}</span>
            </a>
          </td>
          <td style="font-weight:800;color:#34d399;">${Number(r.bestScore).toLocaleString()} pts</td>
          <td style="color:#c9d1d9;">${r.gamesPlayed}</td>
        </tr>
      `).join('');
    } else {
      lbHead.innerHTML = '<tr><th>#</th><th>Contributor</th><th>Approved Spots</th><th>Profile</th></tr>';
      const rows = leaderboardData.contributors || [];
      if (!rows.length) {
        lbBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#8b949e;padding:20px;">No community spots approved yet. Submit a GTA 6 screenshot to be featured!</td></tr>';
        return;
      }
      lbBody.innerHTML = rows.map((r, idx) => `
        <tr>
          <td style="font-weight:800;color:${idx === 0 ? '#fbbf24' : '#8b949e'};">#${idx + 1}</td>
          <td>
            <a class="geo-lb-user-link" href="/profile?u=${encodeURIComponent(r.username)}">
              <img class="geo-lb-avatar" src="${escapeHtml(r.avatarUrl)}" alt="${escapeHtml(r.username)}" loading="lazy">
              <span>@${escapeHtml(r.username)}</span>
            </a>
          </td>
          <td style="font-weight:800;color:#38bdf8;">${r.spotsCount} spots</td>
          <td><a href="/profile?u=${encodeURIComponent(r.username)}" style="color:#ff2a85;font-weight:700;text-decoration:none;">View Profile &rarr;</a></td>
        </tr>
      `).join('');
    }
  }

  async function loadLeaderboard(forceRefresh = false) {
    const cacheKey = 'vch_guesser_lb_v2';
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
      const bucket = forceRefresh ? `_r=${Date.now()}` : `_b=${Math.floor(Date.now() / 60000)}`;
      const res = await fetch(`/api/guesser?action=leaderboard&${bucket}`, { cache: 'no-store' });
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
        }
      }
    } catch (e) {}
  }

  async function loadAllSpots() {
    const merged = [];
    const seen = new Set();
    try {
      const staticRes = await fetch('assets/data/guesser.json?v=1.0');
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

    const spotsCacheKey = 'vch_guesser_spots_v1';
    let apiSpots = null;
    try {
      const raw = sessionStorage.getItem(spotsCacheKey);
      if (raw) {
        const cached = JSON.parse(raw);
        if (cached && cached.ts && Date.now() - cached.ts < 300000 && Array.isArray(cached.spots)) {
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
            sessionStorage.setItem(spotsCacheKey, JSON.stringify({ ts: Date.now(), spots: list }));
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
    const minT = 0.04;
    const maxT = Math.max(minT + 0.1, vidDuration - 0.08);
    const span = maxT - minT;
    let offset = (t - minT) % span;
    if (offset < 0) offset += span;
    return minT + offset;
  }

  function flushVideoSeek() {
    if (!video360El || !vidDuration) return;
    vidTime = normalizeVidTime(vidTime);
    if (!video360El.seeking && Math.abs(vidTime - vidAppliedTime) > 0.004) {
      vidAppliedTime = vidTime;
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
      revealStageVideo();
      if (vidDuration && Math.abs(vidTime - vidAppliedTime) > 0.004) {
        flushVideoSeek();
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
    if (!vidDragging && Math.abs(vidVel) > 0.0008) {
      vidTime = normalizeVidTime(vidTime + vidVel);
      vidVel *= 0.88;
    } else if (!vidDragging) {
      vidVel = 0;
    }
    flushVideoSeek();
    if (vidDragging || Math.abs(vidVel) > 0.0008 || Math.abs(vidTime - vidAppliedTime) > 0.005) {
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
        vidTime = 0.04;
        vidAppliedTime = -1;
        const p = video360El.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            video360El.pause();
            flushVideoSeek();
            revealStageVideo();
          }).catch(() => {
            video360El.pause();
            flushVideoSeek();
            revealStageVideo();
          });
        } else {
          video360El.pause();
          flushVideoSeek();
          revealStageVideo();
        }
      };
      const blobUrl = isInAppOrIOS ? '' : preloadedBlobs.get(resolvedVideo);
      video360El.src = blobUrl || resolvedVideo;
      video360El.load();
      return;
    }
    const hasCube = Array.isArray(spot.cubeMap) && spot.cubeMap.length === 6 && typeof window.pannellum !== 'undefined';
    if (hasCube && panoViewerEl) {
      if (singleImgEl) singleImgEl.style.display = 'none';
      panoViewerEl.style.display = 'block';
      panoInstance = window.pannellum.viewer('geo-pano-viewer', {
        type: 'cubemap',
        cubeMap: spot.cubeMap.map(u => `${u}?v=2`),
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
      singleImgEl.src = spot.imageUrl || (Array.isArray(spot.views) ? spot.views[0] : '') || '';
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
      videoWrapEl.classList.add('dragging');
      try { videoWrapEl.setPointerCapture(e.pointerId); } catch (err) {}
      ensureVideoLoop();
    });

    videoWrapEl.addEventListener('pointermove', (e) => {
      if (!vidDragging || e.pointerId !== vidPointerId || !vidDuration) return;
      const dx = e.clientX - vidLastX;
      vidLastX = e.clientX;
      const w = videoWrapEl.clientWidth || 1000;
      const deltaT = -(dx / w) * vidDuration * 0.9;
      vidTime = normalizeVidTime(vidTime + deltaT);
      vidVel = deltaT * 0.7;
      ensureVideoLoop();
    });

    const endVidDrag = (e) => {
      if (!vidDragging || (e && e.pointerId !== vidPointerId)) return;
      vidDragging = false;
      vidPointerId = null;
      videoWrapEl.classList.remove('dragging');
      ensureVideoLoop();
    };

    video360El.addEventListener('seeked', () => {
      if (Math.abs(vidTime - vidAppliedTime) > 0.005) ensureVideoLoop();
    });

    videoWrapEl.addEventListener('pointerup', endVidDrag);
    videoWrapEl.addEventListener('pointercancel', endVidDrag);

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

  document.addEventListener('keydown', (e) => {
    if (!vidDuration || !videoWrapEl || videoWrapEl.style.display === 'none') return;
    if (e.key === 'ArrowLeft') {
      vidVel = -vidDuration * 0.016;
      ensureVideoLoop();
    } else if (e.key === 'ArrowRight') {
      vidVel = vidDuration * 0.016;
      ensureVideoLoop();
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

  if (mapViewport) {
    const activeMapPointers = new Map();
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    let pinchPrevMidX = 0;
    let pinchPrevMidY = 0;
    let pinchUsed = false;

    function getPinchMetrics() {
      const pts = Array.from(activeMapPointers.values());
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      return {
        dist: Math.hypot(dx, dy),
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2
      };
    }

    mapViewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = mapViewport.getBoundingClientRect();
      const ax = e.clientX - rect.left;
      const ay = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.25 : 0.8;
      setMapZoom(mapZoom * factor, ax, ay);
    }, { passive: false });

    clearMapPointers = () => {
      activeMapPointers.clear();
      isDragging = false;
      dragMoved = false;
      pinchUsed = false;
    };

    window.addEventListener('blur', clearMapPointers);

    mapViewport.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest && e.target.closest('button')) return;
      const now = Date.now();
      if (e.pointerType === 'mouse') {
        activeMapPointers.clear();
      } else {
        for (const [id, pt] of activeMapPointers.entries()) {
          if (now - pt.ts > 8000) activeMapPointers.delete(id);
        }
      }
      activeMapPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, ts: now });
      try { mapViewport.setPointerCapture(e.pointerId); } catch (err) {}

      if (activeMapPointers.size === 1) {
        isDragging = true;
        dragMoved = false;
        pinchUsed = false;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        panStartX = mapPanX;
        panStartY = mapPanY;
      } else if (activeMapPointers.size === 2) {
        isDragging = false;
        dragMoved = true;
        pinchUsed = true;
        const m = getPinchMetrics();
        pinchStartDist = Math.max(10, m.dist);
        pinchStartZoom = mapZoom;
        pinchPrevMidX = m.midX;
        pinchPrevMidY = m.midY;
      }
    });

    mapViewport.addEventListener('pointermove', (e) => {
      if (!activeMapPointers.has(e.pointerId)) return;
      activeMapPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, ts: Date.now() });

      if (activeMapPointers.size === 2) {
        const m = getPinchMetrics();
        const rect = mapViewport.getBoundingClientRect();
        const ax = m.midX - rect.left;
        const ay = m.midY - rect.top;
        mapPanX += (m.midX - pinchPrevMidX);
        mapPanY += (m.midY - pinchPrevMidY);
        pinchPrevMidX = m.midX;
        pinchPrevMidY = m.midY;
        const nextZoom = pinchStartZoom * (m.dist / pinchStartDist);
        setMapZoom(nextZoom, ax, ay);
        return;
      }

      if (!isDragging || activeMapPointers.size !== 1) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      const threshold = e.pointerType === 'touch' ? 9 : 4;
      if (Math.abs(dx) > threshold || Math.abs(dy) > threshold) dragMoved = true;
      mapPanX = panStartX + dx;
      mapPanY = panStartY + dy;
      applyMapTransform();
    });

    const handleMapPointerEnd = (e, cancelled) => {
      if (!activeMapPointers.has(e.pointerId)) return;
      activeMapPointers.delete(e.pointerId);

      if (activeMapPointers.size === 1) {
        const remaining = Array.from(activeMapPointers.values())[0];
        isDragging = true;
        dragMoved = true;
        dragStartX = remaining.x;
        dragStartY = remaining.y;
        panStartX = mapPanX;
        panStartY = mapPanY;
        return;
      }

      if (activeMapPointers.size === 0) {
        const wasTap = !cancelled && !dragMoved && !pinchUsed;
        isDragging = false;
        pinchUsed = false;
        if (wasTap && !roundLocked && mapCanvas) {
          const rect = mapCanvas.getBoundingClientRect();
          const xPct = ((e.clientX - rect.left) / rect.width) * 100;
          const yPct = ((e.clientY - rect.top) / rect.height) * 100;
          if (xPct >= 0 && xPct <= 100 && yPct >= 0 && yPct <= 100) {
            currentGuess = { x: xPct, y: yPct };
            placePin(pinGuess, xPct, yPct);
            if (guessBtn) {
              guessBtn.disabled = false;
              guessBtn.innerHTML = '<i class="fa-solid fa-check"></i> Lock In Guess';
            }
          }
        }
      }
    };

    mapViewport.addEventListener('pointerup', (e) => handleMapPointerEnd(e, false));
    mapViewport.addEventListener('pointercancel', (e) => handleMapPointerEnd(e, true));
    mapViewport.addEventListener('lostpointercapture', (e) => {
      if (activeMapPointers.has(e.pointerId)) handleMapPointerEnd(e, true);
    });
  }

  function toggleFullscreenMap(forceState) {
    if (!minimapDock) return;
    clearMapPointers();
    const next = typeof forceState === 'boolean' ? forceState : !minimapDock.classList.contains('fullscreen');
    minimapDock.classList.toggle('fullscreen', next);
    if (btnMapFullscreen) {
      btnMapFullscreen.classList.toggle('active', next);
      btnMapFullscreen.innerHTML = next ? '<i class="fa-solid fa-compress"></i>' : '<i class="fa-solid fa-expand"></i>';
    }
    setTimeout(() => {
      if (next && mapZoom > getMinMapZoom() + 0.08) {
        applyMapTransform();
      } else {
        resetMapView();
      }
    }, 60);
  }

  if (btnMapFullscreen) btnMapFullscreen.addEventListener('click', () => toggleFullscreenMap());
  if (btnMobileMap) btnMobileMap.addEventListener('click', () => toggleFullscreenMap(true));
  if (btnBackToPhoto) btnBackToPhoto.addEventListener('click', () => toggleFullscreenMap(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && minimapDock && minimapDock.classList.contains('fullscreen')) {
      toggleFullscreenMap(false);
    }
  });

  if (minimapDock) {
    minimapDock.addEventListener('transitionend', (e) => {
      if (e.propertyName === 'width' || e.propertyName === 'height') {
        applyMapTransform();
      }
    });
  }

  if (btnMapPinSize && minimapDock) {
    btnMapPinSize.addEventListener('click', () => {
      const active = btnMapPinSize.classList.toggle('active');
      minimapDock.classList.toggle('expanded', active);
      setTimeout(applyMapTransform, 240);
    });
  }
  if (btnZoomIn) btnZoomIn.addEventListener('click', () => setMapZoom(mapZoom * 1.35));
  if (btnZoomOut) btnZoomOut.addEventListener('click', () => setMapZoom(mapZoom / 1.35));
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
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(txt)}`, '_blank', 'noopener');
    });
  }

  lbTabs.forEach(btn => {
    btn.addEventListener('click', () => {
      activeLbTab = btn.getAttribute('data-lb-tab') || 'daily';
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
            note: fbNoteInput ? fbNoteInput.value.trim() : ''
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

  loadCurrentUser().then(() => {
    loadAllSpots();
    loadLeaderboard();
  });
});
