import {
  generateUuid,
  isTursoConfigured,
  runTursoSql,
  runTursoPipeline,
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

let discordTablesReady = false;
const channelLockCache = new Map();

function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise,
    new Promise(resolve => setTimeout(() => resolve(fallback), ms))
  ]);
}

async function ensureDiscordTables(env) {
  if (discordTablesReady || !isTursoConfigured(env)) return;
  await runTursoPipeline(env, [
    {
      sql: `CREATE TABLE IF NOT EXISTS discord_guesser_scores (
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
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_discord_guesser_lb ON discord_guesser_scores(guild_id, day_key, score DESC)`
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS discord_guesser_settings (
        guild_id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL DEFAULT '',
        updated_by TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`
    }
  ]).catch(() => {});
  discordTablesReady = true;
}

function discordJson(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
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

  const msg = new TextEncoder().encode(timestamp + rawBody);
  const algos = [
    { name: 'Ed25519' },
    { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }
  ];
  for (const algo of algos) {
    try {
      const key = await crypto.subtle.importKey('raw', keyBytes, algo, false, ['verify']);
      return await crypto.subtle.verify(algo.name, key, sigBytes, msg);
    } catch (e) {}
  }
  return false;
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
  return GUESSER_SPOTS[Math.floor(rng() * GUESSER_SPOTS.length)];
}

function getRandomSpot() {
  if (!GUESSER_SPOTS || GUESSER_SPOTS.length === 0) return null;
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return GUESSER_SPOTS[buf[0] % GUESSER_SPOTS.length];
}

function getSpotByIndex(idx) {
  const n = Number(idx);
  if (!Number.isInteger(n) || n < 0 || n >= GUESSER_SPOTS.length) return null;
  return GUESSER_SPOTS[n];
}

function getSpotIndex(spot) {
  return GUESSER_SPOTS.findIndex(s => s.id === spot.id);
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

function escapeDiscordMarkdown(str) {
  return String(str || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/([\\*_~`\[\]()|>])/g, '\\$1')
    .trim();
}

function extractContext(interaction) {
  const u = (interaction.member && interaction.member.user) || interaction.user || {};
  const id = String(u.id || '').replace(/[^0-9]/g, '').slice(0, 32);
  const rawName = u.global_name || u.username || 'Player';
  const username = sanitizePlainText(rawName, 40).replace(/[\r\n]+/g, ' ').trim() || 'Player';
  const guildId = String(interaction.guild_id || 'dm').replace(/[^0-9a-zA-Z_-]/g, '').slice(0, 32) || 'dm';
  const channelId = String(interaction.channel_id || '').replace(/[^0-9]/g, '').slice(0, 32);
  let isServerAdmin = false;
  try {
    const perms = BigInt((interaction.member && interaction.member.permissions) || '0');
    isServerAdmin = ((perms & 0x8n) !== 0n) || ((perms & 0x20n) !== 0n);
  } catch (e) {
    isServerAdmin = false;
  }
  return { id, username, guildId, channelId, isServerAdmin };
}

function getOptionValue(options, name) {
  if (!Array.isArray(options)) return undefined;
  const found = options.find(o => o && o.name === name);
  return found ? found.value : undefined;
}

async function getLockedChannel(env, guildId) {
  if (!isTursoConfigured(env) || !guildId || guildId === 'dm') return '';
  const cached = channelLockCache.get(guildId);
  if (cached && cached.exp > Date.now()) return cached.channelId;
  const result = await withTimeout(
    (async () => {
      await ensureDiscordTables(env);
      const { rows } = await runTursoSql(
        env,
        `SELECT channel_id FROM discord_guesser_settings WHERE guild_id = ? LIMIT 1`,
        [guildId]
      ).catch(() => ({ rows: [] }));
      return rows && rows[0] && rows[0].channel_id ? String(rows[0].channel_id) : '';
    })(),
    1200,
    ''
  );
  channelLockCache.set(guildId, { channelId: result, exp: Date.now() + 60000 });
  return result;
}

function rowSelectOptions() {
  return [
    { label: 'Row A (A1 - A6)', value: 'A', description: 'Far North Leonida' },
    { label: 'Row B (B1 - B6)', value: 'B', description: 'North Leonida & Lake' },
    { label: 'Row C (C1 - C6)', value: 'C', description: 'Central Leonida & North Vice' },
    { label: 'Row D (D1 - D6)', value: 'D', description: 'Vice City, Airport & Beaches' },
    { label: 'Row E (E1 - E6)', value: 'E', description: 'Grassrivers & South Coast' },
    { label: 'Row F (F1 - F6)', value: 'F', description: 'Leonida Keys' }
  ];
}

function buildDailyMessage(dayKey, spot) {
  const thumbUrl = `${SITE_ORIGIN}/assets/images/guesser/thumbs/${encodeURIComponent(spot.id)}.jpg?v=1`;
  return {
    type: 4,
    data: {
      embeds: [
        {
          title: `VIGuesser Daily - ${dayKey}`,
          description: 'Where in **Leonida** was this taken?\n1. Inspect the photo and the **A1-F6** grid map below.\n2. Pick a **Row (A-F)** from the menu, then pick your exact square.\n3. **1 attempt per day** - scores count toward your server leaderboard.',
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
          components: [{
            type: 3,
            custom_id: `vg_row:${dayKey}`,
            placeholder: 'Choose Row (A - F) to make your daily guess...',
            options: rowSelectOptions()
          }]
        },
        {
          type: 1,
          components: [
            { type: 2, style: 2, label: 'Server Leaderboard', custom_id: `vg_lb:${dayKey}:daily` },
            { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
          ]
        }
      ]
    }
  };
}

function buildPlayMessage(spot) {
  const spotIdx = getSpotIndex(spot);
  const thumbUrl = `${SITE_ORIGIN}/assets/images/guesser/thumbs/${encodeURIComponent(spot.id)}.jpg?v=1`;
  return {
    type: 4,
    data: {
      embeds: [
        {
          title: 'VIGuesser Quick Round',
          description: 'Practice round on **Leonida**! Pick a **Row (A-F)** below, then choose your square (`1-6`).',
          color: 0x38bdf8,
          image: { url: thumbUrl }
        },
        {
          title: 'Leonida Grid Map (A1 - F6)',
          color: 0x4ade80,
          image: { url: GRID_MAP_URL },
          footer: {
            text: 'Practice mode (unranked) - Use /daily for the official server leaderboard',
            icon_url: BOT_ICON
          }
        }
      ],
      components: [
        {
          type: 1,
          components: [{
            type: 3,
            custom_id: `vg_prow:${spotIdx}`,
            placeholder: 'Choose Row (A - F) for this quick round...',
            options: rowSelectOptions()
          }]
        },
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: 'New Random Spot', custom_id: 'vg_play_new' },
            { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
          ]
        }
      ]
    }
  };
}

function buildHelpMessage() {
  return {
    type: 4,
    data: {
      flags: EPHEMERAL_FLAG,
      embeds: [{
        title: 'VIGuesser - GTA VI Leonida Guesser Bot',
        description: 'Official GTA VI location guessing bot by **ViceCityHub.eu**.\n\n**Commands:**\n- `/daily` - Play today\'s shared Leonida challenge (1 attempt/day, ranked)\n- `/play` - Play unlimited random Leonida practice rounds\n- `/leaderboard` - View today\'s or all-time rankings for this server\n- `/setup` - *(Admin)* Lock VIGuesser to a dedicated channel or reset\n- `/help` - Show this help menu\n\nWant full interactive 360-degree street views and multiplayer lobbies?',
        color: 0xff2a85,
        thumbnail: { url: BOT_ICON },
        footer: {
          text: 'VIGuesser by ViceCityHub.eu - Zero message-reading permissions required',
          icon_url: BOT_ICON
        }
      }],
      components: [{
        type: 1,
        components: [
          { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` },
          { type: 2, style: 5, label: 'Interactive Map', url: 'https://map.vicecityhub.eu' }
        ]
      }]
    }
  };
}

async function handleSetup(env, interaction) {
  const { id: userId, guildId, isServerAdmin } = extractContext(interaction);
  if (guildId === 'dm') {
    return discordJson({
      type: 4,
      data: { content: '`/setup` can only be used inside a Discord server.', flags: EPHEMERAL_FLAG }
    });
  }
  if (!isServerAdmin) {
    return discordJson({
      type: 4,
      data: { content: 'You need the **Manage Server** permission to configure VIGuesser.', flags: EPHEMERAL_FLAG }
    });
  }
  if (!isTursoConfigured(env)) {
    return discordJson({
      type: 4,
      data: { content: 'Settings database is temporarily unavailable.', flags: EPHEMERAL_FLAG }
    });
  }

  await ensureDiscordTables(env);
  const opts = interaction.data && interaction.data.options;
  const chosenChannel = String(getOptionValue(opts, 'channel') || '').replace(/[^0-9]/g, '').slice(0, 32);
  const reset = Boolean(getOptionValue(opts, 'reset'));

  if (reset || !chosenChannel) {
    await runTursoSql(
      env,
      `INSERT INTO discord_guesser_settings (guild_id, channel_id, updated_by, updated_at)
       VALUES (?, '', ?, datetime('now'))
       ON CONFLICT(guild_id) DO UPDATE SET channel_id = '', updated_by = excluded.updated_by, updated_at = datetime('now')`,
      [guildId, userId]
    ).catch(() => {});
    channelLockCache.set(guildId, { channelId: '', exp: Date.now() + 60000 });
    return discordJson({
      type: 4,
      data: {
        flags: EPHEMERAL_FLAG,
        embeds: [{
          title: 'VIGuesser Channel Restriction Cleared',
          description: 'Members can now run `/daily` and `/play` in **any channel** of this server.',
          color: 0x4ade80
        }]
      }
    });
  }

  await runTursoSql(
    env,
    `INSERT INTO discord_guesser_settings (guild_id, channel_id, updated_by, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(guild_id) DO UPDATE SET channel_id = excluded.channel_id, updated_by = excluded.updated_by, updated_at = datetime('now')`,
    [guildId, chosenChannel, userId]
  ).catch(() => {});
  channelLockCache.set(guildId, { channelId: chosenChannel, exp: Date.now() + 60000 });

  return discordJson({
    type: 4,
    data: {
      flags: EPHEMERAL_FLAG,
      embeds: [{
        title: 'VIGuesser Channel Configured',
        description: `VIGuesser is now locked to <#${chosenChannel}>.\n\nIf anyone runs \`/daily\` or \`/play\` in another channel, they will be privately directed to <#${chosenChannel}> (zero chat spam). Run \`/setup reset:True\` anytime to allow all channels.`,
        color: 0x4ade80
      }]
    }
  });
}

async function handleRowSelect(env, interaction, dayKey) {
  const { id: userId } = extractContext(interaction);
  const row = String((interaction.data && interaction.data.values && interaction.data.values[0]) || '').toUpperCase();
  if (!ROWS.includes(row)) {
    return discordJson({ type: 4, data: { content: 'Invalid row selected.', flags: EPHEMERAL_FLAG } });
  }

  if (isTursoConfigured(env) && userId) {
    await ensureDiscordTables(env);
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
            description: `Your guess: **${r.guessed_cell}** | Actual square: **${r.actual_cell}**\nScore: **${Number(r.score).toLocaleString()} / 10,000 pts** (${formatDist(Number(r.dist_meters), r.guessed_cell === r.actual_cell)})\n\nCome back tomorrow at 00:00 UTC or try \`/play\` for unlimited practice!`,
            color: 0x38bdf8
          }],
          components: [{
            type: 1,
            components: [
              { type: 2, style: 2, label: 'Server Leaderboard', custom_id: `vg_lb:${dayKey}:daily` },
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
      content: `**Row ${row}** selected for Daily **${dayKey}**. Pick your exact square:`,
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

function handlePlayRowSelect(interaction, spotIdx) {
  const row = String((interaction.data && interaction.data.values && interaction.data.values[0]) || '').toUpperCase();
  if (!ROWS.includes(row) || !getSpotByIndex(spotIdx)) {
    return discordJson({ type: 4, data: { content: 'Invalid selection.', flags: EPHEMERAL_FLAG } });
  }
  return discordJson({
    type: 4,
    data: {
      flags: EPHEMERAL_FLAG,
      content: `**Row ${row}** selected. Pick your exact square:`,
      components: [
        {
          type: 1,
          components: [1, 2, 3, 4, 5].map(c => ({
            type: 2,
            style: 1,
            label: `${row}${c}`,
            custom_id: `vg_pcell:${spotIdx}:${row}${c}`
          }))
        },
        {
          type: 1,
          components: [{
            type: 2,
            style: 1,
            label: `${row}6`,
            custom_id: `vg_pcell:${spotIdx}:${row}6`
          }]
        }
      ]
    }
  });
}

function handlePlayCellGuess(spotIdx, cell) {
  const spot = getSpotByIndex(spotIdx);
  if (!spot || !cellToCenter(cell)) {
    return discordJson({ type: 7, data: { content: 'Invalid round.', components: [] } });
  }
  const { score, distMeters, actualCell } = scoreGridGuess(cell, spot);
  const exact = cell === actualCell;
  const color = exact ? 0x4ade80 : score >= 5500 ? 0xfbbf24 : 0xff2a85;

  return discordJson({
    type: 7,
    data: {
      content: '',
      embeds: [{
        title: exact ? `BULLSEYE! ${score.toLocaleString()} / 10,000 pts` : `Practice Result: ${score.toLocaleString()} / 10,000 pts`,
        description: `**Your Guess:** ${cell}\n**Actual Square:** ${actualCell}\n**Distance:** ${formatDist(distMeters, exact)}\n**Region:** ${spot.region}`,
        color,
        footer: {
          text: 'Practice round - Run /daily for the ranked server leaderboard',
          icon_url: BOT_ICON
        }
      }],
      components: [{
        type: 1,
        components: [
          { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
        ]
      }]
    }
  });
}

async function handleCellGuess(env, interaction, dayKey, cell) {
  const { id: userId, username, guildId } = extractContext(interaction);
  const spot = getDailySpot(dayKey);
  if (!spot || !cellToCenter(cell)) {
    return discordJson({ type: 7, data: { content: 'Invalid daily round or square.', components: [] } });
  }

  if (isTursoConfigured(env) && userId) {
    await ensureDiscordTables(env);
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
              { type: 2, style: 2, label: 'Server Leaderboard', custom_id: `vg_lb:${dayKey}:daily` },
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
        title: exact ? `BULLSEYE! ${score.toLocaleString()} / 10,000 pts` : `Daily Result: ${score.toLocaleString()} / 10,000 pts`,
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
          { type: 2, style: 2, label: 'Server Leaderboard', custom_id: `vg_lb:${dayKey}:daily` },
          { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
        ]
      }]
    }
  });
}

async function handleLeaderboard(env, interaction, dayKey, scope = 'daily') {
  const { guildId } = extractContext(interaction);
  if (!isTursoConfigured(env)) {
    return discordJson({ type: 4, data: { content: 'Leaderboard database is unavailable.', flags: EPHEMERAL_FLAG } });
  }
  await ensureDiscordTables(env);

  if (scope === 'alltime') {
    const { rows } = await runTursoSql(
      env,
      `SELECT username, SUM(score) AS total_score, COUNT(*) AS days_played
       FROM discord_guesser_scores
       WHERE guild_id = ?
       GROUP BY user_id
       ORDER BY total_score DESC, days_played DESC
       LIMIT 10`,
      [guildId]
    ).catch(() => ({ rows: [] }));

    const lines = (rows || []).map((r, i) =>
      `**#${i + 1}** ${escapeDiscordMarkdown(r.username)} - **${Number(r.total_score).toLocaleString()} pts** (${r.days_played}d)`
    );

    return discordJson({
      type: 4,
      data: {
        flags: EPHEMERAL_FLAG,
        embeds: [{
          title: 'VIGuesser All-Time Server Leaderboard',
          description: lines.length > 0
            ? lines.join('\n')
            : 'No ranked daily games recorded in this server yet. Run `/daily` to start!',
          color: 0xfbbf24,
          footer: { text: 'VIGuesser by ViceCityHub.eu', icon_url: BOT_ICON }
        }],
        components: [{
          type: 1,
          components: [
            { type: 2, style: 2, label: 'Today\'s Leaderboard', custom_id: `vg_lb:${dayKey}:daily` },
            { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
          ]
        }]
      }
    });
  }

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
    `**#${i + 1}** ${escapeDiscordMarkdown(r.username)} - **${Number(r.score).toLocaleString()} pts** (${r.guessed_cell})`
  );

  return discordJson({
    type: 4,
    data: {
      flags: EPHEMERAL_FLAG,
      embeds: [{
        title: `VIGuesser Daily Leaderboard (${dayKey})`,
        description: lines.length > 0
          ? lines.join('\n')
          : 'No guesses recorded in this server yet today. Be the first to run `/daily`!',
        color: 0x4ade80,
        footer: { text: 'VIGuesser by ViceCityHub.eu', icon_url: BOT_ICON }
      }],
      components: [{
        type: 1,
        components: [
          { type: 2, style: 2, label: 'All-Time Leaderboard', custom_id: `vg_lb:${dayKey}:alltime` },
          { type: 2, style: 5, label: 'Play Full 360 on ViceCityHub', url: `${SITE_ORIGIN}/guesser` }
        ]
      }]
    }
  });
}

async function checkChannelGate(env, interaction) {
  const { guildId, channelId } = extractContext(interaction);
  const lockedChannel = await getLockedChannel(env, guildId);
  if (lockedChannel && channelId && lockedChannel !== channelId) {
    return discordJson({
      type: 4,
      data: {
        flags: EPHEMERAL_FLAG,
        content: `Please play **VIGuesser** in <#${lockedChannel}>.`
      }
    });
  }
  return null;
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    if (request.method !== 'POST') {
      return discordJson({ error: 'Method not allowed' }, 405);
    }

    const cl = parseInt(request.headers.get('Content-Length') || '0', 10);
    if (cl > 131072) {
      return discordJson({ error: 'Payload too large' }, 413);
    }
    const rawBody = await request.text();
    if (!rawBody || rawBody.length > 131072) {
      return discordJson({ error: 'Invalid payload size' }, 400);
    }
    const isValid = await verifyDiscordSignature(request, rawBody, env.DISCORD_PUBLIC_KEY);
    if (!isValid) {
      return new Response('Invalid request signature', {
        status: 401,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        }
      });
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

    const { id: userId, guildId } = extractContext(interaction);
    if (isTursoConfigured(env) && userId) {
      const allowed = await withTimeout(
        checkRateLimit(env, `viguesser_${guildId}_${userId}`, 25, 60000, false),
        500,
        true
      );
      if (!allowed) {
        return discordJson({
          type: 4,
          data: { content: 'Slow down a bit and try again in a few seconds.', flags: EPHEMERAL_FLAG }
        });
      }
    }

    if (interaction.type === 2) {
      const cmdName = interaction.data && interaction.data.name;
      const opts = interaction.data && interaction.data.options;

      if (cmdName === 'help') {
        return discordJson(buildHelpMessage());
      }

      if (cmdName === 'setup') {
        return await handleSetup(env, interaction);
      }

      if (cmdName === 'leaderboard') {
        const scope = getOptionValue(opts, 'scope') === 'alltime' ? 'alltime' : 'daily';
        return await handleLeaderboard(env, interaction, getUtcDayKey(), scope);
      }

      if (cmdName === 'daily' || cmdName === 'guesser' || cmdName === 'play') {
        const blocked = await checkChannelGate(env, interaction);
        if (blocked) return blocked;
        return discordJson({ type: 12 });
      }

      return discordJson({
        type: 4,
        data: { content: 'Unknown command. Try `/daily`, `/play`, or `/help`.', flags: EPHEMERAL_FLAG }
      });
    }

    if (interaction.type === 3) {
      const customId = String((interaction.data && interaction.data.custom_id) || '');
      const parts = customId.split(':');
      const action = parts[0];

      if (action === 'vg_play_new') {
        const spot = getRandomSpot();
        if (!spot) return discordJson({ type: 4, data: { content: 'No spots available.', flags: EPHEMERAL_FLAG } });
        return discordJson(buildPlayMessage(spot));
      }
      if (action === 'vg_prow' && parts[1] !== undefined) {
        return handlePlayRowSelect(interaction, parts[1]);
      }
      if (action === 'vg_pcell' && parts[1] !== undefined && parts[2]) {
        return handlePlayCellGuess(parts[1], parts[2]);
      }

      const todayKey = getUtcDayKey();
      const dayKey = /^\d{4}-\d{2}-\d{2}$/.test(parts[1] || '') ? parts[1] : todayKey;
      if (action === 'vg_row') {
        if (dayKey !== todayKey) {
          return discordJson({ type: 4, data: { content: 'This daily challenge has expired. Run /daily for today\'s spot.', flags: EPHEMERAL_FLAG } });
        }
        return await handleRowSelect(env, interaction, dayKey);
      }
      if (action === 'vg_cell' && parts[2]) {
        if (dayKey !== todayKey) {
          return discordJson({ type: 4, data: { content: 'This daily challenge has expired. Run /daily for today\'s spot.', flags: EPHEMERAL_FLAG } });
        }
        return await handleCellGuess(env, interaction, dayKey, parts[2]);
      }
      if (action === 'vg_lb') {
        const scope = parts[2] === 'alltime' ? 'alltime' : 'daily';
        return await handleLeaderboard(env, interaction, dayKey, scope);
      }
    }

    return discordJson({
      type: 4,
      data: { content: 'Unsupported interaction.', flags: EPHEMERAL_FLAG }
    });
  } catch (err) {
    return discordJson({
      type: 4,
      data: { content: 'Temporary error handling your command. Please try again.', flags: EPHEMERAL_FLAG }
    });
  }
}
