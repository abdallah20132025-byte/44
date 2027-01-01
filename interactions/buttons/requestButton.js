'use strict';

const { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');

const { IDS, LIMITS } = require('../../constants');
const { store } = require('../../database');
const { t } = require('../../lang');
const { AppError } = require('../../utils/errors');
const { safeReply } = require('../../utils/responses');
const { truncate } = require('../../utils/validators');
const { questionsWithKeys } = require('../../services/requestService');

function buildRequestModal(guildConfig) {
  const panel = guildConfig?.panel ?? {};
  const title = truncate(panel.modalTitle || panel.title || '', LIMITS.modalTitle);
  if (!title) throw new AppError('errors.noModalTitle');

  const questions = questionsWithKeys(guildConfig);
  if (!questions.length) throw new AppError('errors.noQuestions');

  const modal = new ModalBuilder().setCustomId(IDS.requestModal).setTitle(title);
  for (const question of questions) {
    const input = new TextInputBuilder()
      .setCustomId(question.key)
      .setLabel(truncate(question.label, LIMITS.questionLabel))
      .setStyle(question.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(question.required !== false)
      .setMaxLength(question.style === 'paragraph' ? 1024 : 256);
    if (question.placeholder) {
      input.setPlaceholder(truncate(question.placeholder, LIMITS.questionPlaceholder));
    }
    modal.addComponents(new ActionRowBuilder().addComponents(input));
  }
  return modal;
}

async function handleRequestButton(interaction) {
  if (!interaction.guild) throw new AppError('errors.guildOnly');
  const guildConfig = store.getGuild(interaction.guildId);
  if (!guildConfig) throw new AppError('errors.noConfig');
  if (!guildConfig.channels?.review) throw new AppError('errors.missingReviewChannel');

  const pending = store.findPendingRequest(interaction.guildId, interaction.user.id);
  if (pending) return safeReply(interaction, t('request.alreadyPending'));

  await interaction.showModal(buildRequestModal(guildConfig));
}

module.exports = { handleRequestButton, buildRequestModal };
