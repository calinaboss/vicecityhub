document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('radios-grid');
  const searchInput = document.getElementById('radio-search-input');
  const chips = document.querySelectorAll('.catalog-chips-bar .filter-chip');
  const countDisplay = document.getElementById('radios-count-display');

  let allRadios = [];
  let currentCategory = 'all';
  let searchQuery = '';

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function getGenreCategory(genre) {
    if (!genre) return 'Various';
    const l = genre.toLowerCase();
    if (l.includes('latin')) return 'Latin';
    if (l.includes('country') || l.includes('americana')) return 'Country';
    if (l.includes('hip-hop') || l.includes('rap') || l.includes('trap')) return 'Hip-Hop';
    if (l.includes('rock') || l.includes('metal') || l.includes('punk')) return 'Rock';
    if (l.includes('dance') || l.includes('electronic') || l.includes('house') || l.includes('techno')) return 'Electronic';
    if (l.includes('pop') || l.includes('r&b') || l.includes('soul') || l.includes('80s')) return 'Pop';
    return 'Various';
  }

  function renderCard(r) {
    const imgSrc = r.image || 'assets/brand/favicon-128x128.webp';
    const fallbackSrc = 'assets/brand/favicon-128x128.webp';
    const genreCat = getGenreCategory(r.genre);
    const hasSongs = Array.isArray(r.songs) && r.songs.length > 0;

    let tracksHtml = '';
    if (hasSongs) {
      const items = r.songs.map((s, idx) => {
        const query = encodeURIComponent(`${s.artist} ${s.title}`);
        return `
          <div class="radio-track-item">
            <div class="radio-track-info">
              <span class="radio-track-artist">${escapeHtml(s.artist)}</span>
              <span style="color: var(--text-dim);">&ndash;</span>
              <span class="radio-track-title">${escapeHtml(s.title)}</span>
            </div>
            <a href="https://www.youtube.com/results?search_query=${query}" target="_blank" rel="noopener noreferrer ugc" class="radio-track-action" title="Listen on YouTube">
              <i class="fa-solid fa-arrow-up-right-from-square"></i> YouTube
            </a>
          </div>
        `;
      }).join('');

      tracksHtml = `
        <div class="radio-tracks-accordion">
          <button type="button" class="radio-tracks-toggle" data-target="tracks-${escapeHtml(r.id)}">
            <span>Confirmed Tracks (${r.songs.length})</span>
            <i class="fa-solid fa-chevron-down toggle-icon"></i>
          </button>
          <div class="radio-tracks-list" id="tracks-${escapeHtml(r.id)}" style="display: none;">
            ${items}
          </div>
        </div>
      `;
    }

    return `
      <article class="catalog-card" data-id="${escapeHtml(r.id)}">
        <div class="catalog-card-media" style="height: 150px; background: #161b22;">
          <img class="catalog-card-img" src="${escapeHtml(imgSrc)}" alt="${escapeHtml(r.name)}" loading="lazy" onerror="this.src='${fallbackSrc}'; this.style.objectFit='contain';">
          <span class="catalog-card-badge">${escapeHtml(genreCat)}</span>
        </div>
        <div class="catalog-card-body">
          <div class="catalog-card-header">
            <h2 class="catalog-card-title">${escapeHtml(r.name)}</h2>
            <div class="catalog-card-subtitle">
              <span>Genre: ${escapeHtml(r.genre || 'Various')}</span>
              ${r.host ? `<span>&bull;</span><span>Host: ${escapeHtml(r.host)}</span>` : ''}
            </div>
          </div>

          ${r.summary ? `<p class="catalog-card-desc">${escapeHtml(r.summary)}</p>` : ''}

          <div class="catalog-meta-pills">
            <span class="catalog-pill">Tracks: <span class="catalog-pill-value">${r.song_count || 0}</span></span>
            ${r.host ? `<span class="catalog-pill">DJs: <span class="catalog-pill-value">${escapeHtml(r.host)}</span></span>` : ''}
          </div>

          ${tracksHtml}
        </div>
      </article>
    `;
  }

  function getFiltered() {
    return allRadios.filter(item => {
      const itemCat = getGenreCategory(item.genre);
      const matchCat = currentCategory === 'all' || itemCat === currentCategory;
      if (!matchCat) return false;
      if (!searchQuery) return true;
      const q = searchQuery;
      const inSongs = Array.isArray(item.songs) && item.songs.some(s => 
        (s.title && s.title.toLowerCase().includes(q)) || 
        (s.artist && s.artist.toLowerCase().includes(q))
      );
      return (
        item.name.toLowerCase().includes(q) ||
        (item.genre && item.genre.toLowerCase().includes(q)) ||
        (item.host && item.host.toLowerCase().includes(q)) ||
        (item.summary && item.summary.toLowerCase().includes(q)) ||
        inSongs
      );
    });
  }

  function updateView() {
    if (!container) return;
    const filtered = getFiltered();
    const total = filtered.length;

    if (countDisplay) {
      countDisplay.textContent = `Showing ${total} radio stations`;
    }

    if (total === 0) {
      container.innerHTML = `
        <div class="empty-feed-state" style="grid-column: 1 / -1; padding: 48px 16px;">
          <h3 style="color: var(--text-main); font-size: 1.1rem; margin-bottom: 8px;">No radio stations found</h3>
          <p style="color: var(--text-muted); font-size: 0.88rem;">Try searching for a different song, artist, or radio station.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(renderCard).join('');

    const toggleBtns = container.querySelectorAll('.radio-tracks-toggle');
    toggleBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.target;
        const listEl = document.getElementById(targetId);
        const icon = btn.querySelector('.toggle-icon');
        if (listEl) {
          const isOpen = listEl.style.display !== 'none';
          listEl.style.display = isOpen ? 'none' : 'flex';
          if (icon) {
            icon.className = isOpen ? 'fa-solid fa-chevron-down toggle-icon' : 'fa-solid fa-chevron-up toggle-icon';
          }
        }
      });
    });
  }

  chips.forEach(chip => {
    chip.addEventListener('click', () => {
      chips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentCategory = chip.dataset.category || 'all';
      updateView();
    });
  });

  if (searchInput) {
    let debounceTimer;
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        searchQuery = searchInput.value.toLowerCase().trim();
        updateView();
      }, 180);
    });
  }

  fetch('assets/data/radios.json?v=1.1')
    .then(r => r.ok ? r.json() : [])
    .then(data => {
      allRadios = Array.isArray(data) ? data : [];
      updateView();
    })
    .catch(() => {
      if (container) {
        container.innerHTML = `
          <div class="empty-feed-state" style="grid-column: 1 / -1; padding: 48px 16px;">
            <p style="color: #fca5a5; font-size: 0.9rem;">Unable to load radio database. Please refresh the page.</p>
          </div>
        `;
      }
    });
});
