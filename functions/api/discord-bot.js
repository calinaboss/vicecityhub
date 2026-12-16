import {
  generateUuid,
  isTursoConfigured,
  runTursoSql,
  checkRateLimit,
  sanitizePlainText
} from './_turso.js';
import { GUESSER_SPOTS } from './_guesser-spots.js';

const SITE_ORIGIN = 'https://vicecityhub.eu';
const BOT_ICON = `${SITE_ORIGIN}/assets/brand/favicon-192x192.png`;
const GRID_MAP_URL = `${SITE_ORIGIN}/assets/images/guesser/grid-map.jpg?v=1`;
const ROWS = ['A', 'B', 'C', 'D', 'E', 'F'];
const COLS = 6;
const MAP_SCALE_METERS = 10000;
const EPHEMERAL_FLAG = 64;

let discordTableReady = false;

async function ensureDiscordTable(env) {
  if (discordTableReady || !isTursoConfigured(env)) return;
  await runTursoSql(
    env,
    `CREATE TABLE IF NOT EXISTS discord_guesser_scores (
      id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      day_key TEXT NOT NULL,
      guessed_cell TEXT NOT NULL,
      actual_cell TEXT NOT NULL,
      score INTEGER NOT NULL,
      dist_meters INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, day_key)
    )`
  ).catch(() => {});
  await runTursoSql(
    env,
    `CREATE INDEX IF NOT EXISTS idx_discord_guesser_lb ON discord_guesser_scores(guild_id, day_key, score DESC)`
  ).catch(() => {});
  discordTableReady = true;
}

function discordJson(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function hexToUint8Array(hex) {
  const clean = String(hex || '').trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function verifyDiscordSignature(request, rawBody, publicKeyHex) {
  const sigHex = request.headers.get('X-Signature-Ed25519') || '';
  const timestamp = request.headers.get('X-Signature-Timestamp') || '';
  if (!sigHex || !timestamp || !publicKeyHex) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false;
  }

  const sigBytes = hexToUint8Array(sigHex);
  const keyBytes = hexToUint8Array(publicKeyHex);
  if (!sigBytes || sigBytes.length !== 64 || !keyBytes || keyBytes.length !== 32) {
    return false;
  }

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const msg = new TextEncoder().encode(timestamp + rawBody);
    return await crypto.subtle.verify('Ed25519', key, sigBytes, msg);
  } catch (e) {
    return false;
  }
}

function getUtcDayKey() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
}

function seededRandom(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return function () {
    h += 0x6D2B79F5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getDailySpot(dayKey) {
  if (!GUESSER_SPOTS || GUESSER_SPOTS.length === 0) return null;
  const rng = seededRandom('viguesser_daily_' + dayKey);
  const idx = Math.floor(rng() * GUESSER_SPOTS.length);
  return GUESSER_SPOTS[idx];
}

function coordsToCell(xPct, yPct) {
  const cellSize = 100 / COLS;
  const col = Math.min(COLS, Math.max(1, Math.floor(xPct / cellSize) + 1));
  const rowIdx = Math.min(ROWS.length - 1, Math.max(0, Math.floor(yPct / cellSize)));
  return `${ROWS[rowIdx]}${col}`;
}

function cellToCenter(cell) {
  const m = /^([A-F])([1-6])$/.exec(String(cell || '').toUpperCase());
  if (!m) return null;
  const rowIdx = ROWS.indexOf(m[1]);
  const col = Number(m[2]);
  const cellSize = 100 / COLS;
  return {
    x: (col - 0.5) * cellSize,
    y: (rowIdx + 0.5) * cellSize
  };
}

function scoreGridGuess(guessedCell, spot) {
  const actualCell = coordsToCell(spot.x, spot.y);
  const center = cellToCenter(guessedCell);
  const dx = center.x - spot.x;
  const dy = center.y - spot.y;
  const distPct = Math.sqrt(dx * dx + dy * dy);
  const distMeters = Math.round((distPct / 100) * MAP_SCALE_METERS);
  const score = guessedCell === actualCell
    ? 10000
    : Math.max(100, Math.round(9500 * Math.exp(-distPct / 16)));
  return { score, distMeters, actualCell };
}

function formatDist(meters, exact) {
  if (exact) return 'Exact Square!';
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${meters} m`;
}

function extractUser(interaction) {
  const u = (interaction.member && interaction.member.user) || interaction.user || {};
  const id = String(u.id || '').replace(/[^0-9]/g, '').slice(0, 32);
  const rawName = u.global_name || u.username || 'Player';
  const username = sanitizePlainText(rawName, 40) || 'Player';
  const guildId = String(interaction.guild_id || 'dm').replace(/[^0-9a-zA-Z_-]/g, '').slice(0, 32) || 'dm';
  return { id, username, guildId };
}

function buildDailyMessage(dayKey, spot) {
  const thumbUrl = `${SITE_ORIGIN}/assets/images/guesser/thumbs/${encodeURIComponent(spot.id)}.jpg?v=1`;
  return {
    type: 4,
    data: {
      embeds: [
        {
          title: `VIGuesser Daily - ${dayKey}`,
          description: 'Where in **Leonida** was this taken?\n1. Look at the location photo and the **A1-F6** grid map below.\n2. Pick a **Row (A-F)** from the menu, then select your exact square.\n3. You get **1 attempt per day**.',
          color: 0xff2a85,
          image: { url: thumbUrl }
        },
        {
          title: 'Leonida Grid Map (A1 - F6)',
          color: 0x4ade80,
          image: { url: GRID_MAP_URL },
          footer: {
            text: 'VIGuesser by ViceCityHub.eu',
            icon_url: BOT_ICON
          }
        }
      ],
      components: [
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: `vg_row:${dayKey}`,
              placeholder: 'Choose Row (A - F) to make your guess...',
              options: [
                { label: 'Row A (A1 - A6)', value: 'A', description: 'Far North Leonida' },
                { label: 'Row B (B1 - B6)', value: 'B', description: 'North Leonida & Lake' },
                { label: 'Row C (C1 - C6)', value: 'C', description: 'Central Leonida & North Vice' },
                { label: 'Row D (D1 - D6)', value: 'D', description: 'Vice City, Airport & Beaches' },
                { label: 'Row E (E1 - E6)', value: 'E', description: 'Grassrivers & South Coast' },
                { label: 'Row F (F1 - F6)', value: 'F', description: 'Leonida Keys' }
              ]
            }
          ]
        },
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 2,
              label: 'Server Leaderboard',
              custom_id: `vg_lb:${dayKey}`
            },
            {
              type: 2,
              style: 5,
              label: 'Play Full 360 on ViceCityHub',
              url: `${SITE_ORIGIN}/guesser`
            }
          ]
        }
      ]
    }
  };
}

async function handleRowSelect(env, interaction, dayKey) {
  const { id: userId } = extractUser(interaction);
  const row = String((interaction.data && interaction.data.values && interaction.data.values[0]) || '').toUpperCase();
  if (!ROWS.includes(row)) {
    return discordJson({ type: 4, data: { content: 'Invalid row selected.', flags: EPHEMERAL_FLAG } });
  }

  if (isTursoConfigured(env) && userId) {
    await ensureDiscordTable(env);
    const { rows } = await runTursoSql(
      env,
      `SELECT guessed_cell, actual_cell, score, dist_meters FROM discord_guesser_scores WHERE user_id = ? AND day_key = ? LIMIT 1`,
      [userId, dayKey]
    ).catch(() => ({ rows: [] }));
    if (rows && rows.length > 0) {
      const r = rows[0];
      return discordJson({
        type: 4,
        data: {
          flags: EPHEMERAL_FLAG,
          embeds: [{
            title: `Already Played Today (${dayKey})`,
            description: `Your guess: **${r.guessed_cell}** | Actual square: **${r.actual_cell}**\nScore: **${Number(r.score).toLocaleString()} / 10,000 pts** (${formatDist(Number(r.dist_meters), r.guessed_cell === r.actual_cell)})\n\nCome back tomorrow at 00:00 UTC or play the full 360 mode on ViceCityHub.`,
            color: 0x38bdf8
          }],
          components: [{
            type: 1,
            components: [
              { type: 2, style: 2, label: 'Server Leaderboard', custom_id: `vg_lb:${dayKey}` },
              { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
            ]
          }]
        }
      });
    }
  }

  return discordJson({
    type: 4,
    data: {
      flags: EPHEMERAL_FLAG,
      content: `**Row ${row}** selected for **${dayKey}**. Pick your exact square:`,
      components: [
        {
          type: 1,
          components: [1, 2, 3, 4, 5].map(c => ({
            type: 2,
            style: 1,
            label: `${row}${c}`,
            custom_id: `vg_cell:${dayKey}:${row}${c}`
          }))
        },
        {
          type: 1,
          components: [{
            type: 2,
            style: 1,
            label: `${row}6`,
            custom_id: `vg_cell:${dayKey}:${row}6`
          }]
        }
      ]
    }
  });
}

async function handleCellGuess(env, interaction, dayKey, cell) {
  const { id: userId, username, guildId } = extractUser(interaction);
  const spot = getDailySpot(dayKey);
  if (!spot || !cellToCenter(cell)) {
    return discordJson({ type: 7, data: { content: 'Invalid daily round or square.', components: [] } });
  }

  if (isTursoConfigured(env) && userId) {
    await ensureDiscordTable(env);
    const { rows: existing } = await runTursoSql(
      env,
      `SELECT guessed_cell, actual_cell, score, dist_meters FROM discord_guesser_scores WHERE user_id = ? AND day_key = ? LIMIT 1`,
      [userId, dayKey]
    ).catch(() => ({ rows: [] }));

    if (existing && existing.length > 0) {
      const r = existing[0];
      return discordJson({
        type: 7,
        data: {
          content: '',
          embeds: [{
            title: `Already Played Today (${dayKey})`,
            description: `Your guess: **${r.guessed_cell}** | Actual square: **${r.actual_cell}**\nScore: **${Number(r.score).toLocaleString()} / 10,000 pts**`,
            color: 0x38bdf8
          }],
          components: [{
            type: 1,
            components: [
              { type: 2, style: 2, label: 'Server Leaderboard', custom_id: `vg_lb:${dayKey}` },
              { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
            ]
          }]
        }
      });
    }
  }

  const { score, distMeters, actualCell } = scoreGridGuess(cell, spot);
  const exact = cell === actualCell;

  if (isTursoConfigured(env) && userId) {
    await runTursoSql(
      env,
      `INSERT OR IGNORE INTO discord_guesser_scores (id, guild_id, user_id, username, day_key, guessed_cell, actual_cell, score, dist_meters)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [generateUuid(), guildId, userId, username, dayKey, cell, actualCell, score, distMeters]
    ).catch(() => {});
  }

  const color = exact ? 0x4ade80 : score >= 5500 ? 0xfbbf24 : 0xff2a85;
  return discordJson({
    type: 7,
    data: {
      content: '',
      embeds: [{
        title: exact ? `BULLSEYE! ${score.toLocaleString()} / 10,000 pts` : `Result: ${score.toLocaleString()} / 10,000 pts`,
        description: `**Your Guess:** ${cell}\n**Actual Square:** ${actualCell}\n**Distance:** ${formatDist(distMeters, exact)}\n**Region:** ${spot.region}`,
        color,
        footer: {
          text: `VIGuesser Daily ${dayKey} - Play 360 interactive mode on vicecityhub.eu/guesser`,
          icon_url: BOT_ICON
        }
      }],
      components: [{
        type: 1,
        components: [
          { type: 2, style: 2, label: 'Server Leaderboard', custom_id: `vg_lb:${dayKey}` },
          { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
        ]
      }]
    }
  });
}

async function handleLeaderboard(env, interaction, dayKey) {
  const { guildId } = extractUser(interaction);
  if (!isTursoConfigured(env)) {
    return discordJson({ type: 4, data: { content: 'Leaderboard database is unavailable.', flags: EPHEMERAL_FLAG } });
  }
  await ensureDiscordTable(env);
  const { rows } = await runTursoSql(
    env,
    `SELECT username, guessed_cell, score, dist_meters
     FROM discord_guesser_scores
     WHERE guild_id = ? AND day_key = ?
     ORDER BY score DESC, dist_meters ASC, created_at ASC
     LIMIT 10`,
    [guildId, dayKey]
  ).catch(() => ({ rows: [] }));

  const lines = (rows || []).map((r, i) =>
    `**#${i + 1}** ${r.username} - **${Number(r.score).toLocaleString()} pts** (${r.guessed_cell})`
  );

  return discordJson({
    type: 4,
    data: {
      flags: EPHEMERAL_FLAG,
      embeds: [{
        title: `VIGuesser Server Leaderboard (${dayKey})`,
        description: lines.length > 0
          ? lines.join('\n')
          : 'No guesses recorded in this server yet today. Be the first to play!',
        color: 0x4ade80,
        footer: {
          text: 'VIGuesser by ViceCityHub.eu',
          icon_url: BOT_ICON
        }
      }],
      components: [{
        type: 1,
        components: [{
          type: 2,
          style: 5,
          label: 'Play Full 360 on ViceCityHub',
          url: `${SITE_ORIGIN}/guesser`
        }]
      }]
    }
  });
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') {
    return discordJson({ error: 'Method not allowed' }, 405);
  }

  const rawBody = await request.text();
  const isValid = await verifyDiscordSignature(request, rawBody, env.DISCORD_PUBLIC_KEY);
  if (!isValid) {
    return new Response('Invalid request signature', { status: 401 });
  }

  let interaction;
  try {
    interaction = JSON.parse(rawBody);
  } catch (e) {
    return discordJson({ error: 'Invalid JSON' }, 400);
  }

  if (interaction.type === 1) {
    return discordJson({ type: 1 });
  }

  const { id: userId, guildId } = extractUser(interaction);
  if (isTursoConfigured(env) && userId) {
    const allowed = await checkRateLimit(env, `viguesser_${guildId}_${userId}`, 25, 60000, false);
    if (!allowed) {
      return discordJson({
        type: 4,
        data: { content: 'Slow down a bit and try again in a few seconds.', flags: EPHEMERAL_FLAG }
      });
    }
  }

  if (interaction.type === 2) {
    const cmdName = interaction.data && interaction.data.name;
    const subCmd = interaction.data && Array.isArray(interaction.data.options) && interaction.data.options[0]
      ? interaction.data.options[0].name
      : 'daily';

    if (cmdName === 'guesser' && subCmd === 'daily') {
      const dayKey = getUtcDayKey();
      const spot = getDailySpot(dayKey);
      if (!spot) {
        return discordJson({
          type: 4,
          data: { content: 'No Guesser spots available right now.', flags: EPHEMERAL_FLAG }
        });
      }
      return discordJson(buildDailyMessage(dayKey, spot));
    }

    return discordJson({
      type: 4,
      data: { content: 'Unknown command. Try `/guesser daily`.', flags: EPHEMERAL_FLAG }
    });
  }

  if (interaction.type === 3) {
    const customId = String((interaction.data && interaction.data.custom_id) || '');
    const parts = customId.split(':');
    const action = parts[0];
    const dayKey = /^\d{4}-\d{2}-\d{2}$/.test(parts[1] || '') ? parts[1] : getUtcDayKey();

    if (action === 'vg_row') {
      return handleRowSelect(env, interaction, dayKey);
    }
    if (action === 'vg_cell' && parts[2]) {
      return handleCellGuess(env, interaction, dayKey, parts[2]);
    }
    if (action === 'vg_lb') {
      return handleLeaderboard(env, interaction, dayKey);
    }
  }

  return discordJson({
    type: 4,
    data: { content: 'Unsupported interaction.', flags: EPHEMERAL_FLAG }
  });
}
