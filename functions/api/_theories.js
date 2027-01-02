import {
  isTursoConfigured,
  runTursoSql,
  runTursoBatch,
  ensureTursoSchema
} from './_turso.js';

export const ALLOWED_GAMES = Object.freeze({
  gta6: 'GTA 6',
  gta7: 'GTA 7'
});

export const ALLOWED_TAGS = Object.freeze({
  questions: 'Questions',
  discoveries: 'Found In-Game',
  help: 'Help & Tips',
  easter_eggs: 'Easter Eggs',
  map: 'Map & Locations',
  story: 'Story & Ending',
  characters: 'Characters',
  tech: 'Gameplay & Tech',
  leaks: 'Leaks Fact-Check'
});

export const ALLOWED_EVIDENCE = Object.freeze({
  clue: 'Confirmed Clue',
  theory: 'Community Theory',
  speculation: 'Wild Speculation'
});

export const ALLOWED_REPORT_REASONS = new Set([
  'spam',
  'harassment',
  'misinformation',
  'nsfw',
  'copyright',
  'other'
]);

export const MAX_THEORY_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif'
]);

export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function safeJsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function slugifyTitle(title, idHex) {
  const base = String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 62)
    .replace(/-+$/, '') || 'gta-theory';
  const suffix = String(idHex || '').replace(/[^a-f0-9]/gi, '').slice(0, 8).toLowerCase() || '00000000';
  return `${base}-${suffix}`;
}

export function formatIsoTime(val) {
  if (!val) return new Date().toISOString();
  let str = String(val).trim();
  if (!str) return new Date().toISOString();
  if (str.includes(' ') && !str.includes('T')) str = str.replace(' ', 'T');
  if (/Z$|[+-]\d{2}:\d{2}$/.test(str)) return str;
  return `${str}Z`;
}

export function formatDisplayDate(val) {
  const iso = formatIsoTime(val);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

export function normalizeAvatar(raw) {
  const val = String(raw || '').trim();
  if (!val || /favicon-(?:192x192|512x512)\.png$/i.test(val)) {
    return '/assets/brand/favicon-64x64.webp';
  }
  if (/^\/assets\/[a-zA-Z0-9/_.-]+$/.test(val) && !val.includes('..')) {
    return val;
  }
  if (/^assets\/[a-zA-Z0-9/_.-]+$/.test(val) && !val.includes('..')) {
    return `/${val}`;
  }
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length < 135000) {
    return val;
  }
  return '/assets/brand/favicon-64x64.webp';
}

export function normalizeTheoryMediaUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^\/api\/media\?id=[0-9a-fA-F-]{20,40}$/.test(val)) {
    return val;
  }
  return '';
}

export async function verifyOwnedImageMedia(env, rawMediaUrl, userId) {
  const safeUrl = normalizeTheoryMediaUrl(rawMediaUrl);
  if (!rawMediaUrl || !String(rawMediaUrl).trim()) {
    return { ok: true, mediaUrl: null };
  }
  if (!safeUrl) {
    return { ok: false, error: 'Only uploaded ViceCityHub images are allowed (no external image URLs).' };
  }
  const idMatch = safeUrl.match(/id=([0-9a-fA-F-]{20,40})$/);
  if (!idMatch) {
    return { ok: false, error: 'Invalid uploaded image ID.' };
  }
  const mediaId = idMatch[1];
  const { rows } = await runTursoSql(
    env,
    'SELECT id, user_id, mime_type, total_bytes FROM media_uploads WHERE id = ? LIMIT 1',
    [mediaId]
  );
  if (!rows || rows.length === 0) {
    return { ok: false, error: 'Uploaded image was not found. Please upload again.' };
  }
  const row = rows[0];
  if (String(row.user_id) !== String(userId)) {
    return { ok: false, error: 'Unauthorized image attachment.' };
  }
  const mime = String(row.mime_type || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mime)) {
    return { ok: false, error: 'Only JPG, PNG, WebP, or GIF photos are allowed in theory threads.' };
  }
  const bytes = Number(row.total_bytes || 0);
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > MAX_THEORY_IMAGE_BYTES) {
    return { ok: false, error: 'Photo exceeds the 5 MB maximum size limit.' };
  }
  return { ok: true, mediaUrl: `/api/media?id=${mediaId}` };
}

let theoriesSchemaReady = false;
let theoriesSchemaPromise = null;

const STARTER_THEORIES = [
  {
    id: 'a10f6e20-66a1-4b11-9001-000000000001',
    slug: 'gta-6-online-map-expansion-north-or-island-a10f6e20',
    game: 'gta6',
    tag: 'map',
    evidence_level: 'theory',
    title: 'Next GTA 6 Online map expansion: new island or opening the north past Mount Kalaga?',
    content: 'Now that everyone has been exploring Leonida for over a month, what do you think Rockstar adds first for GTA 6 Online?\n\nBetween Vice City Airport and the blocked roads north of Mount Kalaga, it feels pretty clear they left room for a future map update. Would you rather get a new Caribbean island like Cayo Perico or a full northern highway expansion?',
    pinned: 1
  },
  {
    id: 'a10f6e20-66a1-4b11-9001-000000000002',
    slug: 'weirdest-unsolved-easter-eggs-in-leonida-so-far-a10f6e20',
    game: 'gta6',
    tag: 'easter_eggs',
    evidence_level: 'clue',
    title: 'What is the weirdest unsolved mystery or easter egg you found in Leonida so far?',
    content: 'Remember how Mount Chiliad kept people hunting for years in GTA 5? Drop any strange graffiti, locked doors, weird radio lines, or creepy swamp spots you found while playing GTA 6.\n\nYou can attach a screenshot (under 5 MB) in your own thread too if you spotted something nobody else has explained yet.',
    pinned: 0
  },
  {
    id: 'a10f6e20-66a1-4b11-9001-000000000003',
    slug: 'gta-7-liberty-city-or-new-city-like-chicago-a10f6e20',
    game: 'gta7',
    tag: 'map',
    evidence_level: 'speculation',
    title: 'GTA 7 location: should Rockstar go back to Liberty City or try somewhere new like Chicago?',
    content: 'Now that we have modern versions of Liberty City, Los Santos, and Vice City, GTA 7 is totally open.\n\nWould you want a huge snowy Liberty State, a brand-new Midwest city like Chicago / Carcer City, or Las Venturas and San Fierro? Drop your pick below.',
    pinned: 0
  },
  {
    id: 'a10f6e20-66a1-4b11-9001-000000000004',
    slug: 'coolest-small-details-and-hidden-spots-found-in-leonida-a10f6e20',
    game: 'gta6',
    tag: 'discoveries',
    evidence_level: 'clue',
    title: 'Drop the coolest small detail or hidden spot you found in Leonida so far',
    content: 'Rockstar always hides crazy details off the main roads - funny NPC interactions, secret alleys in Vice City, weird signs in Port Gellhorn, or hidden interiors.\n\nReply with what you spotted or start a new Found In-Game thread with a screenshot (up to 5 MB) so other players can check it out too.',
    pinned: 0
  },
  {
    id: 'a10f6e20-66a1-4b11-9001-000000000005',
    slug: 'gta-6-help-thread-missions-money-and-pc-settings-questions-a10f6e20',
    game: 'gta6',
    tag: 'questions',
    evidence_level: 'clue',
    title: 'Need help with GTA 6 missions, making money, cheats, or PC specs? Ask here',
    content: 'Stuck on a robbery, looking for a specific Standout Vehicle spawn, or unsure if your laptop/PC GPU can handle GTA 6?\n\nDrop your question below (or open a Questions / Help & Tips thread) and community players will help you out. Include your console or PC specs if it is a performance question.',
    pinned: 0
  }
];

export async function ensureTheoriesSchema(env) {
  if (!isTursoConfigured(env)) return false;
  if (theoriesSchemaReady) return true;
  if (theoriesSchemaPromise) return theoriesSchemaPromise;

  theoriesSchemaPromise = (async () => {
    try {
      await ensureTursoSchema(env);
      const statements = [
        `CREATE TABLE IF NOT EXISTS theory_threads (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL,
          author TEXT NOT NULL,
          username TEXT NOT NULL,
          author_avatar TEXT,
          badge TEXT NOT NULL DEFAULT 'Member',
          game TEXT NOT NULL DEFAULT 'gta6',
          tag TEXT NOT NULL DEFAULT 'story',
          evidence_level TEXT NOT NULL DEFAULT 'theory',
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          media_url TEXT,
          likes_count INTEGER NOT NULL DEFAULT 0,
          comments_count INTEGER NOT NULL DEFAULT 0,
          pinned INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'approved',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE INDEX IF NOT EXISTS idx_theory_threads_feed ON theory_threads(status, pinned DESC, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_theory_threads_game_tag ON theory_threads(status, game, tag, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_theory_threads_slug ON theory_threads(slug)`,
        `CREATE TABLE IF NOT EXISTS theory_comments (
          id TEXT PRIMARY KEY,
          thread_id TEXT NOT NULL,
          parent_id TEXT,
          user_id TEXT NOT NULL,
          author TEXT NOT NULL,
          username TEXT NOT NULL,
          author_avatar TEXT,
          badge TEXT NOT NULL DEFAULT 'Member',
          content TEXT NOT NULL,
          likes_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'approved',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (thread_id) REFERENCES theory_threads(id) ON DELETE CASCADE
        )`,
        `CREATE INDEX IF NOT EXISTS idx_theory_comments_thread ON theory_comments(thread_id, status, created_at ASC)`,
        `CREATE TABLE IF NOT EXISTS theory_likes (
          id TEXT PRIMARY KEY,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(target_type, target_id, user_id)
        )`,
        `CREATE INDEX IF NOT EXISTS idx_theory_likes_target ON theory_likes(target_type, target_id)`,
        `CREATE INDEX IF NOT EXISTS idx_theory_likes_user ON theory_likes(user_id, target_type)`,
        `CREATE TABLE IF NOT EXISTS theory_reports (
          id TEXT PRIMARY KEY,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          reporter_user_id TEXT NOT NULL,
          reason TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(target_type, target_id, reporter_user_id)
        )`
      ];
      await runTursoBatch(env, statements);

      const { rows: seedCheck } = await runTursoSql(
        env,
        `SELECT slug FROM theory_threads WHERE id = ? LIMIT 1`,
        [STARTER_THEORIES[STARTER_THEORIES.length - 1].id]
      );
      const needsSeedSync = !seedCheck || seedCheck.length === 0 || seedCheck[0].slug !== STARTER_THEORIES[STARTER_THEORIES.length - 1].slug;
      if (needsSeedSync) {
        for (const seed of STARTER_THEORIES) {
          await runTursoSql(
            env,
            `INSERT INTO theory_threads
              (id, slug, user_id, author, username, author_avatar, badge, game, tag, evidence_level, title, content, media_url, likes_count, comments_count, pinned, status)
             VALUES (?, ?, 'system_vch', 'ViceCityHub', 'vicecityhub', '/assets/brand/favicon-64x64.webp', 'Official', ?, ?, ?, ?, ?, NULL, 1, 0, ?, 'approved')
             ON CONFLICT(id) DO UPDATE SET
               slug = excluded.slug,
               game = excluded.game,
               tag = excluded.tag,
               evidence_level = excluded.evidence_level,
               title = excluded.title,
               content = excluded.content,
               pinned = excluded.pinned
             WHERE theory_threads.user_id = 'system_vch'`,
            [seed.id, seed.slug, seed.game, seed.tag, seed.evidence_level, seed.title, seed.content, seed.pinned]
          );
        }
      }

      theoriesSchemaReady = true;
      return true;
    } catch (e) {
      return false;
    } finally {
      theoriesSchemaPromise = null;
    }
  })();
  return theoriesSchemaPromise;
}
