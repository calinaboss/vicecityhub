import {
  getClientIp,
  sha256Hex,
  generateUuid,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  checkRateLimit,
  getAuthenticatedUser,
  sanitizePlainText
} from './_turso.js';
import {
  ALLOWED_GAMES,
  ALLOWED_TAGS,
  ALLOWED_EVIDENCE,
  ALLOWED_REPORT_REASONS,
  ensureTheoriesSchema,
  slugifyTitle,
  formatIsoTime,
  normalizeAvatar,
  normalizeTheoryMediaUrl,
  verifyOwnedImageMedia
} from './_theories.js';
import { detectFormBot, recordHoneypotHit } from './_honeypot.js';

const ALLOWED_ORIGINS = new Set([
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu'
]);

function formatThreadRow(row, likedThreadIds) {
  const gameKey = Object.prototype.hasOwnProperty.call(ALLOWED_GAMES, row.game) ? row.game : 'gta6';
  const tagKey = Object.prototype.hasOwnProperty.call(ALLOWED_TAGS, row.tag) ? row.tag : 'story';
  const evKey = Object.prototype.hasOwnProperty.call(ALLOWED_EVIDENCE, row.evidence_level) ? row.evidence_level : 'theory';
  return {
    id: row.id,
    slug: row.slug,
    author: row.author,
    username: row.username,
    avatar: normalizeAvatar(row.author_avatar),
    badge: row.badge || 'Member',
    game: gameKey,
    gameLabel: ALLOWED_GAMES[gameKey],
    tag: tagKey,
    tagLabel: ALLOWED_TAGS[tagKey],
    evidence: evKey,
    evidenceLabel: ALLOWED_EVIDENCE[evKey],
    title: row.title,
    content: row.content,
    mediaUrl: normalizeTheoryMediaUrl(row.media_url),
    likes: Number(row.likes_count) || 0,
    isLiked: likedThreadIds ? likedThreadIds.has(row.id) : false,
    commentsCount: Number(row.comments_count) || 0,
    pinned: Number(row.pinned) === 1,
    createdAt: formatIsoTime(row.created_at),
    userId: row.user_id
  };
}

function formatCommentRow(row, likedCommentIds) {
  return {
    id: row.id,
    threadId: row.thread_id,
    parentId: row.parent_id || null,
    author: row.author,
    username: row.username,
    avatar: normalizeAvatar(row.author_avatar),
    badge: row.badge || 'Member',
    content: row.content,
    likes: Number(row.likes_count) || 0,
    isLiked: likedCommentIds ? likedCommentIds.has(row.id) : false,
    createdAt: formatIsoTime(row.created_at),
    userId: row.user_id
  };
}

function stripPrivateFields(item, authUser) {
  const canDelete = Boolean(
    authUser && (String(authUser.id) === String(item.userId) || authUser.role === 'admin')
  );
  const { userId, ...pub } = item;
  return { ...pub, canDelete };
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const action = (url.searchParams.get('action') || 'list').trim().toLowerCase();

  if (!isTursoConfigured(env)) {
    return jsonResponse({ error: 'Database unavailable.' }, 503);
  }

  await ensureTheoriesSchema(env);

  const ip = getClientIp(request);
  const ipHash = await sha256Hex(ip);

  if (request.method === 'GET') {
    const allowed = await checkRateLimit(env, `theories_get_${ipHash}`, 120, 60000, false);
    if (!allowed) {
      return jsonResponse({ error: 'Too many requests. Please slow down.' }, 429);
    }

    const cookieHeader = request.headers.get('Cookie') || '';
    const hasSession = cookieHeader.includes('vicecityhub_session=');
    const authUser = hasSession ? await getAuthenticatedUser(request, env) : null;

    if (action === 'thread') {
      const rawSlug = (url.searchParams.get('slug') || '').trim().toLowerCase();
      const rawId = (url.searchParams.get('id') || '').trim();
      if ((!rawSlug || !/^[a-z0-9-]{6,90}$/.test(rawSlug)) && (!rawId || !/^[0-9a-fA-F-]{20,40}$/.test(rawId))) {
        return jsonResponse({ error: 'Invalid thread identifier.' }, 400);
      }

      const { rows: threadRows } = rawSlug
        ? await runTursoSql(
            env,
            `SELECT id, slug, user_id, author, username, author_avatar, badge, game, tag, evidence_level,
                    title, content, media_url, likes_count, comments_count, pinned, created_at
             FROM theory_threads
             WHERE slug = ? AND status = 'approved'
             LIMIT 1`,
            [rawSlug]
          )
        : await runTursoSql(
            env,
            `SELECT id, slug, user_id, author, username, author_avatar, badge, game, tag, evidence_level,
                    title, content, media_url, likes_count, comments_count, pinned, created_at
             FROM theory_threads
             WHERE id = ? AND status = 'approved'
             LIMIT 1`,
            [rawId]
          );

      if (!threadRows || threadRows.length === 0) {
        return jsonResponse({ error: 'Theory thread not found.' }, 404);
      }

      const threadRow = threadRows[0];
      const { rows: commentRows } = await runTursoSql(
        env,
        `SELECT id, thread_id, parent_id, user_id, author, username, author_avatar, badge,
                content, likes_count, created_at
         FROM theory_comments
         WHERE thread_id = ? AND status = 'approved'
         ORDER BY created_at ASC
         LIMIT 250`,
        [threadRow.id]
      );

      const likedThreadIds = new Set();
      const likedCommentIds = new Set();
      if (authUser) {
        const { rows: likeRows } = await runTursoSql(
          env,
          `SELECT target_type, target_id FROM theory_likes
           WHERE user_id = ? AND (
             (target_type = 'thread' AND target_id = ?) OR
             (target_type = 'comment' AND target_id IN (SELECT id FROM theory_comments WHERE thread_id = ?))
           )`,
          [authUser.id, threadRow.id, threadRow.id]
        );
        for (const lr of likeRows || []) {
          if (lr.target_type === 'thread') likedThreadIds.add(lr.target_id);
          if (lr.target_type === 'comment') likedCommentIds.add(lr.target_id);
        }
      }

      const thread = stripPrivateFields(formatThreadRow(threadRow, likedThreadIds), authUser);
      const comments = (commentRows || []).map(c => stripPrivateFields(formatCommentRow(c, likedCommentIds), authUser));
      const cacheHeader = authUser ? 'private, no-store' : 'public, max-age=15, stale-while-revalidate=60';
      return jsonResponse({ thread, comments }, 200, { 'Cache-Control': cacheHeader });
    }

    const game = (url.searchParams.get('game') || 'all').trim().toLowerCase();
    const tag = (url.searchParams.get('tag') || 'all').trim().toLowerCase();
    const evidence = (url.searchParams.get('evidence') || 'all').trim().toLowerCase();
    const sort = (url.searchParams.get('sort') || 'hot').trim().toLowerCase();
    const q = sanitizePlainText(url.searchParams.get('q') || '', 60).trim();
    const limit = Math.max(1, Math.min(40, parseInt(url.searchParams.get('limit') || '20', 10) || 20));
    const offset = Math.max(0, Math.min(400, parseInt(url.searchParams.get('offset') || '0', 10) || 0));

    const whereClauses = ["status = 'approved'"];
    const whereParams = [];

    if (Object.prototype.hasOwnProperty.call(ALLOWED_GAMES, game)) {
      whereClauses.push('game = ?');
      whereParams.push(game);
    }
    if (Object.prototype.hasOwnProperty.call(ALLOWED_TAGS, tag)) {
      whereClauses.push('tag = ?');
      whereParams.push(tag);
    }
    if (Object.prototype.hasOwnProperty.call(ALLOWED_EVIDENCE, evidence)) {
      whereClauses.push('evidence_level = ?');
      whereParams.push(evidence);
    }
    if (q.length >= 2) {
      whereClauses.push('(title LIKE ? ESCAPE \'\\\' OR content LIKE ? ESCAPE \'\\\')');
      const escaped = q.replace(/[\\%_]/g, '\\$&');
      const pat = `%${escaped}%`;
      whereParams.push(pat, pat);
    }

    let orderSql = 'pinned DESC, (likes_count * 2 + comments_count * 3) DESC, created_at DESC';
    if (sort === 'new') {
      orderSql = 'pinned DESC, created_at DESC';
    } else if (sort === 'top') {
      orderSql = 'likes_count DESC, comments_count DESC, created_at DESC';
    } else if (sort === 'discussed') {
      orderSql = 'comments_count DESC, likes_count DESC, created_at DESC';
    }

    const whereSql = whereClauses.join(' AND ');
    const { rows: threadRows } = await runTursoSql(
      env,
      `SELECT id, slug, user_id, author, username, author_avatar, badge, game, tag, evidence_level,
              title, content, media_url, likes_count, comments_count, pinned, created_at
       FROM theory_threads
       WHERE ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`,
      [...whereParams, limit, offset]
    );

    const { rows: countRows } = await runTursoSql(
      env,
      `SELECT COUNT(*) AS total FROM theory_threads WHERE ${whereSql}`,
      whereParams
    );
    const total = Number(countRows && countRows[0] ? countRows[0].total : 0);

    const likedThreadIds = new Set();
    if (authUser && threadRows && threadRows.length > 0) {
      const { rows: likeRows } = await runTursoSql(
        env,
        `SELECT target_id FROM theory_likes WHERE user_id = ? AND target_type = 'thread'`,
        [authUser.id]
      );
      for (const lr of likeRows || []) likedThreadIds.add(lr.target_id);
    }

    const threads = (threadRows || []).map(r => stripPrivateFields(formatThreadRow(r, likedThreadIds), authUser));
    const cacheHeader = authUser ? 'private, no-store' : 'public, max-age=20, stale-while-revalidate=60';
    return jsonResponse({ threads, total, limit, offset }, 200, { 'Cache-Control': cacheHeader });
  }

  if (request.method === 'POST') {
    const origin = (request.headers.get('Origin') || '').trim();
    const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
    if (origin ? !ALLOWED_ORIGINS.has(origin) : secFetchSite === 'cross-site') {
      return jsonResponse({ error: 'Forbidden origin.' }, 403);
    }
    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return jsonResponse({ error: 'Content-Type must be application/json.' }, 415);
    }

    let body;
    try {
      const rawText = await request.text();
      if (!rawText || rawText.length > 32768) {
        return jsonResponse({ error: 'Invalid payload size.' }, 400);
      }
      body = JSON.parse(rawText);
    } catch (e) {
      return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    }
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid payload.' }, 400);
    }
    const botCheck = detectFormBot(body, ['website_url_hp', 'website_url']);
    if (botCheck.isBot) {
      recordHoneypotHit(context, {
        eventType: 'HONEYPOT_FORM_BOT',
        action: 'theory_submit',
        identifier: botCheck.reason
      });
      return jsonResponse({ ok: true }, 201);
    }

    const authUser = await getAuthenticatedUser(request, env);
    if (!authUser) {
      return jsonResponse({ error: 'Please log in or create a free ViceCityHub account to participate.' }, 401);
    }

    const userBadge = authUser.role === 'admin' ? 'Official' : 'Member';
    const userAvatar = normalizeAvatar(authUser.avatar_url);

    if (action === 'create') {
      const okIp = await checkRateLimit(env, `theory_create_ip_${ipHash}`, 4, 600000, true, true);
      const okUsr = await checkRateLimit(env, `theory_create_usr_${authUser.id}`, 4, 600000, true, true);
      if (!okIp || !okUsr) {
        return jsonResponse({ error: 'Rate limit reached: you can publish up to 4 theory threads every 10 minutes.' }, 429);
      }

      const game = String(body.game || 'gta6').trim().toLowerCase();
      const tag = String(body.tag || 'story').trim().toLowerCase();
      const evidence = String(body.evidence || 'theory').trim().toLowerCase();
      const title = sanitizePlainText(body.title, 140).trim();
      const content = sanitizePlainText(body.content, 5000).trim();

      if (!Object.prototype.hasOwnProperty.call(ALLOWED_GAMES, game)) {
        return jsonResponse({ error: 'Invalid game selected.' }, 422);
      }
      if (!Object.prototype.hasOwnProperty.call(ALLOWED_TAGS, tag)) {
        return jsonResponse({ error: 'Invalid theory tag selected.' }, 422);
      }
      if (!Object.prototype.hasOwnProperty.call(ALLOWED_EVIDENCE, evidence)) {
        return jsonResponse({ error: 'Invalid evidence tier selected.' }, 422);
      }
      if (title.length < 10 || title.length > 140) {
        return jsonResponse({ error: 'Title must be between 10 and 140 characters.' }, 422);
      }
      if (content.length < 30 || content.length > 5000) {
        return jsonResponse({ error: 'Theory body must be between 30 and 5,000 characters.' }, 422);
      }

      const { rows: dupRows } = await runTursoSql(
        env,
        `SELECT id FROM theory_threads
         WHERE user_id = ? AND lower(title) = lower(?) AND created_at > datetime('now', '-5 minutes')
         LIMIT 1`,
        [authUser.id, title]
      );
      if (dupRows && dupRows.length > 0) {
        return jsonResponse({ error: 'You already posted a theory with this exact title a moment ago.' }, 409);
      }

      const mediaCheck = await verifyOwnedImageMedia(env, body.mediaUrl, authUser.id);
      if (!mediaCheck.ok) {
        return jsonResponse({ error: mediaCheck.error }, 422);
      }

      const threadId = generateUuid();
      const slug = slugifyTitle(title, threadId);

      await runTursoSql(
        env,
        `INSERT INTO theory_threads
          (id, slug, user_id, author, username, author_avatar, badge, game, tag, evidence_level, title, content, media_url, likes_count, comments_count, pinned, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 'approved')`,
        [
          threadId,
          slug,
          authUser.id,
          authUser.username,
          authUser.username.toLowerCase(),
          userAvatar,
          userBadge,
          game,
          tag,
          evidence,
          title,
          content,
          mediaCheck.mediaUrl
        ]
      );

      await runTursoSql(
        env,
        `INSERT OR IGNORE INTO theory_likes (id, target_type, target_id, user_id) VALUES (?, 'thread', ?, ?)`,
        [generateUuid(), threadId, authUser.id]
      );

      await runTursoSql(
        env,
        `INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, 'theory_create', ?, ?, ?)`,
        [generateUuid(), authUser.id, ipHash, JSON.stringify({ threadId, slug, game, tag, hasMedia: Boolean(mediaCheck.mediaUrl) })]
      ).catch(() => {});

      return jsonResponse({
        ok: true,
        thread: {
          id: threadId,
          slug,
          url: `/theories/${slug}`,
          author: authUser.username,
          username: authUser.username.toLowerCase(),
          avatar: userAvatar,
          badge: userBadge,
          game,
          gameLabel: ALLOWED_GAMES[game],
          tag,
          tagLabel: ALLOWED_TAGS[tag],
          evidence,
          evidenceLabel: ALLOWED_EVIDENCE[evidence],
          title,
          content,
          mediaUrl: mediaCheck.mediaUrl || '',
          likes: 1,
          isLiked: true,
          commentsCount: 0,
          pinned: false,
          createdAt: new Date().toISOString(),
          canDelete: true
        }
      }, 201);
    }

    if (action === 'comment') {
      const okIp = await checkRateLimit(env, `theory_comment_ip_${ipHash}`, 15, 300000, true, true);
      const okUsr = await checkRateLimit(env, `theory_comment_usr_${authUser.id}`, 15, 300000, true, true);
      if (!okIp || !okUsr) {
        return jsonResponse({ error: 'Too many replies submitted. Please wait a few minutes.' }, 429);
      }

      const threadId = String(body.threadId || '').trim();
      const rawParentId = body.parentId ? String(body.parentId).trim() : '';
      const content = sanitizePlainText(body.content, 1500).trim();

      if (!/^[0-9a-fA-F-]{20,40}$/.test(threadId)) {
        return jsonResponse({ error: 'Invalid thread ID.' }, 422);
      }
      if (content.length < 2 || content.length > 1500) {
        return jsonResponse({ error: 'Reply must be between 2 and 1,500 characters.' }, 422);
      }

      const { rows: targetThread } = await runTursoSql(
        env,
        `SELECT id FROM theory_threads WHERE id = ? AND status = 'approved' LIMIT 1`,
        [threadId]
      );
      if (!targetThread || targetThread.length === 0) {
        return jsonResponse({ error: 'Theory thread not found.' }, 404);
      }

      let resolvedParentId = null;
      if (rawParentId) {
        if (!/^[0-9a-fA-F-]{20,40}$/.test(rawParentId)) {
          return jsonResponse({ error: 'Invalid parent comment ID.' }, 422);
        }
        const { rows: parentRows } = await runTursoSql(
          env,
          `SELECT id, parent_id FROM theory_comments WHERE id = ? AND thread_id = ? AND status = 'approved' LIMIT 1`,
          [rawParentId, threadId]
        );
        if (!parentRows || parentRows.length === 0) {
          return jsonResponse({ error: 'Parent comment not found in this thread.' }, 404);
        }
        resolvedParentId = parentRows[0].parent_id || parentRows[0].id;
      }

      const commentId = generateUuid();
      await runTursoSql(
        env,
        `INSERT INTO theory_comments
          (id, thread_id, parent_id, user_id, author, username, author_avatar, badge, content, likes_count, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'approved')`,
        [
          commentId,
          threadId,
          resolvedParentId,
          authUser.id,
          authUser.username,
          authUser.username.toLowerCase(),
          userAvatar,
          userBadge,
          content
        ]
      );

      await runTursoSql(
        env,
        `UPDATE theory_threads
         SET comments_count = (SELECT COUNT(*) FROM theory_comments WHERE thread_id = ? AND status = 'approved'),
             updated_at = datetime('now')
         WHERE id = ?`,
        [threadId, threadId]
      );

      return jsonResponse({
        ok: true,
        comment: {
          id: commentId,
          threadId,
          parentId: resolvedParentId,
          author: authUser.username,
          username: authUser.username.toLowerCase(),
          avatar: userAvatar,
          badge: userBadge,
          content,
          likes: 0,
          isLiked: false,
          createdAt: new Date().toISOString(),
          canDelete: true
        }
      }, 201);
    }

    if (action === 'like') {
      const okUsr = await checkRateLimit(env, `theory_like_usr_${authUser.id}`, 60, 60000, true, false);
      if (!okUsr) {
        return jsonResponse({ error: 'Slow down on likes for a moment.' }, 429);
      }

      const targetType = String(body.targetType || 'thread').trim().toLowerCase();
      const targetId = String(body.targetId || '').trim();
      if (targetType !== 'thread' && targetType !== 'comment') {
        return jsonResponse({ error: 'Invalid like target type.' }, 422);
      }
      if (!/^[0-9a-fA-F-]{20,40}$/.test(targetId)) {
        return jsonResponse({ error: 'Invalid target ID.' }, 422);
      }

      const targetTable = targetType === 'thread' ? 'theory_threads' : 'theory_comments';
      const { rows: existsRows } = await runTursoSql(
        env,
        `SELECT id FROM ${targetTable} WHERE id = ? AND status = 'approved' LIMIT 1`,
        [targetId]
      );
      if (!existsRows || existsRows.length === 0) {
        return jsonResponse({ error: 'Target not found.' }, 404);
      }

      const { rows: existingLike } = await runTursoSql(
        env,
        `SELECT id FROM theory_likes WHERE target_type = ? AND target_id = ? AND user_id = ? LIMIT 1`,
        [targetType, targetId, authUser.id]
      );

      let isLiked = false;
      if (existingLike && existingLike.length > 0) {
        await runTursoSql(
          env,
          `DELETE FROM theory_likes WHERE target_type = ? AND target_id = ? AND user_id = ?`,
          [targetType, targetId, authUser.id]
        );
        isLiked = false;
      } else {
        await runTursoSql(
          env,
          `INSERT OR IGNORE INTO theory_likes (id, target_type, target_id, user_id) VALUES (?, ?, ?, ?)`,
          [generateUuid(), targetType, targetId, authUser.id]
        );
        isLiked = true;
      }

      const { rows: cntRows } = await runTursoSql(
        env,
        `SELECT COUNT(*) AS cnt FROM theory_likes WHERE target_type = ? AND target_id = ?`,
        [targetType, targetId]
      );
      const likes = Number(cntRows && cntRows[0] ? cntRows[0].cnt : 0);

      await runTursoSql(
        env,
        `UPDATE ${targetTable} SET likes_count = ? WHERE id = ?`,
        [likes, targetId]
      );

      return jsonResponse({ ok: true, targetType, targetId, isLiked, likes });
    }

    if (action === 'delete') {
      const delAllowed = await checkRateLimit(env, `theory_del_usr_${authUser.id}`, 20, 300000, true, false);
      if (!delAllowed) {
        return jsonResponse({ error: 'Too many delete requests. Please wait a moment.' }, 429);
      }
      const targetType = String(body.targetType || '').trim().toLowerCase();
      const targetId = String(body.targetId || '').trim();
      if ((targetType !== 'thread' && targetType !== 'comment') || !/^[0-9a-fA-F-]{20,40}$/.test(targetId)) {
        return jsonResponse({ error: 'Invalid delete request.' }, 422);
      }

      if (targetType === 'thread') {
        const { rows } = await runTursoSql(
          env,
          `SELECT id, user_id FROM theory_threads WHERE id = ? AND status = 'approved' LIMIT 1`,
          [targetId]
        );
        if (!rows || rows.length === 0) {
          return jsonResponse({ error: 'Thread not found.' }, 404);
        }
        if (String(rows[0].user_id) !== String(authUser.id) && authUser.role !== 'admin') {
          return jsonResponse({ error: 'You can only delete your own threads.' }, 403);
        }
        await runTursoSql(
          env,
          `UPDATE theory_threads SET status = 'deleted', updated_at = datetime('now') WHERE id = ?`,
          [targetId]
        );
      } else {
        const { rows } = await runTursoSql(
          env,
          `SELECT id, thread_id, user_id FROM theory_comments WHERE id = ? AND status = 'approved' LIMIT 1`,
          [targetId]
        );
        if (!rows || rows.length === 0) {
          return jsonResponse({ error: 'Comment not found.' }, 404);
        }
        if (String(rows[0].user_id) !== String(authUser.id) && authUser.role !== 'admin') {
          return jsonResponse({ error: 'You can only delete your own comments.' }, 403);
        }
        const tid = rows[0].thread_id;
        await runTursoSql(
          env,
          `UPDATE theory_comments SET status = 'deleted' WHERE id = ? OR parent_id = ?`,
          [targetId, targetId]
        );
        const { rows: cntAfter } = await runTursoSql(
          env,
          `SELECT COUNT(*) AS cnt FROM theory_comments WHERE thread_id = ? AND status = 'approved'`,
          [tid]
        );
        const updatedCommentsCount = Number(cntAfter && cntAfter[0] ? cntAfter[0].cnt : 0);
        await runTursoSql(
          env,
          `UPDATE theory_threads SET comments_count = ? WHERE id = ?`,
          [updatedCommentsCount, tid]
        );
        await runTursoSql(
          env,
          `INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, 'theory_delete', ?, ?, ?)`,
          [generateUuid(), authUser.id, ipHash, JSON.stringify({ targetType, targetId })]
        ).catch(() => {});
        return jsonResponse({ ok: true, targetType, targetId, commentsCount: updatedCommentsCount });
      }

      await runTursoSql(
        env,
        `INSERT INTO audit_logs (id, event_type, actor_id, ip_hash, details) VALUES (?, 'theory_delete', ?, ?, ?)`,
        [generateUuid(), authUser.id, ipHash, JSON.stringify({ targetType, targetId })]
      ).catch(() => {});

      return jsonResponse({ ok: true, targetType, targetId });
    }

    if (action === 'report') {
      const okUsr = await checkRateLimit(env, `theory_report_usr_${authUser.id}`, 5, 900000, true, true);
      if (!okUsr) {
        return jsonResponse({ error: 'Report limit reached. Please try again later.' }, 429);
      }
      const targetType = String(body.targetType || '').trim().toLowerCase();
      const targetId = String(body.targetId || '').trim();
      const reason = String(body.reason || 'other').trim().toLowerCase();
      if ((targetType !== 'thread' && targetType !== 'comment') || !/^[0-9a-fA-F-]{20,40}$/.test(targetId)) {
        return jsonResponse({ error: 'Invalid report target.' }, 422);
      }
      const safeReason = ALLOWED_REPORT_REASONS.has(reason) ? reason : 'other';

      await runTursoSql(
        env,
        `INSERT OR IGNORE INTO theory_reports (id, target_type, target_id, reporter_user_id, reason)
         VALUES (?, ?, ?, ?, ?)`,
        [generateUuid(), targetType, targetId, authUser.id, safeReason]
      );
      await runTursoSql(
        env,
        `INSERT INTO security_reports (id, target_type, target_id, reason, reporter_ip_hash, status)
         VALUES (?, ?, ?, ?, ?, 'pending')`,
        [generateUuid(), `theory_${targetType}`, targetId, safeReason, ipHash]
      ).catch(() => {});

      return jsonResponse({ ok: true, message: 'Report submitted to moderators.' });
    }

    return jsonResponse({ error: 'Unknown action.' }, 400);
  }

  return jsonResponse({ error: 'Method not allowed.' }, 405);
}
