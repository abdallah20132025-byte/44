'use strict';

const { MessageFlags } = require('discord.js');

const { store } = require('../../database');
const { t } = require('../../lang');
const { grantUnit } = require('../../services/grantService');
const { sendGrantNotifications, sendRejectNotifications } = require('../../services/notificationService');
const { updateReviewMessage } = require('../../services/requestService');
const { AppError } = require('../../utils/errors');
const { logger } = require('../../utils/logger');
const { assertReviewer } = require('../../utils/permissions');
const { errorMessage } = require('../../utils/responses');
const { parseRoleId, validateUnit } = require('../../utils/validators');

function loadPendingRequest(interaction, requestId) {
  const request = store.getRequest(requestId);
  if (!request || request.guildId !== interaction.guildId) throw new AppError('errors.invalidRequest');
  if (request.status !== 'pending') throw new AppError('errors.requestNotPending');
  return request;
}

async function handleAcceptModal(interaction, requestId) {
  const guildConfig = store.getGuild(interaction.guildId);
  if (!guildConfig) throw new AppError('errors.noConfig');
  assertReviewer(interaction.member, guildConfig);

  const request = loadPendingRequest(interaction, requestId);
  const unit = validateUnit(interaction.fields.getTextInputValue('unit'));
  const hasRoleField = interaction.fields.fields.has('role');
  const roleId = parseRoleId(hasRoleField ? interaction.fields.getTextInputValue('role') : null);
  const note = (interaction.fields.fields.has('note') ? interaction.fields.getTextInputValue('note') : '').trim();

  const mode = guildConfig?.grant?.mode ?? 'none';
  if ((mode === 'role' || mode === 'both') && !roleId && !guildConfig?.roles?.grant) {
    throw new AppError('errors.noGrantTarget');
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const member = await interaction.guild.members
      .fetch(request.userId)
      .catch(() => interaction.guild.members.cache.get(request.userId));
    if (!member) throw new AppError('errors.memberNotFound');

    const grant = await grantUnit({
      guild: interaction.guild,
      member,
      unit,
      roleId,
      admin: interaction.user,
      guildConfig,
    });

    const updated = store.updateRequest(request.id, {
      status: 'approved',
      unit,
      note: note || null,
      reviewedBy: interaction.user.id,
      reviewedAt: new Date().toISOString(),
      grantedRoleId: grant.role?.id ?? null,
      grantedNickname: grant.nickname ?? null,
    });

    await updateReviewMessage(interaction.client, updated, guildConfig);

    const warnings = [...grant.warnings];
    try {
      const notifications = await sendGrantNotifications({
        client: interaction.client,
        guild: interaction.guild,
        guildConfig,
        user: member.user,
        admin: interaction.user,
        unit,
        reason: note,
        request: updated,
      });
      warnings.push(...notifications.warnings);
    } catch (error) {
      logger.error('Failed to deliver grant notifications', error);
    }

    const content = warnings.length
      ? t('accept.successWithWarnings', { warnings: warnings.join(' | ') })
      : t('accept.success');
    await interaction.editReply({ content });
  } catch (error) {
    await interaction.editReply({ content: t('accept.failed', { reason: errorMessage(error) }) }).catch(() => {});
  }
}

async function handleRejectModal(interaction, requestId) {
  const guildConfig = store.getGuild(interaction.guildId);
  if (!guildConfig) throw new AppError('errors.noConfig');
  assertReviewer(interaction.member, guildConfig);

  const request = loadPendingRequest(interaction, requestId);
  const reason = (interaction.fields.fields.has('reason')
    ? interaction.fields.getTextInputValue('reason')
    : ''
  ).trim();

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const updated = store.updateRequest(request.id, {
      status: 'rejected',
      note: reason || null,
      reviewedBy: interaction.user.id,
      reviewedAt: new Date().toISOString(),
    });

    await updateReviewMessage(interaction.client, updated, guildConfig);

    const user = await interaction.client.users.fetch(request.userId).catch(() => null);
    const notifications = await sendRejectNotifications({
      client: interaction.client,
      guild: interaction.guild,
      guildConfig,
      user,
      admin: interaction.user,
      reason,
      request: updated,
    });

    const warnings = [...notifications.warnings];
    const content = warnings.length
      ? t('reject.success') + `\n${warnings.join(' | ')}`
      : t('reject.success');
    await interaction.editReply({ content });
  } catch (error) {
    await interaction.editReply({ content: t('reject.failed', { reason: errorMessage(error) }) }).catch(() => {});
  }
}

module.exports = { handleAcceptModal, handleRejectModal };
