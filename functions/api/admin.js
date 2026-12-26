import {
  getClientIp,
  sha256Hex,
  generateUuid,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  ensureTursoSchema,
  checkRateLimit,
  getAuthenticatedUser,
  sanitizePlainText,
  sanitizeExternalUrl
} from './_turso.js';

function formatTutorialRow(r) {
  let tUrl = (r.thumbnail_url || '').trim();
  if (r.platform === 'instagram') {
    tUrl = '/assets/brand/instagram-fallback.webp';
  } else if (!tUrl || tUrl === '/assets/brand/vicecityhub-og.jpg' || tUrl === '/assets/brand/video-fallback-16x9.webp') {
    if (r.platform === 'youtube' && r.video_url) {
      const ym = r.video_url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/);
      if (ym && ym[1]) {
        tUrl = `https://img.youtube.com/vi/${ym[1]}/hqdefault.jpg`;
      }
    }
  }
  return { ...r, thumbnail_url: tUrl || '/assets/brand/video-fallback-16x9.webp' };
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    const ip = getClientIp(request);
    const ipHash = await sha256Hex(ip);

    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Database not configured' }, 500);
    }

    await ensureTursoSchema(env);

    const allowed = await checkRateLimit(env, `admin_route_${ipHash}`, 30, 60000);
    if (!allowed) {
      return jsonResponse({ error: 'Rate limit exceeded' }, 429);
    }

    const authUser = await getAuthenticatedUser(request, env);
    const isAdminEmail = Boolean(
      authUser &&
      authUser.google_id &&
      env.ADMIN_EMAIL &&
      authUser.email &&
      authUser.email.toLowerCase() === env.ADMIN_EMAIL.trim().toLowerCase()
    );

    if (authUser && isAdminEmail && authUser.role !== 'admin') {
      await runTursoSql(env, "UPDATE users SET role = 'admin' WHERE id = ?", [authUser.id]);
      authUser.role = 'admin';
    }

    if (!authUser || authUser.role !== 'admin') {
      const country = sanitizePlainText(request.cf?.country || 'XX', 8);
      const ua = sanitizePlainText(request.headers.get('User-Agent') || 'unknown', 120);
      const who = authUser ? `@${sanitizePlainText(authUser.username || authUser.email || 'user', 60)}` : 'guest';
      const details = JSON.stringify({ action: 'admin_panel', identifier: who, country, ua });
      runTursoSql(
        env,
        'INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, ?, ?, ?, ?)',
        [generateUuid(), 'HONEYPOT_ADMIN_PANEL', authUser ? authUser.id : null, ipHash, details]
      ).catch(() => {});
      return jsonResponse({ honeypot: true, redirect: '/hp', error: 'Forbidden: Administrator privileges required' }, 403);
    }

    if (request.method === 'GET') {
      const { rows: pendingOfficialPosts } = await runTursoSql(
        env,
        `SELECT id, category, category_label, author, username, title, content, media_url, media_type, status, created_at
         FROM community_posts
         WHERE status = 'pending'
         ORDER BY created_at DESC
         LIMIT 50`
      ).catch(() => ({ rows: [] }));

      const { rows: allPosts } = await runTursoSql(
        env,
        `SELECT id, category, category_label, pinned, author, username, title, content, likes_count, status, created_at
         FROM community_posts
         WHERE status = 'approved'
         ORDER BY pinned DESC, created_at DESC
         LIMIT 60`
      ).catch(() => ({ rows: [] }));

      const { rows: pendingDiscords } = await runTursoSql(
        env,
        `SELECT id, name, tag, category, country, country_label, invite_url, description, icon_url, status, created_at
         FROM discord_servers
         WHERE status = 'pending'
         ORDER BY created_at DESC
         LIMIT 50`
      ).catch(() => ({ rows: [] }));

      const { rows: approvedDiscords } = await runTursoSql(
        env,
        `SELECT id, name, tag, category, country, country_label, invite_url, description, icon_url, status, created_at
         FROM discord_servers
         WHERE status = 'approved'
         ORDER BY created_at DESC
         LIMIT 50`
      ).catch(() => ({ rows: [] }));

      const { rows: usersCountRows } = await runTursoSql(
        env,
        'SELECT COUNT(*) AS cnt FROM users'
      ).catch(() => ({ rows: [] }));
      const totalUsersCount = Number(usersCountRows[0]?.cnt || 0);

      const { rows: users } = await runTursoSql(
        env,
        `SELECT id, username, email, role, avatar_url, followers_count, is_banned, created_at
         FROM users
         ORDER BY created_at DESC
         LIMIT 2000`
      ).catch(() => ({ rows: [] }));

      const { rows: tickets } = await runTursoSql(
        env,
        `SELECT id, username, email, category, subject, message, status, created_at
         FROM support_tickets
         WHERE status = 'open'
         ORDER BY created_at DESC
         LIMIT 50`
      ).catch(() => ({ rows: [] }));

      const ticketMessagesMap = {};
      for (const t of (tickets || [])) {
        const { rows: mRows } = await runTursoSql(
          env,
          `SELECT id, ticket_id, sender_role, sender_name, message, created_at
           FROM ticket_messages
           WHERE ticket_id = ?
           ORDER BY created_at ASC`,
          [t.id]
        ).catch(() => ({ rows: [] }));
        ticketMessagesMap[t.id] = mRows || [];
      }

      const { rows: reports } = await runTursoSql(
        env,
        `SELECT r.id, r.target_id, r.reason, r.created_at,
                p.title AS post_title, p.author AS post_author, p.username AS post_username, p.content AS post_content
         FROM security_reports r
         LEFT JOIN community_posts p ON r.target_id = p.id
         WHERE r.status = 'pending'
         ORDER BY r.created_at DESC
         LIMIT 50`
      ).catch(() => ({ rows: [] }));

      const { rows: adminFeedPosts } = await runTursoSql(
        env,
        `SELECT id, title, content, media_url, likes_count, created_at
         FROM community_posts
         WHERE category = 'admin_feed'
         ORDER BY created_at DESC
         LIMIT 50`
      ).catch(() => ({ rows: [] }));

      const { rows: honeypotLogs } = await runTursoSql(
        env,
        `SELECT id, event_type, ip_hash, details, created_at
         FROM audit_logs
         WHERE event_type LIKE 'HONEYPOT_%'
         ORDER BY created_at DESC
         LIMIT 100`
      ).catch(() => ({ rows: [] }));

      const contestAlterCols = [
        `ALTER TABLE contest_entries ADD COLUMN user_id TEXT`,
        `ALTER TABLE contest_entries ADD COLUMN full_name TEXT DEFAULT ''`,
        `ALTER TABLE contest_entries ADD COLUMN medal_username TEXT DEFAULT ''`,
        `ALTER TABLE contest_entries ADD COLUMN contact_info TEXT DEFAULT ''`,
        `ALTER TABLE contest_entries ADD COLUMN category TEXT DEFAULT 'GTA Clips'`,
        `ALTER TABLE contest_entries ADD COLUMN video_url TEXT DEFAULT ''`,
        `ALTER TABLE contest_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'`
      ];
      for (const sql of contestAlterCols) {
        await runTursoSql(env, sql).catch(() => {});
      }

      const { rows: contestEntries } = await runTursoSql(
        env,
        `SELECT id, user_id, username, COALESCE(full_name, '') AS full_name, COALESCE(medal_username, '') AS medal_username,
                COALESCE(contact_info, '') AS contact_info, COALESCE(category, 'GTA Edit') AS category,
                COALESCE(medal_url, '') AS medal_url, COALESCE(video_url, '') AS video_url,
                platform, COALESCE(status, 'pending') AS status, created_at
         FROM contest_entries
         ORDER BY CASE COALESCE(status, 'pending') WHEN 'winner' THEN 0 WHEN 'shortlisted' THEN 1 ELSE 2 END, created_at DESC
         LIMIT 200`
      ).catch(() => ({ rows: [] }));

      return jsonResponse({
        ok: true,
        admin: { id: authUser.id, username: authUser.username, email: authUser.email },
        pendingOfficialPosts: pendingOfficialPosts || [],
        allPosts: allPosts || [],
        adminFeedPosts: adminFeedPosts || [],
        pendingDiscords: pendingDiscords || [],
        approvedDiscords: approvedDiscords || [],
        users: users || [],
        totalUsersCount: totalUsersCount || (users ? users.length : 0),
        tickets: (tickets || []).map(t => ({
          ...t,
          messages: ticketMessagesMap[t.id] || []
        })),
        reports: reports || [],
        honeypotLogs: honeypotLogs || [],
        contestEntries: contestEntries || []
      });
    }

    if (request.method === 'POST') {
      const origin = (request.headers.get('Origin') || '').trim();
      if (origin) {
        try {
          if (new URL(origin).origin !== new URL(request.url).origin) {
            return jsonResponse({ error: 'Forbidden origin' }, 403);
          }
        } catch (e) {
          return jsonResponse({ error: 'Forbidden origin' }, 403);
        }
      }
      let body;
      try {
        body = await request.json();
      } catch (e) {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }

      const action = sanitizePlainText(body.action, 32);
      if (!action) {
        return jsonResponse({ error: 'Action is required' }, 400);
      }

      if (action === 'create_feed_post') {
        let mediaUrl = '';
        const rawMedia = typeof body.media_url === 'string' ? body.media_url.trim() : '';
        if (/^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(rawMedia)) {
          mediaUrl = rawMedia;
        } else if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(rawMedia) && rawMedia.length < 2500000) {
          mediaUrl = rawMedia;
        } else if (rawMedia) {
          mediaUrl = sanitizeExternalUrl(rawMedia);
        }
        const content = sanitizePlainText(body.content || '', 2500);
        const title = sanitizePlainText(body.title || 'Official Feed', 120);
        if (!mediaUrl || !content) {
          return jsonResponse({ error: 'Image and text content are required' }, 400);
        }
        const newId = generateUuid();
        await runTursoSql(
          env,
          `INSERT INTO community_posts (
            id, user_id, category, category_label, pinned, author, username,
            badge, badge_class, title, content, media_url, media_type, author_avatar,
            likes_count, bookmarks_count, comments_count, status, created_at
          ) VALUES (?, ?, 'admin_feed', 'Official Feed', 1, 'ViceCityHub', 'vicecityhub', 'Admin Feed', 'mod', ?, ?, ?, 'image', '/assets/brand/favicon-512x512.png', 0, 0, 0, 'approved', datetime('now'))`,
          [newId, authUser ? authUser.id : 'admin', title, content, mediaUrl]
        );
        return jsonResponse({ ok: true, id: newId });
      }

      if (action === 'clear_honeypot_logs') {
        await runTursoSql(env, "DELETE FROM audit_logs WHERE event_type LIKE 'HONEYPOT_%'");
        return jsonResponse({ ok: true, action });
      }

      const targetId = sanitizePlainText(body.targetId, 64);
      if (!targetId) {
        return jsonResponse({ error: 'TargetId is required' }, 400);
      }

      if (action === 'approve_post') {
        await runTursoSql(env, "UPDATE community_posts SET status = 'approved' WHERE id = ?", [targetId]);
      } else if (action === 'delete_post' || action === 'reject_post' || action === 'hide_post') {
        await runTursoSql(env, 'DELETE FROM community_comments WHERE post_id = ?', [targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM post_likes WHERE post_id = ?', [targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM post_bookmarks WHERE post_id = ?', [targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM security_reports WHERE target_id = ?', [targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM community_posts WHERE id = ?', [targetId]);
      } else if (action === 'dismiss_report') {
        await runTursoSql(env, 'DELETE FROM security_reports WHERE id = ?', [targetId]);
      } else if (action === 'pin_post') {
        await runTursoSql(
          env,
          'UPDATE community_posts SET pinned = CASE WHEN pinned = 1 THEN 0 ELSE 1 END WHERE id = ?',
          [targetId]
        );
      } else if (action === 'approve_discord') {
        await runTursoSql(env, "UPDATE discord_servers SET status = 'approved', verified = 1 WHERE id = ?", [targetId]);
      } else if (action === 'delete_discord' || action === 'reject_discord' || action === 'hide_discord') {
        await runTursoSql(env, 'DELETE FROM discord_servers WHERE id = ?', [targetId]);
      } else if (action === 'approve_tutorial') {
        await runTursoSql(env, "UPDATE tutorials SET status = 'approved' WHERE id = ?", [targetId]);
      } else if (action === 'delete_tutorial' || action === 'reject_tutorial') {
        await runTursoSql(env, 'DELETE FROM tutorials WHERE id = ?', [targetId]);
      } else if (action === 'delete_user') {
        if (targetId === authUser.id) {
          return jsonResponse({ error: 'Cannot delete your own administrator account' }, 400);
        }
        const { rows: uRows } = await runTursoSql(env, 'SELECT id, username, role FROM users WHERE id = ? LIMIT 1', [targetId]);
        if (uRows.length === 0) {
          return jsonResponse({ error: 'User not found' }, 404);
        }
        if (uRows[0].role === 'admin') {
          return jsonResponse({ error: 'Cannot delete an administrator profile' }, 403);
        }
        await runTursoSql(env, 'DELETE FROM sessions WHERE user_id = ?', [targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM user_follows WHERE follower_id = ? OR following_id = ?', [targetId, targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM community_comments WHERE user_id = ?', [targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM community_posts WHERE user_id = ?', [targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM users WHERE id = ?', [targetId]);
      } else if (action === 'ban_user') {
        const banRes = await runTursoSql(env, "UPDATE users SET is_banned = 1 WHERE id = ? AND role != 'admin'", [targetId]);
        if (banRes && Number(banRes.affectedRowCount || 0) > 0) {
          await runTursoSql(env, 'DELETE FROM sessions WHERE user_id = ?', [targetId]);
        }
      } else if (action === 'unban_user') {
        await runTursoSql(env, 'UPDATE users SET is_banned = 0 WHERE id = ?', [targetId]);
      } else if (action === 'reply_ticket') {
        const replyText = sanitizePlainText(body.message || '', 1500);
        if (!replyText) {
          return jsonResponse({ error: 'Reply message cannot be empty' }, 400);
        }
        await runTursoSql(
          env,
          `INSERT INTO ticket_messages (id, ticket_id, sender_role, sender_name, message)
           VALUES (?, ?, 'admin', ?, ?)`,
          [generateUuid(), targetId, authUser.username, replyText]
        );
      } else if (action === 'close_ticket') {
        await runTursoSql(env, 'DELETE FROM ticket_messages WHERE ticket_id = ?', [targetId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM support_tickets WHERE id = ?', [targetId]);
      } else if (action === 'delete_contest_entry') {
        await runTursoSql(env, 'DELETE FROM contest_entries WHERE id = ?', [targetId]);
      } else if (action === 'shortlist_contest_entry') {
        await runTursoSql(env, "UPDATE contest_entries SET status = 'shortlisted' WHERE id = ?", [targetId]);
      } else if (action === 'winner_contest_entry') {
        await runTursoSql(env, "UPDATE contest_entries SET status = 'winner' WHERE id = ?", [targetId]);
      } else if (action === 'reset_contest_entry') {
        await runTursoSql(env, "UPDATE contest_entries SET status = 'pending' WHERE id = ?", [targetId]);
      } else {
        return jsonResponse({ error: 'Unsupported moderation action' }, 400);
      }

      await runTursoSql(
        env,
        'INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, ?, ?, ?, ?)',
        [generateUuid(), `ADMIN_${action.toUpperCase()}`, authUser.id, ipHash, `Target: ${targetId}`]
      ).catch(() => {});

      return jsonResponse({ ok: true, action, targetId });
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  } catch (err) {
    const rawMsg = String(err && err.message ? err.message : '');
    let code = 'ADMIN_INTERNAL';
    if (rawMsg.includes('Turso HTTP error (401)')) code = 'DB_AUTH_401';
    else if (rawMsg.includes('Turso HTTP error (403)')) code = 'DB_QUOTA_403';
    else if (rawMsg.includes('Turso HTTP error')) code = 'DB_HTTP_ERR';
    else if (rawMsg.includes('Turso SQL error')) code = 'DB_SQL_ERR';
    return jsonResponse({
      error: `Server error in admin endpoint (${code}).`,
      code
    }, 500);
  }
}
