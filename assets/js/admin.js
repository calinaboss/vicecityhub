document.addEventListener('DOMContentLoaded', () => {
      const welcomeLine = document.getElementById('admin-welcome-line');
      const btnRefresh = document.getElementById('btn-refresh-admin');
      const tabButtons = document.querySelectorAll('[data-admin-tab]');
      const officialList = document.getElementById('admin-official-list');
      const pendingDiscordsList = document.getElementById('admin-pending-discords-list');
      const approvedDiscordsList = document.getElementById('admin-approved-discords-list');
      const allPostsList = document.getElementById('admin-all-posts-list');
      const usersList = document.getElementById('admin-users-list');
      const ticketsList = document.getElementById('admin-tickets-list');
      const honeypotList = document.getElementById('admin-honeypot-list');
      const contestList = document.getElementById('admin-contest-list');
      const contestFilterSelect = document.getElementById('admin-contest-filter');
      const btnExportContestCsv = document.getElementById('btn-export-contest-csv');
      const btnClearHoneypot = document.getElementById('btn-clear-honeypot-logs');
      const waitlistList = document.getElementById('admin-waitlist-list');
      const waitlistSearchInput = document.getElementById('admin-waitlist-search');
      const btnCopyWaitlist = document.getElementById('btn-copy-waitlist-emails');
      const btnExportWaitlistCsv = document.getElementById('btn-export-waitlist-csv');
      const feedbackList = document.getElementById('admin-feedback-list');
      const feedbackSearchInput = document.getElementById('admin-feedback-search');
      let cachedContestEntries = [];
      let cachedWaitlistEntries = [];
      let cachedFeedbackEntries = [];
      const userSearchInput = document.getElementById('admin-user-search');

      let cachedUsers = [];
      let totalUsersCount = 0;

      function showToast(msg) {
        const toast = document.getElementById('toast-notification');
        const toastText = document.getElementById('toast-text');
        if (!toast || !toastText) return;
        toastText.textContent = msg;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
      }

      function escapeHtml(str) {
        if (!str) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');
      }

      function safeHttpsUrl(url) {
        try {
          const u = new URL(String(url || '').trim());
          return u.protocol === 'https:' ? u.href : '';
        } catch (e) {
          return '';
        }
      }

      tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
          tabButtons.forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          const target = btn.getAttribute('data-admin-tab');
          document.querySelectorAll('.admin-tab-panel').forEach(panel => {
            panel.style.display = panel.id === `admin-tab-${target}` ? 'block' : 'none';
          });
        });
      });

      async function runAdminAction(action, targetId, confirmMsg) {
        if (confirmMsg && !window.confirm(confirmMsg)) return;
        try {
          const res = await fetch('/api/admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ action, targetId })
          });
          const data = await res.json();
          if (!res.ok) {
            showToast(data.error || 'Action failed');
            return;
          }
          showToast('Moderation action applied!');
          await loadAdminData();
        } catch (err) {
          showToast('Network error');
        }
      }

      function renderOfficialPending(items) {
        document.getElementById('count-pending-official').textContent = items.length;
        if (items.length === 0) {
          officialList.innerHTML = `<div class="empty-feed-state" style="padding: 24px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No Official News posts waiting for approval.</p></div>`;
          return;
        }
        officialList.innerHTML = items.map(p => `
          <div class="admin-row-item">
            <div class="admin-row-info">
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span class="badge-pill mod">OFFICIAL PENDING</span>
                <strong>${escapeHtml(p.title)}</strong>
                <span style="font-size: 0.76rem; color: var(--text-dim);">by @${escapeHtml(p.username)} &bull; ${escapeHtml((p.created_at || '').slice(0, 16))}</span>
              </div>
              <p style="font-size: 0.83rem; color: var(--text-muted); margin-top: 4px;">${escapeHtml(p.content)}</p>
            </div>
            <div class="admin-row-actions">
              <button type="button" class="btn-post-submit" style="height: 34px; padding: 0 12px; font-size: 0.78rem;" data-act="approve_post" data-id="${escapeHtml(p.id)}">
                <i class="fa-solid fa-check"></i> Approve
              </button>
              <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem; color: #fca5a5;" data-act="reject_post" data-id="${escapeHtml(p.id)}">
                <i class="fa-solid fa-trash-can"></i> Reject
              </button>
            </div>
          </div>
        `).join('');
      }

      function renderDiscords(pending, approved) {
        document.getElementById('count-pending-discords').textContent = pending.length;
        if (pending.length === 0) {
          pendingDiscordsList.innerHTML = `<div class="empty-feed-state" style="padding: 20px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No Discord servers waiting for approval.</p></div>`;
        } else {
          pendingDiscordsList.innerHTML = pending.map(d => {
            const safeInvite = safeHttpsUrl(d.invite_url);
            return `
            <div class="admin-row-item">
              <div class="admin-row-info">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <span class="discord-pill-tag">${escapeHtml(d.tag)}</span>
                  <span class="discord-country-tag">${escapeHtml(d.country_label)}</span>
                  <strong>${escapeHtml(d.name)}</strong>
                  ${safeInvite ? `<a href="${escapeHtml(safeInvite)}" target="_blank" rel="noopener noreferrer" style="font-size: 0.76rem; color: var(--accent-cyan);">${escapeHtml(safeInvite)}</a>` : `<span style="font-size: 0.76rem; color: #fca5a5;">${escapeHtml(d.invite_url || '')}</span>`}
                </div>
                <p style="font-size: 0.82rem; color: var(--text-muted); margin-top: 4px; white-space: pre-line; word-break: break-word;">${escapeHtml(d.description)}</p>
              </div>
              <div class="admin-row-actions">
                <button type="button" class="btn-post-submit" style="height: 34px; padding: 0 12px; font-size: 0.78rem;" data-act="approve_discord" data-id="${escapeHtml(d.id)}">
                  <i class="fa-solid fa-check"></i> Approve
                </button>
                <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem; color: #fca5a5;" data-act="delete_discord" data-id="${escapeHtml(d.id)}">
                  <i class="fa-solid fa-trash-can"></i> Reject
                </button>
              </div>
            </div>
          `;
          }).join('');
        }

        if (approved.length === 0) {
          approvedDiscordsList.innerHTML = `<div class="empty-feed-state" style="padding: 20px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No active Discord servers in directory.</p></div>`;
        } else {
          approvedDiscordsList.innerHTML = approved.map(d => {
            const safeInvite = safeHttpsUrl(d.invite_url);
            return `
            <div class="admin-row-item">
              <div class="admin-row-info">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <span class="discord-pill-tag">${escapeHtml(d.tag)}</span>
                  <strong>${escapeHtml(d.name)}</strong>
                  ${safeInvite ? `<a href="${escapeHtml(safeInvite)}" target="_blank" rel="noopener noreferrer" style="font-size: 0.76rem; color: var(--accent-cyan);">${escapeHtml(safeInvite)}</a>` : `<span style="font-size: 0.76rem; color: #fca5a5;">${escapeHtml(d.invite_url || '')}</span>`}
                </div>
              </div>
              <div class="admin-row-actions">
                <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem; color: #fca5a5;" data-act="delete_discord" data-id="${escapeHtml(d.id)}">
                  <i class="fa-solid fa-trash-can"></i> Remove
                </button>
              </div>
            </div>
          `;
          }).join('');
        }
      }

      function renderAllPosts(posts) {
        document.getElementById('count-all-posts').textContent = posts.length;
        if (posts.length === 0) {
          allPostsList.innerHTML = `<div class="empty-feed-state" style="padding: 24px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No approved community posts in feed.</p></div>`;
          return;
        }
        allPostsList.innerHTML = posts.map(p => {
          const isPinned = Number(p.pinned) === 1;
          return `
            <div class="admin-row-item">
              <div class="admin-row-info">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  ${isPinned ? '<span class="badge-pill mod"><i class="fa-solid fa-thumbtack"></i> PINNED</span>' : ''}
                  <span class="post-category-tag">${escapeHtml(p.category_label || p.category)}</span>
                  <strong>${escapeHtml(p.title)}</strong>
                  <span style="font-size: 0.76rem; color: var(--text-dim);">by @${escapeHtml(p.username)} &bull; ${Number(p.likes_count || 0)} likes</span>
                </div>
                <p style="font-size: 0.82rem; color: var(--text-muted); margin-top: 4px;">${escapeHtml((p.content || '').slice(0, 180))}</p>
              </div>
              <div class="admin-row-actions">
                <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem; color: ${isPinned ? 'var(--accent-pink)' : 'var(--text-main)'};" data-act="pin_post" data-id="${escapeHtml(p.id)}">
                  <i class="fa-solid fa-thumbtack"></i> ${isPinned ? 'Unpin' : 'Pin Post'}
                </button>
                <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem; color: #fca5a5;" data-act="delete_post" data-id="${escapeHtml(p.id)}" data-confirm="Delete this post permanently?">
                  <i class="fa-solid fa-trash-can"></i> Delete
                </button>
              </div>
            </div>
          `;
        }).join('');
      }

      function renderUsersList() {
        const q = (userSearchInput?.value || '').trim().toLowerCase();
        const filtered = cachedUsers.filter(u => !q || (u.username || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q));
        document.getElementById('count-all-users').textContent = (totalUsersCount || cachedUsers.length).toLocaleString();

        if (filtered.length === 0) {
          usersList.innerHTML = `<div class="empty-feed-state" style="padding: 20px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No matching user profiles.</p></div>`;
          return;
        }

        usersList.innerHTML = filtered.map(u => {
          const isAdmin = u.role === 'admin';
          const isBanned = Number(u.is_banned) === 1;
          return `
            <div class="admin-row-item">
              <div class="admin-row-info" style="display: flex; align-items: center; gap: 12px;">
                <img src="${escapeHtml(u.avatar_url || 'assets/brand/favicon-192x192.png')}" alt="${escapeHtml(u.username)}" style="width: 36px; height: 36px; border-radius: 50%; object-fit: cover;">
                <div>
                  <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <a href="profile.html?u=${encodeURIComponent(u.username)}" style="font-weight: 800; color: var(--text-main);">@${escapeHtml(u.username)}</a>
                    <span class="badge-pill ${isAdmin ? 'mod' : 'verified'}">${isAdmin ? 'ADMIN' : 'MEMBER'}</span>
                    ${isBanned ? '<span class="badge-pill mod">SUSPENDED</span>' : ''}
                  </div>
                  <div style="font-size: 0.76rem; color: var(--text-dim);">${escapeHtml(u.email)} &bull; ${Number(u.followers_count || 0)} followers &bull; Joined ${escapeHtml((u.created_at || '').slice(0, 10))}</div>
                </div>
              </div>
              <div class="admin-row-actions">
                <a href="profile.html?u=${encodeURIComponent(u.username)}" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 11px; font-size: 0.76rem;">
                  <i class="fa-solid fa-eye"></i> Profile
                </a>
                ${!isAdmin ? `
                  <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 11px; font-size: 0.76rem;" data-act="${isBanned ? 'unban_user' : 'ban_user'}" data-id="${escapeHtml(u.id)}">
                    <i class="fa-solid fa-ban"></i> ${isBanned ? 'Unban' : 'Suspend'}
                  </button>
                  <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 11px; font-size: 0.76rem; color: #fca5a5;" data-act="delete_user" data-id="${escapeHtml(u.id)}" data-confirm="Permanently delete profile @${escapeHtml(u.username)} and all their posts?">
                    <i class="fa-solid fa-user-xmark"></i> Delete Profile
                  </button>
                ` : ''}
              </div>
            </div>
          `;
        }).join('');
      }

      function renderReports(reports) {
        const countEl = document.getElementById('count-all-reports');
        const reportsList = document.getElementById('admin-reports-list');
        if (countEl) countEl.textContent = reports.length;
        if (!reportsList) return;
        if (reports.length === 0) {
          reportsList.innerHTML = `<div class="empty-feed-state" style="padding: 20px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No reported posts pending review.</p></div>`;
          return;
        }
        reportsList.innerHTML = reports.map(r => `
          <div class="admin-row-item">
            <div class="admin-row-info">
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <span class="badge-pill mod"><i class="fa-solid fa-flag"></i> REPORTED</span>
                <strong>${escapeHtml(r.post_title || 'Post #' + (r.target_id || '').slice(0, 8))}</strong>
                <span style="font-size: 0.76rem; color: var(--text-dim);">Author: @${escapeHtml(r.post_username || r.post_author || 'Unknown')} &bull; ${escapeHtml((r.created_at || '').slice(0, 16))}</span>
              </div>
              <p style="font-size: 0.82rem; color: #fca5a5; margin-top: 4px;"><strong>Report Reason:</strong> ${escapeHtml(r.reason)}</p>
              ${r.post_content ? `<p style="font-size: 0.8rem; color: var(--text-muted); margin-top: 3px;">"${escapeHtml(r.post_content.slice(0, 200))}"</p>` : ''}
            </div>
            <div class="admin-row-actions">
              ${r.target_id ? `
                <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem; color: #fca5a5;" data-act="delete_post" data-id="${escapeHtml(r.target_id)}" data-confirm="Delete this reported post permanently?">
                  <i class="fa-solid fa-trash-can"></i> Delete Post
                </button>
              ` : ''}
              <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem;" data-act="dismiss_report" data-id="${escapeHtml(r.id)}">
                <i class="fa-solid fa-check"></i> Dismiss Report
              </button>
            </div>
          </div>
        `).join('');
      }

      function renderTickets(tickets) {
        document.getElementById('count-all-tickets').textContent = tickets.length;
        if (tickets.length === 0) {
          ticketsList.innerHTML = `<div class="empty-feed-state" style="padding: 20px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No active support ticket chats.</p></div>`;
          return;
        }
        ticketsList.innerHTML = tickets.map(t => {
          const shortId = (t.id || '').slice(0, 8);
          const msgs = Array.isArray(t.messages) && t.messages.length > 0
            ? t.messages
            : [{ sender_role: 'user', sender_name: t.username || 'User', message: t.message, created_at: t.created_at }];

          const messagesHtml = msgs.map(m => {
            const isAdmin = m.sender_role === 'admin';
            return `
              <div class="ticket-chat-bubble ${isAdmin ? 'from-admin' : 'from-user'}">
                <div class="ticket-chat-meta">
                  <strong>${escapeHtml(m.sender_name)}</strong>
                  ${isAdmin ? '<span class="badge-pill mod">ADMIN</span>' : '<span class="badge-pill verified">USER</span>'}
                  <span>${escapeHtml((m.created_at || '').slice(11, 16) || '')}</span>
                </div>
                <div class="ticket-chat-text">${escapeHtml(m.message)}</div>
              </div>
            `;
          }).join('');

          return `
            <div class="ticket-thread-card">
              <div class="ticket-thread-header">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <span class="badge-pill mod">TICKET #${escapeHtml(shortId)}</span>
                  <strong>${escapeHtml(t.subject)}</strong>
                  <span style="font-size: 0.76rem; color: var(--text-dim);">by @${escapeHtml(t.username || 'Guest')} (${escapeHtml(t.email)}) &bull; ${escapeHtml(t.category)}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                  <button type="button" class="btn-secondary" style="height: 32px; min-height: 32px; padding: 0 11px; font-size: 0.76rem; color: #fca5a5;" data-act="close_ticket" data-id="${escapeHtml(t.id)}" data-confirm="Close and permanently erase this temporary ticket chat?">
                    <i class="fa-solid fa-trash-can"></i> Close &amp; Erase Chat
                  </button>
                </div>
              </div>
              <div class="ticket-chat-drawer" style="display: block;">
                <div class="ticket-chat-messages">
                  ${messagesHtml}
                </div>
                <div class="ticket-chat-input-row">
                  <input type="text" class="form-input ticket-reply-input" id="admin-reply-input-${escapeHtml(t.id)}" placeholder="Reply to @${escapeHtml(t.username || 'User')} in live chat..." maxlength="1500">
                  <button type="button" class="btn-post-submit" style="height: 38px; padding: 0 14px; font-size: 0.8rem;" data-admin-reply-ticket="${escapeHtml(t.id)}">
                    <i class="fa-solid fa-paper-plane"></i> Send Reply
                  </button>
                </div>
              </div>
            </div>
          `;
        }).join('');
      }

      async function loadAdminData() {
        try {
          const res = await fetch('/api/admin', { credentials: 'same-origin' });
          if (res.status === 401 || res.status === 403) {
            window.location.replace('/hp');
            return;
          }
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok || !data.admin) {
            const guard = document.getElementById('admin-guard-style');
            if (guard) guard.remove();
            document.body.style.display = '';
            if (welcomeLine) {
              welcomeLine.textContent = data.error || `Failed to load admin data (HTTP ${res.status}). Click Refresh to retry.`;
              welcomeLine.style.color = '#fca5a5';
            }
            return;
          }
          const guard = document.getElementById('admin-guard-style');
          if (guard) guard.remove();
          document.body.style.display = '';

          try {
            const prev = JSON.parse(localStorage.getItem('vicecityhub_user') || '{}');
            localStorage.setItem('vicecityhub_user', JSON.stringify({ ...prev, ...data.admin, role: 'admin' }));
          } catch (e) {}

          if (welcomeLine && data.admin) {
            welcomeLine.style.color = '';
            welcomeLine.textContent = `Logged in as Administrator @${data.admin.username} (${data.admin.email})`;
          }
          renderOfficialPending(data.pendingOfficialPosts || []);
          renderDiscords(data.pendingDiscords || [], data.approvedDiscords || []);
          renderAllPosts(data.allPosts || []);
          cachedUsers = data.users || [];
          totalUsersCount = Number(data.totalUsersCount || cachedUsers.length);
          renderUsersList();
          renderReports(data.reports || []);
          renderTickets(data.tickets || []);
          renderAdminFeedPosts(data.adminFeedPosts || []);
          renderHoneypotLogs(data.honeypotLogs || []);
          renderContestEntries(data.contestEntries || []);
        } catch (err) {
          const guard = document.getElementById('admin-guard-style');
          if (guard) guard.remove();
          document.body.style.display = '';
          if (welcomeLine) {
            welcomeLine.textContent = 'Network or server error loading admin panel. Click Refresh to retry.';
            welcomeLine.style.color = '#fca5a5';
          }
        }
      }

      function renderAdminFeedPosts(serverPosts = []) {
        const countFeedposts = document.getElementById('count-admin-feedposts');
        const countApprovedFeedposts = document.getElementById('count-approved-feedposts');
        const feedpostsList = document.getElementById('admin-feedposts-list');

        let localPosts = [];
        try {
          localPosts = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
        } catch (e) {}

        const combined = [...localPosts];
        serverPosts.forEach(sp => {
          if (!combined.some(p => p.id === sp.id)) {
            combined.push({
              id: sp.id,
              title: sp.title,
              text: sp.content,
              mediaUrl: sp.media_url,
              likes: sp.likes_count || 0,
              time: sp.created_at
            });
          }
        });

        if (countFeedposts) countFeedposts.textContent = combined.length;
        if (countApprovedFeedposts) countApprovedFeedposts.textContent = combined.length;

        if (!feedpostsList) return;
        if (combined.length === 0) {
          feedpostsList.innerHTML = `<div class="empty-feed-state" style="padding: 24px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No admin feed posts published yet.</p></div>`;
          return;
        }

        feedpostsList.innerHTML = combined.map(p => `
          <div class="admin-row-item">
            <div style="display: flex; gap: 14px; align-items: center; width: 100%;">
              <div style="width: 90px; height: 60px; border-radius: 6px; overflow: hidden; background: #000; flex-shrink: 0;">
                <img src="${escapeHtml(p.mediaUrl || '')}" alt="Post image" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.src='assets/brand/favicon-512x512.png'">
              </div>
              <div class="admin-row-info" style="flex: 1;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <span class="badge-pill mod"><i class="fa-solid fa-camera"></i> ADMIN FEED</span>
                  <span style="font-size: 0.76rem; color: var(--text-dim);"><i class="fa-solid fa-thumbs-up"></i> ${escapeHtml(p.likes || 0)} likes &bull; Likes-Only</span>
                </div>
                <p style="font-size: 0.85rem; color: var(--text-main); margin-top: 4px; line-height: 1.4;">${escapeHtml(p.text || '')}</p>
              </div>
            </div>
            <div class="admin-row-actions">
              <a href="index.html#post-${escapeHtml(p.id)}" target="_blank" rel="noopener noreferrer" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem; color: var(--text-main); text-decoration: none; display: inline-flex; align-items: center; gap: 6px;">
                <i class="fa-solid fa-arrow-up-right-from-square"></i> View on Feed
              </a>
              <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 12px; font-size: 0.78rem; color: #fca5a5;" data-act="delete_feedpost" data-id="${escapeHtml(p.id)}" data-confirm="Permanently delete this admin feed post?">
                <i class="fa-solid fa-trash-can"></i> Delete
              </button>
            </div>
          </div>
        `).join('');
      }

      const feedpostForm = document.getElementById('admin-feedpost-form');
      const feedpostFile = document.getElementById('feedpost-file');
      const btnBrowseFeedpostFile = document.getElementById('btn-browse-feedpost-file');
      const feedpostFileName = document.getElementById('feedpost-file-name');
      const feedpostImg = document.getElementById('feedpost-img');
      const feedpostPreviewBox = document.getElementById('feedpost-preview-box');
      const feedpostImgPreview = document.getElementById('feedpost-img-preview');
      const btnRemoveFeedpostPreview = document.getElementById('btn-remove-feedpost-preview');

      if (btnBrowseFeedpostFile && feedpostFile) {
        btnBrowseFeedpostFile.addEventListener('click', (e) => {
          if (e.target.tagName !== 'LABEL') {
            feedpostFile.click();
          }
        });
      }

      let currentFeedBlob = null;

      async function uploadFeedMedia(blob) {
        const arrayBuffer = await blob.arrayBuffer();
        const uint8 = new Uint8Array(arrayBuffer);
        const CHUNK_BYTE_SIZE = 540 * 1024;
        const totalBytes = uint8.byteLength;
        const totalChunks = Math.max(1, Math.ceil(totalBytes / CHUNK_BYTE_SIZE));
        let binary = '';
        const firstSlice = uint8.subarray(0, Math.min(CHUNK_BYTE_SIZE, totalBytes));
        for (let i = 0; i < firstSlice.byteLength; i++) {
          binary += String.fromCharCode(firstSlice[i]);
        }
        const firstB64 = btoa(binary);
        const initRes = await fetch('/api/media?action=init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            mime_type: 'image/jpeg',
            total_bytes: totalBytes,
            total_chunks: totalChunks,
            data_b64: firstB64
          })
        });
        const initData = await initRes.json().catch(() => ({}));
        if (!initRes.ok || !initData.media_id) {
          throw new Error(initData.error || 'Upload failed');
        }
        const mediaId = initData.media_id;
        for (let idx = 1; idx < totalChunks; idx++) {
          const start = idx * CHUNK_BYTE_SIZE;
          const end = Math.min(start + CHUNK_BYTE_SIZE, totalBytes);
          const slice = uint8.subarray(start, end);
          let sliceBin = '';
          for (let j = 0; j < slice.byteLength; j++) {
            sliceBin += String.fromCharCode(slice[j]);
          }
          const sliceB64 = btoa(sliceBin);
          const chunkRes = await fetch('/api/media?action=chunk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
              media_id: mediaId,
              chunk_index: idx,
              data_b64: sliceB64
            })
          });
          if (!chunkRes.ok) throw new Error('Chunk failed');
        }
        return '/api/media?id=' + mediaId;
      }

      if (feedpostFile) {
        feedpostFile.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;

          if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
            showToast('Please select a valid image file (JPG, PNG, WebP, GIF)');
            feedpostFile.value = '';
            currentFeedBlob = null;
            return;
          }

          if (feedpostFileName) {
            feedpostFileName.textContent = file.name;
          }

          const reader = new FileReader();
          reader.onload = (ev) => {
            const rawUrl = ev.target.result;
            const img = new Image();
            img.onload = () => {
              const maxWidth = 1600;
              const maxHeight = 1600;
              let w = img.width;
              let h = img.height;
              if (w > maxWidth || h > maxHeight) {
                const ratio = Math.min(maxWidth / w, maxHeight / h);
                w = Math.round(w * ratio);
                h = Math.round(h * ratio);
              }
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, w, h);
              const processedUrl = canvas.toDataURL('image/jpeg', 0.88);
              canvas.toBlob((b) => {
                currentFeedBlob = b;
              }, 'image/jpeg', 0.88);
              if (feedpostImg) feedpostImg.value = processedUrl;
              if (feedpostImgPreview) feedpostImgPreview.src = processedUrl;
              if (feedpostPreviewBox) feedpostPreviewBox.style.display = 'block';
            };
            img.src = rawUrl;
          };
          reader.readAsDataURL(file);
        });
      }

      if (btnRemoveFeedpostPreview) {
        btnRemoveFeedpostPreview.addEventListener('click', () => {
          if (feedpostFile) feedpostFile.value = '';
          currentFeedBlob = null;
          if (feedpostFileName) feedpostFileName.textContent = 'No file chosen';
          if (feedpostImg) feedpostImg.value = '';
          if (feedpostPreviewBox) feedpostPreviewBox.style.display = 'none';
        });
      }

      if (feedpostImg && feedpostPreviewBox && feedpostImgPreview) {
        feedpostImg.addEventListener('input', () => {
          currentFeedBlob = null;
          const url = (feedpostImg.value || '').trim();
          if (url && (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/') || url.startsWith('data:image/'))) {
            feedpostImgPreview.src = url;
            feedpostPreviewBox.style.display = 'block';
          } else {
            feedpostPreviewBox.style.display = 'none';
          }
        });
      }

      if (feedpostForm) {
        feedpostForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          let media_url = (feedpostImg?.value || '').trim();
          const content = (document.getElementById('feedpost-text')?.value || '').trim();
          if (!media_url || !content) {
            showToast('Please provide both an image and text content.');
            return;
          }
          const submitBtn = document.getElementById('btn-publish-feedpost');
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing...';
          }

          if (currentFeedBlob) {
            try {
              if (submitBtn) submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading image...';
              const upResult = await uploadFeedMedia(currentFeedBlob);
              if (upResult) media_url = upResult;
            } catch (uErr) {}
          }

          if (submitBtn) submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Publishing to feed...';
          let publishedId = 'admin_feed_' + Date.now();
          let serverSuccess = false;

          try {
            const res = await fetch('/api/admin', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({
                action: 'create_feed_post',
                media_url,
                content,
                title: 'ViceCityHub Feed Update'
              })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.id) {
              publishedId = data.id;
              serverSuccess = true;
            } else if (!res.ok) {
              showToast(data.error || 'Server rejected feed post');
              if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Publish to Feed';
              }
              return;
            }
          } catch (err) {}

          const localPost = {
            id: publishedId,
            category: 'admin_feed',
            categoryLabel: 'Official Feed',
            pinned: true,
            author: 'ViceCityHub',
            username: 'vicecityhub',
            badge: 'Admin Feed',
            badgeClass: 'mod',
            title: 'ViceCityHub Feed Update',
            text: content,
            mediaUrl: media_url,
            mediaType: 'image',
            avatar: 'assets/brand/favicon-512x512.png',
            likes: 0,
            isLiked: false,
            bookmarks: 0,
            isBookmarked: false,
            comments: [],
            time: new Date().toISOString()
          };

          try {
            const existingLocal = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
            const filtered = existingLocal.filter(p => p.id !== publishedId);
            filtered.unshift(localPost);
            localStorage.setItem('vicecityhub_admin_feed_posts', JSON.stringify(filtered.slice(0, 15)));
          } catch (e) {
            try {
              const fallbackPost = { ...localPost, mediaUrl: '' };
              const existingLocal = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
              const filtered = existingLocal.filter(p => p.id !== publishedId);
              filtered.unshift(fallbackPost);
              localStorage.setItem('vicecityhub_admin_feed_posts', JSON.stringify(filtered.slice(0, 10)));
            } catch (e2) {}
          }

          showToast('Admin feed post published to hub!');
          feedpostForm.reset();
          currentFeedBlob = null;
          if (feedpostFileName) feedpostFileName.textContent = 'No file chosen';
          if (feedpostPreviewBox) feedpostPreviewBox.style.display = 'none';
          await loadAdminData();

          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Publish to Feed';
          }
        });
      }

      document.body.addEventListener('click', async (e) => {
        const replyBtn = e.target.closest('[data-admin-reply-ticket]');
        if (replyBtn) {
          const tid = replyBtn.getAttribute('data-admin-reply-ticket');
          const input = document.getElementById(`admin-reply-input-${tid}`);
          const msg = (input?.value || '').trim();
          if (!msg) return;
          input.value = '';
          try {
            const res = await fetch('/api/admin', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ action: 'reply_ticket', targetId: tid, message: msg })
            });
            if (res.ok) {
              showToast('Reply sent to user ticket chat!');
              await loadAdminData();
            }
          } catch (err) {}
          return;
        }

        const actBtn = e.target.closest('[data-act]');
        if (!actBtn) return;
        const action = actBtn.getAttribute('data-act');
        const targetId = actBtn.getAttribute('data-id');
        const confirmMsg = actBtn.getAttribute('data-confirm') || '';
        if (action === 'delete_feedpost') {
          if (confirmMsg && !window.confirm(confirmMsg)) return;
          try {
            const cur = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
            const updated = cur.filter(p => p.id !== targetId);
            localStorage.setItem('vicecityhub_admin_feed_posts', JSON.stringify(updated));
          } catch (e) {}
          runAdminAction('delete_post', targetId);
          return;
        }
        if (action && targetId) {
          runAdminAction(action, targetId, confirmMsg);
        }
      });

      function renderHoneypotLogs(logs) {
        const countEl = document.getElementById('count-honeypot-logs');
        if (countEl) countEl.textContent = logs.length;
        if (!honeypotList) return;
        if (logs.length === 0) {
          honeypotList.innerHTML = `<div class="empty-feed-state" style="padding: 24px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No honeypot attempts recorded yet.</p></div>`;
          return;
        }
        honeypotList.innerHTML = logs.map(item => {
          let parsed = {};
          try { parsed = JSON.parse(item.details || '{}'); } catch (e) {}
          const badgeLabel = String(item.event_type || 'HONEYPOT').replace(/^HONEYPOT_/, '').replace(/_/g, ' ');
          const identifier = parsed.identifier || item.details || '';
          const country = parsed.country || 'XX';
          const action = parsed.action || 'login';
          const ua = parsed.ua || '';
          const shortHash = (item.ip_hash || '').slice(0, 12);
          return `
            <div class="admin-row-item">
              <div class="admin-row-info">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <span class="badge-pill mod">${escapeHtml(badgeLabel)}</span>
                  <strong>${escapeHtml(identifier)}</strong>
                  <span style="font-size: 0.76rem; color: var(--text-dim);">${escapeHtml(action)} &bull; ${escapeHtml(country)} &bull; ip:${escapeHtml(shortHash)} &bull; ${escapeHtml((item.created_at || '').slice(0, 19))}</span>
                </div>
                ${ua ? `<p style="font-size: 0.78rem; color: var(--text-muted); margin-top: 4px; word-break: break-word;">${escapeHtml(ua)}</p>` : ''}
              </div>
            </div>
          `;
        }).join('');
      }

      function safeMedalHref(url) {
        try {
          const u = new URL(String(url || ''));
          if (u.protocol === 'https:' && (u.hostname === 'medal.tv' || u.hostname === 'www.medal.tv')) {
            return u.toString();
          }
        } catch (e) {}
        return '';
      }

      function safeLocalVideoUrl(url) {
        const v = String(url || '').trim();
        return /^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(v) ? v : '';
      }

      function renderContestEntries(entries) {
        if (Array.isArray(entries)) cachedContestEntries = entries;
        const countEl = document.getElementById('count-contest-entries');
        if (countEl) countEl.textContent = cachedContestEntries.length;
        if (!contestList) return;
        const filterVal = contestFilterSelect ? contestFilterSelect.value : 'all';
        const list = filterVal === 'all'
          ? cachedContestEntries
          : cachedContestEntries.filter(item => (item.status || 'pending') === filterVal);
        if (list.length === 0) {
          contestList.innerHTML = `<div class="empty-feed-state" style="padding: 24px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No contest submissions in this view.</p></div>`;
          return;
        }
        contestList.innerHTML = list.map(item => {
          const st = item.status || 'pending';
          const statusBadge = st === 'winner'
            ? '<span class="badge-pill" style="background:rgba(250,204,21,0.16);color:#facc15;border:1px solid rgba(250,204,21,0.4);">WINNER</span>'
            : (st === 'shortlisted'
              ? '<span class="badge-pill" style="background:rgba(56,189,248,0.16);color:#38bdf8;border:1px solid rgba(56,189,248,0.4);">SHORTLISTED</span>'
              : '<span class="badge-pill">PENDING</span>');
          const medalHref = safeMedalHref(item.medal_url);
          const videoSrc = safeLocalVideoUrl(item.video_url);
          return `
            <div class="admin-row-item" style="align-items: flex-start;">
              <div class="admin-row-info" style="flex: 1;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  ${statusBadge}
                  <span class="badge-pill mod">${escapeHtml(item.category || 'GTA Edit')}</span>
                  <span class="badge-pill verified">${escapeHtml(item.platform || 'PC')}</span>
                  <strong>@${escapeHtml(item.username)}</strong>
                  ${item.full_name ? `<span style="font-size: 0.8rem; color: #e2e8f0;">(${escapeHtml(item.full_name)})</span>` : ''}
                  <span style="font-size: 0.76rem; color: var(--text-dim);">${escapeHtml((item.created_at || '').slice(0, 19))}</span>
                </div>
                ${item.medal_username ? `<div style="margin-top: 5px; font-size: 0.8rem; color: #4ade80;"><strong>Medal.tv Username:</strong> ${escapeHtml(item.medal_username)}</div>` : ''}
                ${item.contact_info ? `<div style="margin-top: 4px; font-size: 0.8rem; color: #cbd5e1;"><strong>Contact:</strong> ${escapeHtml(item.contact_info)}</div>` : ''}
                ${medalHref ? `<div style="margin-top: 4px;"><a href="${escapeHtml(medalHref)}" target="_blank" rel="noopener noreferrer" style="font-size: 0.82rem; color: var(--accent-cyan); word-break: break-all;">Medal Link: ${escapeHtml(medalHref)}</a></div>` : ''}
                ${videoSrc ? `<div style="margin-top: 8px;"><video src="${escapeHtml(videoSrc)}" controls preload="metadata" style="max-width: 340px; width: 100%; border-radius: 8px; background: #000; border: 1px solid rgba(255,255,255,0.12);"></video><div style="margin-top: 4px;"><a href="${escapeHtml(videoSrc)}" download="contest-clip.mp4" style="font-size: 0.76rem; color: #4ade80;">Download Original MP4</a></div></div>` : ''}
              </div>
              <div class="admin-row-actions">
                ${st !== 'shortlisted' ? `<button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 10px; font-size: 0.76rem; color: #38bdf8;" data-act="shortlist_contest_entry" data-id="${escapeHtml(item.id)}">Shortlist</button>` : ''}
                ${st !== 'winner' ? `<button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 10px; font-size: 0.76rem; color: #facc15;" data-act="winner_contest_entry" data-id="${escapeHtml(item.id)}">Winner</button>` : `<button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 10px; font-size: 0.76rem;" data-act="reset_contest_entry" data-id="${escapeHtml(item.id)}">Reset</button>`}
                <button type="button" class="btn-secondary" style="height: 34px; min-height: 34px; padding: 0 10px; font-size: 0.76rem; color: #fca5a5;" data-act="delete_contest_entry" data-id="${escapeHtml(item.id)}" data-confirm="Delete this contest entry?">Delete</button>
              </div>
            </div>
          `;
        }).join('');
      }

      if (contestFilterSelect) {
        contestFilterSelect.addEventListener('change', () => renderContestEntries());
      }

      if (btnExportContestCsv) {
        btnExportContestCsv.addEventListener('click', () => {
          const rows = [['Account', 'Name', 'Medal Username', 'Contact', 'Category', 'Platform', 'Status', 'Medal URL', 'Video URL', 'Submitted At']];
          cachedContestEntries.forEach(e => {
            rows.push([
              e.username || '',
              e.full_name || '',
              e.medal_username || '',
              e.contact_info || '',
              e.category || '',
              e.platform || 'PC',
              e.status || 'pending',
              e.medal_url || '',
              e.video_url ? (window.location.origin + e.video_url) : '',
              e.created_at || ''
            ]);
          });
          const csv = rows.map(r => r.map(safeCsvCell).join(',')).join('\n');
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'vicecityhub-medal-contest-entries.csv';
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
        });
      }

      if (btnClearHoneypot) {
        btnClearHoneypot.addEventListener('click', () => {
          runAdminAction('clear_honeypot_logs', 'all', 'Clear all recorded honeypot logs?');
        });
      }

      if (userSearchInput) userSearchInput.addEventListener('input', renderUsersList);
      if (btnRefresh) btnRefresh.addEventListener('click', () => {
        loadAdminData();
        loadWaitlistEntries();
        loadFeedbackEntries();
      });

      function safeCsvCell(v) {
        let s = String(v === null || v === undefined ? '' : v).replace(/\r?\n/g, ' ').trim();
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return '"' + s.replace(/"/g, '""') + '"';
      }

      function renderWaitlistEntries() {
        const countEl = document.getElementById('count-waitlist-entries');
        if (countEl) countEl.textContent = String(cachedWaitlistEntries.length);
        if (!waitlistList) return;
        const q = waitlistSearchInput ? waitlistSearchInput.value.trim().toLowerCase() : '';
        const list = cachedWaitlistEntries.filter(item => !q || String(item.email || '').toLowerCase().includes(q));
        if (list.length === 0) {
          waitlistList.innerHTML = '<div class="empty-feed-state" style="padding: 24px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No waitlist emails yet.</p></div>';
          return;
        }
        waitlistList.innerHTML = '';
        list.forEach(item => {
          const row = document.createElement('div');
          row.className = 'admin-row-item';

          const info = document.createElement('div');
          info.className = 'admin-row-info';
          const top = document.createElement('div');
          top.style.display = 'flex';
          top.style.alignItems = 'center';
          top.style.gap = '10px';
          top.style.flexWrap = 'wrap';

          const em = document.createElement('strong');
          em.textContent = item.email || '';
          const src = document.createElement('span');
          src.className = 'badge-pill verified';
          src.textContent = item.source || 'shop.vicecityhub.eu';
          const dt = document.createElement('span');
          dt.style.fontSize = '0.76rem';
          dt.style.color = 'var(--text-dim)';
          dt.textContent = (item.createdAt || '').replace('T', ' ').slice(0, 19);

          top.appendChild(em);
          top.appendChild(src);
          top.appendChild(dt);
          info.appendChild(top);

          const actions = document.createElement('div');
          actions.className = 'admin-row-actions';
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-secondary';
          delBtn.style.height = '34px';
          delBtn.style.minHeight = '34px';
          delBtn.style.padding = '0 10px';
          delBtn.style.fontSize = '0.76rem';
          delBtn.style.color = '#fca5a5';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', async () => {
            if (!window.confirm('Remove ' + item.email + ' from waitlist?')) return;
            try {
              const res = await fetch('/api/plates/waitlist', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ViStoreAdmin' },
                body: JSON.stringify({ action: 'delete', id: item.id })
              });
              if (res.ok) {
                showToast('Waitlist email removed');
                await loadWaitlistEntries();
              } else {
                showToast('Failed to delete entry');
              }
            } catch (e) {
              showToast('Network error');
            }
          });
          actions.appendChild(delBtn);

          row.appendChild(info);
          row.appendChild(actions);
          waitlistList.appendChild(row);
        });
      }

      async function loadWaitlistEntries() {
        try {
          const res = await fetch('/api/plates/waitlist', { credentials: 'same-origin' });
          if (!res.ok) return;
          const data = await res.json();
          if (data && data.ok && Array.isArray(data.entries)) {
            cachedWaitlistEntries = data.entries;
            renderWaitlistEntries();
          }
        } catch (e) {}
      }

      if (waitlistSearchInput) {
        waitlistSearchInput.addEventListener('input', renderWaitlistEntries);
      }

      if (btnCopyWaitlist) {
        btnCopyWaitlist.addEventListener('click', async () => {
          const all = cachedWaitlistEntries.map(e => e.email).filter(Boolean).join(', ');
          if (!all) { showToast('No emails to copy'); return; }
          try {
            await navigator.clipboard.writeText(all);
            showToast('Copied ' + cachedWaitlistEntries.length + ' emails');
          } catch (e) {
            showToast('Copy failed');
          }
        });
      }

      if (btnExportWaitlistCsv) {
        btnExportWaitlistCsv.addEventListener('click', () => {
          const rows = [['Email', 'Source', 'Joined At (ISO)'].map(safeCsvCell).join(',')];
          cachedWaitlistEntries.forEach(e => {
            rows.push([e.email || '', e.source || '', e.createdAt || ''].map(safeCsvCell).join(','));
          });
          const blob = new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'vistore-waitlist-' + new Date().toISOString().slice(0, 10) + '.csv';
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
        });
      }

      function renderFeedbackEntries() {
        const countEl = document.getElementById('count-feedback-entries');
        if (countEl) countEl.textContent = String(cachedFeedbackEntries.length);
        if (!feedbackList) return;
        const q = feedbackSearchInput ? feedbackSearchInput.value.trim().toLowerCase() : '';
        const list = cachedFeedbackEntries.filter(item =>
          !q ||
          String(item.message || '').toLowerCase().includes(q) ||
          String(item.email || '').toLowerCase().includes(q) ||
          String(item.category || '').toLowerCase().includes(q)
        );
        if (list.length === 0) {
          feedbackList.innerHTML = '<div class="empty-feed-state" style="padding: 24px 0;"><p style="color: var(--text-muted); font-size: 0.85rem;">No shop feedback yet.</p></div>';
          return;
        }
        feedbackList.innerHTML = '';
        list.forEach(item => {
          const row = document.createElement('div');
          row.className = 'admin-row-item';

          const info = document.createElement('div');
          info.className = 'admin-row-info';

          const top = document.createElement('div');
          top.style.display = 'flex';
          top.style.alignItems = 'center';
          top.style.gap = '8px';
          top.style.flexWrap = 'wrap';

          const cat = document.createElement('span');
          cat.className = 'badge-pill verified';
          cat.textContent = item.category === 'merch' ? 'Merch Idea' : (item.category === 'design' ? 'Design Request' : 'Store Feedback');

          const dt = document.createElement('span');
          dt.style.fontSize = '0.76rem';
          dt.style.color = 'var(--text-dim)';
          dt.textContent = (item.createdAt || '').replace('T', ' ').slice(0, 19);

          top.appendChild(cat);
          if (item.email) {
            const em = document.createElement('span');
            em.style.fontSize = '0.78rem';
            em.style.color = 'var(--text-muted)';
            em.textContent = item.email;
            top.appendChild(em);
          }
          top.appendChild(dt);

          const msg = document.createElement('div');
          msg.style.marginTop = '6px';
          msg.style.fontSize = '0.88rem';
          msg.style.lineHeight = '1.45';
          msg.style.whiteSpace = 'pre-wrap';
          msg.style.wordBreak = 'break-word';
          msg.textContent = item.message || '';

          info.appendChild(top);
          info.appendChild(msg);

          const actions = document.createElement('div');
          actions.className = 'admin-row-actions';
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-secondary';
          delBtn.style.height = '34px';
          delBtn.style.minHeight = '34px';
          delBtn.style.padding = '0 10px';
          delBtn.style.fontSize = '0.76rem';
          delBtn.style.color = '#fca5a5';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', async () => {
            if (!window.confirm('Delete this feedback entry?')) return;
            try {
              const res = await fetch('/api/plates/feedback', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ViStoreAdmin' },
                body: JSON.stringify({ action: 'delete', id: item.id })
              });
              if (res.ok) {
                showToast('Feedback deleted');
                await loadFeedbackEntries();
              } else {
                showToast('Failed to delete feedback');
              }
            } catch (e) {
              showToast('Network error');
            }
          });
          actions.appendChild(delBtn);

          row.appendChild(info);
          row.appendChild(actions);
          feedbackList.appendChild(row);
        });
      }

      async function loadFeedbackEntries() {
        try {
          const res = await fetch('/api/plates/feedback', { credentials: 'same-origin' });
          if (!res.ok) return;
          const data = await res.json();
          if (data && data.ok && Array.isArray(data.entries)) {
            cachedFeedbackEntries = data.entries;
            renderFeedbackEntries();
          }
        } catch (e) {}
      }

      if (feedbackSearchInput) {
        feedbackSearchInput.addEventListener('input', renderFeedbackEntries);
      }

      loadAdminData();
      loadWaitlistEntries();
      loadFeedbackEntries();
    });
