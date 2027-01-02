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

const MAP_SCALE_METERS = 10000;
const MAX_PLAYERS_PER_ROOM = 12;
const REVEAL_DURATION_MS = 12000;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;

const ALLOWED_ORIGINS = new Set([
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu'
]);

const DEV_ORIGINS = new Set([
  'http://localhost:8788',
  'http://127.0.0.1:8788'
]);

const NO_STORE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'no-store'
};

let roomSchemaReady = false;

function isOriginAllowed(request, env) {
  const origin = request.headers.get('Origin');
  const secFetchSite = (request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (!origin) return secFetchSite !== 'cross-site';
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const u = new URL(origin);
    if (u.protocol === 'https:' && (u.hostname === 'vicecityhub.eu' || u.hostname.endsWith('.vicecityhub.eu'))) {
      return true;
    }
    const reqHost = new URL(request.url).hostname.toLowerCase();
    const isLocalHostRequest = reqHost === 'localhost' || reqHost === '127.0.0.1';
    const allowLocal = String(env?.ALLOW_LOCAL_ORIGINS || '').toLowerCase() === 'true';
    if (DEV_ORIGINS.has(origin) && (isLocalHostRequest || allowLocal)) {
      return true;
    }
  } catch (e) {}
  return false;
}

async function readSafeJson(request, maxBytes = 8192) {
  const cl = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (cl > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
  const text = await request.text();
  if (text.length > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
  return JSON.parse(text || '{}');
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function generateSecretToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function normalizeRoomCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function sanitizeDisplayName(raw) {
  const clean = sanitizePlainText(String(raw || '').replace(/[^\p{L}\p{N}_ .-]/gu, ''), 20).trim();
  return clean.length >= 2 ? clean : '';
}

function safeAvatarUrl(raw, username) {
  const v = String(raw || '').trim();
  if (!v || /favicon-(?:192x192|512x512)\.png$/i.test(v)) {
    return '/assets/brand/favicon-64x64.webp';
  }
  if (v.startsWith('data:')) {
    return username ? `/api/avatar?u=${encodeURIComponent(username)}` : '/assets/brand/favicon-64x64.webp';
  }
  if (/^\/(?!\/)[a-zA-Z0-9/_.?=&%-]+$/.test(v) && !v.includes('..')) return v;
  const safeHttps = sanitizeExternalUrl(v);
  if (safeHttps) return safeHttps;
  return '/assets/brand/favicon-64x64.webp';
}

function computeRoundScore(gx, gy, ax, ay) {
  const dx = gx - ax;
  const dy = gy - ay;
  const distPct = Math.sqrt(dx * dx + dy * dy);
  const distMeters = Math.round((distPct / 100) * MAP_SCALE_METERS);
  let pts = 0;
  if (distPct <= 0.65) {
    pts = 10000;
  } else {
    pts = Math.round(10000 * Math.exp(-Math.max(0, distPct - 0.65) / 14.5));
  }
  pts = Math.max(1, Math.min(10000, pts));
  return { pts, distMeters };
}

function shuffleCrypto(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const r = new Uint32Array(1);
    crypto.getRandomValues(r);
    const j = r[0] % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

async function ensureRoomSchema(env) {
  if (roomSchemaReady) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS guesser_rooms (
      code TEXT PRIMARY KEY,
      host_player_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'lobby',
      total_rounds INTEGER NOT NULL DEFAULT 5,
      round_seconds INTEGER NOT NULL DEFAULT 60,
      current_round INTEGER NOT NULL DEFAULT 0,
      round_started_at INTEGER NOT NULL DEFAULT 0,
      reveal_started_at INTEGER NOT NULL DEFAULT 0,
      spots_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`
  );
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS guesser_room_players (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      user_id TEXT,
      display_name TEXT NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '/assets/brand/favicon-64x64.webp',
      is_guest INTEGER NOT NULL DEFAULT 1,
      is_host INTEGER NOT NULL DEFAULT 0,
      total_score INTEGER NOT NULL DEFAULT 0,
      prev_score INTEGER NOT NULL DEFAULT 0,
      prev_rank INTEGER NOT NULL DEFAULT 0,
      kicked INTEGER NOT NULL DEFAULT 0,
      joined_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL DEFAULT 0,
      left_at INTEGER NOT NULL DEFAULT 0
    )`
  );
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS guesser_room_guesses (
      id TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      round_index INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      score INTEGER NOT NULL,
      dist_m INTEGER NOT NULL,
      submitted_at INTEGER NOT NULL
    )`
  );
  try {
    await runTursoSql(env, `ALTER TABLE guesser_room_players ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0`);
  } catch (e) {}
  try {
    await runTursoSql(env, `ALTER TABLE guesser_room_players ADD COLUMN left_at INTEGER NOT NULL DEFAULT 0`);
  } catch (e) {}
  try {
    await runTursoSql(env, `CREATE INDEX IF NOT EXISTS idx_groom_players_code ON guesser_room_players(room_code, kicked, joined_at)`);
    await runTursoSql(env, `CREATE INDEX IF NOT EXISTS idx_groom_guesses_round ON guesser_room_guesses(room_code, round_index)`);
  } catch (e) {}
  roomSchemaReady = true;
}

async function loadAvailableSpots(context) {
  const { request, env } = context;
  const merged = [];
  const seen = new Set();

  try {
    const assetUrl = new URL('/assets/data/guesser.json', request.url);
    const res = env && env.ASSETS ? await env.ASSETS.fetch(assetUrl) : await fetch(assetUrl);
    if (res && res.ok) {
      const data = await res.json();
      (data.spots || []).forEach(s => {
        if (s && s.id && Number.isFinite(Number(s.x)) && Number.isFinite(Number(s.y)) && !seen.has(s.id)) {
          seen.add(s.id);
          merged.push({
            id: String(s.id),
            author: String(s.author || 'ViceCityHub'),
            username: String(s.username || 'vicecityhub'),
            title: String(s.title || 'Leonida Spot'),
            region: String(s.region || 'Leonida'),
            videoUrl: String(s.videoUrl || ''),
            imageUrl: String(s.imageUrl || ''),
            x: Number(s.x),
            y: Number(s.y)
          });
        }
      });
    }
  } catch (e) {}

  try {
    const { rows } = await runTursoSql(
      env,
      `SELECT id, author, username, title, region, image_url as imageUrl, x, y
       FROM guesser_spots
       WHERE status = 'approved' AND x IS NOT NULL AND y IS NOT NULL
       LIMIT 300`
    );
    (rows || []).forEach(r => {
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        const media = String(r.imageUrl || '');
        const isVid = /\.mp4|\.webm|\/api\/media/i.test(media);
        merged.push({
          id: String(r.id),
          author: String(r.author || 'ViceCityHub'),
          username: String(r.username || 'vicecityhub'),
          title: String(r.title || 'Leonida Spot'),
          region: String(r.region || 'Leonida'),
          videoUrl: isVid ? media : '',
          imageUrl: isVid ? '' : media,
          x: Number(r.x),
          y: Number(r.y)
        });
      }
    });
  } catch (e) {}

  return merged;
}

async function cleanupExpiredRooms(env) {
  const cutoff = Date.now() - ROOM_TTL_MS;
  try {
    await runTursoSql(env, `DELETE FROM guesser_room_guesses WHERE room_code IN (SELECT code FROM guesser_rooms WHERE updated_at < ?)`, [cutoff]);
    await runTursoSql(env, `DELETE FROM guesser_room_players WHERE room_code IN (SELECT code FROM guesser_rooms WHERE updated_at < ?)`, [cutoff]);
    await runTursoSql(env, `DELETE FROM guesser_rooms WHERE updated_at < ?`, [cutoff]);
  } catch (e) {}
}

async function advanceRoomStateIfNeeded(env, room, players) {
  const now = Date.now();
  const staleCutoff = now - 15000;
  for (const p of players) {
    if (Number(p.kicked) === 0 && Number(p.left_at || 0) === 0) {
      const seen = Number(p.last_seen_at || 0) || Number(p.joined_at || 0);
      if (seen > 0 && seen < staleCutoff) {
        p.left_at = now;
        await runTursoSql(env, `UPDATE guesser_room_players SET left_at = ? WHERE id = ?`, [now, p.id]);
      }
    }
  }

  const activePlayers = players.filter(p => Number(p.kicked) === 0 && Number(p.left_at || 0) === 0);

  if (activePlayers.length > 0 && !activePlayers.some(p => p.id === room.host_player_id)) {
    const newHost = activePlayers[0];
    room.host_player_id = newHost.id;
    await runTursoSql(env, `UPDATE guesser_rooms SET host_player_id = ?, updated_at = ? WHERE code = ?`, [newHost.id, now, room.code]);
    await runTursoSql(env, `UPDATE guesser_room_players SET is_host = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE room_code = ?`, [newHost.id, room.code]);
  }

  if (room.status === 'playing') {
    const roundIdx = Number(room.current_round) || 0;
    const roundMs = (Number(room.round_seconds) || 60) * 1000;
    const startedAt = Number(room.round_started_at) || now;
    const { rows: guesses } = await runTursoSql(
      env,
      `SELECT player_id, score FROM guesser_room_guesses WHERE room_code = ? AND round_index = ?`,
      [room.code, roundIdx]
    );
    const activeIds = new Set(activePlayers.map(p => p.id));
    const answeredActive = (guesses || []).filter(g => activeIds.has(g.player_id));
    const allAnswered = activePlayers.length > 0 && answeredActive.length >= activePlayers.length;
    const timedOut = now >= startedAt + roundMs + 1200;

    if (allAnswered || timedOut) {
      const updated = await runTursoSql(
        env,
        `UPDATE guesser_rooms
         SET status = 'reveal', reveal_started_at = ?, updated_at = ?
         WHERE code = ? AND status = 'playing' AND current_round = ?`,
        [now, now, room.code, roundIdx]
      );
      const changed = updated && (updated.affectedRowCount > 0 || updated.rowsAffected > 0 || updated.affected_row_count > 0);
      if (changed) {
        const sortedBefore = activePlayers.slice().sort((a, b) => {
          const diff = Number(b.total_score) - Number(a.total_score);
          if (diff !== 0) return diff;
          return Number(a.joined_at) - Number(b.joined_at);
        });
        const prevRankMap = new Map();
        sortedBefore.forEach((p, idx) => prevRankMap.set(p.id, idx + 1));
        const guessScoreMap = new Map();
        (guesses || []).forEach(g => guessScoreMap.set(g.player_id, Number(g.score) || 0));

        for (const p of activePlayers) {
          const oldScore = Number(p.total_score) || 0;
          const addScore = guessScoreMap.get(p.id) || 0;
          const newScore = oldScore + addScore;
          const oldRank = prevRankMap.get(p.id) || 1;
          await runTursoSql(
            env,
            `UPDATE guesser_room_players
             SET prev_score = ?, prev_rank = ?, total_score = ?
             WHERE id = ?`,
            [oldScore, oldRank, newScore, p.id]
          );
        }
        room.status = 'reveal';
        room.reveal_started_at = now;
        room.updated_at = now;
      }
    }
  } else if (room.status === 'reveal') {
    const revealStart = Number(room.reveal_started_at) || now;
    if (now >= revealStart + REVEAL_DURATION_MS) {
      const nextRound = (Number(room.current_round) || 0) + 1;
      const totalRounds = Number(room.total_rounds) || 5;
      if (nextRound >= totalRounds) {
        await runTursoSql(
          env,
          `UPDATE guesser_rooms SET status = 'finished', updated_at = ? WHERE code = ? AND status = 'reveal'`,
          [now, room.code]
        );
        room.status = 'finished';
      } else {
        await runTursoSql(
          env,
          `UPDATE guesser_rooms SET status = 'playing', current_round = ?, round_started_at = ?, updated_at = ? WHERE code = ? AND status = 'reveal' AND current_round = ?`,
          [nextRound, now, now, room.code, Number(room.current_round) || 0]
        );
        room.status = 'playing';
        room.current_round = nextRound;
        room.round_started_at = now;
      }
    }
  }
}

async function buildRoomPreview(env, code) {
  const { rows: roomRows } = await runTursoSql(
    env,
    `SELECT code, status, total_rounds, round_seconds, current_round FROM guesser_rooms WHERE code = ? LIMIT 1`,
    [code]
  );
  if (!roomRows || !roomRows.length) return null;
  const room = roomRows[0];
  const { rows: countRows } = await runTursoSql(
    env,
    `SELECT COUNT(*) AS cnt FROM guesser_room_players WHERE room_code = ? AND kicked = 0 AND left_at = 0`,
    [code]
  );
  const totalPlayers = Number(countRows && countRows[0] ? countRows[0].cnt : 0);
  return {
    kicked: false,
    preview: true,
    roomCode: room.code,
    status: room.status,
    totalRounds: Number(room.total_rounds) || 5,
    roundSeconds: Number(room.round_seconds) || 60,
    currentRound: Number(room.current_round) || 0,
    totalPlayers,
    maxPlayers: MAX_PLAYERS_PER_ROOM,
    serverNow: Date.now()
  };
}

async function buildRoomPayload(env, code, viewerPlayerId) {
  if (!viewerPlayerId) {
    return await buildRoomPreview(env, code);
  }
  const { rows: roomRows } = await runTursoSql(env, `SELECT * FROM guesser_rooms WHERE code = ? LIMIT 1`, [code]);
  if (!roomRows || !roomRows.length) return null;
  const room = roomRows[0];

  const { rows: initialPlayers } = await runTursoSql(
    env,
    `SELECT id, display_name, avatar_url, is_guest, is_host, total_score, prev_score, prev_rank, kicked, joined_at, last_seen_at, left_at
     FROM guesser_room_players
     WHERE room_code = ?
     ORDER BY joined_at ASC`,
    [code]
  );

  if (viewerPlayerId) {
    const vp = (initialPlayers || []).find(p => p.id === viewerPlayerId);
    if (vp && Number(vp.kicked) === 0 && Number(vp.left_at || 0) === 0) {
      vp.last_seen_at = Date.now();
      await runTursoSql(env, `UPDATE guesser_room_players SET last_seen_at = ? WHERE id = ?`, [vp.last_seen_at, viewerPlayerId]);
    }
  }

  await advanceRoomStateIfNeeded(env, room, initialPlayers || []);

  const { rows: freshRoomRows } = await runTursoSql(env, `SELECT * FROM guesser_rooms WHERE code = ? LIMIT 1`, [code]);
  const liveRoom = freshRoomRows && freshRoomRows[0] ? freshRoomRows[0] : room;

  const { rows: freshPlayers } = await runTursoSql(
    env,
    `SELECT id, display_name, avatar_url, is_guest, is_host, total_score, prev_score, prev_rank, kicked, joined_at, last_seen_at, left_at
     FROM guesser_room_players
     WHERE room_code = ?
     ORDER BY joined_at ASC`,
    [code]
  );

  const viewerRow = (freshPlayers || []).find(p => p.id === viewerPlayerId);
  if (viewerPlayerId && viewerRow && Number(viewerRow.kicked) === 1) {
    return { kicked: true, roomCode: code };
  }

  const activePlayers = (freshPlayers || []).filter(p => Number(p.kicked) === 0 && Number(p.left_at || 0) === 0);
  const quitPlayersRaw = (freshPlayers || []).filter(p => Number(p.kicked) === 0 && Number(p.left_at || 0) > 0);
  const roundIdx = Number(liveRoom.current_round) || 0;
  const totalRounds = Number(liveRoom.total_rounds) || 5;
  const roundSeconds = Number(liveRoom.round_seconds) || 60;

  let spots = [];
  try {
    spots = JSON.parse(liveRoom.spots_json || '[]');
  } catch (e) {}

  const currentSpotRaw = spots[roundIdx] || null;
  let currentSpot = null;
  if (currentSpotRaw && (liveRoom.status === 'playing' || liveRoom.status === 'reveal')) {
    currentSpot = {
      id: currentSpotRaw.id,
      author: currentSpotRaw.author,
      username: currentSpotRaw.username,
      title: currentSpotRaw.title,
      region: currentSpotRaw.region,
      videoUrl: currentSpotRaw.videoUrl,
      imageUrl: currentSpotRaw.imageUrl
    };
    if (liveRoom.status === 'reveal') {
      currentSpot.x = Number(currentSpotRaw.x);
      currentSpot.y = Number(currentSpotRaw.y);
    }
  }

  const { rows: roundGuesses } = await runTursoSql(
    env,
    `SELECT player_id, x, y, score, dist_m, submitted_at
     FROM guesser_room_guesses
     WHERE room_code = ? AND round_index = ?`,
    [code, roundIdx]
  );

  const guessMap = new Map();
  (roundGuesses || []).forEach(g => guessMap.set(g.player_id, g));

  const rankedPlayers = activePlayers.slice().sort((a, b) => {
    const diff = Number(b.total_score) - Number(a.total_score);
    if (diff !== 0) return diff;
    return Number(a.joined_at) - Number(b.joined_at);
  });

  const now = Date.now();
  const roundStartedAt = Number(liveRoom.round_started_at) || 0;
  const revealStartedAt = Number(liveRoom.reveal_started_at) || 0;
  const remainingSec = liveRoom.status === 'playing'
    ? Math.max(0, Math.ceil((roundStartedAt + roundSeconds * 1000 - now) / 1000))
    : 0;
  const revealRemainingSec = liveRoom.status === 'reveal'
    ? Math.max(0, Math.ceil((revealStartedAt + REVEAL_DURATION_MS - now) / 1000))
    : 0;

  const answeredCount = activePlayers.filter(p => guessMap.has(p.id)).length;
  const viewerHasGuessed = viewerPlayerId ? guessMap.has(viewerPlayerId) : false;

  const playersOut = rankedPlayers.map((p, idx) => {
    const g = guessMap.get(p.id);
    const out = {
      id: p.id,
      displayName: p.display_name,
      avatarUrl: p.avatar_url,
      isGuest: Number(p.is_guest) === 1,
      isHost: p.id === liveRoom.host_player_id,
      totalScore: Number(p.total_score) || 0,
      prevScore: Number(p.prev_score) || 0,
      prevRank: Number(p.prev_rank) || (idx + 1),
      rank: idx + 1,
      hasGuessed: Boolean(g),
      roundScore: liveRoom.status === 'reveal' && g ? (Number(g.score) || 0) : 0,
      roundDistM: liveRoom.status === 'reveal' && g ? (Number(g.dist_m) || 0) : null
    };
    if (liveRoom.status === 'reveal' && g) {
      out.guessX = Number(g.x);
      out.guessY = Number(g.y);
    }
    return out;
  });

  const quitPlayersOut = quitPlayersRaw
    .slice()
    .sort((a, b) => Number(b.total_score) - Number(a.total_score))
    .map(p => ({
      id: p.id,
      displayName: p.display_name,
      avatarUrl: p.avatar_url,
      isGuest: Number(p.is_guest) === 1,
      totalScore: Number(p.total_score) || 0,
      leftAt: Number(p.left_at) || 0
    }));

  return {
    kicked: false,
    roomCode: liveRoom.code,
    status: liveRoom.status,
    hostPlayerId: liveRoom.host_player_id,
    totalRounds,
    roundSeconds,
    currentRound: roundIdx,
    remainingSec,
    revealRemainingSec,
    answeredCount,
    totalPlayers: activePlayers.length,
    viewerHasGuessed,
    currentSpot,
    players: playersOut,
    quitPlayers: quitPlayersOut,
    serverNow: now
  };
}

async function verifyPlayerToken(env, code, playerId, playerToken) {
  if (!code || !playerId || !playerToken) return null;
  const hash = await sha256Hex(String(playerToken));
  const { rows } = await runTursoSql(
    env,
    `SELECT id, is_host, kicked FROM guesser_room_players WHERE id = ? AND room_code = ? AND token_hash = ? LIMIT 1`,
    [playerId, code, hash]
  );
  if (!rows || !rows.length) return null;
  return rows[0];
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    const url = new URL(request.url);
    const action = (url.searchParams.get('action') || 'state').toLowerCase().trim();

    if (!isTursoConfigured(env)) {
      return jsonResponse({ error: 'Database not configured' }, 500, NO_STORE_HEADERS);
    }

    await ensureTursoSchema(env);
    await ensureRoomSchema(env);

    const ipHash = await sha256Hex(getClientIp(request));

    if (request.method === 'GET') {
      if (action === 'state') {
        const stateAllowed = await checkRateLimit(env, `groom_state_${ipHash}`, 90, 60000, false);
        if (!stateAllowed) {
          return jsonResponse({ error: 'Too many requests. Please slow down.' }, 429, NO_STORE_HEADERS);
        }
        const code = normalizeRoomCode(url.searchParams.get('code'));
        const pid = sanitizePlainText(url.searchParams.get('pid') || '', 64);
        const pt = String(request.headers.get('X-Player-Token') || '').trim();
        if (!code || code.length < 4) {
          return jsonResponse({ error: 'Invalid room code' }, 400, NO_STORE_HEADERS);
        }
        let verifiedPid = '';
        if (pid && pt) {
          const vp = await verifyPlayerToken(env, code, pid, pt);
          if (vp) verifiedPid = vp.id;
        }
        const payload = verifiedPid
          ? await buildRoomPayload(env, code, verifiedPid)
          : await buildRoomPreview(env, code);
        if (!payload) {
          return jsonResponse({ error: 'Room not found or expired' }, 404, NO_STORE_HEADERS);
        }
        return jsonResponse(payload, 200, NO_STORE_HEADERS);
      }
      return jsonResponse({ error: 'Unknown action' }, 400, NO_STORE_HEADERS);
    }

    if (request.method === 'POST') {
      if (!isOriginAllowed(request, env)) {
        return jsonResponse({ error: 'Invalid request origin' }, 403, NO_STORE_HEADERS);
      }
      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonResponse({ error: 'Content-Type must be application/json' }, 415, NO_STORE_HEADERS);
      }

      let body;
      try {
        body = await readSafeJson(request, 8192);
      } catch (e) {
        const code = e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return jsonResponse({ error: code === 413 ? 'Payload too large' : 'Invalid JSON' }, code, NO_STORE_HEADERS);
      }

      const authUser = await getAuthenticatedUser(request, env);
      const now = Date.now();

      if (action === 'create') {
        const allowed = await checkRateLimit(env, `groom_create_${ipHash}`, 12, 3600000);
        if (!allowed) {
          return jsonResponse({ error: 'Too many lobbies created. Please wait.' }, 429, NO_STORE_HEADERS);
        }
        if (Math.random() < 0.2) await cleanupExpiredRooms(env);

        const totalRounds = Number(body.totalRounds) === 10 ? 10 : 5;
        const roundSeconds = Number(body.roundSeconds) === 30 ? 30 : 60;

        let displayName = '';
        let avatarUrl = '/assets/brand/favicon-64x64.webp';
        let userId = null;
        let isGuest = 1;

        if (authUser && !authUser.is_banned) {
          displayName = authUser.username;
          avatarUrl = safeAvatarUrl(authUser.avatar_url, authUser.username);
          userId = authUser.id;
          isGuest = 0;
        } else {
          displayName = sanitizeDisplayName(body.displayName);
          if (!displayName) {
            return jsonResponse({ error: 'Enter a valid nickname (2-20 characters).' }, 400, NO_STORE_HEADERS);
          }
        }

        let roomCode = generateRoomCode();
        for (let tries = 0; tries < 5; tries++) {
          const { rows } = await runTursoSql(env, `SELECT code FROM guesser_rooms WHERE code = ? LIMIT 1`, [roomCode]);
          if (!rows || !rows.length) break;
          roomCode = generateRoomCode();
        }

        const playerId = generateUuid();
        const playerToken = generateSecretToken();
        const tokenHash = await sha256Hex(playerToken);

        await runTursoSql(
          env,
          `INSERT INTO guesser_rooms (code, host_player_id, status, total_rounds, round_seconds, current_round, round_started_at, reveal_started_at, spots_json, created_at, updated_at)
           VALUES (?, ?, 'lobby', ?, ?, 0, 0, 0, '[]', ?, ?)`,
          [roomCode, playerId, totalRounds, roundSeconds, now, now]
        );

        await runTursoSql(
          env,
          `INSERT INTO guesser_room_players (id, room_code, token_hash, user_id, display_name, avatar_url, is_guest, is_host, total_score, prev_score, prev_rank, kicked, joined_at, last_seen_at, left_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 1, 0, ?, ?, 0)`,
          [playerId, roomCode, tokenHash, userId, displayName, avatarUrl, isGuest, now, now]
        );

        const state = await buildRoomPayload(env, roomCode, playerId);
        return jsonResponse({ ok: true, roomCode, playerId, playerToken, state }, 201, NO_STORE_HEADERS);
      }

      if (action === 'join') {
        const allowed = await checkRateLimit(env, `groom_join_${ipHash}`, 30, 3600000);
        if (!allowed) {
          return jsonResponse({ error: 'Too many join attempts. Please wait.' }, 429, NO_STORE_HEADERS);
        }

        const roomCode = normalizeRoomCode(body.roomCode);
        if (!roomCode) {
          return jsonResponse({ error: 'Invalid room code.' }, 400, NO_STORE_HEADERS);
        }

        const { rows: roomRows } = await runTursoSql(env, `SELECT * FROM guesser_rooms WHERE code = ? LIMIT 1`, [roomCode]);
        if (!roomRows || !roomRows.length) {
          return jsonResponse({ error: 'Lobby not found or expired.' }, 404, NO_STORE_HEADERS);
        }
        const room = roomRows[0];
        if (room.status !== 'lobby') {
          return jsonResponse({ error: 'This match has already started.' }, 409, NO_STORE_HEADERS);
        }

        const { rows: existingPlayers } = await runTursoSql(
          env,
          `SELECT id, user_id, display_name, kicked, left_at FROM guesser_room_players WHERE room_code = ?`,
          [roomCode]
        );
        const activeCount = (existingPlayers || []).filter(p => Number(p.kicked) === 0 && Number(p.left_at || 0) === 0).length;
        if (activeCount >= MAX_PLAYERS_PER_ROOM) {
          return jsonResponse({ error: `Lobby is full (max ${MAX_PLAYERS_PER_ROOM} players).` }, 409, NO_STORE_HEADERS);
        }

        let displayName = '';
        let avatarUrl = '/assets/brand/favicon-64x64.webp';
        let userId = null;
        let isGuest = 1;

        if (authUser && !authUser.is_banned) {
          displayName = authUser.username;
          avatarUrl = safeAvatarUrl(authUser.avatar_url, authUser.username);
          userId = authUser.id;
          isGuest = 0;
          const prevSame = (existingPlayers || []).find(p => p.user_id && p.user_id === authUser.id);
          if (prevSame && Number(prevSame.kicked) === 1) {
            return jsonResponse({ error: 'You were removed from this lobby by the host.' }, 403, NO_STORE_HEADERS);
          }
          if (prevSame && Number(prevSame.left_at || 0) === 0) {
            return jsonResponse({ error: 'Your account is already in this party lobby.' }, 409, NO_STORE_HEADERS);
          }
        } else {
          displayName = sanitizeDisplayName(body.displayName);
          if (!displayName) {
            return jsonResponse({ error: 'Enter a valid nickname (2-20 characters).' }, 400, NO_STORE_HEADERS);
          }
        }

        const playerId = generateUuid();
        const playerToken = generateSecretToken();
        const tokenHash = await sha256Hex(playerToken);

        await runTursoSql(
          env,
          `INSERT INTO guesser_room_players (id, room_code, token_hash, user_id, display_name, avatar_url, is_guest, is_host, total_score, prev_score, prev_rank, kicked, joined_at, last_seen_at, left_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 0, ?, ?, 0)`,
          [playerId, roomCode, tokenHash, userId, displayName, avatarUrl, isGuest, activeCount + 1, now, now]
        );
        await runTursoSql(env, `UPDATE guesser_rooms SET updated_at = ? WHERE code = ?`, [now, roomCode]);

        const state = await buildRoomPayload(env, roomCode, playerId);
        return jsonResponse({ ok: true, roomCode, playerId, playerToken, state }, 200, NO_STORE_HEADERS);
      }

      const mutAllowed = await checkRateLimit(env, `groom_mut_${ipHash}`, 60, 60000);
      if (!mutAllowed) {
        return jsonResponse({ error: 'Too many room actions. Please slow down.' }, 429, NO_STORE_HEADERS);
      }

      const roomCode = normalizeRoomCode(body.roomCode);
      const playerId = sanitizePlainText(body.playerId || '', 64);
      const playerToken = String(body.playerToken || '').trim();
      const verified = await verifyPlayerToken(env, roomCode, playerId, playerToken);
      if (!verified) {
        return jsonResponse({ error: 'Unauthorized lobby session.' }, 401, NO_STORE_HEADERS);
      }
      if (Number(verified.kicked) === 1) {
        return jsonResponse({ error: 'You were removed from this lobby.', kicked: true }, 403, NO_STORE_HEADERS);
      }

      const { rows: roomRows } = await runTursoSql(env, `SELECT * FROM guesser_rooms WHERE code = ? LIMIT 1`, [roomCode]);
      if (!roomRows || !roomRows.length) {
        return jsonResponse({ error: 'Lobby not found.' }, 404, NO_STORE_HEADERS);
      }
      const room = roomRows[0];
      const isHost = room.host_player_id === verified.id;

      if (action === 'kick') {
        if (!isHost) {
          return jsonResponse({ error: 'Only the host can kick players.' }, 403, NO_STORE_HEADERS);
        }
        const targetId = sanitizePlainText(body.targetPlayerId || '', 64);
        if (!targetId || targetId === verified.id) {
          return jsonResponse({ error: 'Invalid target player.' }, 400, NO_STORE_HEADERS);
        }
        await runTursoSql(
          env,
          `UPDATE guesser_room_players SET kicked = 1 WHERE id = ? AND room_code = ?`,
          [targetId, roomCode]
        );
        await runTursoSql(env, `UPDATE guesser_rooms SET updated_at = ? WHERE code = ?`, [now, roomCode]);
        const state = await buildRoomPayload(env, roomCode, verified.id);
        return jsonResponse({ ok: true, state }, 200, NO_STORE_HEADERS);
      }

      if (action === 'start') {
        if (!isHost) {
          return jsonResponse({ error: 'Only the host can start the match.' }, 403, NO_STORE_HEADERS);
        }
        if (room.status !== 'lobby') {
          return jsonResponse({ error: 'Match already started.' }, 409, NO_STORE_HEADERS);
        }
        const { rows: activeRows } = await runTursoSql(
          env,
          `SELECT COUNT(*) AS cnt FROM guesser_room_players WHERE room_code = ? AND kicked = 0 AND left_at = 0`,
          [roomCode]
        );
        const activeCount = Number(activeRows && activeRows[0] ? activeRows[0].cnt : 0);
        if (activeCount < 2) {
          return jsonResponse({ error: 'You need at least 2 players in the lobby to start.' }, 400, NO_STORE_HEADERS);
        }
        const totalRounds = Number(body.totalRounds) === 10 ? 10 : (Number(body.totalRounds) === 5 ? 5 : Number(room.total_rounds) || 5);
        const roundSeconds = Number(body.roundSeconds) === 30 ? 30 : (Number(body.roundSeconds) === 60 ? 60 : Number(room.round_seconds) || 60);

        const pool = await loadAvailableSpots(context);
        if (!pool.length) {
          return jsonResponse({ error: 'No locations available right now.' }, 500, NO_STORE_HEADERS);
        }
        const picked = shuffleCrypto(pool).slice(0, Math.min(totalRounds, pool.length));
        const actualRounds = picked.length;

        await runTursoSql(env, `DELETE FROM guesser_room_guesses WHERE room_code = ?`, [roomCode]);
        await runTursoSql(env, `DELETE FROM guesser_room_players WHERE room_code = ? AND left_at > 0`, [roomCode]);
        await runTursoSql(
          env,
          `UPDATE guesser_room_players SET total_score = 0, prev_score = 0, prev_rank = 1, last_seen_at = ? WHERE room_code = ? AND kicked = 0`,
          [now, roomCode]
        );
        await runTursoSql(
          env,
          `UPDATE guesser_rooms
           SET status = 'playing', total_rounds = ?, round_seconds = ?, current_round = 0, round_started_at = ?, reveal_started_at = 0, spots_json = ?, updated_at = ?
           WHERE code = ?`,
          [actualRounds, roundSeconds, now, JSON.stringify(picked), now, roomCode]
        );

        const state = await buildRoomPayload(env, roomCode, verified.id);
        return jsonResponse({ ok: true, state }, 200, NO_STORE_HEADERS);
      }

      if (action === 'guess') {
        if (room.status !== 'playing') {
          const state = await buildRoomPayload(env, roomCode, verified.id);
          return jsonResponse({ ok: true, alreadyClosed: true, state }, 200, NO_STORE_HEADERS);
        }
        const roundMs = (Number(room.round_seconds) || 60) * 1000;
        const startedAt = Number(room.round_started_at) || now;
        if (now > startedAt + roundMs + 2500) {
          const state = await buildRoomPayload(env, roomCode, verified.id);
          return jsonResponse({ ok: true, alreadyClosed: true, state }, 200, NO_STORE_HEADERS);
        }
        const roundIdx = Number(room.current_round) || 0;
        const reqRound = parseInt(body.roundIndex, 10);
        if (Number.isInteger(reqRound) && reqRound !== roundIdx) {
          const state = await buildRoomPayload(env, roomCode, verified.id);
          return jsonResponse({ ok: true, roundMismatch: true, state }, 200, NO_STORE_HEADERS);
        }
        const gx = Number(body.x);
        const gy = Number(body.y);
        if (!Number.isFinite(gx) || !Number.isFinite(gy) || gx < 0 || gx > 100 || gy < 0 || gy > 100) {
          return jsonResponse({ error: 'Invalid pin coordinates.' }, 400, NO_STORE_HEADERS);
        }

        let spots = [];
        try {
          spots = JSON.parse(room.spots_json || '[]');
        } catch (e) {}
        const spot = spots[roundIdx];
        if (!spot) {
          return jsonResponse({ error: 'Round location missing.' }, 500, NO_STORE_HEADERS);
        }

        const { pts, distMeters } = computeRoundScore(gx, gy, Number(spot.x), Number(spot.y));
        const guessId = `${roomCode}_${roundIdx}_${verified.id}`;

        await runTursoSql(
          env,
          `INSERT OR IGNORE INTO guesser_room_guesses (id, room_code, round_index, player_id, x, y, score, dist_m, submitted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [guessId, roomCode, roundIdx, verified.id, Math.round(gx * 100) / 100, Math.round(gy * 100) / 100, pts, distMeters, now]
        );
        await runTursoSql(env, `UPDATE guesser_rooms SET updated_at = ? WHERE code = ?`, [now, roomCode]);

        const state = await buildRoomPayload(env, roomCode, verified.id);
        return jsonResponse({ ok: true, state }, 200, NO_STORE_HEADERS);
      }

      if (action === 'next_round') {
        if (!isHost) {
          return jsonResponse({ error: 'Only the host can advance early.' }, 403, NO_STORE_HEADERS);
        }
        if (room.status === 'reveal') {
          const nextRound = (Number(room.current_round) || 0) + 1;
          const totalRounds = Number(room.total_rounds) || 5;
          if (nextRound >= totalRounds) {
            await runTursoSql(env, `UPDATE guesser_rooms SET status = 'finished', updated_at = ? WHERE code = ?`, [now, roomCode]);
          } else {
            await runTursoSql(
              env,
              `UPDATE guesser_rooms SET status = 'playing', current_round = ?, round_started_at = ?, updated_at = ? WHERE code = ?`,
              [nextRound, now, now, roomCode]
            );
          }
        }
        const state = await buildRoomPayload(env, roomCode, verified.id);
        return jsonResponse({ ok: true, state }, 200, NO_STORE_HEADERS);
      }

      if (action === 'rematch') {
        if (!isHost) {
          return jsonResponse({ error: 'Only the host can start a rematch.' }, 403, NO_STORE_HEADERS);
        }
        await runTursoSql(env, `DELETE FROM guesser_room_guesses WHERE room_code = ?`, [roomCode]);
        await runTursoSql(env, `DELETE FROM guesser_room_players WHERE room_code = ? AND left_at > 0`, [roomCode]);
        await runTursoSql(
          env,
          `UPDATE guesser_room_players SET total_score = 0, prev_score = 0, prev_rank = 1, last_seen_at = ? WHERE room_code = ? AND kicked = 0`,
          [now, roomCode]
        );
        await runTursoSql(
          env,
          `UPDATE guesser_rooms SET status = 'lobby', current_round = 0, round_started_at = 0, reveal_started_at = 0, spots_json = '[]', updated_at = ? WHERE code = ?`,
          [now, roomCode]
        );
        const state = await buildRoomPayload(env, roomCode, verified.id);
        return jsonResponse({ ok: true, state }, 200, NO_STORE_HEADERS);
      }

      if (action === 'leave') {
        if (room.status === 'lobby') {
          await runTursoSql(env, `DELETE FROM guesser_room_players WHERE id = ? AND room_code = ?`, [verified.id, roomCode]);
        } else {
          await runTursoSql(env, `UPDATE guesser_room_players SET left_at = ? WHERE id = ? AND room_code = ?`, [now, verified.id, roomCode]);
        }
        if (isHost) {
          const { rows: rem } = await runTursoSql(
            env,
            `SELECT id FROM guesser_room_players WHERE room_code = ? AND kicked = 0 AND left_at = 0 ORDER BY joined_at ASC LIMIT 1`,
            [roomCode]
          );
          if (rem && rem.length) {
            await runTursoSql(env, `UPDATE guesser_rooms SET host_player_id = ?, updated_at = ? WHERE code = ?`, [rem[0].id, now, roomCode]);
            await runTursoSql(env, `UPDATE guesser_room_players SET is_host = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE room_code = ?`, [rem[0].id, roomCode]);
          } else if (room.status === 'lobby') {
            await runTursoSql(env, `DELETE FROM guesser_room_guesses WHERE room_code = ?`, [roomCode]);
            await runTursoSql(env, `DELETE FROM guesser_rooms WHERE code = ?`, [roomCode]);
          }
        }
        return jsonResponse({ ok: true }, 200, NO_STORE_HEADERS);
      }

      return jsonResponse({ error: 'Unknown action' }, 400, NO_STORE_HEADERS);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405, NO_STORE_HEADERS);
  } catch (err) {
    return jsonResponse({ error: 'Server error' }, 500, NO_STORE_HEADERS);
  }
}
