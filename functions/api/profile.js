import {
  getClientIp,
  sha256Hex,
  generateUuid,
  parseCookies,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  ensureTursoSchema,
  checkRateLimit,
  getAuthenticatedUser,
  sanitizePlainText,
  sanitizeHexColor,
  validateAndSanitizeAvatarDataUrl,
  sanitizeSocialLinks,
  sanitizeExternalUrl,
  verifyTurnstileToken,
  isAllowedMutationOrigin
} from './_turso.js';

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aBuf = new TextEncoder().encode(a);
  const bBuf = new TextEncoder().encode(b);
  if (aBuf.byteLength !== bBuf.byteLength) return false;
  let c = 0;
  for (let i = 0; i < aBuf.byteLength; i++) {
    c |= aBuf[i] ^ bBuf[i];
  }
  return c === 0;
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Array.from(salt).map(b => b.toString(16).padStart(2, '0')).join('');
  const pwBuf = new TextEncoder().encode(password);
  const key = await crypto.subtle.importKey('raw', pwBuf, 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  const hashHex = Array.from(new Uint8Array(derived)).map(b => b.toString(16).padStart(2, '0')).join('');
  return `100000:${saltHex}:${hashHex}`;
}

async function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const parts = stored.split(':');
  if (parts.length !== 3) return false;
  const prefix = parts[0];
  const saltHex = parts[1];
  const originalHashHex = parts[2];
  if (!saltHex || !originalHashHex) return false;
  if (!/^[0-9a-f]{64}$/i.test(originalHashHex)) return false;

  if (prefix === 'sha256') {
    const derivedHex = await sha256Hex(`${saltHex}:${password}`);
    return constantTimeEqual(derivedHex, originalHashHex);
  }

  try {
    if (!/^[0-9a-f]{16,64}$/i.test(saltHex) || saltHex.length % 2 !== 0) return false;
    const parsedIter = parseInt(prefix, 10);
    if (!Number.isFinite(parsedIter) || parsedIter < 10000 || parsedIter > 100000) return false;
    const iterations = parsedIter;
    const salt = new Uint8Array(saltHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
    const pwBuf = new TextEncoder().encode(password);
    const key = await crypto.subtle.importKey('raw', pwBuf, 'PBKDF2', false, ['deriveBits']);
    const derived = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      key,
      256
    );
    const derivedHex = Array.from(new Uint8Array(derived)).map(b => b.toString(16).padStart(2, '0')).join('');
    return constantTimeEqual(derivedHex, originalHashHex);
  } catch (e) {
    return false;
  }
}

function generateSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeOutputAvatar(rawVal) {
  const val = String(rawVal || '').trim();
  if (!val) return 'https://vicecityhub.eu/assets/brand/favicon-192x192.png';
  if (/^assets\/[a-zA-Z0-9/_.-]+\.(?:png|webp|jpg|jpeg)$/i.test(val) && !val.includes('..')) {
    return `https://vicecityhub.eu/${val}`;
  }
  if (/^\/assets\/[a-zA-Z0-9/_.-]+\.(?:png|webp|jpg|jpeg)$/i.test(val) && !val.includes('..')) {
    return `https://vicecityhub.eu${val}`;
  }
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length <= 140000) {
    return val;
  }
  const safeHttps = sanitizeExternalUrl(val);
  return safeHttps || 'https://vicecityhub.eu/assets/brand/favicon-192x192.png';
}

function parseSocialJson(raw) {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : {};
  } catch (e) {
    return {};
  }
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    const ip = getClientIp(request);
    const ipHash = await sha256Hex(ip);
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || '';

    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Database not configured' }, 500);
    }

    await ensureTursoSchema(env);

    if (request.method === 'GET') {
      const getAllowed = await checkRateLimit(env, `profile_get_${ipHash}`, 30, 60000, false);
      if (!getAllowed) {
        return jsonResponse({ error: 'Rate limit exceeded. Please wait a moment.' }, 429);
      }

      const viewer = await getAuthenticatedUser(request, env);

      if (action === 'my_tickets') {
        if (!viewer) {
          return jsonResponse({ error: 'Authentication required' }, 401);
        }
        const ticketsAllowed = await checkRateLimit(env, `profile_tickets_${viewer.id}`, 30, 60000, false);
        if (!ticketsAllowed) {
          return jsonResponse({ error: 'Rate limit exceeded. Please wait a moment.' }, 429);
        }
        const { rows: tickets } = await runTursoSql(
          env,
          `SELECT id, category, subject, message, status, created_at
           FROM support_tickets
           WHERE user_id = ? AND status = 'open'
           ORDER BY created_at DESC
           LIMIT 30`,
          [viewer.id]
        );

        const ticketIds = tickets.map(t => t.id).filter(Boolean);
        const messagesByTicket = {};
        if (ticketIds.length > 0) {
          const placeholders = ticketIds.map(() => '?').join(', ');
          const { rows: mRows } = await runTursoSql(
            env,
            `SELECT id, ticket_id, sender_role, sender_name, message, created_at
             FROM ticket_messages
             WHERE ticket_id IN (${placeholders})
             ORDER BY created_at ASC`,
            ticketIds
          );
          for (const m of (mRows || [])) {
            if (!messagesByTicket[m.ticket_id]) messagesByTicket[m.ticket_id] = [];
            messagesByTicket[m.ticket_id].push(m);
          }
        }

        return jsonResponse({
          ok: true,
          tickets: tickets.map(t => ({
            ...t,
            messages: messagesByTicket[t.id] || []
          }))
        });
      }

      const requestedUsername = (url.searchParams.get('u') || '').trim();

      let targetUser = null;

      if (requestedUsername) {
        if (!/^[a-zA-Z0-9._-]{1,40}$/.test(requestedUsername)) {
          return jsonResponse({ error: 'User profile not found' }, 404);
        }
        const { rows } = await runTursoSql(
          env,
          `SELECT id, username, role, avatar_url, banner_color, bio, discord_handle,
                  social_links, followers_count, following_count, created_at
           FROM users
           WHERE LOWER(username) = LOWER(?) AND is_banned = 0
           LIMIT 1`,
          [requestedUsername]
        );
        if (rows.length > 0) {
          targetUser = rows[0];
        }
      } else if (viewer) {
        targetUser = viewer;
      }

      if (!targetUser) {
        return jsonResponse({ error: 'User profile not found' }, 404);
      }

      const isOwnProfile = Boolean(viewer && viewer.id === targetUser.id);
      let isFollowing = false;

      if (viewer && !isOwnProfile) {
        try {
          const { rows: fRows } = await runTursoSql(
            env,
            'SELECT id FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
            [viewer.id, targetUser.id]
          );
          isFollowing = fRows.length > 0;
        } catch (e) {}
      }

      let recentPosts = [];
      try {
        const { rows: pRows } = await runTursoSql(
          env,
          `SELECT id, category, category_label, title, content, media_url, media_type, likes_count, comments_count, created_at
           FROM community_posts
           WHERE user_id = ? AND status = 'approved'
           ORDER BY created_at DESC
           LIMIT 15`,
          [targetUser.id]
        );
        recentPosts = pRows;
      } catch (e) {}

      return jsonResponse({
        ok: true,
        isOwnProfile,
        isFollowing,
        viewer: viewer ? { id: viewer.id, username: viewer.username, avatar_url: sanitizeOutputAvatar(viewer.avatar_url), role: viewer.role } : null,
        profile: {
          id: isOwnProfile ? targetUser.id : undefined,
          username: targetUser.username,
          email: isOwnProfile ? targetUser.email : undefined,
          role: targetUser.role || 'user',
          avatar_url: sanitizeOutputAvatar(targetUser.avatar_url),
          banner_color: sanitizeHexColor(targetUser.banner_color),
          bio: targetUser.bio || '',
          discord_handle: targetUser.discord_handle || '',
          social_links: parseSocialJson(targetUser.social_links),
          followers_count: Number(targetUser.followers_count || 0),
          following_count: Number(targetUser.following_count || 0),
          created_at: targetUser.created_at
        },
        posts: recentPosts
      });
    }

    if (request.method === 'POST') {
      if (!isAllowedMutationOrigin(request)) {
        return jsonResponse({ error: 'Forbidden origin.' }, 403);
      }
      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonResponse({ error: 'Content-Type must be application/json.' }, 415);
      }

      const allowed = await checkRateLimit(env, `profile_${ipHash}`, 25, 60000);
      if (!allowed) {
        return jsonResponse({ error: 'Rate limit exceeded. Please wait a moment.' }, 429);
      }

      let body = {};
      try {
        const maxLen = action === 'update' ? 200000 : 16384;
        const rawText = await request.text();
        if (!rawText || rawText.length > maxLen) {
          return jsonResponse({ error: 'Invalid request size' }, 413);
        }
        body = JSON.parse(rawText);
      } catch (e) {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }

      const viewer = await getAuthenticatedUser(request, env);

      if (action === 'update') {
        if (!viewer) {
          return jsonResponse({ error: 'Authentication required. Please log in.' }, 401);
        }

        const bannerColor = sanitizeHexColor(body.banner_color || viewer.banner_color);
        const bio = sanitizePlainText(body.bio || '', 300);
        const discordHandle = (body.discord_handle || '')
          .trim()
          .replace(/[^a-zA-Z0-9_.#-]/g, '')
          .slice(0, 36);

        let avatarUrl = viewer.avatar_url || '';
        const incomingAvatar = typeof body.avatar_url === 'string' ? body.avatar_url.trim() : '';
        if (
          incomingAvatar &&
          incomingAvatar !== avatarUrl &&
          incomingAvatar !== '/assets/brand/favicon-192x192.png' &&
          incomingAvatar !== 'assets/brand/favicon-192x192.png'
        ) {
          try {
            avatarUrl = validateAndSanitizeAvatarDataUrl(incomingAvatar);
          } catch (imgErr) {
            return jsonResponse({ error: imgErr.message || 'Invalid profile picture format.' }, 400);
          }
        }

        const sanitizedSocials = sanitizeSocialLinks(body.social_links || {});
        const socialLinksJson = JSON.stringify(sanitizedSocials);

        await runTursoSql(
          env,
          `UPDATE users
           SET avatar_url = ?, banner_color = ?, bio = ?, discord_handle = ?, social_links = ?
           WHERE id = ?`,
          [avatarUrl, bannerColor, bio, discordHandle, socialLinksJson, viewer.id]
        );

        return jsonResponse({
          ok: true,
          profile: {
            id: viewer.id,
            username: viewer.username,
            role: viewer.role,
            avatar_url: avatarUrl || '/assets/brand/favicon-192x192.png',
            banner_color: bannerColor,
            bio,
            discord_handle: discordHandle,
            social_links: sanitizedSocials,
            followers_count: Number(viewer.followers_count || 0),
            following_count: Number(viewer.following_count || 0)
          }
        });
      }

      if (action === 'follow') {
        if (!viewer) {
          return jsonResponse({ error: 'Please log in to follow community members.' }, 401);
        }

        const targetUsername = (body.username || '').trim();
        if (!targetUsername) {
          return jsonResponse({ error: 'Target username is required' }, 400);
        }

        const { rows: targetRows } = await runTursoSql(
          env,
          'SELECT id, username FROM users WHERE LOWER(username) = LOWER(?) AND is_banned = 0 LIMIT 1',
          [targetUsername]
        );
        if (targetRows.length === 0) {
          return jsonResponse({ error: 'User not found' }, 404);
        }
        const targetUser = targetRows[0];
        if (targetUser.id === viewer.id) {
          return jsonResponse({ error: 'You cannot follow yourself' }, 400);
        }

        const { rows: existing } = await runTursoSql(
          env,
          'SELECT id FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
          [viewer.id, targetUser.id]
        );

        let following = false;
        if (existing.length > 0) {
          await runTursoSql(
            env,
            'DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?',
            [viewer.id, targetUser.id]
          );
          following = false;
        } else {
          await runTursoSql(
            env,
            'INSERT INTO user_follows (id, follower_id, following_id) VALUES (?, ?, ?)',
            [generateUuid(), viewer.id, targetUser.id]
          );
          following = true;
        }

        const { rows: followersCountRows } = await runTursoSql(
          env,
          'SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?',
          [targetUser.id]
        );
        const { rows: viewerFollowingRows } = await runTursoSql(
          env,
          'SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?',
          [viewer.id]
        );

        const followersCount = Number(followersCountRows[0]?.cnt || 0);
        const viewerFollowingCount = Number(viewerFollowingRows[0]?.cnt || 0);

        await runTursoSql(env, 'UPDATE users SET followers_count = ? WHERE id = ?', [followersCount, targetUser.id]);
        await runTursoSql(env, 'UPDATE users SET following_count = ? WHERE id = ?', [viewerFollowingCount, viewer.id]);

        return jsonResponse({
          ok: true,
          following,
          followers_count: followersCount
        });
      }

      if (action === 'change_username') {
        if (!viewer) {
          return jsonResponse({ error: 'Authentication required.' }, 401);
        }
        const changeUserAllowed = await checkRateLimit(env, `profile_chguser_${viewer.id}`, 8, 900000, true, true);
        if (!changeUserAllowed) {
          return jsonResponse({ error: 'Too many username change attempts. Please wait 15 minutes.' }, 429);
        }

        const newUsername = (body.new_username || '').trim().replace(/[^\w-]/g, '').slice(0, 24);
        const currentPassword = body.current_password || '';
        const reservedSet = new Set(['admin', 'administrator', 'root', 'sysadmin', 'superuser', 'wp-admin', 'webmaster', 'moderator', 'mod', 'owner', 'staff', 'system', 'vicecityhub', 'vistore', 'whatscr', 'support', 'help', 'security', 'official', 'rockstar', 'rockstargames']);

        if (newUsername.length < 3) {
          return jsonResponse({ error: 'New username must be between 3 and 24 characters (letters, numbers, _ -).' }, 400);
        }
        if (viewer.role !== 'admin' && reservedSet.has(newUsername.toLowerCase())) {
          return jsonResponse({ error: 'This username is reserved.' }, 403);
        }

        const { rows: userRows } = await runTursoSql(
          env,
          'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
          [viewer.id]
        );
        if (userRows.length === 0) {
          return jsonResponse({ error: 'Account not found.' }, 404);
        }
        const storedHash = String(userRows[0].password_hash || '');
        const isOauthNoPassword = storedHash.startsWith('oauth:');
        if (!isOauthNoPassword) {
          if (!currentPassword) {
            return jsonResponse({ error: 'Current password is required to change your username.' }, 400);
          }
          if (!(await verifyPassword(currentPassword, storedHash))) {
            return jsonResponse({ error: 'Incorrect current password.' }, 403);
          }
          if (storedHash.startsWith('sha256:')) {
            const upgradedHash = await hashPassword(currentPassword);
            await runTursoSql(env, 'UPDATE users SET password_hash = ? WHERE id = ?', [upgradedHash, viewer.id]).catch(() => {});
          }
        }

        const { rows: taken } = await runTursoSql(
          env,
          'SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ? LIMIT 1',
          [newUsername, viewer.id]
        );
        if (taken.length > 0) {
          return jsonResponse({ error: 'This username is already taken by another member.' }, 409);
        }

        await runTursoSql(env, 'UPDATE users SET username = ? WHERE id = ?', [newUsername, viewer.id]);
        await runTursoSql(
          env,
          'UPDATE community_posts SET author = ?, username = ? WHERE user_id = ?',
          [newUsername, newUsername.toLowerCase(), viewer.id]
        ).catch(() => {});
        await runTursoSql(
          env,
          'UPDATE community_comments SET author = ?, username = ? WHERE user_id = ?',
          [newUsername, newUsername.toLowerCase(), viewer.id]
        ).catch(() => {});

        return jsonResponse({
          ok: true,
          username: newUsername
        });
      }

      if (action === 'change_password') {
        if (!viewer) {
          return jsonResponse({ error: 'Authentication required.' }, 401);
        }
        const changePwAllowed = await checkRateLimit(env, `profile_chgpw_${viewer.id}`, 8, 900000, true, true);
        if (!changePwAllowed) {
          return jsonResponse({ error: 'Too many password change attempts. Please wait 15 minutes.' }, 429);
        }

        const currentPassword = body.current_password || '';
        const newPassword = body.new_password || '';

        if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
          return jsonResponse({ error: 'New password must be between 8 and 128 characters.' }, 400);
        }

        const { rows: userRows } = await runTursoSql(
          env,
          'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
          [viewer.id]
        );
        if (userRows.length === 0) {
          return jsonResponse({ error: 'Account not found.' }, 404);
        }
        const storedHash = String(userRows[0].password_hash || '');
        const isOauthNoPassword = storedHash.startsWith('oauth:');
        if (!isOauthNoPassword) {
          if (!currentPassword) {
            return jsonResponse({ error: 'Current password is required.' }, 400);
          }
          if (!(await verifyPassword(currentPassword, storedHash))) {
            return jsonResponse({ error: 'Incorrect current password.' }, 403);
          }
        }

        const newHash = await hashPassword(newPassword);
        await runTursoSql(env, 'UPDATE users SET password_hash = ? WHERE id = ?', [newHash, viewer.id]);
        await runTursoSql(env, 'DELETE FROM sessions WHERE user_id = ?', [viewer.id]).catch(() => {});

        const freshToken = generateSessionToken();
        const freshHash = await sha256Hex(freshToken);
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19);
        await runTursoSql(
          env,
          'INSERT INTO sessions (id, user_id, token_hash, ip_hash, expires_at) VALUES (?, ?, ?, ?, ?)',
          [generateUuid(), viewer.id, freshHash, ipHash, expiresAt]
        );

        const pwHeaders = new Headers({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store, private',
          'X-Content-Type-Options': 'nosniff'
        });
        pwHeaders.append('Set-Cookie', `vicecityhub_session=${freshToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
        pwHeaders.append('Set-Cookie', 'vch_auth=1; Path=/; Secure; SameSite=Lax; Max-Age=2592000');
        return new Response(JSON.stringify({ ok: true, has_password: true }), { status: 200, headers: pwHeaders });
      }

      if (action === 'support') {
        if (!viewer) {
          const unauthSupportAllowed = await checkRateLimit(env, `support_unauth_${ipHash}`, 3, 900000, true, true);
          if (!unauthSupportAllowed) {
            return jsonResponse({ error: 'Too many support tickets submitted. Please wait 15 minutes.' }, 429);
          }
          const turnstileToken = body.cfTurnstileResponse || body['cf-turnstile-response'] || '';
          const turnstileCheck = await verifyTurnstileToken(env, turnstileToken, ip, 'support_ticket');
          if (!turnstileCheck.valid) {
            return jsonResponse({ error: turnstileCheck.error || 'Security verification failed.' }, 403);
          }
        } else {
          const supportAllowed = await checkRateLimit(env, `support_ticket_${viewer.id}`, 5, 3600000);
          if (!supportAllowed) {
            return jsonResponse({ error: 'Too many support tickets submitted. Please wait an hour.' }, 429);
          }
        }
        const email = ((viewer && viewer.email) || body.email || '').trim().toLowerCase();
        const category = sanitizePlainText(body.category || 'account', 40);
        const subject = sanitizePlainText(body.subject || '', 120);
        const message = sanitizePlainText(body.message || '', 1500);

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return jsonResponse({ error: 'Please provide a valid contact email address.' }, 400);
        }
        if (subject.length < 4 || message.length < 10) {
          return jsonResponse({ error: 'Please provide a clear subject and message (at least 10 characters).' }, 400);
        }

        const ticketId = generateUuid();
        const senderName = viewer ? viewer.username : email.split('@')[0];
        await runTursoSql(
          env,
          `INSERT INTO support_tickets (id, user_id, username, email, category, subject, message, ip_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [ticketId, viewer ? viewer.id : null, senderName, email, category, subject, message, ipHash]
        );
        await runTursoSql(
          env,
          `INSERT INTO ticket_messages (id, ticket_id, sender_role, sender_name, message)
           VALUES (?, ?, 'user', ?, ?)`,
          [generateUuid(), ticketId, senderName, message]
        ).catch(() => {});

        return jsonResponse({
          ok: true,
          ticket_id: ticketId,
          verified_user: Boolean(viewer)
        }, 201);
      }

      if (action === 'ticket_reply') {
        if (!viewer) {
          return jsonResponse({ error: 'Authentication required.' }, 401);
        }
        const replyAllowed = await checkRateLimit(env, `profile_treply_${viewer.id}`, 20, 300000, true, false);
        if (!replyAllowed) {
          return jsonResponse({ error: 'Too many messages. Please wait a moment.' }, 429);
        }
        const ticketId = sanitizePlainText(body.ticket_id || '', 64);
        const replyMsg = sanitizePlainText(body.message || '', 1500);
        if (!ticketId || replyMsg.length < 1) {
          return jsonResponse({ error: 'Message cannot be empty.' }, 400);
        }

        const { rows: tRows } = await runTursoSql(
          env,
          `SELECT id, user_id, email, status FROM support_tickets
           WHERE id = ? AND user_id = ? AND status = 'open'
           LIMIT 1`,
          [ticketId, viewer.id]
        );
        if (tRows.length === 0) {
          return jsonResponse({ error: 'Ticket not found or closed.' }, 404);
        }

        const msgId = generateUuid();
        await runTursoSql(
          env,
          `INSERT INTO ticket_messages (id, ticket_id, sender_role, sender_name, message)
           VALUES (?, ?, 'user', ?, ?)`,
          [msgId, ticketId, viewer.username, replyMsg]
        );

        return jsonResponse({
          ok: true,
          message: {
            id: msgId,
            ticket_id: ticketId,
            sender_role: 'user',
            sender_name: viewer.username,
            message: replyMsg,
            created_at: new Date().toISOString().replace('T', ' ').slice(0, 19)
          }
        }, 201);
      }

      if (action === 'close_ticket') {
        if (!viewer) {
          return jsonResponse({ error: 'Authentication required.' }, 401);
        }
        const closeAllowed = await checkRateLimit(env, `profile_tclose_${viewer.id}`, 15, 300000, true, false);
        if (!closeAllowed) {
          return jsonResponse({ error: 'Too many requests. Please wait a moment.' }, 429);
        }
        const ticketId = sanitizePlainText(body.ticket_id || '', 64);
        const { rows: tRows } = await runTursoSql(
          env,
          `SELECT id FROM support_tickets
           WHERE id = ? AND user_id = ?
           LIMIT 1`,
          [ticketId, viewer.id]
        );
        if (tRows.length === 0) {
          return jsonResponse({ error: 'Ticket not found.' }, 404);
        }
        await runTursoSql(env, 'DELETE FROM ticket_messages WHERE ticket_id = ?', [ticketId]).catch(() => {});
        await runTursoSql(env, 'DELETE FROM support_tickets WHERE id = ?', [ticketId]);
        return jsonResponse({ ok: true });
      }
    }

    return jsonResponse({ error: 'Invalid method or profile action' }, 405);
  } catch (err) {
    return jsonResponse({
      error: 'Unexpected server error in profile service.'
    }, 500);
  }
}
