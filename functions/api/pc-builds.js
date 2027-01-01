import {
  getClientIp,
  sha256Hex,
  jsonResponse,
  isTursoConfigured,
  runTursoSql,
  runTursoPipeline,
  checkRateLimit,
  getAuthenticatedUser,
  sanitizePlainText
} from './_turso.js';

const ALLOWED_ORIGINS = new Set([
  'https://vicecityhub.eu',
  'https://www.vicecityhub.eu'
]);

const ALLOWED_RAM = new Set([8, 12, 16, 24, 32, 64]);
const ALLOWED_STORAGE = new Set(['nvme', 'sata', 'hdd']);
const ALLOWED_RES = new Set(['1080p', '1440p', '4k']);
const ALLOWED_PRESET = new Set(['low', 'medium', 'high', 'ultra', 'ultra-rt']);
const ALLOWED_UPSCALER = new Set(['native', 'quality', 'balanced', 'performance']);
const ALLOWED_FG = new Set(['off', 'fsr-fg', 'dlss-fg', 'dlss-mfg-3x', 'dlss-mfg-4x', 'dlss5-nr', 'dlss5-nr-mfg']);

const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin'
};

let schemaReady = false;
let hardwareCache = null;
const recentTelemetryMap = new Map();

async function loadHardwareAllowlist(request, env) {
  if (hardwareCache) return hardwareCache;
  if (!env || !env.ASSETS) return null;
  try {
    const origin = new URL(request.url).origin;
    const res = await env.ASSETS.fetch(new Request(new URL('/assets/data/hardware.json', origin)));
    if (!res.ok) return null;
    const data = await res.json();
    const gpus = new Map();
    const cpus = new Map();
    if (Array.isArray(data.gpus)) {
      for (const g of data.gpus) {
        if (g && typeof g.id === 'string' && typeof g.name === 'string') {
          gpus.set(g.id, {
            id: g.id,
            name: sanitizePlainText(g.name, 80),
            vram: Math.max(0, Math.min(96, parseInt(g.vram, 10) || 0))
          });
        }
      }
    }
    if (Array.isArray(data.cpus)) {
      for (const c of data.cpus) {
        if (c && typeof c.id === 'string' && typeof c.name === 'string') {
          cpus.set(c.id, {
            id: c.id,
            name: sanitizePlainText(c.name, 80)
          });
        }
      }
    }
    if (gpus.size > 0 && cpus.size > 0) {
      hardwareCache = { gpus, cpus };
      return hardwareCache;
    }
  } catch (e) {}
  return null;
}

async function ensurePcBuildsSchema(env) {
  if (schemaReady) return;
  await runTursoPipeline(env, [
    {
      sql: `CREATE TABLE IF NOT EXISTS pc_survey_totals (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        total_tests INTEGER NOT NULL DEFAULT 0,
        vram_le_8 INTEGER NOT NULL DEFAULT 0,
        vram_ge_12 INTEGER NOT NULL DEFAULT 0,
        ram_le_16 INTEGER NOT NULL DEFAULT 0,
        ram_ge_32 INTEGER NOT NULL DEFAULT 0,
        nvme_count INTEGER NOT NULL DEFAULT 0,
        hdd_count INTEGER NOT NULL DEFAULT 0,
        ready_60_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      args: []
    },
    {
      sql: `INSERT OR IGNORE INTO pc_survey_totals (id) VALUES (1)`,
      args: []
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS pc_gpu_counts (
        gpu_id TEXT PRIMARY KEY,
        gpu_name TEXT NOT NULL,
        vram_gb INTEGER NOT NULL DEFAULT 8,
        tests_count INTEGER NOT NULL DEFAULT 0,
        fps_sum INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      args: []
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS pc_cpu_counts (
        cpu_id TEXT PRIMARY KEY,
        cpu_name TEXT NOT NULL,
        tests_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      args: []
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS user_pc_builds (
        user_id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        gpu_id TEXT NOT NULL,
        gpu_name TEXT NOT NULL,
        gpu_vram INTEGER NOT NULL DEFAULT 8,
        cpu_id TEXT NOT NULL,
        cpu_name TEXT NOT NULL,
        ram_gb INTEGER NOT NULL DEFAULT 32,
        storage TEXT NOT NULL DEFAULT 'nvme',
        resolution TEXT NOT NULL DEFAULT '1440p',
        preset TEXT NOT NULL DEFAULT 'high',
        upscaler TEXT NOT NULL DEFAULT 'quality',
        framegen TEXT NOT NULL DEFAULT 'off',
        est_fps INTEGER NOT NULL DEFAULT 60,
        low_fps INTEGER NOT NULL DEFAULT 48,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      args: []
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_user_pc_builds_username ON user_pc_builds(username)`,
      args: []
    }
  ]);
  schemaReady = true;
}

function isAllowedOrigin(request) {
  const origin = (request.headers.get('Origin') || '').trim();
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch (e) {
    return false;
  }
}

function shouldAcceptTelemetry(key) {
  const now = Date.now();
  const ttl = 30 * 60 * 1000;
  if (recentTelemetryMap.size > 600) {
    for (const [k, exp] of recentTelemetryMap.entries()) {
      if (exp <= now) recentTelemetryMap.delete(k);
    }
    if (recentTelemetryMap.size > 600) recentTelemetryMap.clear();
  }
  const exp = recentTelemetryMap.get(key);
  if (exp && exp > now) return false;
  recentTelemetryMap.set(key, now + ttl);
  return true;
}

function validateBuildPayload(body, hwMap) {
  const gpuId = typeof body.gpuId === 'string' ? body.gpuId.trim().toLowerCase() : '';
  const cpuId = typeof body.cpuId === 'string' ? body.cpuId.trim().toLowerCase() : '';
  if (!/^[a-z0-9-]{2,64}$/.test(gpuId) || !/^[a-z0-9-]{2,64}$/.test(cpuId)) {
    return { error: 'Invalid GPU or CPU identifier.' };
  }
  if (!hwMap || !hwMap.gpus.has(gpuId) || !hwMap.cpus.has(cpuId)) {
    return { error: 'Unrecognized GPU or CPU model.' };
  }
  const gpu = hwMap.gpus.get(gpuId);
  const cpu = hwMap.cpus.get(cpuId);
  const ramGb = parseInt(body.ramGb, 10);
  if (!ALLOWED_RAM.has(ramGb)) {
    return { error: 'Invalid RAM capacity.' };
  }
  const storage = typeof body.storage === 'string' ? body.storage.trim().toLowerCase() : 'nvme';
  if (!ALLOWED_STORAGE.has(storage)) {
    return { error: 'Invalid storage type.' };
  }
  const resolution = typeof body.resolution === 'string' ? body.resolution.trim().toLowerCase() : '1440p';
  if (!ALLOWED_RES.has(resolution)) {
    return { error: 'Invalid resolution.' };
  }
  const preset = typeof body.preset === 'string' ? body.preset.trim().toLowerCase() : 'high';
  if (!ALLOWED_PRESET.has(preset)) {
    return { error: 'Invalid graphics preset.' };
  }
  const upscaler = typeof body.upscaler === 'string' ? body.upscaler.trim().toLowerCase() : 'quality';
  if (!ALLOWED_UPSCALER.has(upscaler)) {
    return { error: 'Invalid upscaler mode.' };
  }
  const framegen = typeof body.framegen === 'string' ? body.framegen.trim().toLowerCase() : 'off';
  if (!ALLOWED_FG.has(framegen)) {
    return { error: 'Invalid frame generation mode.' };
  }
  const estFps = Math.max(5, Math.min(300, Math.round(Number(body.estFps) || 0)));
  const lowFps = Math.max(3, Math.min(estFps, Math.round(Number(body.lowFps) || Math.round(estFps * 0.78))));
  return {
    build: {
      gpuId: gpu.id,
      gpuName: gpu.name,
      gpuVram: gpu.vram,
      cpuId: cpu.id,
      cpuName: cpu.name,
      ramGb,
      storage,
      resolution,
      preset,
      upscaler,
      framegen,
      estFps,
      lowFps
    }
  };
}

async function incrementSurveyCounts(env, b) {
  const isVramLe8 = b.gpuVram <= 8 ? 1 : 0;
  const isVramGe12 = b.gpuVram >= 12 ? 1 : 0;
  const isRamLe16 = b.ramGb <= 16 ? 1 : 0;
  const isRamGe32 = b.ramGb >= 32 ? 1 : 0;
  const isNvme = b.storage === 'nvme' ? 1 : 0;
  const isHdd = b.storage === 'hdd' ? 1 : 0;
  const isReady60 = b.estFps >= 60 ? 1 : 0;

  await runTursoPipeline(env, [
    {
      sql: `UPDATE pc_survey_totals
            SET total_tests = total_tests + 1,
                vram_le_8 = vram_le_8 + ?,
                vram_ge_12 = vram_ge_12 + ?,
                ram_le_16 = ram_le_16 + ?,
                ram_ge_32 = ram_ge_32 + ?,
                nvme_count = nvme_count + ?,
                hdd_count = hdd_count + ?,
                ready_60_count = ready_60_count + ?,
                updated_at = datetime('now')
            WHERE id = 1`,
      args: [isVramLe8, isVramGe12, isRamLe16, isRamGe32, isNvme, isHdd, isReady60]
    },
    {
      sql: `INSERT INTO pc_gpu_counts (gpu_id, gpu_name, vram_gb, tests_count, fps_sum, updated_at)
            VALUES (?, ?, ?, 1, ?, datetime('now'))
            ON CONFLICT(gpu_id) DO UPDATE SET
              tests_count = tests_count + 1,
              fps_sum = fps_sum + excluded.fps_sum,
              updated_at = datetime('now')`,
      args: [b.gpuId, b.gpuName, b.gpuVram, b.estFps]
    },
    {
      sql: `INSERT INTO pc_cpu_counts (cpu_id, cpu_name, tests_count, updated_at)
            VALUES (?, ?, 1, datetime('now'))
            ON CONFLICT(cpu_id) DO UPDATE SET
              tests_count = tests_count + 1,
              updated_at = datetime('now')`,
      args: [b.cpuId, b.cpuName]
    }
  ]);
}

function pct(part, total) {
  if (!total || total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export async function onRequest(context) {
  try {
    const { request, env } = context;
    const url = new URL(request.url);
    const action = (url.searchParams.get('action') || 'summary').trim().toLowerCase();

    if (!isTursoConfigured(env)) {
      return jsonResponse({ ok: false, error: 'Database unavailable' }, 503, SEC_HEADERS);
    }

    await ensurePcBuildsSchema(env);

    const ip = getClientIp(request);
    const ipHash = await sha256Hex(ip);

    if (request.method === 'GET') {
      const allowed = await checkRateLimit(env, `pc_builds_get_${ipHash}`, 90, 60000, false);
      if (!allowed) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429, SEC_HEADERS);
      }

      if (action === 'summary') {
        const results = await runTursoPipeline(env, [
          { sql: `SELECT * FROM pc_survey_totals WHERE id = 1 LIMIT 1`, args: [] },
          {
            sql: `SELECT gpu_id, gpu_name, vram_gb, tests_count, fps_sum
                  FROM pc_gpu_counts
                  ORDER BY tests_count DESC
                  LIMIT 12`,
            args: []
          },
          {
            sql: `SELECT cpu_id, cpu_name, tests_count
                  FROM pc_cpu_counts
                  ORDER BY tests_count DESC
                  LIMIT 10`,
            args: []
          },
          {
            sql: `SELECT COUNT(*) AS saved_rigs FROM user_pc_builds`,
            args: []
          }
        ]);

        const totals = results[0]?.rows?.[0] || {};
        const total = Number(totals.total_tests || 0);
        const savedRigs = Number(results[3]?.rows?.[0]?.saved_rigs || 0);
        const topGpus = (results[1]?.rows || []).map(r => {
          const cnt = Number(r.tests_count || 0);
          return {
            gpuId: r.gpu_id,
            gpuName: r.gpu_name,
            vramGb: Number(r.vram_gb || 0),
            tests: cnt,
            sharePct: pct(cnt, total),
            avgFps: cnt > 0 ? Math.round(Number(r.fps_sum || 0) / cnt) : 0
          };
        });
        const topCpus = (results[2]?.rows || []).map(r => {
          const cnt = Number(r.tests_count || 0);
          return {
            cpuId: r.cpu_id,
            cpuName: r.cpu_name,
            tests: cnt,
            sharePct: pct(cnt, total)
          };
        });

        return jsonResponse({
          ok: true,
          totalTests: total,
          savedRigs,
          metrics: {
            vramLe8Pct: pct(Number(totals.vram_le_8 || 0), total),
            vramGe12Pct: pct(Number(totals.vram_ge_12 || 0), total),
            ramLe16Pct: pct(Number(totals.ram_le_16 || 0), total),
            ramGe32Pct: pct(Number(totals.ram_ge_32 || 0), total),
            nvmePct: pct(Number(totals.nvme_count || 0), total),
            hddPct: pct(Number(totals.hdd_count || 0), total),
            ready60Pct: pct(Number(totals.ready_60_count || 0), total)
          },
          topGpus,
          topCpus,
          updatedAt: totals.updated_at || new Date().toISOString()
        }, 200, {
          ...SEC_HEADERS,
          'Cache-Control': 'public, max-age=300, s-maxage=900, stale-while-revalidate=1800'
        });
      }

      if (action === 'me') {
        const authUser = await getAuthenticatedUser(request, env);
        if (!authUser) {
          return jsonResponse({ ok: true, authenticated: false, build: null }, 200, {
            ...SEC_HEADERS,
            'Cache-Control': 'private, no-store'
          });
        }
        const { rows } = await runTursoSql(
          env,
          `SELECT gpu_id, gpu_name, gpu_vram, cpu_id, cpu_name, ram_gb, storage,
                  resolution, preset, upscaler, framegen, est_fps, low_fps, updated_at
           FROM user_pc_builds
           WHERE user_id = ?
           LIMIT 1`,
          [authUser.id]
        );
        const row = rows && rows[0] ? rows[0] : null;
        return jsonResponse({
          ok: true,
          authenticated: true,
          username: authUser.username,
          build: row ? {
            gpuId: row.gpu_id,
            gpuName: row.gpu_name,
            gpuVram: Number(row.gpu_vram || 0),
            cpuId: row.cpu_id,
            cpuName: row.cpu_name,
            ramGb: Number(row.ram_gb || 32),
            storage: row.storage,
            resolution: row.resolution,
            preset: row.preset,
            upscaler: row.upscaler,
            framegen: row.framegen,
            estFps: Number(row.est_fps || 0),
            lowFps: Number(row.low_fps || 0),
            updatedAt: row.updated_at
          } : null
        }, 200, {
          ...SEC_HEADERS,
          'Cache-Control': 'private, no-store'
        });
      }

      if (action === 'user') {
        const rawUser = (url.searchParams.get('u') || '').trim().toLowerCase();
        if (!rawUser || !/^[a-z0-9_-]{2,32}$/.test(rawUser)) {
          return jsonResponse({ ok: true, build: null }, 200, SEC_HEADERS);
        }
        const { rows } = await runTursoSql(
          env,
          `SELECT gpu_id, gpu_name, gpu_vram, cpu_id, cpu_name, ram_gb, storage,
                  resolution, preset, est_fps, low_fps, updated_at
           FROM user_pc_builds
           WHERE lower(username) = ?
           LIMIT 1`,
          [rawUser]
        );
        const row = rows && rows[0] ? rows[0] : null;
        return jsonResponse({
          ok: true,
          build: row ? {
            gpuId: row.gpu_id,
            gpuName: row.gpu_name,
            gpuVram: Number(row.gpu_vram || 0),
            cpuId: row.cpu_id,
            cpuName: row.cpu_name,
            ramGb: Number(row.ram_gb || 32),
            storage: row.storage,
            resolution: row.resolution,
            preset: row.preset,
            estFps: Number(row.est_fps || 0),
            lowFps: Number(row.low_fps || 0),
            updatedAt: row.updated_at
          } : null
        }, 200, {
          ...SEC_HEADERS,
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=180'
        });
      }

      return jsonResponse({ error: 'Unknown action' }, 400, SEC_HEADERS);
    }

    if (request.method === 'POST') {
      if (!isAllowedOrigin(request)) {
        return jsonResponse({ error: 'Forbidden origin' }, 403, SEC_HEADERS);
      }
      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonResponse({ error: 'Content-Type must be application/json' }, 415, SEC_HEADERS);
      }

      const rawText = await request.text();
      if (!rawText || rawText.length > 2048) {
        return jsonResponse({ error: 'Invalid payload size' }, 400, SEC_HEADERS);
      }

      let body;
      try {
        body = JSON.parse(rawText);
      } catch (e) {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, SEC_HEADERS);
      }

      if (action === 'delete') {
        const authUser = await getAuthenticatedUser(request, env);
        if (!authUser) {
          return jsonResponse({ error: 'Authentication required' }, 401, SEC_HEADERS);
        }
        await runTursoSql(env, `DELETE FROM user_pc_builds WHERE user_id = ?`, [authUser.id]);
        return jsonResponse({ ok: true, deleted: true }, 200, SEC_HEADERS);
      }

      const hwMap = await loadHardwareAllowlist(request, env);
      const parsed = validateBuildPayload(body, hwMap);
      if (parsed.error) {
        return jsonResponse({ error: parsed.error }, 422, SEC_HEADERS);
      }
      const b = parsed.build;

      if (action === 'record') {
        const allowed = await checkRateLimit(env, `pc_rec_${ipHash}`, 12, 600000, false);
        if (!allowed) {
          return jsonResponse({ ok: true, deduplicated: true }, 200, SEC_HEADERS);
        }
        const dedupeKey = `${ipHash.slice(0, 20)}:${b.gpuId}:${b.cpuId}:${b.ramGb}`;
        if (!shouldAcceptTelemetry(dedupeKey)) {
          return jsonResponse({ ok: true, deduplicated: true }, 200, SEC_HEADERS);
        }
        const writeTask = incrementSurveyCounts(env, b).catch(() => {});
        if (typeof context.waitUntil === 'function') {
          context.waitUntil(writeTask);
        } else {
          await writeTask;
        }
        return jsonResponse({ ok: true, recorded: true }, 200, SEC_HEADERS);
      }

      if (action === 'save') {
        const authUser = await getAuthenticatedUser(request, env);
        if (!authUser) {
          return jsonResponse({ error: 'Please sign in to save your PC rig to your ViceCityHub account.' }, 401, SEC_HEADERS);
        }
        const allowed = await checkRateLimit(env, `pc_save_${authUser.id}`, 10, 600000, true, false);
        if (!allowed) {
          return jsonResponse({ error: 'Too many save requests. Please wait a few minutes.' }, 429, SEC_HEADERS);
        }

        await runTursoSql(
          env,
          `INSERT INTO user_pc_builds
             (user_id, username, gpu_id, gpu_name, gpu_vram, cpu_id, cpu_name, ram_gb, storage, resolution, preset, upscaler, framegen, est_fps, low_fps, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(user_id) DO UPDATE SET
             username = excluded.username,
             gpu_id = excluded.gpu_id,
             gpu_name = excluded.gpu_name,
             gpu_vram = excluded.gpu_vram,
             cpu_id = excluded.cpu_id,
             cpu_name = excluded.cpu_name,
             ram_gb = excluded.ram_gb,
             storage = excluded.storage,
             resolution = excluded.resolution,
             preset = excluded.preset,
             upscaler = excluded.upscaler,
             framegen = excluded.framegen,
             est_fps = excluded.est_fps,
             low_fps = excluded.low_fps,
             updated_at = datetime('now')`,
          [
            authUser.id,
            authUser.username.toLowerCase(),
            b.gpuId,
            b.gpuName,
            b.gpuVram,
            b.cpuId,
            b.cpuName,
            b.ramGb,
            b.storage,
            b.resolution,
            b.preset,
            b.upscaler,
            b.framegen,
            b.estFps,
            b.lowFps
          ]
        );

        const dedupeKey = `save:${authUser.id}:${b.gpuId}:${b.cpuId}:${b.ramGb}`;
        if (shouldAcceptTelemetry(dedupeKey)) {
          const statTask = incrementSurveyCounts(env, b).catch(() => {});
          if (typeof context.waitUntil === 'function') {
            context.waitUntil(statTask);
          }
        }

        return jsonResponse({
          ok: true,
          saved: true,
          build: b
        }, 200, SEC_HEADERS);
      }

      return jsonResponse({ error: 'Unknown action' }, 400, SEC_HEADERS);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405, SEC_HEADERS);
  } catch (err) {
    return jsonResponse({ error: 'Server error' }, 500, SEC_HEADERS);
  }
}
