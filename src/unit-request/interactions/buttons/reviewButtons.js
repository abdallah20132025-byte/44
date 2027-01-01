'use strict';

const { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');

const { IDS, LIMITS } = require('../../constants');
const { store } = require('../../database');
const { t } = require('../../lang');
const { AppError } = require('../../utils/errors');
const { assertReviewer } = require('../../utils/permissions');
const { truncate } = require('../../utils/validators');

function getPendingRequest(interaction, requestId) {
  const request = store.getRequest(requestId);
  if (!request || request.guildId !== interaction.guildId) throw new AppError('errors.invalidRequest');
  if (request.status !== 'pending') throw new AppError('errors.requestNotPending');
  return request;
}

function buildAcceptModal(request, guildConfig) {
  const modal = new ModalBuilder()
    .setCustomId(`${IDS.acceptModalPrefix}${request.id}`)
    .setTitle(truncate(t('accept.modalTitle'), LIMITS.modalTitle));

  const unit = new TextInputBuilder()
    .setCustomId('unit')
    .setLabel(truncate(t('accept.unitLabel'), LIMITS.questionLabel))
    .setPlaceholder(truncate(t('accept.unitPlaceholder'), LIMITS.questionPlaceholder))
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(200);

  const unitQuestion = guildConfig?.grant?.unitQuestion;
  if (Number.isInteger(unitQuestion) && unitQuestion >= 1 && unitQuestion <= LIMITS.maxQuestions) {
    const prefill = request.answers?.[`q${unitQuestion - 1}`];
    if (prefill) unit.setValue(truncate(String(prefill).replace(/\s+/g, ' ').trim(), 200));
  }
  modal.addComponents(new ActionRowBuilder().addComponents(unit));

  const mode = guildConfig?.grant?.mode ?? 'none';
  const needsRole = (mode === 'role' || mode === 'both') && !guildConfig?.roles?.grant;
  if (needsRole) {
    const role = new TextInputBuilder()
      .setCustomId('role')
      .setLabel(truncate(t('accept.roleLabel'), LIMITS.questionLabel))
      .setPlaceholder(truncate(t('accept.rolePlaceholder'), LIMITS.questionPlaceholder))
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(30);
    modal.addComponents(new ActionRowBuilder().addComponents(role));
  }

  const note = new TextInputBuilder()
    .setCustomId('note')
    .setLabel(truncate(t('accept.noteLabel'), LIMITS.questionLabel))
    .setPlaceholder(truncate(t('accept.notePlaceholder'), LIMITS.questionPlaceholder))
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(500);
  modal.addComponents(new ActionRowBuilder().addComponents(note));

  return modal;
}

function buildRejectModal(request) {
  const modal = new ModalBuilder()
    .setCustomId(`${IDS.rejectModalPrefix}${request.id}`)
    .setTitle(truncate(t('reject.modalTitle'), LIMITS.modalTitle));

  const reason = new TextInputBuilder()
    .setCustomId('reason')
    .setLabel(truncate(t('reject.reasonLabel'), LIMITS.questionLabel))
    .setPlaceholder(truncate(t('reject.reasonPlaceholder'), LIMITS.questionPlaceholder))
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(500);
  modal.addComponents(new ActionRowBuilder().addComponents(reason));

  return modal;
}

async function handleAcceptButton(interaction, requestId) {
  const guildConfig = store.getGuild(interaction.guildId);
  if (!guildConfig) throw new AppError('errors.noConfig');
  assertReviewer(interaction.member, guildConfig);
  const request = getPendingRequest(interaction, requestId);
  await interaction.showModal(buildAcceptModal(request, guildConfig));
}

async function handleRejectButton(interaction, requestId) {
  const guildConfig = store.getGuild(interaction.guildId);
  if (!guildConfig) throw new AppError('errors.noConfig');
  assertReviewer(interaction.member, guildConfig);
  const request = getPendingRequest(interaction, requestId);
  await interaction.showModal(buildRejectModal(request));
}

module.exports = { handleAcceptButton, handleRejectButton, buildAcceptModal, buildRejectModal };
