'use strict';

const { MessageFlags } = require('discord.js');

const { t } = require('../lang');
const { AppError } = require('./errors');
const { logger } = require('./logger');

function toPayload(payload) {
  return typeof payload === 'string' ? { content: payload } : { ...payload };
}

async function safeReply(interaction, payload) {
  const data = toPayload(payload);
  if (data.flags === undefined) data.flags = MessageFlags.Ephemeral;
  try {
    if (interaction.deferred || interaction.replied) {
      const { flags, ...rest } = data;
      return await interaction.editReply(rest);
    }
    return await interaction.reply(data);
  } catch (error) {
    logger.error('Failed to send interaction reply', error);
    return null;
  }
}

async function safeUpdate(interaction, payload) {
  const data = toPayload(payload);
  try {
    return await interaction.update(data);
  } catch (error) {
    logger.warn('Failed to update interaction message, falling back to reply', error);
    try {
      return await interaction.reply({ ...data, flags: MessageFlags.Ephemeral });
    } catch (replyError) {
      logger.error('Failed to reply after failed update', replyError);
      return null;
    }
  }
}

function errorMessage(error) {
  if (error instanceof AppError) return t(error.key, error.params);
  return t('errors.unexpected');
}

async function replyError(interaction, error) {
  logger.error('Interaction failed', error);
  const content = errorMessage(error);
  try {
    if (!interaction.isRepliable()) return;
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content });
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
  } catch (replyError) {
    logger.error('Failed to deliver error message', replyError);
  }
}

module.exports = { safeReply, safeUpdate, replyError, errorMessage };
