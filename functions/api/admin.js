import {
  getClientIp,
  sha256Hex,
  generateUuid,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  runTursoPipeline,
  ensureTursoSchema,
  checkRateLimit,
  getAuthenticatedUser,
  sanitizePlainText,
  sanitizeExternalUrl
} from './_turso.js';
import { recordHoneypotHit } from './_honeypot.js';

const ADMIN_HEADERS = {
  'Cache-Control': 'no-store, private',
  'Pragma': 'no-cache',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer'
};

const ALLOWED_ACTIONS = new Set([
  'create_feed_post',
  'clear_honeypot_logs',
  'approve_post',
  'delete_post',
  'reject_post',
  'hide_post',
  'dismiss_report',
  'pin_post',
  'approve_discord',
  'delete_discord',
  'reject_discord',
  'hide_discord',
  'approve_tutorial',
  'delete_tutorial',
  'reject_tutorial',
  'delete_user',
  'ban_user',
  'unban_user',
  'reply_ticket',
  'close_ticket',
  'delete_contest_entry',
  'shortlist_contest_entry',
  'winner_contest_entry',
  'reset_contest_entry'
]);

const MAX_ADMIN_POST_BYTES = 2621440;
let contestColsEnsured = false;

function isValidSameOriginPost(request) {
  const reqOrigin = new URL(request.url).origin;
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase().trim();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }
  const origin = (request.headers.get('Origin') || '').trim();
  if (origin) {
    try {
      return new URL(origin).origin === reqOrigin;
    } catch (e) {
      return false;
    }
  }
  const referer = (request.headers.get('Referer') || '').trim();
  if (referer) {
    try {
      return new URL(referer).origin === reqOrigin;
    } catch (e) {
      return false;
    }
  }
  return secFetchSite === 'same-origin';
}

function validateFeedDataImageUrl(rawMedia) {
  const m = rawMedia.match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
  if (!m || rawMedia.length >= 2500000) return '';
  const mimeSub = m[1].toLowerCase();
  const b64 = m[2];
  let binStr;
  try {
    binStr = atob(b64.slice(0, 32));
  } catch (e) {
    return '';
  }
  if (binStr.length < 12) return '';
  const b = (i) => binStr.charCodeAt(i) & 0xff;
  if (mimeSub === 'jpeg') {
    if (!(b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff)) return '';
  } else if (mimeSub === 'png') {
    if (!(b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47)) return '';
  } else if (mimeSub === 'webp') {
    const isRiff = b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46;
    const isWebp = b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50;
    if (!isRiff || !isWebp) return '';
  } else if (mimeSub === 'gif') {
    const isGif = b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38;
    const isVer = (b(4) === 0x37 || b(4) === 0x39) && b(5) === 0x61;
    if (!isGif || !isVer) return '';
  }
  return rawMedia;
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    const ip = getClientIp(request);
    const ipHash = await sha256Hex(ip);

    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Service unavailable' }, 503, ADMIN_HEADERS);
    }

    await ensureTursoSchema(env);

    const allowed = await checkRateLimit(env, `admin_route_${ipHash}`, 30, 60000, true, true);
    if (!allowed) {
      return jsonResponse({ error: 'Rate limit exceeded' }, 429, ADMIN_HEADERS);
    }

    const authUser = await getAuthenticatedUser(request, env);
    const adminEmail = (env?.ADMIN_EMAIL || '').trim().toLowerCase();
    const isAdminEmail = Boolean(
      authUser &&
      authUser.google_id &&
      adminEmail &&
      authUser.email &&
      authUser.email.toLowerCase() === adminEmail
    );

    if (authUser && !authUser.is_banned && isAdminEmail && authUser.role !== 'admin') {
      await runTursoSql(env, "UPDATE users SET role = 'admin' WHERE id = ?", [authUser.id]);
      authUser.role = 'admin';
    }

    if (!authUser || authUser.is_banned || authUser.role !== 'admin') {
      const who = authUser ? `@${sanitizePlainText(authUser.username || authUser.email || 'user', 60)}` : 'guest';
      recordHoneypotHit(context, {
        eventType: 'HONEYPOT_ADMIN_PANEL',
        action: 'admin_panel',
        identifier: who,
        actorId: authUser ? authUser.id : null
      });
      return jsonResponse({ honeypot: true, redirect: '/hp', error: 'Forbidden' }, 403, ADMIN_HEADERS);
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
      const ticketIds = (tickets || []).map(t => t.id).filter(Boolean);
      if (ticketIds.length > 0) {
        const placeholders = ticketIds.map(() => '?').join(', ');
        const { rows: mRows } = await runTursoSql(
          env,
          `SELECT id, ticket_id, sender_role, sender_name, message, created_at
           FROM ticket_messages
           WHERE ticket_id IN (${placeholders})
           ORDER BY created_at ASC`,
          ticketIds
        ).catch(() => ({ rows: [] }));
        for (const m of (mRows || [])) {
          if (!ticketMessagesMap[m.ticket_id]) ticketMessagesMap[m.ticket_id] = [];
          ticketMessagesMap[m.ticket_id].push(m);
        }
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

      if (!contestColsEnsured) {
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
        contestColsEnsured = true;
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
      }, 200, ADMIN_HEADERS);
    }

    if (request.method === 'POST') {
      if (!isValidSameOriginPost(request)) {
        return jsonResponse({ error: 'Forbidden origin' }, 403, ADMIN_HEADERS);
      }

      const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        return jsonResponse({ error: 'Unsupported media type' }, 415, ADMIN_HEADERS);
      }

      const contentLength = parseInt(request.headers.get('Content-Length') || '0', 10);
      if (contentLength > MAX_ADMIN_POST_BYTES) {
        return jsonResponse({ error: 'Payload too large' }, 413, ADMIN_HEADERS);
      }

      let rawBody;
      try {
        rawBody = await request.text();
      } catch (e) {
        return jsonResponse({ error: 'Invalid request body' }, 400, ADMIN_HEADERS);
      }
      if (!rawBody || rawBody.length > MAX_ADMIN_POST_BYTES) {
        return jsonResponse({ error: rawBody ? 'Payload too large' : 'Invalid JSON request body' }, rawBody ? 413 : 400, ADMIN_HEADERS);
      }

      let body;
      try {
        body = JSON.parse(rawBody);
      } catch (e) {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400, ADMIN_HEADERS);
      }

      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400, ADMIN_HEADERS);
      }

      const action = sanitizePlainText(body.action, 32);
      if (!action || !ALLOWED_ACTIONS.has(action)) {
        return jsonResponse({ error: 'Unsupported moderation action' }, 400, ADMIN_HEADERS);
      }

      if (action === 'create_feed_post') {
        let mediaUrl = '';
        const rawMedia = typeof body.media_url === 'string' ? body.media_url.trim() : '';
        if (/^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(rawMedia)) {
          mediaUrl = rawMedia;
        } else if (rawMedia.startsWith('data:image/')) {
          mediaUrl = validateFeedDataImageUrl(rawMedia);
        } else if (rawMedia) {
          mediaUrl = sanitizeExternalUrl(rawMedia);
        }
        const content = sanitizePlainText(body.content || '', 2500);
        const title = sanitizePlainText(body.title || 'Official Feed', 120) || 'Official Feed';
        if (!mediaUrl || !content) {
          return jsonResponse({ error: 'Valid image and text content are required' }, 400, ADMIN_HEADERS);
        }
        const newId = generateUuid();
        await runTursoSql(
          env,
          `INSERT INTO community_posts (
            id, user_id, category, category_label, pinned, author, username,
            badge, badge_class, title, content, media_url, media_type, author_avatar,
            likes_count, bookmarks_count, comments_count, status, created_at
          ) VALUES (?, ?, 'admin_feed', 'Official Feed', 1, 'ViceCityHub', 'vicecityhub', 'Admin Feed', 'mod', ?, ?, ?, 'image', '/assets/brand/favicon-512x512.png', 0, 0, 0, 'approved', datetime('now'))`,
          [newId, authUser.id, title, content, mediaUrl]
        );
        await runTursoSql(
          env,
          'INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, ?, ?, ?, ?)',
          [generateUuid(), 'ADMIN_CREATE_FEED_POST', authUser.id, ipHash, `Target: ${newId}`]
        ).catch(() => {});
        return jsonResponse({ ok: true, id: newId }, 200, ADMIN_HEADERS);
      }

      if (action === 'clear_honeypot_logs') {
        await runTursoSql(env, "DELETE FROM audit_logs WHERE event_type LIKE 'HONEYPOT_%'");
        await runTursoSql(
          env,
          'INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, ?, ?, ?, ?)',
          [generateUuid(), 'ADMIN_CLEAR_HONEYPOT_LOGS', authUser.id, ipHash, 'Cleared honeypot logs']
        ).catch(() => {});
        return jsonResponse({ ok: true, action }, 200, ADMIN_HEADERS);
      }

      const targetId = sanitizePlainText(body.targetId, 64);
      if (!targetId || !/^[a-zA-Z0-9_-]{1,64}$/.test(targetId)) {
        return jsonResponse({ error: 'Valid targetId is required' }, 400, ADMIN_HEADERS);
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
          return jsonResponse({ error: 'Cannot delete your own administrator account' }, 400, ADMIN_HEADERS);
        }
        const { rows: uRows } = await runTursoSql(env, 'SELECT id, username, role FROM users WHERE id = ? LIMIT 1', [targetId]);
        if (uRows.length === 0) {
          return jsonResponse({ error: 'User not found' }, 404, ADMIN_HEADERS);
        }
        if (uRows[0].role === 'admin') {
          return jsonResponse({ error: 'Cannot delete an administrator profile' }, 403, ADMIN_HEADERS);
        }
        const { rows: tableRows } = await runTursoSql(
          env,
          "SELECT name FROM sqlite_master WHERE type = 'table'"
        ).catch(() => ({ rows: [] }));
        const existingTables = new Set((tableRows || []).map(r => String(r.name || '')));
        const hasTable = (name) => existingTables.size === 0 || existingTables.has(name);
        const cleanupStatements = [];
        if (hasTable('sessions')) {
          cleanupStatements.push({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('user_follows')) {
          cleanupStatements.push({ sql: 'DELETE FROM user_follows WHERE follower_id = ? OR following_id = ?', args: [targetId, targetId] });
        }
        if (hasTable('post_likes')) {
          if (hasTable('community_posts')) {
            cleanupStatements.push({
              sql: 'DELETE FROM post_likes WHERE user_id = ? OR post_id IN (SELECT id FROM community_posts WHERE user_id = ?)',
              args: [targetId, targetId]
            });
          } else {
            cleanupStatements.push({ sql: 'DELETE FROM post_likes WHERE user_id = ?', args: [targetId] });
          }
        }
        if (hasTable('post_bookmarks')) {
          if (hasTable('community_posts')) {
            cleanupStatements.push({
              sql: 'DELETE FROM post_bookmarks WHERE user_id = ? OR post_id IN (SELECT id FROM community_posts WHERE user_id = ?)',
              args: [targetId, targetId]
            });
          } else {
            cleanupStatements.push({ sql: 'DELETE FROM post_bookmarks WHERE user_id = ?', args: [targetId] });
          }
        }
        if (hasTable('security_reports') && hasTable('community_posts')) {
          cleanupStatements.push({
            sql: 'DELETE FROM security_reports WHERE target_id IN (SELECT id FROM community_posts WHERE user_id = ?)',
            args: [targetId]
          });
        }
        if (hasTable('community_comments')) {
          if (hasTable('community_posts')) {
            cleanupStatements.push({
              sql: 'DELETE FROM community_comments WHERE user_id = ? OR post_id IN (SELECT id FROM community_posts WHERE user_id = ?)',
              args: [targetId, targetId]
            });
          } else {
            cleanupStatements.push({ sql: 'DELETE FROM community_comments WHERE user_id = ?', args: [targetId] });
          }
        }
        if (hasTable('community_posts')) {
          cleanupStatements.push({ sql: 'DELETE FROM community_posts WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('ticket_messages') && hasTable('support_tickets')) {
          cleanupStatements.push({
            sql: 'DELETE FROM ticket_messages WHERE ticket_id IN (SELECT id FROM support_tickets WHERE user_id = ?)',
            args: [targetId]
          });
        }
        if (hasTable('support_tickets')) {
          cleanupStatements.push({ sql: 'DELETE FROM support_tickets WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('contest_entries')) {
          cleanupStatements.push({ sql: 'DELETE FROM contest_entries WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('theory_likes')) {
          cleanupStatements.push({ sql: 'DELETE FROM theory_likes WHERE user_id = ?', args: [targetId] });
          if (hasTable('theory_threads')) {
            cleanupStatements.push({
              sql: "DELETE FROM theory_likes WHERE target_type = 'thread' AND target_id IN (SELECT id FROM theory_threads WHERE user_id = ?)",
              args: [targetId]
            });
          }
          if (hasTable('theory_comments')) {
            cleanupStatements.push({
              sql: "DELETE FROM theory_likes WHERE target_type = 'comment' AND target_id IN (SELECT id FROM theory_comments WHERE user_id = ?)",
              args: [targetId]
            });
          }
        }
        if (hasTable('theory_reports')) {
          cleanupStatements.push({ sql: 'DELETE FROM theory_reports WHERE reporter_user_id = ?', args: [targetId] });
        }
        if (hasTable('theory_comments')) {
          if (hasTable('theory_threads')) {
            cleanupStatements.push({
              sql: 'DELETE FROM theory_comments WHERE user_id = ? OR thread_id IN (SELECT id FROM theory_threads WHERE user_id = ?)',
              args: [targetId, targetId]
            });
          } else {
            cleanupStatements.push({ sql: 'DELETE FROM theory_comments WHERE user_id = ?', args: [targetId] });
          }
        }
        if (hasTable('theory_threads')) {
          cleanupStatements.push({ sql: 'DELETE FROM theory_threads WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('guesser_scores')) {
          cleanupStatements.push({ sql: 'DELETE FROM guesser_scores WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('guesser_feedback')) {
          cleanupStatements.push({ sql: 'DELETE FROM guesser_feedback WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('guesser_room_players')) {
          cleanupStatements.push({ sql: 'DELETE FROM guesser_room_players WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('user_pc_builds')) {
          cleanupStatements.push({ sql: 'DELETE FROM user_pc_builds WHERE user_id = ?', args: [targetId] });
        }
        if (hasTable('media_chunks') && hasTable('media_uploads')) {
          cleanupStatements.push({
            sql: 'DELETE FROM media_chunks WHERE media_id IN (SELECT id FROM media_uploads WHERE user_id = ?)',
            args: [targetId]
          });
        }
        if (hasTable('media_uploads')) {
          cleanupStatements.push({ sql: 'DELETE FROM media_uploads WHERE user_id = ?', args: [targetId] });
        }
        if (cleanupStatements.length > 0) {
          await runTursoPipeline(env, cleanupStatements).catch(() => {});
        }
        await runTursoSql(env, 'DELETE FROM users WHERE id = ?', [targetId]);
      } else if (action === 'ban_user') {
        if (targetId === authUser.id) {
          return jsonResponse({ error: 'Cannot suspend your own administrator account' }, 400, ADMIN_HEADERS);
        }
        const banRes = await runTursoSql(env, "UPDATE users SET is_banned = 1 WHERE id = ? AND role != 'admin'", [targetId]);
        if (banRes && Number(banRes.affectedRowCount || 0) > 0) {
          await runTursoSql(env, 'DELETE FROM sessions WHERE user_id = ?', [targetId]);
        }
      } else if (action === 'unban_user') {
        await runTursoSql(env, 'UPDATE users SET is_banned = 0 WHERE id = ?', [targetId]);
      } else if (action === 'reply_ticket') {
        const replyText = sanitizePlainText(body.message || '', 1500);
        if (!replyText) {
          return jsonResponse({ error: 'Reply message cannot be empty' }, 400, ADMIN_HEADERS);
        }
        const { rows: tRows } = await runTursoSql(env, 'SELECT id FROM support_tickets WHERE id = ? LIMIT 1', [targetId]);
        if (!tRows || tRows.length === 0) {
          return jsonResponse({ error: 'Ticket not found' }, 404, ADMIN_HEADERS);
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
      }

      await runTursoSql(
        env,
        'INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, ?, ?, ?, ?)',
        [generateUuid(), `ADMIN_${action.toUpperCase()}`, authUser.id, ipHash, `Target: ${targetId}`]
      ).catch(() => {});

      return jsonResponse({ ok: true, action, targetId }, 200, ADMIN_HEADERS);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405, { ...ADMIN_HEADERS, Allow: 'GET, POST' });
  } catch (err) {
    return jsonResponse({ error: 'Internal server error' }, 500, ADMIN_HEADERS);
  }
}
