'use strict';

const { IDS } = require('../constants');
const { commands } = require('../commands');
const { handlePanelButton } = require('./buttons/panelButtons');
const { handleRosterButton } = require('./buttons/rosterButton');
const { handleLoginModal } = require('./modals/loginModal');

async function routeInteraction(interaction) {
  if (interaction.isChatInputCommand()) {
    const command = commands.find((entry) => entry.data.name === interaction.commandName);
    if (command) return command.execute(interaction);
    return null;
  }

  if (interaction.isButton()) {
    if (interaction.customId === IDS.rosterRefresh) return handleRosterButton(interaction);
    if (
      interaction.customId === IDS.panelLoginDirect ||
      interaction.customId === IDS.panelLoginIndirect ||
      interaction.customId === IDS.panelLogout
    ) {
      return handlePanelButton(interaction);
    }
    return null;
  }

  if (interaction.isModalSubmit() && String(interaction.customId).startsWith(IDS.loginModalPrefix)) {
    return handleLoginModal(interaction);
  }

  return null;
}

module.exports = { routeInteraction };
