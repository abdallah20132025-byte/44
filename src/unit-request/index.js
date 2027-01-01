'use strict';

const { IDS } = require('./constants');
const { config } = require('./config');
const { store } = require('./database');
const { handleInteraction } = require('./interactions/router');
const { replyError } = require('./utils/responses');
const { loadCommands } = require('./commands');
const setupUnit = require('./commands/setupUnit');
const unitGrant = require('./commands/unitGrant');

const COMMANDS = new Map([
  ['setup-unit', setupUnit],
  ['unit-grant', unitGrant],
]);

function isOwnComponent(interaction) {
  if (interaction.isButton()) {
    const { customId } = interaction;
    return (
      customId === IDS.requestButton ||
      customId.startsWith(IDS.acceptButtonPrefix) ||
      customId.startsWith(IDS.rejectButtonPrefix) ||
      customId === IDS.builder.add ||
      customId === IDS.builder.clear ||
      customId === IDS.builder.done
    );
  }
  if (interaction.isStringSelectMenu()) return interaction.customId === IDS.builder.remove;
  if (interaction.isModalSubmit()) {
    const { customId } = interaction;
    return (
      customId === IDS.requestModal ||
      customId.startsWith(IDS.acceptModalPrefix) ||
      customId.startsWith(IDS.rejectModalPrefix) ||
      customId === IDS.builder.modal
    );
  }
  return false;
}

function isUnitInteraction(interaction) {
  if (interaction.isChatInputCommand()) return COMMANDS.has(interaction.commandName);
  return isOwnComponent(interaction);
}

function install(client) {
  if (!client || typeof client.on !== 'function') {
    throw new TypeError('install(client) requires a Discord.js client');
  }

  store.pruneRequests(config.requestRetentionDays);

  const listener = async (interaction) => {
    if (interaction.isChatInputCommand()) {
      const command = COMMANDS.get(interaction.commandName);
      if (!command) return;
      try {
        await command.execute(interaction, client);
      } catch (error) {
        await replyError(interaction, error);
      }
      return;
    }

    if (!isOwnComponent(interaction)) return;
    await handleInteraction(interaction, client);
  };

  client.on('interactionCreate', listener);
  return () => client.off('interactionCreate', listener);
}

module.exports = { install, isUnitInteraction, commands: loadCommands() };
