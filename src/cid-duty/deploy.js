'use strict';

const { REST, Routes } = require('discord.js');

const { config } = require('./config');
const { commands } = require('./commands');

async function main() {
  const token = process.env.DISCORD_TOKEN || process.env.TOKEN;
  const clientId = process.env.CLIENT_ID || process.env.APPLICATION_ID;
  if (!token || !clientId) {
    throw new Error('Set DISCORD_TOKEN/TOKEN and CLIENT_ID/APPLICATION_ID in .env before deploying.');
  }
  if (!config.guildId) throw new Error('Set CID_DUTY_GUILD_ID in .env before deploying.');

  const force = process.argv.includes('--force');
  const rest = new REST({ version: '10' }).setToken(token);
  const route = Routes.applicationGuildCommands(clientId, config.guildId);
  const existing = await rest.get(route);
  if (!Array.isArray(existing)) throw new Error('Could not read existing guild commands.');

  const ours = commands.map((command) => command.data.toJSON());
  const ourNames = new Set(ours.map((command) => command.name));
  const existingNames = new Set(existing.map((command) => command.name));
  const additions = ours.filter((command) => force || !existingNames.has(command.name));
  const kept = force ? existing.filter((command) => !ourNames.has(command.name)) : existing;

  if (!additions.length) {
    console.log('No new CID duty commands to deploy. Existing commands were not changed.');
    return;
  }

  await rest.put(route, { body: [...kept, ...additions] });
  console.log(`Deployed ${additions.length} CID duty command(s) in guild ${config.guildId}.`);
}

main().catch((error) => {
  console.error('CID duty command deployment failed:', error);
  process.exitCode = 1;
});
