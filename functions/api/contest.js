import {
  getClientIp,
  sha256Hex,
  generateUuid,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  checkRateLimit,
  sanitizePlainText
} from './_turso.js';

let contestTableReady = false;

async function ensureContestTable(env) {
  if (contestTableReady || !isTursoConfigured(env)) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS contest_entries (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      medal_url TEXT NOT NULL,
      platform TEXT DEFAULT 'PC',
      status TEXT NOT NULL DEFAULT 'pending',
      ip_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  ).catch(() => {});
  await runTursoSql(
    env,
    `ALTER TABLE contest_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'`
  ).catch(() => {});
  contestTableReady = true;
}

function isValidMedalUrl(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (trimmed.length < 18 || trimmed.length > 300) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    if (h !== 'medal.tv' && h !== 'www.medal.tv') return false;
    if (!u.pathname || u.pathname.length < 2) return false;
    return true;
  } catch (e) {
    return false;
  }
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }
    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Database not configured' }, 500);
    }
    await ensureContestTable(env);

    const ip = getClientIp(request);
    const ipHash = await sha256Hex(ip);
    const allowed = await checkRateLimit(env, `contest_submit_${ipHash}`, 5, 3600000);
    if (!allowed) {
      return jsonResponse({ error: 'Too many submissions. Please wait before submitting again.' }, 429);
    }

    let body;
    try {
      body = await request.json();
    } catch (e) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    if (typeof body.website_url === 'string' && body.website_url.trim().length > 0) {
      return jsonResponse({ ok: true, id: generateUuid() }, 201);
    }

    const username = sanitizePlainText(body.username || '', 48);
    const medalUrl = (typeof body.medalUrl === 'string' ? body.medalUrl : '').trim();
    const platform = ['PC', 'PS5', 'Xbox', 'Mobile'].includes(body.platform) ? body.platform : 'PC';

    if (username.length < 2) {
      return jsonResponse({ error: 'Please enter your Discord username or gamer tag.' }, 400);
    }
    if (!isValidMedalUrl(medalUrl)) {
      return jsonResponse({ error: 'Please paste a valid https://medal.tv/... clip link.' }, 400);
    }

    const { rows: dup } = await runTursoSql(
      env,
      `SELECT id FROM contest_entries WHERE LOWER(medal_url) = LOWER(?) LIMIT 1`,
      [medalUrl]
    ).catch(() => ({ rows: [] }));
    if (dup && dup.length > 0) {
      return jsonResponse({ error: 'This Medal clip link has already been submitted.' }, 409);
    }

    const id = generateUuid();
    await runTursoSql(
      env,
      `INSERT INTO contest_entries (id, username, medal_url, platform, status, ip_hash) VALUES (?, ?, ?, ?, 'pending', ?)`,
      [id, username, medalUrl, platform, ipHash]
    );

    return jsonResponse({ ok: true, id }, 201);
  } catch (e) {
    return jsonResponse({ error: 'Could not save entry right now.' }, 500);
  }
}
