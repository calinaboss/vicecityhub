const fs = require('fs');
const path = require('path');

const appId = process.env.DISCORD_APP_ID;
const botToken = process.env.DISCORD_BOT_TOKEN;
const clientSecret = process.env.DISCORD_CLIENT_SECRET;
const guildId = process.env.DISCORD_TEST_GUILD_ID || '';

if (!appId || (!botToken && !clientSecret)) {
  console.error('Set DISCORD_APP_ID and either DISCORD_BOT_TOKEN or DISCORD_CLIENT_SECRET.');
  process.exit(1);
}

const commands = [
  {
    name: 'daily',
    description: 'Play today\'s GTA 6 Leonida Daily Guesser challenge'
  },
  {
    name: 'play',
    description: 'Play an unlimited random GTA 6 Leonida Guesser round'
  },
  {
    name: 'leaderboard',
    description: 'View this server\'s VIGuesser rankings',
    options: [
      {
        type: 3,
        name: 'scope',
        description: 'Choose Today (Daily) or All-Time rankings',
        required: false,
        choices: [
          { name: 'Today (Daily)', value: 'daily' },
          { name: 'All-Time Server Total', value: 'alltime' }
        ]
      }
    ]
  },
  {
    name: 'setup',
    description: 'Lock VIGuesser to a specific channel in this server (Admin)',
    default_member_permissions: '32',
    dm_permission: false,
    options: [
      {
        type: 7,
        name: 'channel',
        description: 'Channel where members can play VIGuesser',
        required: false,
        channel_types: [0, 5]
      },
      {
        type: 5,
        name: 'reset',
        description: 'Allow VIGuesser in all channels again',
        required: false
      }
    ]
  },
  {
    name: 'help',
    description: 'Get information about VIGuesser and all commands'
  }
];

async function getAuthHeader() {
  if (botToken) return `Bot ${botToken}`;
  const b64 = Buffer.from(`${appId}:${clientSecret}`).toString('base64');
  const res = await fetch('https://discord.com/api/v10/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${b64}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials&scope=applications.commands.update'
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth token error: ${res.status} ${JSON.stringify(data)}`);
  }
  return `Bearer ${data.access_token}`;
}

async function run() {
  const authHeader = await getAuthHeader();
  const endpoint = guildId
    ? `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`
    : `https://discord.com/api/v10/applications/${appId}/commands`;

  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });

  const text = await res.text();
  if (!res.ok) {
    console.error('Command registration failed:', res.status, text);
    process.exit(1);
  }
  console.log('Registered 5 English VIGuesser commands:', guildId ? `guild ${guildId}` : 'GLOBAL');

  if (process.env.SET_AVATAR === '1' && botToken) {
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
    console.log('Profile update status:', avRes.status);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
