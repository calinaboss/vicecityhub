import {
  getClientIp,
  sha256Hex,
  generateUuid,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  checkRateLimit,
  getAuthenticatedUser,
  sanitizePlainText,
  sanitizeExternalUrl,
  isAllowedMutationOrigin
} from './_turso.js';
import { detectFormBot, recordHoneypotHit } from './_honeypot.js';

let contestTableReady = false;

async function ensureContestTable(env) {
  if (contestTableReady || !isTursoConfigured(env)) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS contest_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      username TEXT NOT NULL,
      full_name TEXT DEFAULT '',
      contact_info TEXT DEFAULT '',
      category TEXT DEFAULT 'GTA 6 Funny Clip',
      medal_url TEXT DEFAULT '',
      video_url TEXT DEFAULT '',
      platform TEXT DEFAULT 'PC',
      status TEXT NOT NULL DEFAULT 'pending',
      ip_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  ).catch(() => {});
  const cols = [
    `ALTER TABLE contest_entries ADD COLUMN user_id TEXT`,
    `ALTER TABLE contest_entries ADD COLUMN full_name TEXT DEFAULT ''`,
    `ALTER TABLE contest_entries ADD COLUMN medal_username TEXT DEFAULT ''`,
    `ALTER TABLE contest_entries ADD COLUMN contact_info TEXT DEFAULT ''`,
    `ALTER TABLE contest_entries ADD COLUMN category TEXT DEFAULT 'GTA 6 Funny Clip'`,
    `ALTER TABLE contest_entries ADD COLUMN video_url TEXT DEFAULT ''`,
    `ALTER TABLE contest_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'`
  ];
  for (const sql of cols) {
    await runTursoSql(env, sql).catch(() => {});
  }
  contestTableReady = true;
}

function normalizeMedalUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.length < 18 || trimmed.length > 300) return '';
  const safeUrl = sanitizeExternalUrl(trimmed);
  if (!safeUrl) return '';
  try {
    const u = new URL(safeUrl);
    if (u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    const h = u.hostname.toLowerCase();
    if (h !== 'medal.tv' && h !== 'www.medal.tv') return '';
    if (!u.pathname || u.pathname.length < 2) return '';
    if (u.href.length > 300) return '';
    return u.href;
  } catch (e) {
    return '';
  }
}

function isValidLocalMediaUrl(raw) {
  if (typeof raw !== 'string') return false;
  return /^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(raw.trim());
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    if (!isAllowedMutationOrigin(request)) {
      return jsonResponse({ error: 'Forbidden origin' }, 403);
    }
    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return jsonResponse({ error: 'Content-Type must be application/json' }, 415);
    }
    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Database not configured' }, 500);
    }
    await ensureContestTable(env);

    const authUser = await getAuthenticatedUser(request, env);
    if (!authUser) {
      return jsonResponse({ error: 'You must be logged in to a ViceCityHub account to submit.' }, 401);
    }

    const ip = getClientIp(request);
    const ipHash = await sha256Hex(ip);
    const allowed = await checkRateLimit(env, `contest_submit_${authUser.id}_${ipHash}`, 5, 3600000);
    if (!allowed) {
      return jsonResponse({ error: 'Too many submissions. Please wait before submitting again.' }, 429);
    }

    let body;
    try {
      const rawText = await request.text();
      if (!rawText || rawText.length > 8192) {
        return jsonResponse({ error: 'Invalid request size' }, 413);
      }
      body = JSON.parse(rawText);
    } catch (e) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    const botCheck = detectFormBot(body, ['website_url', 'website_url_hp']);
    if (botCheck.isBot) {
      recordHoneypotHit(context, {
        eventType: 'HONEYPOT_FORM_BOT',
        action: 'contest_submit',
        identifier: botCheck.reason,
        actorId: authUser.id
      });
      return jsonResponse({ ok: true, id: generateUuid() }, 201);
    }

    const fullName = sanitizePlainText(body.fullName || '', 80);
    const medalUsername = sanitizePlainText(body.medalUsername || '', 48);
    const contactInfo = sanitizePlainText(body.contactInfo || '', 120);
    const category = ['GTA Clips', 'GTA Edit'].includes(body.category) ? body.category : 'GTA Clips';
    const platform = ['PC', 'PS5', 'Xbox', 'Mobile'].includes(body.platform) ? body.platform : 'PC';
    const medalUrl = normalizeMedalUrl(body.medalUrl);
    const videoUrl = (typeof body.videoUrl === 'string' ? body.videoUrl : '').trim();

    if (fullName.length < 2) {
      return jsonResponse({ error: 'Please enter your name.' }, 400);
    }
    if (medalUsername.length < 2) {
      return jsonResponse({ error: 'Please enter the Medal.tv username you signed up with.' }, 400);
    }
    if (contactInfo.length < 3) {
      return jsonResponse({ error: 'Please provide a contact method (Email, Discord, or Phone).' }, 400);
    }
    if (!medalUrl) {
      return jsonResponse({ error: 'You must import/post your edit or clip on Medal.tv and paste a valid https://medal.tv/... link.' }, 400);
    }
    if (videoUrl) {
      if (!isValidLocalMediaUrl(videoUrl)) {
        return jsonResponse({ error: 'Invalid uploaded video reference.' }, 400);
      }
      const vidMatch = videoUrl.match(/^\/api\/media\?id=([0-9a-fA-F-]{20,40})$/);
      const { rows: mRows } = await runTursoSql(
        env,
        'SELECT user_id, mime_type FROM media_uploads WHERE id = ? LIMIT 1',
        [vidMatch[1]]
      );
      const mRow = mRows && mRows[0];
      const mime = String(mRow?.mime_type || '').toLowerCase();
      if (!mRow || String(mRow.user_id) !== String(authUser.id) || (mime !== 'video/mp4' && mime !== 'video/webm')) {
        return jsonResponse({ error: 'Unauthorized or invalid uploaded video reference.' }, 403);
      }
    }

    if (medalUrl) {
      const { rows: dup } = await runTursoSql(
        env,
        `SELECT id FROM contest_entries WHERE LOWER(medal_url) = LOWER(?) LIMIT 1`,
        [medalUrl]
      ).catch(() => ({ rows: [] }));
      if (dup && dup.length > 0) {
        return jsonResponse({ error: 'This Medal clip link has already been submitted.' }, 409);
      }
    }

    const id = generateUuid();
    await runTursoSql(
      env,
      `INSERT INTO contest_entries (id, user_id, username, full_name, medal_username, contact_info, category, medal_url, video_url, platform, status, ip_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [id, authUser.id, authUser.username, fullName, medalUsername, contactInfo, category, medalUrl, videoUrl, platform, ipHash]
    );

    return jsonResponse({ ok: true, id }, 201);
  } catch (e) {
    return jsonResponse({ error: 'Could not save entry right now.' }, 500);
  }
}
