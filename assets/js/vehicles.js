document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('vehicles-grid');
  const searchInput = document.getElementById('vehicle-search-input');
  const sortSelect = document.getElementById('vehicle-sort-select');
  const chips = document.querySelectorAll('.catalog-chips-bar .filter-chip');
  const countDisplay = document.getElementById('vehicles-count-display');
  const loadMoreBtn = document.getElementById('btn-load-more-vehicles');
  const loadMoreWrap = document.getElementById('load-more-wrap');

  let allVehicles = [];
  let currentCategory = 'all';
  let searchQuery = '';
  let currentSort = 'name-asc';
  let displayedCount = 30;
  const PAGE_SIZE = 30;

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function renderStatRow(label, val) {
    if (val === null || val === undefined || isNaN(val)) return '';
    const pct = Math.min(100, Math.max(0, Math.round((val / 10) * 100)));
    return `
      <div class="catalog-stat-row">
        <span class="catalog-stat-name">${label}</span>
        <div class="catalog-stat-track">
          <div class="catalog-stat-fill" style="width: ${pct}%;"></div>
        </div>
        <span class="catalog-stat-val">${val.toFixed(1)}</span>
      </div>
    `;
  }

  function renderCard(v) {
    const hasStats = (v.speed !== null || v.acceleration !== null || v.handling !== null);
    const imgSrc = v.image || 'assets/brand/favicon-512x512.png';
    const fallbackSrc = 'assets/brand/favicon-512x512.png';

    let statsHtml = '';
    if (hasStats) {
      statsHtml = `
        <div class="catalog-stats-list">
          ${renderStatRow('Speed', v.speed)}
          ${renderStatRow('Accel', v.acceleration)}
          ${renderStatRow('Handling', v.handling)}
        </div>
      `;
    }

    return `
      <article class="catalog-card" data-id="${escapeHtml(v.id)}">
        <div class="catalog-card-media">
          <img class="catalog-card-img" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(v.name)}" loading="lazy" onerror="this.src='${fallbackSrc}'; this.style.objectFit='contain';">
          <span class="catalog-card-badge">${escapeHtml(v.category)}</span>
        </div>
        <div class="catalog-card-body">
          <div class="catalog-card-header">
            <h2 class="catalog-card-title"><a href="/vehicles/${encodeURIComponent(v.id)}" style="color:inherit;text-decoration:none;">${escapeHtml(v.name)}</a></h2>
            <div class="catalog-card-subtitle">
              ${v.real_name ? `<span>Real: ${escapeHtml(v.real_name)}</span>` : ''}
              ${v.manufacturer && v.real_name ? `<span>&bull;</span>` : ''}
              ${v.manufacturer ? `<span>${escapeHtml(v.manufacturer)}</span>` : ''}
            </div>
          </div>

          ${statsHtml}

          ${v.summary ? `<p class="catalog-card-desc">${escapeHtml(v.summary)}</p>` : ''}

          <div class="catalog-meta-pills">
            ${v.price ? `<span class="catalog-pill">Price: <span class="catalog-pill-value">${escapeHtml(v.price)}</span></span>` : ''}
            ${v.drivetrain ? `<span class="catalog-pill">Drive: <span class="catalog-pill-value">${escapeHtml(v.drivetrain)}</span></span>` : ''}
            ${v.seats ? `<span class="catalog-pill">Seats: <span class="catalog-pill-value">${escapeHtml(v.seats)}</span></span>` : ''}
            ${v.where ? `<span class="catalog-pill" title="${escapeHtml(v.where)}">Spawn: <span class="catalog-pill-value">Story / Map</span></span>` : ''}
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.06);">
            <a href="https://map.vicecityhub.eu/?q=${encodeURIComponent(v.name)}${(() => { const m = String(v.where || v.summary || '').match(/Peacock Estates|Ambrosia|Vice Beach|Starfish Island|Stockyard|Port Gellhorn|Key Lento|Grassrivers|Capri|Kelly County|Downtown|Vice City/i); return m ? '&area=' + encodeURIComponent(m[0]) : ''; })()}" style="display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:7px;background:rgba(74,222,128,0.12);border:1px solid rgba(74,222,128,0.32);color:#4ade80;font-size:0.76rem;font-weight:700;text-decoration:none;" title="Search ${escapeHtml(v.name)} on the Interactive Leonida Map for its exact or approximate spawn zone"><i class="fa-solid fa-map-location-dot"></i> Find on Map</a>
            <a href="/vehicles/${encodeURIComponent(v.id)}" style="display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:7px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);color:#cbd5e1;font-size:0.76rem;font-weight:600;text-decoration:none;">Full Specs &rarr;</a>
          </div>
        </div>
      </article>
    `;
  }

  function parsePrice(p) {
    if (!p) return 0;
    return parseInt(String(p).replace(/[^0-9]/g, ''), 10) || 0;
  }

  function getFilteredAndSorted() {
    let list = allVehicles.filter(item => {
      let matchCat = true;
      if (currentCategory === 'fastest') {
        matchCat = (item.speed || 0) >= 7.0;
      } else if (currentCategory === 'boats-aircraft') {
        matchCat = item.category === 'Boats' || item.category === 'Helicopters' || item.category === 'Planes';
      } else if (currentCategory !== 'all') {
        matchCat = item.category === currentCategory;
      }

      if (!matchCat) return false;
      if (!searchQuery) return true;
      const q = searchQuery;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.real_name && item.real_name.toLowerCase().includes(q)) ||
        (item.manufacturer && item.manufacturer.toLowerCase().includes(q)) ||
        (item.category && item.category.toLowerCase().includes(q)) ||
        (item.summary && item.summary.toLowerCase().includes(q))
      );
    });

    list.sort((a, b) => {
      if (currentSort === 'name-asc') return a.name.localeCompare(b.name);
      if (currentSort === 'name-desc') return b.name.localeCompare(a.name);
      if (currentSort === 'speed-desc') return (b.speed || 0) - (a.speed || 0);
      if (currentSort === 'accel-desc') return (b.acceleration || 0) - (a.acceleration || 0);
      if (currentSort === 'handling-desc') return (b.handling || 0) - (a.handling || 0);
      if (currentSort === 'price-asc') return (parsePrice(a.price) || 999999999) - (parsePrice(b.price) || 999999999);
      if (currentSort === 'price-desc') return parsePrice(b.price) - parsePrice(a.price);
      return 0;
    });

    return list;
  }

  function updateView() {
    if (!container) return;
    const filtered = getFilteredAndSorted();
    const total = filtered.length;

    if (countDisplay) {
      countDisplay.textContent = `Showing ${Math.min(displayedCount, total)} of ${total} vehicles`;
    }

    if (total === 0) {
      container.innerHTML = `
        <div class="empty-feed-state" style="grid-column: 1 / -1; padding: 48px 16px;">
          <h3 style="color: var(--text-main); font-size: 1.1rem; margin-bottom: 8px;">No vehicles found</h3>
          <p style="color: var(--text-muted); font-size: 0.88rem;">Try adjusting your search query or selecting a different category filter.</p>
        </div>
      `;
      if (loadMoreWrap) loadMoreWrap.style.display = 'none';
      return;
    }

    const slice = filtered.slice(0, displayedCount);
    container.innerHTML = slice.map(renderCard).join('');

    if (loadMoreWrap) {
      loadMoreWrap.style.display = displayedCount < total ? 'flex' : 'none';
    }
  }

  chips.forEach(chip => {
    chip.addEventListener('click', () => {
      chips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentCategory = chip.dataset.category || 'all';
      if (currentCategory === 'fastest') {
        currentSort = 'speed-desc';
        if (sortSelect) sortSelect.value = 'speed-desc';
      }
      displayedCount = PAGE_SIZE;
      updateView();
    });
  });

  if (searchInput) {
    let debounceTimer;
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        searchQuery = searchInput.value.toLowerCase().trim();
        displayedCount = PAGE_SIZE;
        updateView();
      }, 180);
    });
  }

  if (sortSelect) {
    sortSelect.addEventListener('change', () => {
      currentSort = sortSelect.value;
      displayedCount = PAGE_SIZE;
      updateView();
    });
  }

  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      displayedCount += PAGE_SIZE;
      updateView();
    });
  }

  fetch('assets/data/vehicles.json?v=1.1')
    .then(r => r.ok ? r.json() : [])
    .then(data => {
      allVehicles = Array.isArray(data) ? data : [];
      updateView();
    })
    .catch(() => {
      if (container) {
        container.innerHTML = `
          <div class="empty-feed-state" style="grid-column: 1 / -1; padding: 48px 16px;">
            <p style="color: #fca5a5; font-size: 0.9rem;">Unable to load vehicle database. Please refresh the page.</p>
          </div>
        `;
      }
    });
});
