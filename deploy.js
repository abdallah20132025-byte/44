'use strict';

const { REST, Routes } = require('discord.js');

const { config } = require('./config');
const { loadCommands } = require('./commands');
const { logger } = require('./utils/logger');

async function main() {
  if (!config.token || !config.clientId) {
    throw new Error('Set DISCORD_TOKEN/TOKEN and CLIENT_ID/APPLICATION_ID in .env before deploying.');
  }

  const useGuild = process.argv.includes('--guild');
  const force = process.argv.includes('--force');
  if (useGuild && !config.guildId) {
    throw new Error('Set GUILD_ID/DISCORD_GUILD_ID in .env when using --guild.');
  }

  const rest = new REST({ version: '10' }).setToken(config.token);
  const route = useGuild
    ? Routes.applicationGuildCommands(config.clientId, config.guildId)
    : Routes.applicationCommands(config.clientId);

  const existing = await rest.get(route);
  if (!Array.isArray(existing)) throw new Error('Could not read the existing application commands.');

  const existingNames = new Set(existing.map((command) => command.name));
  const ours = loadCommands().map((command) => command.data.toJSON());
  const ourNames = new Set(ours.map((command) => command.name));
  const additions = ours.filter((command) => force || !existingNames.has(command.name));
  const skipped = ours.filter((command) => !additions.includes(command));
  const kept = force ? existing.filter((command) => !ourNames.has(command.name)) : existing;

  for (const command of skipped) {
    logger.warn(`Command /${command.name} already exists and was left unchanged. Use --force to update it.`);
  }

  if (!additions.length) {
    logger.info('No new commands to deploy. Existing commands were not changed.');
    return;
  }

  const body = [...kept, ...additions];
  await rest.put(route, { body });

  logger.info(
    `Deployed ${additions.length} command(s) ${useGuild ? `in guild ${config.guildId}` : 'globally'} without removing the other ${kept.length} command(s).`,
  );
}

main().catch((error) => {
  logger.error('Failed to deploy unit request commands', error);
  process.exitCode = 1;
});
