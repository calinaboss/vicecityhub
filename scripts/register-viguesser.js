const fs = require('fs');
const path = require('path');

const appId = process.env.DISCORD_APP_ID;
const botToken = process.env.DISCORD_BOT_TOKEN;
const guildId = process.env.DISCORD_TEST_GUILD_ID || '';

if (!appId || !botToken) {
  console.error('Missing env vars. Set DISCORD_APP_ID and DISCORD_BOT_TOKEN before running.');
  process.exit(1);
}

const commands = [
  {
    name: 'guesser',
    description: 'Play GTA 6 Guesser right inside Discord',
    options: [
      {
        type: 1,
        name: 'daily',
        description: 'Play today\'s daily Leonida location challenge'
      }
    ]
  }
];

async function run() {
  const endpoint = guildId
    ? `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`
    : `https://discord.com/api/v10/applications/${appId}/commands`;

  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bot ${botToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });

  const text = await res.text();
  if (!res.ok) {
    console.error('Command registration failed:', res.status, text);
    process.exit(1);
  }
  console.log('Registered /guesser daily:', guildId ? `guild ${guildId}` : 'GLOBAL');

  if (process.env.SET_AVATAR === '1') {
    const iconPath = path.join(__dirname, '..', 'assets', 'brand', 'favicon-512x512.png');
    const b64 = fs.readFileSync(iconPath).toString('base64');
    const avRes = await fetch('https://discord.com/api/v10/users/@me', {
      method: 'PATCH',
      headers: {
        Authorization: `Bot ${botToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        username: 'VIGuesser',
        avatar: `data:image/png;base64,${b64}`
      })
    });
    console.log('Profile update status:', avRes.status, await avRes.text());
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
