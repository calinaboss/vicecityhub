document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('weapons-grid');
  const searchInput = document.getElementById('weapon-search-input');
  const sortSelect = document.getElementById('weapon-sort-select');
  const chips = document.querySelectorAll('.catalog-chips-bar .filter-chip');
  const countDisplay = document.getElementById('weapons-count-display');
  const loadMoreBtn = document.getElementById('btn-load-more-weapons');
  const loadMoreWrap = document.getElementById('load-more-wrap');

  let allWeapons = [];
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

  function renderCard(w) {
    const hasStats = (w.damage !== null || w.accuracy !== null || w.range !== null || w.handling !== null);
    const imgSrc = w.image || 'assets/brand/favicon-128x128.webp';
    const fallbackSrc = 'assets/brand/favicon-128x128.webp';

    let statsHtml = '';
    if (hasStats) {
      statsHtml = `
        <div class="catalog-stats-list">
          ${renderStatRow('Damage', w.damage)}
          ${renderStatRow('Accuracy', w.accuracy)}
          ${renderStatRow('Range', w.range)}
          ${renderStatRow('Handling', w.handling)}
        </div>
      `;
    }

    return `
      <article class="catalog-card" data-id="${escapeHtml(w.id)}">
        <div class="catalog-card-media">
          <img class="catalog-card-img" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(w.name)}" loading="lazy" onerror="this.src='${fallbackSrc}'; this.style.objectFit='contain';">
          <span class="catalog-card-badge">${escapeHtml(w.category)}</span>
        </div>
        <div class="catalog-card-body">
          <div class="catalog-card-header">
            <h2 class="catalog-card-title">${escapeHtml(w.name)}</h2>
            <div class="catalog-card-subtitle">
              ${w.manufacturer ? `<span>${escapeHtml(w.manufacturer)}</span>` : ''}
              ${w.manufacturer && w.ammo ? `<span>&bull;</span>` : ''}
              ${w.ammo ? `<span>Caliber: ${escapeHtml(w.ammo)}</span>` : ''}
            </div>
          </div>

          ${statsHtml}

          ${w.summary ? `<p class="catalog-card-desc">${escapeHtml(w.summary)}</p>` : ''}

          <div class="catalog-meta-pills">
            ${w.price ? `<span class="catalog-pill">Price: <span class="catalog-pill-value">${escapeHtml(w.price)}</span></span>` : ''}
            ${w.magazine ? `<span class="catalog-pill">Mag: <span class="catalog-pill-value">${escapeHtml(w.magazine)}</span></span>` : ''}
            ${w.mods ? `<span class="catalog-pill" title="${escapeHtml(w.mods)}">Mods: <span class="catalog-pill-value">Available</span></span>` : ''}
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
    let list = allWeapons.filter(item => {
      let matchCat = true;
      if (currentCategory === 'Throwable') {
        matchCat = item.category === 'Throwable' || (/knife|blade|grenade|molotov|bomb|throw/i.test(item.name + ' ' + (item.raw_class || '') + ' ' + (item.summary || '')) && item.category !== 'Heavy');
      } else if (currentCategory === 'Equipment') {
        matchCat = item.category === 'Equipment' || item.category === 'Other';
      } else if (currentCategory !== 'all') {
        matchCat = item.category === currentCategory;
      }
      if (!matchCat) return false;
      if (!searchQuery) return true;
      const q = searchQuery;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.manufacturer && item.manufacturer.toLowerCase().includes(q)) ||
        (item.ammo && item.ammo.toLowerCase().includes(q)) ||
        (item.category && item.category.toLowerCase().includes(q)) ||
        (item.summary && item.summary.toLowerCase().includes(q))
      );
    });

    list.sort((a, b) => {
      if (currentSort === 'name-asc') return a.name.localeCompare(b.name);
      if (currentSort === 'name-desc') return b.name.localeCompare(a.name);
      if (currentSort === 'damage-desc') return (b.damage || 0) - (a.damage || 0);
      if (currentSort === 'accuracy-desc') return (b.accuracy || 0) - (a.accuracy || 0);
      if (currentSort === 'range-desc') return (b.range || 0) - (a.range || 0);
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
      countDisplay.textContent = `Showing ${Math.min(displayedCount, total)} of ${total} weapons`;
    }

    if (total === 0) {
      container.innerHTML = `
        <div class="empty-feed-state" style="grid-column: 1 / -1; padding: 48px 16px;">
          <h3 style="color: var(--text-main); font-size: 1.1rem; margin-bottom: 8px;">No weapons found</h3>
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

  fetch('assets/data/weapons.json?v=1.2')
    .then(r => r.ok ? r.json() : [])
    .then(data => {
      allWeapons = Array.isArray(data) ? data : [];
      updateView();
    })
    .catch(() => {
      if (container) {
        container.innerHTML = `
          <div class="empty-feed-state" style="grid-column: 1 / -1; padding: 48px 16px;">
            <p style="color: #fca5a5; font-size: 0.9rem;">Unable to load weapon database. Please refresh the page.</p>
          </div>
        `;
      }
    });
});
