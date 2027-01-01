'use strict';

const { Events } = require('discord.js');

const { commands } = require('./commands');
const { routeInteraction } = require('./interactions/router');
const { refreshRoster } = require('./services/panelService');
const { store } = require('./storage/store');
const { errorEmbed } = require('./utils/embeds');
const { logger } = require('./utils/logger');
const { safeEphemeral } = require('./utils/responses');

const commandNames = new Set(commands.map((command) => command.data.name));

function isCidInteraction(interaction) {
  if (interaction.isChatInputCommand()) return commandNames.has(interaction.commandName);
  if (interaction.isButton() || interaction.isModalSubmit()) {
    return String(interaction.customId ?? '').startsWith('cid-duty:');
  }
  return false;
}

function install(client) {
  client.on(Events.InteractionCreate, async (interaction) => {
    if (!isCidInteraction(interaction)) return;
    try {
      await routeInteraction(interaction);
    } catch (error) {
      logger.error('CID duty interaction failed', error);
      await safeEphemeral(interaction, {
        embeds: [errorEmbed('حدث خطأ غير متوقع أثناء تنفيذ العملية. حاول مرة أخرى.')],
      });
    }
  });

  client.once(Events.ClientReady, async () => {
    for (const guildId of Object.keys(store.data.guilds)) {
      if (!client.guilds.cache.has(guildId)) continue;
      const settings = store.getSettings(guildId);
      if (!settings.rosterChannelId) continue;
      await refreshRoster(client, guildId).catch((error) =>
        logger.warn(`CID duty startup roster refresh failed for ${guildId}`, error),
      );
    }
  });
}

module.exports = { install, isCidInteraction, commands };
