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
  verifyTurnstileToken,
  isAllowedMutationOrigin
} from './_turso.js';
import { recordHoneypotHit } from './_honeypot.js';

const CATEGORY_MAP = {
  free_cars: 'Free Cars',
  easter_eggs: 'Easter Eggs',
  robberies: 'Robberies & Heists',
  weapons: 'Weapons & Gear',
  money: 'Money & Tips',
  map_secrets: 'Map Secrets',
  missions: 'Missions & Story',
  cheats: 'Cheats & Glitches',
  collectibles: 'Collectibles & 100%',
  tuning: 'Cars & Tuning',
  police: 'Police & Wanted Level'
};

const ALLOWED_CATEGORIES = Object.keys(CATEGORY_MAP);

const ALLOWED_VIDEO_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'tiktok.com',
  'www.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com',
  'm.tiktok.com',
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com'
]);

function extractUrlFromEmbed(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const str = raw.trim();

  const iframeMatch = str.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  if (iframeMatch && iframeMatch[1]) {
    return iframeMatch[1];
  }

  const instaPermalinkMatch = str.match(/data-instgrm-permalink=["']([^"']+)["']/i);
  if (instaPermalinkMatch && instaPermalinkMatch[1]) {
    return instaPermalinkMatch[1].replace(/&amp;/g, '&');
  }

  const citeMatch = str.match(/cite=["']([^"']+)["']/i);
  if (citeMatch && citeMatch[1]) {
    return citeMatch[1].replace(/&amp;/g, '&');
  }

  const hrefMatch = str.match(/href=["'](https?:\/\/[^"']+)["']/i);
  if (hrefMatch && hrefMatch[1]) {
    try {
      const u = new URL(hrefMatch[1]);
      const host = u.hostname.toLowerCase();
      if (ALLOWED_VIDEO_HOSTS.has(host) || host.endsWith('.instagram.com') || host.endsWith('.youtube.com') || host.endsWith('.tiktok.com') || host.endsWith('.youtu.be')) {
        return hrefMatch[1].replace(/&amp;/g, '&');
      }
    } catch (e) {}
  }

  const urlMatch = str.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch && urlMatch[0]) {
    return urlMatch[0].replace(/&amp;/g, '&');
  }

  return str;
}

function parseVideoInfo(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const cleanStr = extractUrlFromEmbed(rawUrl);

  let parsed;
  try {
    parsed = new URL(cleanStr);
  } catch (e) {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  const isAllowed = ALLOWED_VIDEO_HOSTS.has(host) || host.endsWith('.youtube.com') || host.endsWith('.tiktok.com') || host.endsWith('.instagram.com') || host.endsWith('.youtu.be');
  if (!isAllowed) return null;

  if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
    const id = parsed.pathname.replace(/^\/+/, '').split('/')[0].split('?')[0];
    if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
      return {
        platform: 'youtube',
        videoId: id,
        cleanUrl: `https://www.youtube.com/watch?v=${id}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
        thumbnailUrl: `https://img.youtube.com/vi/${id}/hqdefault.jpg`
      };
    }
  }

  if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') {
    let id = parsed.searchParams.get('v');
    if (!id && (parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/embed/'))) {
      const parts = parsed.pathname.split('/');
      id = parts[2];
    }
    if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
      return {
        platform: 'youtube',
        videoId: id,
        cleanUrl: `https://www.youtube.com/watch?v=${id}`,
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
        thumbnailUrl: `https://img.youtube.com/vi/${id}/hqdefault.jpg`
      };
    }
  }

  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const idMatch = parsed.pathname.match(/\/video\/(\d{5,25})(?:\/|$)/i) || parsed.pathname.match(/\/v1\/(\d{5,25})(?:\/|$)/i);
    const paramId = parsed.searchParams.get('item_id') || '';
    const videoId = idMatch ? idMatch[1] : (/^\d{5,25}$/.test(paramId) ? paramId : '');
    if (!videoId) return null;
    return {
      platform: 'tiktok',
      videoId,
      cleanUrl: `https://www.tiktok.com/@community/video/${videoId}`,
      embedUrl: `https://www.tiktok.com/player/v1/${videoId}?embed_from=webapp_share&music_info=1&description=1&autoplay=0&muted=0`,
      thumbnailUrl: ''
    };
  }

  if (host === 'instagram.com' || host === 'www.instagram.com' || host === 'm.instagram.com') {
    const match = parsed.pathname.match(/\/(reel|p|tv)\/([a-zA-Z0-9_-]{3,40})/i);
    if (!match || !match[2]) return null;
    const code = match[2];
    return {
      platform: 'instagram',
      videoId: code,
      cleanUrl: `https://www.instagram.com/reel/${code}/`,
      embedUrl: `https://www.instagram.com/p/${code}/embed/`,
      thumbnailUrl: '/assets/brand/instagram-fallback.webp'
    };
  }

  return null;
}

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

async function fetchOEmbedThumbnail(platform, videoUrl, videoId) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);
  try {
    if (platform === 'tiktok') {
      const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(videoUrl)}`;
      const res = await fetch(oembedUrl, {
        redirect: 'manual',
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.thumbnail_url === 'string') {
          try {
            const tu = new URL(data.thumbnail_url);
            const th = tu.hostname.toLowerCase();
            if (tu.protocol === 'https:' && (th.endsWith('.tiktokcdn.com') || th.endsWith('.tiktokcdn-eu.com') || th.endsWith('.tiktok.com'))) {
              return tu.toString();
            }
          } catch (tuErr) {}
        }
      }
    } else if (platform === 'instagram') {
      clearTimeout(timeoutId);
      return '/assets/brand/instagram-fallback.webp';
    }
  } catch (e) {
  } finally {
    clearTimeout(timeoutId);
  }
  return '/assets/brand/video-fallback-16x9.webp';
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

    if (request.method === 'GET') {
      const allowed = await checkRateLimit(env, `tutorials_get_${ipHash}`, 60, 60000, false);
      if (!allowed) {
        return jsonResponse({ error: 'Too many requests' }, 429);
      }

      const url = new URL(request.url);
      const category = (url.searchParams.get('category') || 'all').trim().toLowerCase();
      const search = (url.searchParams.get('q') || '').trim();
      const rawLimit = parseInt(url.searchParams.get('limit') || '30', 10);
      const rawOffset = parseInt(url.searchParams.get('offset') || '0', 10);
      const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 30, 1), 60);
      const offset = Math.max(Number.isFinite(rawOffset) ? rawOffset : 0, 0);

      const conditions = ["status = 'approved'"];
      const params = [];

      if (category && category !== 'all' && ALLOWED_CATEGORIES.includes(category)) {
        conditions.push('category = ?');
        params.push(category);
      }

      if (search) {
        const sanitizedSearch = sanitizePlainText(search, 80);
        if (sanitizedSearch) {
          const escapedSearch = sanitizedSearch.replace(/[\\%_]/g, '\\$&');
          conditions.push("(title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')");
          params.push(`%${escapedSearch}%`, `%${escapedSearch}%`);
        }
      }

      const whereClause = conditions.join(' AND ');
      const sql = `SELECT id, title, description, category, category_label, video_url, platform, thumbnail_url, embed_url, views_count, status, created_at
                   FROM tutorials
                   WHERE ${whereClause}
                   ORDER BY created_at DESC
                   LIMIT ? OFFSET ?`;
      params.push(limit, offset);

      const { rows } = await runTursoSql(env, sql, params);

      return jsonResponse({
        ok: true,
        tutorials: (rows || []).map(formatTutorialRow),
        category,
        total: (rows || []).length
      }, 200, {
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=300'
      });
    }

    if (request.method === 'POST') {
      if (!isAllowedMutationOrigin(request)) {
        return jsonResponse({ error: 'Forbidden origin' }, 403);
      }
      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonResponse({ error: 'Content-Type must be application/json' }, 415);
      }

      let body;
      try {
        const rawText = await request.text();
        if (!rawText || rawText.length > 16384) {
          return jsonResponse({ error: 'Invalid request size' }, 413);
        }
        body = JSON.parse(rawText);
      } catch (e) {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return jsonResponse({ error: 'Invalid JSON request body' }, 400);
      }

      const action = sanitizePlainText(body.action || 'create', 32);

      if (action === 'track_view') {
        const ipAllowed = await checkRateLimit(env, `tut_view_ip_${ipHash}`, 15, 60000, false);
        if (!ipAllowed) {
          return jsonResponse({ error: 'Too many requests' }, 429);
        }
        const tutorialId = typeof body.id === 'string' ? body.id.trim() : '';
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tutorialId)) {
          return jsonResponse({ error: 'Invalid tutorial id' }, 400);
        }
        const dedupeAllowed = await checkRateLimit(env, `tut_view_${ipHash}_${tutorialId.toLowerCase()}`, 1, 300000, false);
        if (dedupeAllowed) {
          await runTursoSql(
            env,
            "UPDATE tutorials SET views_count = views_count + 1 WHERE id = ? AND status = 'approved'",
            [tutorialId]
          ).catch(() => {});
        }
        return jsonResponse({ ok: true });
      }

      const authUser = await getAuthenticatedUser(request, env);

      if (action === 'delete') {
        if (!authUser || authUser.role !== 'admin') {
          recordHoneypotHit(context, {
            eventType: 'HONEYPOT_ADMIN_PANEL',
            action: 'tutorials_delete',
            identifier: authUser ? `@${authUser.username}` : 'guest',
            actorId: authUser ? authUser.id : null
          });
          return jsonResponse({ error: 'Forbidden: Administrator privileges required' }, 403);
        }
        const delAllowed = await checkRateLimit(env, `tut_del_${authUser.id}`, 30, 60000, false);
        if (!delAllowed) {
          return jsonResponse({ error: 'Rate limit exceeded' }, 429);
        }
        const tutorialId = sanitizePlainText(body.targetId || body.id, 64);
        if (!tutorialId) {
          return jsonResponse({ error: 'Missing targetId' }, 400);
        }
        await runTursoSql(env, 'DELETE FROM tutorials WHERE id = ?', [tutorialId]);
        return jsonResponse({ ok: true, deleted: tutorialId });
      }

      if (action === 'create' || action === 'add' || action === 'submit') {
        const allowed = await checkRateLimit(env, `submit_tut_${ipHash}`, 6, 600000);
        if (!allowed) {
          return jsonResponse({ error: 'Too many submissions. Please wait 10 minutes before submitting again.' }, 429);
        }

        if (body.tutorial_hp_url && String(body.tutorial_hp_url).trim().length > 0) {
          recordHoneypotHit(context, {
            eventType: 'HONEYPOT_FORM_BOT',
            action: 'tutorial_submit',
            identifier: 'field:tutorial_hp_url',
            actorId: authUser ? authUser.id : null
          });
          return jsonResponse({ error: 'Automated bot submission rejected' }, 400);
        }

        const turnstileToken = body.cfTurnstileResponse || body['cf-turnstile-response'] || '';
        const turnstileCheck = await verifyTurnstileToken(env, turnstileToken, ip, 'submit_tutorial');
        if (!turnstileCheck.valid) {
          return jsonResponse({ error: turnstileCheck.error || 'Security verification failed.' }, 403);
        }

        if (!authUser) {
          return jsonResponse({ error: 'Authentication required. Please log in or create an account to share your video tutorial.' }, 401);
        }

        const title = sanitizePlainText(body.title, 140);
        const description = sanitizePlainText(body.description, 1000);
        const category = sanitizePlainText(body.category, 40).toLowerCase();
        const rawVideoUrl = typeof body.video_url === 'string' ? body.video_url.trim() : '';
        const customThumbnail = typeof body.thumbnail_url === 'string' ? body.thumbnail_url.trim() : '';

        if (!title || title.length < 3) {
          return jsonResponse({ error: 'Title must be at least 3 characters long' }, 400);
        }

        if (!description || description.length < 10) {
          return jsonResponse({ error: 'Description must be at least 10 characters long' }, 400);
        }

        if (!ALLOWED_CATEGORIES.includes(category)) {
          return jsonResponse({ error: 'Invalid category selected' }, 400);
        }

        if (!rawVideoUrl || !/<(?:iframe|blockquote)[^>]*>/i.test(rawVideoUrl)) {
          return jsonResponse({ error: 'ONLY EMBEDS (just search in the share or three dots buttons of the video and option with the embed and copy the code paste it here)' }, 400);
        }

        const videoInfo = parseVideoInfo(rawVideoUrl);
        if (!videoInfo) {
          return jsonResponse({ error: 'Please enter a valid YouTube, TikTok, or Instagram embed code' }, 400);
        }

        let resolvedThumbnail = '';
        if (customThumbnail && /^\/assets\/brand\/[a-zA-Z0-9._-]+\.(?:webp|png|jpg|jpeg)$/i.test(customThumbnail) && !customThumbnail.includes('..')) {
          resolvedThumbnail = customThumbnail;
        } else {
          resolvedThumbnail = await fetchOEmbedThumbnail(videoInfo.platform, videoInfo.cleanUrl, videoInfo.videoId);
          if ((!resolvedThumbnail || resolvedThumbnail === '/assets/brand/vicecityhub-og.jpg' || resolvedThumbnail === '/assets/brand/video-fallback-16x9.webp') && videoInfo.thumbnailUrl) {
            resolvedThumbnail = videoInfo.thumbnailUrl;
          }
        }
        if (!resolvedThumbnail) {
          resolvedThumbnail = videoInfo.platform === 'instagram' ? '/assets/brand/instagram-fallback.webp' : '/assets/brand/video-fallback-16x9.webp';
        }

        const tutorialId = generateUuid();
        const categoryLabel = CATEGORY_MAP[category] || 'Easter Eggs';
        const embedUrl = videoInfo.embedUrl || '';
        const requiresApproval = authUser.role !== 'admin';
        const status = requiresApproval ? 'pending' : 'approved';

        await runTursoSql(
          env,
          `INSERT INTO tutorials (id, title, description, category, category_label, video_url, platform, thumbnail_url, embed_url, views_count, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          [
            tutorialId,
            title,
            description,
            category,
            categoryLabel,
            videoInfo.cleanUrl,
            videoInfo.platform,
            resolvedThumbnail,
            embedUrl,
            status
          ]
        );

        return jsonResponse({
          ok: true,
          pending: requiresApproval,
          message: requiresApproval
            ? 'Your video tutorial has been submitted for review! It will appear publicly as soon as a moderator approves it.'
            : 'Video tutorial published successfully!',
          tutorial: {
            id: tutorialId,
            title,
            description,
            category,
            category_label: categoryLabel,
            video_url: videoInfo.cleanUrl,
            platform: videoInfo.platform,
            thumbnail_url: resolvedThumbnail,
            embed_url: embedUrl,
            status
          }
        }, 201);
      }

      return jsonResponse({ error: 'Unsupported action' }, 400);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  } catch (err) {
    return jsonResponse({
      error: 'Server error in tutorials endpoint.'
    }, 500);
  }
}
