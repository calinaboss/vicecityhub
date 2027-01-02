const ALLOWED_PRIORITIES = new Set(['min', 'low', 'default', 'high', 'urgent']);

function cleanHeaderVal(val, maxLen = 120) {
  return String(val || '').replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, maxLen);
}

export async function sendAdminAlert(env, { title, body, priority = 'default', isError = false }) {
  const target = (env?.ADMIN_ALERT_WEBHOOK_URL || '').trim();
  if (!target || !/^https:\/\//i.test(target)) return;

  try {
    if (target.includes('discord.com/api/webhooks/') || target.includes('discordapp.com/api/webhooks/')) {
      await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          username: 'ViStore Admin',
          avatar_url: 'https://vicecityhub.eu/assets/brand/favicon-192x192.png',
          allowed_mentions: { parse: [] },
          embeds: [{
            title: String(title || 'ViStore Alert').slice(0, 200),
            description: String(body || '').slice(0, 1000),
            color: isError ? 15158332 : 2278750,
            timestamp: new Date().toISOString()
          }]
        })
      });
      return;
    }

    const safePriority = isError ? 'urgent' : (ALLOWED_PRIORITIES.has(String(priority)) ? String(priority) : 'default');
    await fetch(target, {
      method: 'POST',
      headers: {
        'Title': cleanHeaderVal(title || 'ViStore Alert', 120) || 'ViStore Alert',
        'Priority': safePriority,
        'Icon': 'https://vicecityhub.eu/assets/brand/favicon-192x192.png',
        'Click': 'https://vicecityhub.eu/plates/admin',
        'Content-Type': 'text/plain; charset=utf-8'
      },
      signal: AbortSignal.timeout(5000),
      body: String(body || '').slice(0, 1000)
    });
  } catch (e) {}
}
