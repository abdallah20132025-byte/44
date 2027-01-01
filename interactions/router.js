'use strict';

const { IDS } = require('../constants');
const { logger } = require('../utils/logger');
const { replyError } = require('../utils/responses');

const { handleRequestButton } = require('./buttons/requestButton');
const {
  handleAcceptButton,
  handleRejectButton,
} = require('./buttons/reviewButtons');
const {
  handleAddButton,
  handleClearButton,
  handleDoneButton,
  handleRemoveSelect,
} = require('./buttons/questionBuilder');
const { handleRequestModal } = require('./modals/requestModal');
const { handleAcceptModal, handleRejectModal } = require('./modals/reviewModals');
const { handleQuestionModal } = require('./modals/questionModal');

function idAfter(customId, prefix) {
  return customId.slice(prefix.length);
}

async function handleButton(interaction) {
  const { customId } = interaction;

  if (customId === IDS.requestButton) return handleRequestButton(interaction);
  if (customId.startsWith(IDS.acceptButtonPrefix)) {
    return handleAcceptButton(interaction, idAfter(customId, IDS.acceptButtonPrefix));
  }
  if (customId.startsWith(IDS.rejectButtonPrefix)) {
    return handleRejectButton(interaction, idAfter(customId, IDS.rejectButtonPrefix));
  }
  if (customId === IDS.builder.add) return handleAddButton(interaction);
  if (customId === IDS.builder.clear) return handleClearButton(interaction);
  if (customId === IDS.builder.done) return handleDoneButton(interaction);

  logger.warn(`Unhandled button interaction: ${customId}`);
}

async function handleSelect(interaction) {
  if (interaction.customId === IDS.builder.remove) return handleRemoveSelect(interaction);
  logger.warn(`Unhandled select interaction: ${interaction.customId}`);
}

async function handleModal(interaction) {
  const { customId } = interaction;

  if (customId === IDS.requestModal) return handleRequestModal(interaction);
  if (customId.startsWith(IDS.acceptModalPrefix)) {
    return handleAcceptModal(interaction, idAfter(customId, IDS.acceptModalPrefix));
  }
  if (customId.startsWith(IDS.rejectModalPrefix)) {
    return handleRejectModal(interaction, idAfter(customId, IDS.rejectModalPrefix));
  }
  if (customId === IDS.builder.modal) return handleQuestionModal(interaction);

  logger.warn(`Unhandled modal interaction: ${customId}`);
}

async function handleInteraction(interaction, client) {
  try {
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;
      await command.execute(interaction, client);
      return;
    }
    if (interaction.isButton()) {
      await handleButton(interaction);
      return;
    }
    if (interaction.isStringSelectMenu()) {
      await handleSelect(interaction);
      return;
    }
    if (interaction.isModalSubmit()) {
      await handleModal(interaction);
    }
  } catch (error) {
    await replyError(interaction, error);
  }
}

module.exports = { handleInteraction };
