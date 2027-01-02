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
  const honeypotSummary = document.getElementById('admin-honeypot-summary');
  const honeypotFilterSelect = document.getElementById('admin-honeypot-filter');
  const honeypotSearchInput = document.getElementById('admin-honeypot-search');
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
  const userSearchInput = document.getElementById('admin-user-search');

  let cachedContestEntries = [];
  let cachedWaitlistEntries = [];
  let cachedFeedbackEntries = [];
  let cachedHoneypotLogs = [];
  let cachedUsers = [];
  let totalUsersCount = 0;

  function showToast(msg) {
    const toast = document.getElementById('toast-notification');
    const toastText = document.getElementById('toast-text');
    if (!toast || !toastText) return;
    toastText.textContent = String(msg || '');
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function createEl(tag, opts, ...children) {
    const node = document.createElement(tag);
    if (opts) {
      if (opts.className) node.className = opts.className;
      if (opts.text !== undefined) node.textContent = String(opts.text);
      if (opts.id) node.id = opts.id;
      if (opts.type) node.type = opts.type;
      if (opts.style) {
        for (const [k, v] of Object.entries(opts.style)) {
          node.style[k] = v;
        }
      }
      if (opts.attrs) {
        for (const [k, v] of Object.entries(opts.attrs)) {
          if (v !== undefined && v !== null) node.setAttribute(k, String(v));
        }
      }
      if (opts.dataset) {
        for (const [k, v] of Object.entries(opts.dataset)) {
          if (v !== undefined && v !== null) node.dataset[k] = String(v);
        }
      }
      if (opts.onClick) {
        node.addEventListener('click', opts.onClick);
      }
    }
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function createIcon(cls, color) {
    const i = document.createElement('i');
    i.className = cls;
    if (color) i.style.color = color;
    return i;
  }

  function setButtonContent(btn, iconCls, label) {
    if (!btn) return;
    btn.replaceChildren(createIcon(iconCls), document.createTextNode(' ' + label));
  }

  function renderEmptyState(container, msg, padding = '24px 0') {
    if (!container) return;
    container.replaceChildren(
      createEl(
        'div',
        { className: 'empty-feed-state', style: { padding } },
        createEl('p', {
          text: msg,
          style: { color: 'var(--text-muted)', fontSize: '0.85rem' }
        })
      )
    );
  }

  function safeHttpsUrl(url) {
    try {
      const u = new URL(String(url || '').trim());
      return u.protocol === 'https:' ? u.href : '';
    } catch (e) {
      return '';
    }
  }

  function safeAvatarUrl(url) {
    const v = String(url || '').trim();
    if (!v) return 'assets/brand/favicon-192x192.png';
    if (/^\/?assets\/[a-zA-Z0-9/_.-]+\.(png|webp|jpg|jpeg|gif)$/i.test(v) && !v.includes('..')) return v;
    if (/^\/api\/(avatar|media)\?[a-zA-Z0-9_=&.%-]{1,120}$/.test(v)) return v;
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v)) return v;
    const https = safeHttpsUrl(v);
    if (https) return https;
    return 'assets/brand/favicon-192x192.png';
  }

  function safeMediaUrl(url) {
    const v = String(url || '').trim();
    if (!v) return 'assets/brand/favicon-512x512.png';
    if (/^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(v)) return v;
    if (/^\/?assets\/[a-zA-Z0-9/_.-]+\.(png|webp|jpg|jpeg|gif)$/i.test(v) && !v.includes('..')) return v;
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v)) return v;
    const https = safeHttpsUrl(v);
    if (https) return https;
    return 'assets/brand/favicon-512x512.png';
  }

  function safePreviewImageUrl(url) {
    const v = String(url || '').trim();
    if (!v) return '';
    if (/^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(v)) return v;
    if (/^\/(?!\/)[a-zA-Z0-9/_.-]+\.(png|webp|jpg|jpeg|gif)(\?[a-zA-Z0-9_=&.-]*)?$/i.test(v) && !v.includes('..')) return v;
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v)) return v;
    return safeHttpsUrl(v);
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

  async function copyTextToClipboard(text, label) {
    const value = String(text || '').trim();
    if (!value) {
      showToast('Nothing to copy');
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      showToast('Copied ' + label + ': ' + value);
    } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('Copied ' + label + ': ' + value);
      } catch (e2) {
        showToast('Copy failed');
      }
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

  function createActionButton({ label, iconCls, className = 'btn-secondary', color, height = '34px', padding = '0 12px', fontSize = '0.78rem', onClick }) {
    const style = { height, padding, fontSize };
    if (className.includes('btn-secondary')) {
      style.minHeight = height;
    }
    if (color) style.color = color;
    const children = [];
    if (iconCls) {
      children.push(createIcon(iconCls));
      children.push(' ' + label);
    } else {
      children.push(label);
    }
    return createEl('button', { type: 'button', className, style, onClick }, ...children);
  }

  function renderOfficialPending(items) {
    const countEl = document.getElementById('count-pending-official');
    if (countEl) countEl.textContent = String(items.length);
    if (!officialList) return;
    if (items.length === 0) {
      renderEmptyState(officialList, 'No Official News posts waiting for approval.', '24px 0');
      return;
    }
    const frag = document.createDocumentFragment();
    items.forEach(p => {
      const meta = createEl(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        createEl('span', { className: 'badge-pill mod', text: 'OFFICIAL PENDING' }),
        createEl('strong', { text: p.title || '' }),
        createEl('span', {
          text: `by @${p.username || ''} \u2022 ${(p.created_at || '').slice(0, 16)}`,
          style: { fontSize: '0.76rem', color: 'var(--text-dim)' }
        })
      );
      const info = createEl(
        'div',
        { className: 'admin-row-info' },
        meta,
        createEl('p', {
          text: p.content || '',
          style: { fontSize: '0.83rem', color: 'var(--text-muted)', marginTop: '4px' }
        })
      );
      const actions = createEl(
        'div',
        { className: 'admin-row-actions' },
        createActionButton({
          label: 'Approve',
          iconCls: 'fa-solid fa-check',
          className: 'btn-post-submit',
          onClick: () => runAdminAction('approve_post', p.id)
        }),
        createActionButton({
          label: 'Reject',
          iconCls: 'fa-solid fa-trash-can',
          color: '#fca5a5',
          onClick: () => runAdminAction('reject_post', p.id)
        })
      );
      frag.appendChild(createEl('div', { className: 'admin-row-item' }, info, actions));
    });
    officialList.replaceChildren(frag);
  }

  function renderDiscords(pending, approved) {
    const countEl = document.getElementById('count-pending-discords');
    if (countEl) countEl.textContent = String(pending.length);
    if (pendingDiscordsList) {
      if (pending.length === 0) {
        renderEmptyState(pendingDiscordsList, 'No Discord servers waiting for approval.', '20px 0');
      } else {
        const frag = document.createDocumentFragment();
        pending.forEach(d => {
          const safeInvite = safeHttpsUrl(d.invite_url);
          const inviteNode = safeInvite
            ? createEl('a', {
                text: safeInvite,
                attrs: { href: safeInvite, target: '_blank', rel: 'noopener noreferrer' },
                style: { fontSize: '0.76rem', color: 'var(--accent-cyan)' }
              })
            : createEl('span', {
                text: d.invite_url || '',
                style: { fontSize: '0.76rem', color: '#fca5a5' }
              });
          const header = createEl(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            createEl('span', { className: 'discord-pill-tag', text: d.tag || '' }),
            createEl('span', { className: 'discord-country-tag', text: d.country_label || '' }),
            createEl('strong', { text: d.name || '' }),
            inviteNode
          );
          const info = createEl(
            'div',
            { className: 'admin-row-info' },
            header,
            createEl('p', {
              text: d.description || '',
              style: {
                fontSize: '0.82rem',
                color: 'var(--text-muted)',
                marginTop: '4px',
                whiteSpace: 'pre-line',
                wordBreak: 'break-word'
              }
            })
          );
          const actions = createEl(
            'div',
            { className: 'admin-row-actions' },
            createActionButton({
              label: 'Approve',
              iconCls: 'fa-solid fa-check',
              className: 'btn-post-submit',
              onClick: () => runAdminAction('approve_discord', d.id)
            }),
            createActionButton({
              label: 'Reject',
              iconCls: 'fa-solid fa-trash-can',
              color: '#fca5a5',
              onClick: () => runAdminAction('delete_discord', d.id)
            })
          );
          frag.appendChild(createEl('div', { className: 'admin-row-item' }, info, actions));
        });
        pendingDiscordsList.replaceChildren(frag);
      }
    }

    if (approvedDiscordsList) {
      if (approved.length === 0) {
        renderEmptyState(approvedDiscordsList, 'No active Discord servers in directory.', '20px 0');
      } else {
        const frag = document.createDocumentFragment();
        approved.forEach(d => {
          const safeInvite = safeHttpsUrl(d.invite_url);
          const inviteNode = safeInvite
            ? createEl('a', {
                text: safeInvite,
                attrs: { href: safeInvite, target: '_blank', rel: 'noopener noreferrer' },
                style: { fontSize: '0.76rem', color: 'var(--accent-cyan)' }
              })
            : createEl('span', {
                text: d.invite_url || '',
                style: { fontSize: '0.76rem', color: '#fca5a5' }
              });
          const header = createEl(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            createEl('span', { className: 'discord-pill-tag', text: d.tag || '' }),
            createEl('strong', { text: d.name || '' }),
            inviteNode
          );
          const info = createEl('div', { className: 'admin-row-info' }, header);
          const actions = createEl(
            'div',
            { className: 'admin-row-actions' },
            createActionButton({
              label: 'Remove',
              iconCls: 'fa-solid fa-trash-can',
              color: '#fca5a5',
              onClick: () => runAdminAction('delete_discord', d.id)
            })
          );
          frag.appendChild(createEl('div', { className: 'admin-row-item' }, info, actions));
        });
        approvedDiscordsList.replaceChildren(frag);
      }
    }
  }

  function renderAllPosts(posts) {
    const countEl = document.getElementById('count-all-posts');
    if (countEl) countEl.textContent = String(posts.length);
    if (!allPostsList) return;
    if (posts.length === 0) {
      renderEmptyState(allPostsList, 'No approved community posts in feed.', '24px 0');
      return;
    }
    const frag = document.createDocumentFragment();
    posts.forEach(p => {
      const isPinned = Number(p.pinned) === 1;
      const top = createEl('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } });
      if (isPinned) {
        top.appendChild(createEl('span', { className: 'badge-pill mod' }, createIcon('fa-solid fa-thumbtack'), ' PINNED'));
      }
      top.appendChild(createEl('span', { className: 'post-category-tag', text: p.category_label || p.category || '' }));
      top.appendChild(createEl('strong', { text: p.title || '' }));
      top.appendChild(createEl('span', {
        text: `by @${p.username || ''} \u2022 ${Number(p.likes_count || 0)} likes`,
        style: { fontSize: '0.76rem', color: 'var(--text-dim)' }
      }));

      const info = createEl(
        'div',
        { className: 'admin-row-info' },
        top,
        createEl('p', {
          text: (p.content || '').slice(0, 180),
          style: { fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '4px' }
        })
      );
      const actions = createEl(
        'div',
        { className: 'admin-row-actions' },
        createActionButton({
          label: isPinned ? 'Unpin' : 'Pin Post',
          iconCls: 'fa-solid fa-thumbtack',
          color: isPinned ? 'var(--accent-pink)' : 'var(--text-main)',
          onClick: () => runAdminAction('pin_post', p.id)
        }),
        createActionButton({
          label: 'Delete',
          iconCls: 'fa-solid fa-trash-can',
          color: '#fca5a5',
          onClick: () => runAdminAction('delete_post', p.id, 'Delete this post permanently?')
        })
      );
      frag.appendChild(createEl('div', { className: 'admin-row-item' }, info, actions));
    });
    allPostsList.replaceChildren(frag);
  }

  function renderUsersList() {
    const q = (userSearchInput?.value || '').trim().toLowerCase();
    const filtered = cachedUsers.filter(u => !q || (u.username || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q));
    const countEl = document.getElementById('count-all-users');
    if (countEl) countEl.textContent = (totalUsersCount || cachedUsers.length).toLocaleString();
    if (!usersList) return;

    if (filtered.length === 0) {
      renderEmptyState(usersList, 'No matching user profiles.', '20px 0');
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach(u => {
      const isAdmin = u.role === 'admin';
      const isBanned = Number(u.is_banned) === 1;
      const profileHref = 'profile.html?u=' + encodeURIComponent(u.username || '');

      const avatarImg = createEl('img', {
        attrs: { src: safeAvatarUrl(u.avatar_url), alt: u.username || 'User' },
        style: { width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover' }
      });
      avatarImg.addEventListener('error', () => {
        if (!avatarImg.dataset.fallbackApplied) {
          avatarImg.dataset.fallbackApplied = '1';
          avatarImg.src = 'assets/brand/favicon-192x192.png';
        }
      });

      const nameRow = createEl(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        createEl('a', {
          text: '@' + (u.username || ''),
          attrs: { href: profileHref },
          style: { fontWeight: '800', color: 'var(--text-main)' }
        }),
        createEl('span', { className: `badge-pill ${isAdmin ? 'mod' : 'verified'}`, text: isAdmin ? 'ADMIN' : 'MEMBER' }),
        isBanned ? createEl('span', { className: 'badge-pill mod', text: 'SUSPENDED' }) : null
      );

      const subRow = createEl('div', {
        text: `${u.email || ''} \u2022 ${Number(u.followers_count || 0)} followers \u2022 Joined ${(u.created_at || '').slice(0, 10)}`,
        style: { fontSize: '0.76rem', color: 'var(--text-dim)' }
      });

      const info = createEl(
        'div',
        { className: 'admin-row-info', style: { display: 'flex', alignItems: 'center', gap: '12px' } },
        avatarImg,
        createEl('div', null, nameRow, subRow)
      );

      const actions = createEl(
        'div',
        { className: 'admin-row-actions' },
        createEl(
          'a',
          {
            className: 'btn-secondary',
            attrs: { href: profileHref },
            style: { height: '34px', minHeight: '34px', padding: '0 11px', fontSize: '0.76rem' }
          },
          createIcon('fa-solid fa-eye'),
          ' Profile'
        )
      );

      if (!isAdmin) {
        actions.appendChild(createActionButton({
          label: isBanned ? 'Unban' : 'Suspend',
          iconCls: 'fa-solid fa-ban',
          padding: '0 11px',
          fontSize: '0.76rem',
          onClick: () => runAdminAction(isBanned ? 'unban_user' : 'ban_user', u.id)
        }));
        actions.appendChild(createActionButton({
          label: 'Delete Profile',
          iconCls: 'fa-solid fa-user-xmark',
          color: '#fca5a5',
          padding: '0 11px',
          fontSize: '0.76rem',
          onClick: () => runAdminAction('delete_user', u.id, `Permanently delete profile @${u.username || ''} and all their posts?`)
        }));
      }

      frag.appendChild(createEl('div', { className: 'admin-row-item' }, info, actions));
    });
    usersList.replaceChildren(frag);
  }

  function renderReports(reports) {
    const countEl = document.getElementById('count-all-reports');
    const reportsList = document.getElementById('admin-reports-list');
    if (countEl) countEl.textContent = String(reports.length);
    if (!reportsList) return;
    if (reports.length === 0) {
      renderEmptyState(reportsList, 'No reported posts pending review.', '20px 0');
      return;
    }
    const frag = document.createDocumentFragment();
    reports.forEach(r => {
      const top = createEl(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        createEl('span', { className: 'badge-pill mod' }, createIcon('fa-solid fa-flag'), ' REPORTED'),
        createEl('strong', { text: r.post_title || ('Post #' + (r.target_id || '').slice(0, 8)) }),
        createEl('span', {
          text: `Author: @${r.post_username || r.post_author || 'Unknown'} \u2022 ${(r.created_at || '').slice(0, 16)}`,
          style: { fontSize: '0.76rem', color: 'var(--text-dim)' }
        })
      );
      const reasonEl = createEl(
        'p',
        { style: { fontSize: '0.82rem', color: '#fca5a5', marginTop: '4px' } },
        createEl('strong', { text: 'Report Reason: ' }),
        r.reason || ''
      );
      const contentEl = r.post_content
        ? createEl('p', {
            text: `"${r.post_content.slice(0, 200)}"`,
            style: { fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '3px' }
          })
        : null;

      const info = createEl('div', { className: 'admin-row-info' }, top, reasonEl, contentEl);
      const actions = createEl('div', { className: 'admin-row-actions' });
      if (r.target_id) {
        actions.appendChild(createActionButton({
          label: 'Delete Post',
          iconCls: 'fa-solid fa-trash-can',
          color: '#fca5a5',
          onClick: () => runAdminAction('delete_post', r.target_id, 'Delete this reported post permanently?')
        }));
      }
      actions.appendChild(createActionButton({
        label: 'Dismiss Report',
        iconCls: 'fa-solid fa-check',
        onClick: () => runAdminAction('dismiss_report', r.id)
      }));
      frag.appendChild(createEl('div', { className: 'admin-row-item' }, info, actions));
    });
    reportsList.replaceChildren(frag);
  }

  function renderTickets(tickets) {
    const countEl = document.getElementById('count-all-tickets');
    if (countEl) countEl.textContent = String(tickets.length);
    if (!ticketsList) return;
    if (tickets.length === 0) {
      renderEmptyState(ticketsList, 'No active support ticket chats.', '20px 0');
      return;
    }
    const frag = document.createDocumentFragment();
    tickets.forEach(t => {
      const shortId = (t.id || '').slice(0, 8);
      const msgs = Array.isArray(t.messages) && t.messages.length > 0
        ? t.messages
        : [{ sender_role: 'user', sender_name: t.username || 'User', message: t.message, created_at: t.created_at }];

      const msgList = createEl('div', { className: 'ticket-chat-messages' });
      msgs.forEach(m => {
        const isAdmin = m.sender_role === 'admin';
        const bubble = createEl(
          'div',
          { className: `ticket-chat-bubble ${isAdmin ? 'from-admin' : 'from-user'}` },
          createEl(
            'div',
            { className: 'ticket-chat-meta' },
            createEl('strong', { text: m.sender_name || '' }),
            createEl('span', { className: `badge-pill ${isAdmin ? 'mod' : 'verified'}`, text: isAdmin ? 'ADMIN' : 'USER' }),
            createEl('span', { text: (m.created_at || '').slice(11, 16) || '' })
          ),
          createEl('div', { className: 'ticket-chat-text', text: m.message || '' })
        );
        msgList.appendChild(bubble);
      });

      const replyInput = createEl('input', {
        type: 'text',
        className: 'form-input ticket-reply-input',
        attrs: {
          placeholder: `Reply to @${t.username || 'User'} in live chat...`,
          maxlength: '1500'
        }
      });

      const sendBtn = createActionButton({
        label: 'Send Reply',
        iconCls: 'fa-solid fa-paper-plane',
        className: 'btn-post-submit',
        height: '38px',
        padding: '0 14px',
        fontSize: '0.8rem',
        onClick: async () => {
          const msg = (replyInput.value || '').trim();
          if (!msg) return;
          replyInput.value = '';
          try {
            const res = await fetch('/api/admin', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ action: 'reply_ticket', targetId: t.id, message: msg })
            });
            if (res.ok) {
              showToast('Reply sent to user ticket chat!');
              await loadAdminData();
            }
          } catch (err) {}
        }
      });

      const header = createEl(
        'div',
        { className: 'ticket-thread-header' },
        createEl(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          createEl('span', { className: 'badge-pill mod', text: `TICKET #${shortId}` }),
          createEl('strong', { text: t.subject || '' }),
          createEl('span', {
            text: `by @${t.username || 'Guest'} (${t.email || ''}) \u2022 ${t.category || ''}`,
            style: { fontSize: '0.76rem', color: 'var(--text-dim)' }
          })
        ),
        createEl(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
          createActionButton({
            label: 'Close & Erase Chat',
            iconCls: 'fa-solid fa-trash-can',
            color: '#fca5a5',
            height: '32px',
            padding: '0 11px',
            fontSize: '0.76rem',
            onClick: () => runAdminAction('close_ticket', t.id, 'Close and permanently erase this temporary ticket chat?')
          })
        )
      );

      const drawer = createEl(
        'div',
        { className: 'ticket-chat-drawer', style: { display: 'block' } },
        msgList,
        createEl('div', { className: 'ticket-chat-input-row' }, replyInput, sendBtn)
      );

      frag.appendChild(createEl('div', { className: 'ticket-thread-card' }, header, drawer));
    });
    ticketsList.replaceChildren(frag);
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
      const parsedLocal = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
      if (Array.isArray(parsedLocal)) localPosts = parsedLocal;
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

    if (countFeedposts) countFeedposts.textContent = String(combined.length);
    if (countApprovedFeedposts) countApprovedFeedposts.textContent = String(combined.length);

    if (!feedpostsList) return;
    if (combined.length === 0) {
      renderEmptyState(feedpostsList, 'No admin feed posts published yet.', '24px 0');
      return;
    }

    const frag = document.createDocumentFragment();
    combined.forEach(p => {
      const img = createEl('img', {
        attrs: { src: safeMediaUrl(p.mediaUrl), alt: 'Post image' },
        style: { width: '100%', height: '100%', objectFit: 'cover' }
      });
      img.addEventListener('error', () => {
        if (!img.dataset.fallbackApplied) {
          img.dataset.fallbackApplied = '1';
          img.src = 'assets/brand/favicon-512x512.png';
        }
      });

      const thumb = createEl(
        'div',
        {
          style: {
            width: '90px',
            height: '60px',
            borderRadius: '6px',
            overflow: 'hidden',
            background: '#000',
            flexShrink: '0'
          }
        },
        img
      );

      const meta = createEl(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        createEl('span', { className: 'badge-pill mod' }, createIcon('fa-solid fa-camera'), ' ADMIN FEED'),
        createEl(
          'span',
          { style: { fontSize: '0.76rem', color: 'var(--text-dim)' } },
          createIcon('fa-solid fa-thumbs-up'),
          ` ${Number(p.likes || 0)} likes \u2022 Likes-Only`
        )
      );

      const info = createEl(
        'div',
        { className: 'admin-row-info', style: { flex: '1' } },
        meta,
        createEl('p', {
          text: p.text || '',
          style: { fontSize: '0.85rem', color: 'var(--text-main)', marginTop: '4px', lineHeight: '1.4' }
        })
      );

      const leftGroup = createEl(
        'div',
        { style: { display: 'flex', gap: '14px', alignItems: 'center', width: '100%' } },
        thumb,
        info
      );

      const actions = createEl(
        'div',
        { className: 'admin-row-actions' },
        createEl(
          'a',
          {
            className: 'btn-secondary',
            attrs: {
              href: 'index.html#post-' + encodeURIComponent(String(p.id || '')),
              target: '_blank',
              rel: 'noopener noreferrer'
            },
            style: {
              height: '34px',
              minHeight: '34px',
              padding: '0 12px',
              fontSize: '0.78rem',
              color: 'var(--text-main)',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }
          },
          createIcon('fa-solid fa-arrow-up-right-from-square'),
          ' View on Feed'
        ),
        createActionButton({
          label: 'Delete',
          iconCls: 'fa-solid fa-trash-can',
          color: '#fca5a5',
          onClick: () => {
            if (!window.confirm('Permanently delete this admin feed post?')) return;
            try {
              const cur = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
              const updated = Array.isArray(cur) ? cur.filter(item => item.id !== p.id) : [];
              localStorage.setItem('vicecityhub_admin_feed_posts', JSON.stringify(updated));
            } catch (e) {}
            runAdminAction('delete_post', p.id);
          }
        })
      );

      frag.appendChild(createEl('div', { className: 'admin-row-item' }, leftGroup, actions));
    });
    feedpostsList.replaceChildren(frag);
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
      const safeUrl = safePreviewImageUrl(feedpostImg.value);
      if (safeUrl) {
        feedpostImgPreview.src = safeUrl;
        feedpostPreviewBox.style.display = 'block';
      } else {
        feedpostPreviewBox.style.display = 'none';
      }
    });
  }

  if (feedpostForm) {
    feedpostForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      let media_url = safePreviewImageUrl(feedpostImg?.value || '');
      const content = (document.getElementById('feedpost-text')?.value || '').trim();
      if ((!media_url && !currentFeedBlob) || !content) {
        showToast('Please provide a valid image (HTTPS, local asset, or upload) and text content.');
        return;
      }
      const submitBtn = document.getElementById('btn-publish-feedpost');
      if (submitBtn) {
        submitBtn.disabled = true;
        setButtonContent(submitBtn, 'fa-solid fa-spinner fa-spin', 'Processing...');
      }

      if (currentFeedBlob) {
        try {
          if (submitBtn) setButtonContent(submitBtn, 'fa-solid fa-spinner fa-spin', 'Uploading image...');
          const upResult = await uploadFeedMedia(currentFeedBlob);
          if (upResult) media_url = upResult;
        } catch (uErr) {}
      }

      if (submitBtn) setButtonContent(submitBtn, 'fa-solid fa-spinner fa-spin', 'Publishing to feed...');
      let publishedId = 'admin_feed_' + Date.now();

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
        } else if (!res.ok) {
          showToast(data.error || 'Server rejected feed post');
          if (submitBtn) {
            submitBtn.disabled = false;
            setButtonContent(submitBtn, 'fa-solid fa-paper-plane', 'Publish to Feed');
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
        const filtered = (Array.isArray(existingLocal) ? existingLocal : []).filter(p => p.id !== publishedId);
        filtered.unshift(localPost);
        localStorage.setItem('vicecityhub_admin_feed_posts', JSON.stringify(filtered.slice(0, 15)));
      } catch (e) {
        try {
          const fallbackPost = { ...localPost, mediaUrl: '' };
          const existingLocal = JSON.parse(localStorage.getItem('vicecityhub_admin_feed_posts') || '[]');
          const filtered = (Array.isArray(existingLocal) ? existingLocal : []).filter(p => p.id !== publishedId);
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
        setButtonContent(submitBtn, 'fa-solid fa-paper-plane', 'Publish to Feed');
      }
    });
  }

  function parseHoneypotRecord(item) {
    let parsed = {};
    try {
      const raw = JSON.parse(item.details || '{}');
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        parsed = raw;
      }
    } catch (e) {}
    return {
      id: String(item.id || ''),
      eventType: String(item.event_type || 'HONEYPOT'),
      ipHash: String(item.ip_hash || ''),
      createdAt: String(item.created_at || ''),
      action: typeof parsed.action === 'string' ? parsed.action : '',
      identifier: typeof parsed.identifier === 'string' ? parsed.identifier : (typeof item.details === 'string' && !parsed.action && !parsed.path ? item.details : ''),
      threatClass: typeof parsed.threatClass === 'string' ? parsed.threatClass : '',
      ip: typeof parsed.ip === 'string' ? parsed.ip : '',
      ipNet: typeof parsed.ipNet === 'string' ? parsed.ipNet : '',
      asn: Number.isInteger(Number(parsed.asn)) && Number(parsed.asn) > 0 ? Number(parsed.asn) : 0,
      asOrg: typeof parsed.asOrg === 'string' ? parsed.asOrg : '',
      country: typeof parsed.country === 'string' ? parsed.country : 'XX',
      region: typeof parsed.region === 'string' ? parsed.region : '',
      city: typeof parsed.city === 'string' ? parsed.city : '',
      colo: typeof parsed.colo === 'string' ? parsed.colo : '',
      method: typeof parsed.method === 'string' ? parsed.method : '',
      path: typeof parsed.path === 'string' ? parsed.path : '',
      query: typeof parsed.query === 'string' ? parsed.query : '',
      httpProtocol: typeof parsed.httpProtocol === 'string' ? parsed.httpProtocol : '',
      tlsVersion: typeof parsed.tlsVersion === 'string' ? parsed.tlsVersion : '',
      referer: typeof parsed.referer === 'string' ? parsed.referer : '',
      origin: typeof parsed.origin === 'string' ? parsed.origin : '',
      acceptLang: typeof parsed.acceptLang === 'string' ? parsed.acceptLang : '',
      secFetchMode: typeof parsed.secFetchMode === 'string' ? parsed.secFetchMode : '',
      secFetchSite: typeof parsed.secFetchSite === 'string' ? parsed.secFetchSite : '',
      secChUa: typeof parsed.secChUa === 'string' ? parsed.secChUa : '',
      cfRay: typeof parsed.cfRay === 'string' ? parsed.cfRay : '',
      ua: typeof parsed.ua === 'string' ? parsed.ua : ''
    };
  }

  function getThreatBadgeSpec(threatClass) {
    if (threatClass === 'scanner_cli') {
      return { label: 'SCANNER', cls: 'badge-pill hp-badge-scanner' };
    }
    if (threatClass === 'vps_datacenter') {
      return { label: 'VPS BOT', cls: 'badge-pill hp-badge-vps' };
    }
    if (threatClass === 'headless_bot') {
      return { label: 'HEADLESS', cls: 'badge-pill hp-badge-headless' };
    }
    if (threatClass === 'real_browser') {
      return { label: 'BROWSER', cls: 'badge-pill hp-badge-browser' };
    }
    return { label: 'LEGACY', cls: 'badge-pill' };
  }

  function createForensicField(label, value, isMono = false) {
    const valEl = document.createElement('span');
    if (isMono) valEl.className = 'hp-mono';
    valEl.textContent = value;
    return createEl(
      'span',
      { className: 'hp-meta-item' },
      createEl('span', { className: 'hp-meta-label', text: label + ':' }),
      valEl
    );
  }

  function renderHoneypotSummary(records) {
    if (!honeypotSummary) return;
    if (records.length === 0) {
      honeypotSummary.replaceChildren();
      return;
    }
    const counts = {
      scanner_cli: 0,
      vps_datacenter: 0,
      headless_bot: 0,
      real_browser: 0
    };
    records.forEach(r => {
      if (Object.prototype.hasOwnProperty.call(counts, r.threatClass)) {
        counts[r.threatClass] += 1;
      }
    });
    const frag = document.createDocumentFragment();
    const specs = [
      ['scanner_cli', 'SCANNER'],
      ['vps_datacenter', 'VPS BOT'],
      ['headless_bot', 'HEADLESS'],
      ['real_browser', 'BROWSER']
    ];
    specs.forEach(([key, label]) => {
      const badge = getThreatBadgeSpec(key);
      frag.appendChild(createEl('span', {
        className: badge.cls,
        text: `${label}: ${counts[key]}`,
        style: { padding: '3px 9px', fontSize: '0.72rem' }
      }));
    });
    honeypotSummary.replaceChildren(frag);
  }

  function renderHoneypotLogs(logs) {
    if (Array.isArray(logs)) {
      cachedHoneypotLogs = logs.map(parseHoneypotRecord);
    }
    const countEl = document.getElementById('count-honeypot-logs');
    if (countEl) countEl.textContent = String(cachedHoneypotLogs.length);
    renderHoneypotSummary(cachedHoneypotLogs);
    if (!honeypotList) return;

    const filterVal = honeypotFilterSelect ? honeypotFilterSelect.value : 'all';
    const q = honeypotSearchInput ? honeypotSearchInput.value.trim().toLowerCase() : '';

    const filtered = cachedHoneypotLogs.filter(rec => {
      if (filterVal !== 'all' && rec.threatClass !== filterVal) return false;
      if (!q) return true;
      const haystack = [
        rec.eventType,
        rec.threatClass,
        rec.ip,
        rec.ipNet,
        rec.asn ? 'as' + rec.asn : '',
        rec.asOrg,
        rec.city,
        rec.region,
        rec.country,
        rec.colo,
        rec.method,
        rec.path,
        rec.query,
        rec.identifier,
        rec.referer,
        rec.origin,
        rec.cfRay,
        rec.ua,
        rec.ipHash
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });

    if (filtered.length === 0) {
      const emptyMsg = cachedHoneypotLogs.length === 0
        ? 'No honeypot attempts recorded yet.'
        : 'No honeypot logs match the active filter.';
      renderEmptyState(honeypotList, emptyMsg, '24px 0');
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach(rec => {
      const badgeSpec = getThreatBadgeSpec(rec.threatClass);
      const eventLabel = rec.eventType.replace(/^HONEYPOT_/, '').replace(/_/g, ' ');
      const tsText = rec.createdAt ? rec.createdAt.replace('T', ' ').slice(0, 19) + ' UTC' : '';

      const topRow = createEl('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } });
      topRow.appendChild(createEl('span', { className: badgeSpec.cls, text: badgeSpec.label }));
      topRow.appendChild(createEl('span', { className: 'badge-pill mod', text: eventLabel }));
      if (rec.action) {
        topRow.appendChild(createEl('span', { className: 'badge-pill verified', text: rec.action }));
      }
      if (tsText) {
        topRow.appendChild(createEl('span', {
          text: tsText,
          style: { fontSize: '0.75rem', color: 'var(--text-dim)' }
        }));
      }

      const info = createEl('div', { className: 'admin-row-info' }, topRow);

      const reqParts = [];
      if (rec.method) reqParts.push(rec.method);
      if (rec.path) {
        reqParts.push(rec.query ? `${rec.path}?${rec.query}` : rec.path);
      } else if (rec.identifier) {
        reqParts.push(rec.identifier);
      }
      if (reqParts.length > 0) {
        info.appendChild(createEl('div', { className: 'hp-req-line', text: reqParts.join(' ') }));
      }
      if (rec.identifier && rec.path && rec.identifier !== rec.path) {
        info.appendChild(createEl('div', {
          style: { marginTop: '4px', fontSize: '0.77rem', color: 'var(--text-main)', wordBreak: 'break-word' }
        }, createEl('span', { className: 'hp-meta-label', text: 'Trap: ' }), rec.identifier));
      }

      const netGrid = createEl('div', { className: 'hp-meta-grid' });
      if (rec.ip) {
        const ipDisplay = rec.ipNet ? `${rec.ip} (${rec.ipNet})` : rec.ip;
        netGrid.appendChild(createForensicField('IP', ipDisplay, true));
      } else if (rec.ipHash) {
        netGrid.appendChild(createForensicField('IP Hash', rec.ipHash.slice(0, 12), true));
      }

      if (rec.asn || rec.asOrg) {
        const asnLabel = rec.asn ? `AS${rec.asn}` : '';
        const ispDisplay = [asnLabel, rec.asOrg].filter(Boolean).join(' ');
        netGrid.appendChild(createForensicField('Network', ispDisplay, false));
      }

      const geoParts = [rec.city, rec.region, rec.country].filter(Boolean);
      const geoDisplay = geoParts.join(', ') + (rec.colo ? ` [${rec.colo}]` : '');
      if (geoDisplay) {
        netGrid.appendChild(createForensicField('Geo', geoDisplay, false));
      }

      const protoParts = [rec.httpProtocol, rec.tlsVersion].filter(Boolean);
      if (protoParts.length > 0) {
        netGrid.appendChild(createForensicField('Proto', protoParts.join(' / '), true));
      }

      if (rec.cfRay) {
        netGrid.appendChild(createForensicField('CF-Ray', rec.cfRay, true));
      }

      if (netGrid.childNodes.length > 0) {
        info.appendChild(netGrid);
      }

      const extraGrid = createEl('div', { className: 'hp-meta-grid' });
      if (rec.referer) {
        extraGrid.appendChild(createForensicField('Referer', rec.referer, true));
      }
      if (rec.origin) {
        extraGrid.appendChild(createForensicField('Origin', rec.origin, true));
      }
      if (rec.acceptLang) {
        extraGrid.appendChild(createForensicField('Lang', rec.acceptLang, false));
      }
      const secFetchParts = [rec.secFetchMode, rec.secFetchSite].filter(Boolean);
      if (secFetchParts.length > 0) {
        extraGrid.appendChild(createForensicField('Sec-Fetch', secFetchParts.join(' / '), true));
      }
      if (rec.secChUa) {
        extraGrid.appendChild(createForensicField('CH-UA', rec.secChUa, false));
      }
      if (extraGrid.childNodes.length > 0) {
        info.appendChild(extraGrid);
      }

      if (rec.ua) {
        info.appendChild(createEl('div', { className: 'hp-ua-line', text: 'UA: ' + rec.ua }));
      }

      const actions = createEl('div', { className: 'admin-row-actions' });
      if (rec.ip) {
        actions.appendChild(createActionButton({
          label: 'Copy IP',
          iconCls: 'fa-solid fa-copy',
          height: '32px',
          padding: '0 10px',
          fontSize: '0.75rem',
          onClick: () => copyTextToClipboard(rec.ip, 'IP')
        }));
      }
      if (rec.ipNet) {
        actions.appendChild(createActionButton({
          label: 'Copy Net',
          iconCls: 'fa-solid fa-network-wired',
          height: '32px',
          padding: '0 10px',
          fontSize: '0.75rem',
          onClick: () => copyTextToClipboard(rec.ipNet, 'Subnet')
        }));
      }
      if (rec.asn) {
        actions.appendChild(createActionButton({
          label: 'Copy ASN',
          iconCls: 'fa-solid fa-shield-halved',
          height: '32px',
          padding: '0 10px',
          fontSize: '0.75rem',
          color: 'var(--accent-cyan)',
          onClick: () => copyTextToClipboard('AS' + rec.asn, 'ASN')
        }));
      }

      const row = createEl('div', { className: 'admin-row-item hp-log-card' }, info);
      if (actions.childNodes.length > 0) {
        row.appendChild(actions);
      }
      frag.appendChild(row);
    });
    honeypotList.replaceChildren(frag);
  }

  function renderContestEntries(entries) {
    if (Array.isArray(entries)) cachedContestEntries = entries;
    const countEl = document.getElementById('count-contest-entries');
    if (countEl) countEl.textContent = String(cachedContestEntries.length);
    if (!contestList) return;
    const filterVal = contestFilterSelect ? contestFilterSelect.value : 'all';
    const list = filterVal === 'all'
      ? cachedContestEntries
      : cachedContestEntries.filter(item => (item.status || 'pending') === filterVal);
    if (list.length === 0) {
      renderEmptyState(contestList, 'No contest submissions in this view.', '24px 0');
      return;
    }

    const frag = document.createDocumentFragment();
    list.forEach(item => {
      const st = item.status || 'pending';
      let statusBadge;
      if (st === 'winner') {
        statusBadge = createEl('span', {
          className: 'badge-pill',
          text: 'WINNER',
          style: { background: 'rgba(250,204,21,0.16)', color: '#facc15', border: '1px solid rgba(250,204,21,0.4)' }
        });
      } else if (st === 'shortlisted') {
        statusBadge = createEl('span', {
          className: 'badge-pill',
          text: 'SHORTLISTED',
          style: { background: 'rgba(56,189,248,0.16)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.4)' }
        });
      } else {
        statusBadge = createEl('span', { className: 'badge-pill', text: 'PENDING' });
      }

      const medalHref = safeMedalHref(item.medal_url);
      const videoSrc = safeLocalVideoUrl(item.video_url);

      const topRow = createEl(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        statusBadge,
        createEl('span', { className: 'badge-pill mod', text: item.category || 'GTA Edit' }),
        createEl('span', { className: 'badge-pill verified', text: item.platform || 'PC' }),
        createEl('strong', { text: '@' + (item.username || '') }),
        item.full_name
          ? createEl('span', { text: `(${item.full_name})`, style: { fontSize: '0.8rem', color: '#e2e8f0' } })
          : null,
        createEl('span', {
          text: (item.created_at || '').slice(0, 19),
          style: { fontSize: '0.76rem', color: 'var(--text-dim)' }
        })
      );

      const info = createEl('div', { className: 'admin-row-info', style: { flex: '1' } }, topRow);
      if (item.medal_username) {
        info.appendChild(createEl(
          'div',
          { style: { marginTop: '5px', fontSize: '0.8rem', color: '#4ade80' } },
          createEl('strong', { text: 'Medal.tv Username: ' }),
          item.medal_username
        ));
      }
      if (item.contact_info) {
        info.appendChild(createEl(
          'div',
          { style: { marginTop: '4px', fontSize: '0.8rem', color: '#cbd5e1' } },
          createEl('strong', { text: 'Contact: ' }),
          item.contact_info
        ));
      }
      if (medalHref) {
        info.appendChild(createEl(
          'div',
          { style: { marginTop: '4px' } },
          createEl('a', {
            text: 'Medal Link: ' + medalHref,
            attrs: { href: medalHref, target: '_blank', rel: 'noopener noreferrer' },
            style: { fontSize: '0.82rem', color: 'var(--accent-cyan)', wordBreak: 'break-all' }
          })
        ));
      }
      if (videoSrc) {
        const video = createEl('video', {
          attrs: { src: videoSrc, controls: '', preload: 'metadata' },
          style: {
            maxWidth: '340px',
            width: '100%',
            borderRadius: '8px',
            background: '#000',
            border: '1px solid rgba(255,255,255,0.12)'
          }
        });
        const dlWrap = createEl(
          'div',
          { style: { marginTop: '4px' } },
          createEl('a', {
            text: 'Download Original MP4',
            attrs: { href: videoSrc, download: 'contest-clip.mp4' },
            style: { fontSize: '0.76rem', color: '#4ade80' }
          })
        );
        info.appendChild(createEl('div', { style: { marginTop: '8px' } }, video, dlWrap));
      }

      const actions = createEl('div', { className: 'admin-row-actions' });
      if (st !== 'shortlisted') {
        actions.appendChild(createActionButton({
          label: 'Shortlist',
          color: '#38bdf8',
          padding: '0 10px',
          fontSize: '0.76rem',
          onClick: () => runAdminAction('shortlist_contest_entry', item.id)
        }));
      }
      if (st !== 'winner') {
        actions.appendChild(createActionButton({
          label: 'Winner',
          color: '#facc15',
          padding: '0 10px',
          fontSize: '0.76rem',
          onClick: () => runAdminAction('winner_contest_entry', item.id)
        }));
      } else {
        actions.appendChild(createActionButton({
          label: 'Reset',
          padding: '0 10px',
          fontSize: '0.76rem',
          onClick: () => runAdminAction('reset_contest_entry', item.id)
        }));
      }
      actions.appendChild(createActionButton({
        label: 'Delete',
        color: '#fca5a5',
        padding: '0 10px',
        fontSize: '0.76rem',
        onClick: () => runAdminAction('delete_contest_entry', item.id, 'Delete this contest entry?')
      }));

      frag.appendChild(createEl('div', { className: 'admin-row-item', style: { alignItems: 'flex-start' } }, info, actions));
    });
    contestList.replaceChildren(frag);
  }

  if (contestFilterSelect) {
    contestFilterSelect.addEventListener('change', () => renderContestEntries());
  }

  if (honeypotFilterSelect) {
    honeypotFilterSelect.addEventListener('change', () => renderHoneypotLogs());
  }

  if (honeypotSearchInput) {
    honeypotSearchInput.addEventListener('input', () => renderHoneypotLogs());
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
      renderEmptyState(waitlistList, 'No waitlist emails yet.', '24px 0');
      return;
    }
    const frag = document.createDocumentFragment();
    list.forEach(item => {
      const top = createEl(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
        createEl('strong', { text: item.email || '' }),
        createEl('span', { className: 'badge-pill verified', text: item.source || 'shop.vicecityhub.eu' }),
        createEl('span', {
          text: (item.createdAt || '').replace('T', ' ').slice(0, 19),
          style: { fontSize: '0.76rem', color: 'var(--text-dim)' }
        })
      );
      const info = createEl('div', { className: 'admin-row-info' }, top);
      const actions = createEl(
        'div',
        { className: 'admin-row-actions' },
        createActionButton({
          label: 'Delete',
          color: '#fca5a5',
          padding: '0 10px',
          fontSize: '0.76rem',
          onClick: async () => {
            if (!window.confirm('Remove ' + (item.email || '') + ' from waitlist?')) return;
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
          }
        })
      );
      frag.appendChild(createEl('div', { className: 'admin-row-item' }, info, actions));
    });
    waitlistList.replaceChildren(frag);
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
      if (!all) {
        showToast('No emails to copy');
        return;
      }
      await copyTextToClipboard(all, cachedWaitlistEntries.length + ' emails');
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
      renderEmptyState(feedbackList, 'No shop feedback yet.', '24px 0');
      return;
    }
    const frag = document.createDocumentFragment();
    list.forEach(item => {
      const catText = item.category === 'merch' ? 'Merch Idea' : (item.category === 'design' ? 'Design Request' : 'Store Feedback');
      const top = createEl(
        'div',
        { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        createEl('span', { className: 'badge-pill verified', text: catText }),
        item.email
          ? createEl('span', { text: item.email, style: { fontSize: '0.78rem', color: 'var(--text-muted)' } })
          : null,
        createEl('span', {
          text: (item.createdAt || '').replace('T', ' ').slice(0, 19),
          style: { fontSize: '0.76rem', color: 'var(--text-dim)' }
        })
      );
      const msg = createEl('div', {
        text: item.message || '',
        style: {
          marginTop: '6px',
          fontSize: '0.88rem',
          lineHeight: '1.45',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word'
        }
      });
      const info = createEl('div', { className: 'admin-row-info' }, top, msg);
      const actions = createEl(
        'div',
        { className: 'admin-row-actions' },
        createActionButton({
          label: 'Delete',
          color: '#fca5a5',
          padding: '0 10px',
          fontSize: '0.76rem',
          onClick: async () => {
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
          }
        })
      );
      frag.appendChild(createEl('div', { className: 'admin-row-item' }, info, actions));
    });
    feedbackList.replaceChildren(frag);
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
