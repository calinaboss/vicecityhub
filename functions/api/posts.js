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
  sanitizeExternalUrl,
  verifyTurnstileToken,
  isAllowedMutationOrigin
} from './_turso.js';
import { detectFormBot, recordHoneypotHit } from './_honeypot.js';

const RESERVED_NAMES = [
  'admin', 'administrator', 'system', 'vicecityhub', 'whatscr',
  'moderator', 'mod', 'root', 'support', 'official', 'rockstar'
];

const ALLOWED_CATEGORIES = ['discussions', 'leaks', 'official', 'admin_feed'];
const ROCKSTAR_NEWSWIRE_RSS_URL = 'https://news.google.com/rss/search?q=site%3Arockstargames.com%2Fnewswire%2Farticle+when%3A1y&hl=en-US&gl=US&ceid=US%3Aen';
const ALLOWED_ROCKSTAR_SOURCES = ['https://www.rockstargames.com', 'https://rockstargames.com'];
const MAX_RSS_BYTES = 524288;
const MAX_NEWSWIRE_SYNC_ITEMS = 12;
const MAX_POST_BODY_CHARS = 262144;
const MAX_INLINE_IMAGE_CHARS = 140000;

const TRUSTED_POST_MEDIA_HOSTS = new Set([
  'vicecityhub.eu',
  'www.vicecityhub.eu',
  'images.unsplash.com',
  'i.imgur.com',
  'imgur.com',
  'cdn.discordapp.com',
  'media.discordapp.net',
  'pbs.twimg.com',
  'img.youtube.com',
  'i.ytimg.com',
  'media.rockstargames.com',
  'www.rockstargames.com',
  'medal.tv',
  'cdn.medal.tv'
]);

function sanitizeTrustedExternalMediaUrl(rawVal) {
  const safeUrl = sanitizeExternalUrl(rawVal);
  if (!safeUrl) return '';
  try {
    const parsed = new URL(safeUrl);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (!TRUSTED_POST_MEDIA_HOSTS.has(host)) return '';
    return parsed.href;
  } catch (e) {
    return '';
  }
}

const CATEGORY_LABELS = {
  discussions: 'Discussions',
  leaks: 'Map',
  official: 'Official Rockstar',
  admin_feed: 'Official Feed'
};

function decodeXmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractXmlTag(block, tagName) {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : '';
}

function parseRockstarRssItems(xmlText) {
  const items = [];
  const itemMatches = xmlText.matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const match of itemMatches) {
    const block = match[1];
    const sourceMatch = block.match(/<source\s+url="([^"]+)"[^>]*>/i);
    const sourceUrl = sourceMatch ? sourceMatch[1].trim().toLowerCase().replace(/\/+$/, '') : '';
    if (!ALLOWED_ROCKSTAR_SOURCES.includes(sourceUrl)) continue;

    const rawTitle = decodeXmlEntities(extractXmlTag(block, 'title'))
      .replace(/\s*-\s*Rockstar Games\s*$/i, '')
      .trim();
    const cleanTitle = sanitizePlainText(rawTitle, 120);
    if (!cleanTitle || cleanTitle.length < 6 || /^newswire$/i.test(cleanTitle)) continue;

    const rawLink = decodeXmlEntities(extractXmlTag(block, 'link'));
    const safeLink = sanitizeExternalUrl(rawLink);
    const finalLink = safeLink && /^https:\/\/(www\.rockstargames\.com|news\.google\.com)\//i.test(safeLink)
      ? safeLink
      : 'https://www.rockstargames.com/newswire';

    const rawGuid = decodeXmlEntities(extractXmlTag(block, 'guid')) || cleanTitle;
    const rawPubDate = decodeXmlEntities(extractXmlTag(block, 'pubDate'));
    const parsedDate = rawPubDate ? new Date(rawPubDate) : new Date();
    const validDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    const isoDate = validDate.toISOString().replace('T', ' ').slice(0, 19);

    items.push({
      guid: rawGuid,
      title: cleanTitle,
      link: finalLink,
      createdAt: isoDate,
      ts: validDate.getTime()
    });
  }

  items.sort((a, b) => b.ts - a.ts);
  const gtaFirst = [
    ...items.filter(i => /grand theft auto|gta|vice city|leonida/i.test(i.title)),
    ...items.filter(i => !/grand theft auto|gta|vice city|leonida/i.test(i.title))
  ];
  return gtaFirst.slice(0, MAX_NEWSWIRE_SYNC_ITEMS);
}

async function syncOfficialRockstarNews(env) {
  if (!isTursoConfigured(env)) return;
  try {
    const shouldSync = await checkRateLimit(env, 'rockstar_newswire_sync_v1', 1, 1800000);
    if (!shouldSync) return;

    const res = await fetch(ROCKSTAR_NEWSWIRE_RSS_URL, {
      method: 'GET',
      headers: {
        'User-Agent': 'ViceCityHub-NewswireSync/1.0 (+https://vicecityhub.eu/trust.html)',
        'Accept': 'application/rss+xml, application/xml, text/xml'
      },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return;

    const xmlText = await res.text();
    if (!xmlText || xmlText.length > MAX_RSS_BYTES) return;

    const parsedItems = parseRockstarRssItems(xmlText);
    for (const item of parsedItems) {
      const hash = await sha256Hex(`rockstar_newswire_${item.guid || item.title}`);
      const postId = `rockstar_${hash.slice(0, 24)}`;
      const summary = `Official announcement published on Rockstar Games Newswire. Verified source: rockstargames.com/newswire. Discuss this update with the ViceCityHub community below.`;

      await runTursoSql(
        env,
        `INSERT OR IGNORE INTO community_posts
          (id, user_id, category, category_label, pinned, author, username, badge, badge_class, title, content, media_url, media_type, author_avatar, status, created_at)
         VALUES (?, NULL, 'official', 'Official Rockstar', 0, 'Rockstar Games', 'rockstargames', 'Official Source', 'mod', ?, ?, ?, 'link', '/assets/brand/favicon-192x192.png', 'approved', ?)`,
        [postId, item.title, summary, item.link, item.createdAt]
      );
    }
  } catch (e) {}
}

function sanitizeAuthorName(rawName, authUser) {
  if (authUser && authUser.username) {
    return authUser.username;
  }
  if (!rawName || typeof rawName !== 'string') {
    return `VicePlayer_${Math.floor(100 + Math.random() * 900)}`;
  }
  const clean = rawName.trim().replace(/[^\w\s-]/g, '').slice(0, 24);
  if (clean.length < 2 || RESERVED_NAMES.includes(clean.toLowerCase())) {
    return `VicePlayer_${Math.floor(100 + Math.random() * 900)}`;
  }
  return clean;
}

function hasValidInlineImageMagic(mimeSub, b64) {
  let bin;
  try {
    bin = atob(b64.slice(0, 32));
  } catch (e) {
    return false;
  }
  if (bin.length < 12) return false;
  const b = (i) => bin.charCodeAt(i) & 0xff;
  if (mimeSub === 'jpeg') return b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff;
  if (mimeSub === 'png') {
    return b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47 &&
           b(4) === 0x0d && b(5) === 0x0a && b(6) === 0x1a && b(7) === 0x0a;
  }
  if (mimeSub === 'webp') {
    return b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 &&
           b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50;
  }
  if (mimeSub === 'gif') {
    return b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x38 &&
           (b(4) === 0x37 || b(4) === 0x39) && b(5) === 0x61;
  }
  return false;
}

function normalizePostAvatar(raw) {
  if (!raw || /favicon-(?:192x192|512x512)\.png$/i.test(raw)) {
    return '/assets/brand/favicon-64x64.webp';
  }
  const s = String(raw).trim();
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/i.test(s) && s.length <= 140000) return s;
  if (/^\/(?!\/)[a-zA-Z0-9/_.?=&%-]+$/.test(s) && !s.includes('..')) return s;
  if (/^assets\/[a-zA-Z0-9/_.-]+$/i.test(s) && !s.includes('..')) return `/${s}`;
  const safeHttps = sanitizeExternalUrl(s);
  return safeHttps || '/assets/brand/favicon-64x64.webp';
}

function formatIsoTime(val) {
  if (!val) return new Date().toISOString();
  let str = String(val).trim();
  if (str.includes(' ') && !str.includes('T')) str = str.replace(' ', 'T');
  if (/Z$|[+-]\d{2}:\d{2}$/.test(str)) return str;
  return str + 'Z';
}

let schemaInitialized = false;

export async function onRequest(context) {
  const { request, env } = context;
  const ip = getClientIp(request);
  const ipHash = await sha256Hex(ip);
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'list';

  if (isTursoConfigured(env) && !schemaInitialized) {
    await ensureTursoSchema(env);
    schemaInitialized = true;
  }

  if (request.method === 'GET') {
    if (!isTursoConfigured(env)) {
      return jsonResponse({ posts: [], mode: 'edge_local' });
    }

    const allowed = await checkRateLimit(env, `posts_get_${ipHash}`, 120, 60000, false);
    if (!allowed) {
      return jsonResponse({ error: 'Rate limit exceeded. Please slow down.' }, 429);
    }

    const cookieHeader = request.headers.get('Cookie') || '';
    const hasSessionCookie = cookieHeader.includes('vicecityhub_session=');
    const authUser = hasSessionCookie ? await getAuthenticatedUser(request, env) : null;
    const actorFingerprint = authUser ? `user_${authUser.id}` : `ip_${ipHash}`;

    if (typeof context.waitUntil === 'function') {
      context.waitUntil(syncOfficialRockstarNews(env));
    }

    try {
      const statements = [
        {
          sql: `SELECT id, user_id, category, category_label as categoryLabel, pinned, author, username,
                       badge, badge_class as badgeClass, title, content as text, media_url as mediaUrl,
                       media_type as mediaType, author_avatar as avatar,
                       likes_count as likes, bookmarks_count as bookmarks, created_at
                FROM community_posts
                WHERE status = 'approved'
                ORDER BY pinned DESC, created_at DESC
                LIMIT 50`,
          args: []
        },
        {
          sql: `SELECT id, post_id, author, content as text, created_at
                FROM community_comments
                WHERE status = 'approved'
                ORDER BY created_at DESC
                LIMIT 250`,
          args: []
        }
      ];

      if (authUser) {
        statements.push(
          {
            sql: `SELECT post_id FROM post_likes WHERE actor_fingerprint = ? OR user_id = ?`,
            args: [actorFingerprint, authUser.id]
          },
          {
            sql: `SELECT post_id FROM post_bookmarks WHERE actor_fingerprint = ? OR user_id = ?`,
            args: [actorFingerprint, authUser.id]
          }
        );
      }

      const results = await runTursoPipeline(env, statements);
      const postRows = results[0]?.rows || [];
      const commentRows = results[1]?.rows || [];
      const likedRows = authUser ? (results[2]?.rows || []) : [];
      const bookmarkedRows = authUser ? (results[3]?.rows || []) : [];

      const commentsByPost = {};
      for (const c of commentRows) {
        if (!commentsByPost[c.post_id]) commentsByPost[c.post_id] = [];
        commentsByPost[c.post_id].push({
          id: c.id,
          author: c.author,
          time: formatIsoTime(c.created_at),
          text: c.text
        });
      }

      const userLikedPostIds = new Set();
      for (const lr of likedRows) {
        if (lr.post_id) userLikedPostIds.add(lr.post_id);
      }

      const userBookmarkedPostIds = new Set();
      for (const br of bookmarkedRows) {
        if (br.post_id) userBookmarkedPostIds.add(br.post_id);
      }

      const formatted = postRows.map(p => {
        const { user_id: _uid, ...pub } = p;
        return {
          ...pub,
          avatar: normalizePostAvatar(p.avatar),
          pinned: Number(p.pinned) === 1,
          likes: Number(p.likes) || 0,
          isLiked: userLikedPostIds.has(p.id),
          bookmarks: Number(p.bookmarks) || 0,
          isBookmarked: userBookmarkedPostIds.has(p.id),
          time: formatIsoTime(p.created_at),
          comments: commentsByPost[p.id] || []
        };
      });

      const cacheHeader = authUser
        ? 'private, no-store'
        : 'public, max-age=30, stale-while-revalidate=120';
      return jsonResponse({ posts: formatted }, 200, { 'Cache-Control': cacheHeader });
    } catch (e) {
      return jsonResponse({ posts: [], error: 'Failed to load posts' }, 500);
    }
  }

  if (request.method === 'POST') {
    if (!isAllowedMutationOrigin(request)) {
      return jsonResponse({ error: 'Forbidden origin.' }, 403);
    }
    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return jsonResponse({ error: 'Content-Type must be application/json.' }, 415);
    }

    let body;
    try {
      const rawText = await request.text();
      if (!rawText || rawText.length > MAX_POST_BODY_CHARS) {
        return jsonResponse({ error: 'Invalid request size' }, 413);
      }
      body = JSON.parse(rawText);
    } catch (e) {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const botCheck = detectFormBot(body, ['website_url_hp', 'website_url']);
    if (botCheck.isBot) {
      recordHoneypotHit(context, {
        eventType: 'HONEYPOT_FORM_BOT',
        action: 'post_submit',
        identifier: botCheck.reason
      });
      return jsonResponse({ ok: true, pending: true, message: 'Post received' }, 201);
    }

    const authUser = await getAuthenticatedUser(request, env);
    const actorFingerprint = authUser ? `user_${authUser.id}` : `ip_${ipHash}`;

    if (action === 'create' || action === 'list') {
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please log in or create an account to publish a post.' }, 401);
      }

      const allowed = await checkRateLimit(env, `posts_create_${ipHash}`, 8, 60000);
      if (!allowed) {
        return jsonResponse({ error: 'Too many posts submitted. Please wait 1 minute.' }, 429);
      }

      const turnstileToken = body.cfTurnstileResponse || body['cf-turnstile-response'] || '';
      const turnstileCheck = await verifyTurnstileToken(env, turnstileToken, ip, 'create_post');
      if (!turnstileCheck.valid) {
        return jsonResponse({ error: turnstileCheck.error || 'Security verification failed.' }, 403);
      }

      const title = sanitizePlainText(body.title, 120);
      const text = sanitizePlainText(body.text || body.content, 2000);
      const rawCat = (body.category || 'discussions').toLowerCase().trim();
      if ((rawCat === 'official' || rawCat === 'admin_feed') && authUser.role !== 'admin') {
        return jsonResponse({ error: 'Official Rockstar News is synced automatically. Please post in Discussions or Map.' }, 403);
      }
      const category = ALLOWED_CATEGORIES.includes(rawCat) ? rawCat : 'discussions';
      const categoryLabel = CATEGORY_LABELS[category] || 'Discussions';
      const author = authUser.username;
      const username = authUser.username.toLowerCase();

      let mediaUrl = '';
      let mediaType = body.mediaType === 'video' ? 'video' : 'image';
      const rawMedia = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim() : '';
      const localMediaMatch = rawMedia.match(/^\/api\/media\?id=([0-9a-fA-F-]{20,40})$/);
      const localAssetMatch = rawMedia.match(/^\/assets\/[a-zA-Z0-9/_.-]+\.(?:webp|png|jpg|jpeg|gif|mp4|webm)$/i);
      const inlineImgMatch = rawMedia.match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
      if (localMediaMatch) {
        if (isTursoConfigured(env)) {
          const { rows: mRows } = await runTursoSql(
            env,
            'SELECT user_id, mime_type FROM media_uploads WHERE id = ? LIMIT 1',
            [localMediaMatch[1]]
          );
          if (authUser.role !== 'admin') {
            if (!mRows || mRows.length === 0 || String(mRows[0].user_id) !== String(authUser.id)) {
              return jsonResponse({ error: 'Unauthorized media attachment.' }, 403);
            }
          }
          if (mRows && mRows[0] && typeof mRows[0].mime_type === 'string') {
            mediaType = mRows[0].mime_type.toLowerCase().startsWith('video/') ? 'video' : 'image';
          }
        }
        mediaUrl = rawMedia;
      } else if (localAssetMatch && !rawMedia.includes('..')) {
        mediaUrl = rawMedia;
        mediaType = /\.(?:mp4|webm)$/i.test(rawMedia) ? 'video' : 'image';
      } else if (rawMedia.toLowerCase().startsWith('data:')) {
        if (!inlineImgMatch || rawMedia.length > MAX_INLINE_IMAGE_CHARS) {
          return jsonResponse({ error: 'Inline images are limited to 100 KB. Please use the media uploader.' }, 400);
        }
        if (!hasValidInlineImageMagic(inlineImgMatch[1].toLowerCase(), inlineImgMatch[2])) {
          return jsonResponse({ error: 'Invalid image binary signature.' }, 400);
        }
        mediaUrl = rawMedia;
        mediaType = 'image';
      } else if (rawMedia) {
        const trustedUrl = sanitizeTrustedExternalMediaUrl(rawMedia);
        if (!trustedUrl) {
          return jsonResponse({ error: 'Unsupported external media host. Please upload media directly using the media uploader.' }, 400);
        }
        mediaUrl = trustedUrl;
      }
      const authorAvatar = normalizePostAvatar(authUser.avatar_url);

      if (title.length < 6) {
        return jsonResponse({ error: 'Post title must be at least 6 characters long.' }, 400);
      }
      if (text.length < 12) {
        return jsonResponse({ error: 'Post content must be at least 12 characters long.' }, 400);
      }

      const requiresModApproval = category === 'official' && authUser.role !== 'admin';
      const postStatus = requiresModApproval ? 'pending' : 'approved';

      const postId = generateUuid();
      const postObj = {
        id: postId,
        category,
        categoryLabel,
        pinned: false,
        author,
        username,
        badge: authUser?.role === 'admin' ? 'Official' : 'Member',
        badgeClass: authUser?.role === 'admin' ? 'mod' : 'verified',
        time: 'Just now',
        avatar: authorAvatar,
        title,
        text,
        mediaUrl,
        mediaType,
        status: postStatus,
        likes: 1,
        isLiked: true,
        bookmarks: 0,
        isBookmarked: false,
        comments: []
      };

      if (isTursoConfigured(env)) {
        try {
          await runTursoSql(
            env,
            `INSERT INTO community_posts (id, user_id, category, category_label, author, username, badge, badge_class, title, content, media_url, media_type, author_avatar, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              postId,
              authUser.id,
              category,
              categoryLabel,
              author,
              username,
              postObj.badge,
              postObj.badgeClass,
              title,
              text,
              mediaUrl || null,
              mediaType,
              authorAvatar,
              postStatus
            ]
          );
        } catch (e) {
          return jsonResponse({ error: 'Failed to publish post. Please try again later.' }, 500);
        }
      }

      return jsonResponse({
        ok: true,
        pending: requiresModApproval,
        message: requiresModApproval ? 'Waiting for the moderators approval' : 'Post published to Feed',
        post: postObj
      }, 201);
    }

    if (action === 'comment') {
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please log in or create an account.' }, 401);
      }
      const allowed = await checkRateLimit(env, `posts_comment_${ipHash}`, 20, 60000);
      if (!allowed) {
        return jsonResponse({ error: 'Too many comments. Please slow down.' }, 429);
      }

      const postId = sanitizePlainText(body.postId, 64);
      const content = sanitizePlainText(body.text || body.content, 500);
      const author = sanitizeAuthorName(body.author, authUser);
      const username = author.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) || 'viceplayer';

      if (!postId || content.length < 2) {
        return jsonResponse({ error: 'Comment is too short.' }, 400);
      }

      const commentId = generateUuid();
      if (isTursoConfigured(env)) {
        try {
          const { rows: targetPostRows } = await runTursoSql(
            env,
            `SELECT id FROM community_posts WHERE id = ? AND status = 'approved' LIMIT 1`,
            [postId]
          );
          if (!targetPostRows || targetPostRows.length === 0) {
            return jsonResponse({ error: 'Post not found.' }, 404);
          }
          await runTursoSql(
            env,
            `INSERT INTO community_comments (id, post_id, user_id, author, username, content, status)
             VALUES (?, ?, ?, ?, ?, ?, 'approved')`,
            [commentId, postId, authUser ? authUser.id : null, author, username, content]
          );
          await runTursoSql(
            env,
            `UPDATE community_posts SET comments_count = comments_count + 1 WHERE id = ?`,
            [postId]
          );
        } catch (e) {
          return jsonResponse({ error: 'Failed to save comment. Please try again later.' }, 500);
        }
      }

      return jsonResponse({
        ok: true,
        comment: { id: commentId, postId, author, time: 'Just now', text: content }
      }, 201);
    }

    if (action === 'like') {
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please log in or create an account.' }, 401);
      }
      const allowed = await checkRateLimit(env, `posts_like_${ipHash}`, 40, 60000);
      if (!allowed) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429);
      }

      const postId = sanitizePlainText(body.postId, 64);
      if (!postId) return jsonResponse({ error: 'postId required' }, 400);

      if (isTursoConfigured(env)) {
        try {
          const { rows: targetPost } = await runTursoSql(
            env,
            "SELECT id FROM community_posts WHERE id = ? AND status = 'approved' LIMIT 1",
            [postId]
          );
          if (!targetPost || targetPost.length === 0) {
            return jsonResponse({ error: 'Post not found.' }, 404);
          }
          const { rows: existing } = await runTursoSql(
            env,
            'SELECT id FROM post_likes WHERE post_id = ? AND actor_fingerprint = ? LIMIT 1',
            [postId, actorFingerprint]
          );

          if (existing.length > 0) {
            const delRes = await runTursoSql(
              env,
              'DELETE FROM post_likes WHERE id = ? AND actor_fingerprint = ?',
              [existing[0].id, actorFingerprint]
            );
            if (Number(delRes?.affectedRowCount || 0) === 1) {
              await runTursoSql(
                env,
                'UPDATE community_posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?',
                [postId]
              );
            }
            return jsonResponse({ ok: true, liked: false });
          } else {
            const insRes = await runTursoSql(
              env,
              'INSERT OR IGNORE INTO post_likes (id, post_id, user_id, actor_fingerprint) VALUES (?, ?, ?, ?)',
              [generateUuid(), postId, authUser ? authUser.id : null, actorFingerprint]
            );
            if (Number(insRes?.affectedRowCount || 0) === 1) {
              await runTursoSql(
                env,
                'UPDATE community_posts SET likes_count = likes_count + 1 WHERE id = ?',
                [postId]
              );
            }
            return jsonResponse({ ok: true, liked: true });
          }
        } catch (e) {
          return jsonResponse({ error: 'Failed to update like.' }, 500);
        }
      }

      return jsonResponse({ ok: true });
    }

    if (action === 'bookmark') {
      if (!authUser) {
        return jsonResponse({ error: 'Authentication required. Please log in or create an account.' }, 401);
      }
      const allowed = await checkRateLimit(env, `posts_bookmark_${ipHash}`, 30, 60000);
      if (!allowed) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429);
      }
      const postId = sanitizePlainText(body.postId, 64);
      if (!postId) return jsonResponse({ error: 'postId required' }, 400);

      if (isTursoConfigured(env)) {
        try {
          const { rows: targetPost } = await runTursoSql(
            env,
            "SELECT id FROM community_posts WHERE id = ? AND status = 'approved' LIMIT 1",
            [postId]
          );
          if (!targetPost || targetPost.length === 0) {
            return jsonResponse({ error: 'Post not found.' }, 404);
          }
          const { rows: existing } = await runTursoSql(
            env,
            'SELECT id FROM post_bookmarks WHERE post_id = ? AND actor_fingerprint = ? LIMIT 1',
            [postId, actorFingerprint]
          );
          if (existing.length > 0) {
            const delRes = await runTursoSql(
              env,
              'DELETE FROM post_bookmarks WHERE id = ? AND actor_fingerprint = ?',
              [existing[0].id, actorFingerprint]
            );
            if (Number(delRes?.affectedRowCount || 0) === 1) {
              await runTursoSql(
                env,
                'UPDATE community_posts SET bookmarks_count = MAX(0, bookmarks_count - 1) WHERE id = ?',
                [postId]
              );
            }
            return jsonResponse({ ok: true, bookmarked: false });
          } else {
            const insRes = await runTursoSql(
              env,
              'INSERT OR IGNORE INTO post_bookmarks (id, post_id, user_id, actor_fingerprint) VALUES (?, ?, ?, ?)',
              [generateUuid(), postId, authUser ? authUser.id : null, actorFingerprint]
            );
            if (Number(insRes?.affectedRowCount || 0) === 1) {
              await runTursoSql(
                env,
                'UPDATE community_posts SET bookmarks_count = bookmarks_count + 1 WHERE id = ?',
                [postId]
              );
            }
            return jsonResponse({ ok: true, bookmarked: true });
          }
        } catch (e) {
          return jsonResponse({ error: 'Failed to update bookmark.' }, 500);
        }
      }

      return jsonResponse({ ok: true });
    }

    if (action === 'report') {
      const allowed = await checkRateLimit(env, `posts_report_${ipHash}`, 10, 60000);
      if (!allowed) {
        return jsonResponse({ error: 'Too many reports submitted. Please wait 1 minute.' }, 429);
      }

      if (!authUser) {
        const turnstileToken = body.cfTurnstileResponse || body['cf-turnstile-response'] || '';
        if (!turnstileToken) {
          return jsonResponse({ error: 'Please log in or complete security verification to report a post.' }, 401);
        }
        const turnstileCheck = await verifyTurnstileToken(env, turnstileToken, ip, 'report_post');
        if (!turnstileCheck.valid) {
          return jsonResponse({ error: turnstileCheck.error || 'Security verification failed.' }, 403);
        }
      }

      const postId = sanitizePlainText(body.postId, 64);
      const reason = sanitizePlainText(body.reason || 'Reported by community member', 300);
      if (!postId || reason.length < 3) {
        return jsonResponse({ error: 'Post ID and report reason are required.' }, 400);
      }

      if (postId.startsWith('rockstar_')) {
        return jsonResponse({ error: 'Official Rockstar Games Newswire posts cannot be reported.' }, 403);
      }

      if (isTursoConfigured(env)) {
        try {
          const { rows: targetPostRows } = await runTursoSql(
            env,
            `SELECT id, user_id, category, author, username, status FROM community_posts WHERE id = ? LIMIT 1`,
            [postId]
          );
          if (!targetPostRows || targetPostRows.length === 0 || targetPostRows[0].status !== 'approved') {
            return jsonResponse({ error: 'Post not found.' }, 404);
          }
          const p = targetPostRows[0];
          if (p.category === 'official' || p.category === 'admin_feed') {
            return jsonResponse({ error: 'Official Rockstar Games Newswire posts cannot be reported.' }, 403);
          }
          if (authUser && (
            authUser.id === p.user_id ||
            (authUser.username && (
              authUser.username.toLowerCase() === (p.username || '').toLowerCase() ||
              authUser.username.toLowerCase() === (p.author || '').toLowerCase()
            ))
          )) {
            return jsonResponse({ error: 'You cannot report your own post.' }, 400);
          }
          const { rows: existingReports } = await runTursoSql(
            env,
            `SELECT id FROM security_reports WHERE target_type = 'post' AND target_id = ? AND reporter_ip_hash = ? LIMIT 1`,
            [postId, ipHash]
          );
          if (existingReports && existingReports.length > 0) {
            return jsonResponse({ error: 'You have already reported this post.' }, 409);
          }
          const reportId = generateUuid();
          await runTursoSql(
            env,
            `INSERT INTO security_reports (id, target_type, target_id, reason, reporter_ip_hash, status)
             VALUES (?, 'post', ?, ?, ?, 'pending')`,
            [reportId, postId, reason, ipHash]
          );
          return jsonResponse({ ok: true, report_id: reportId }, 201);
        } catch (e) {
          return jsonResponse({ error: 'Failed to submit report. Please try again later.' }, 500);
        }
      }

      return jsonResponse({ error: 'Reporting service unavailable.' }, 503);
    }
  }

  return jsonResponse({ error: 'Method not allowed' }, 405);
}
