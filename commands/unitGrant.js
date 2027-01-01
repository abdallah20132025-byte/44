'use strict';

const {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');

const { store } = require('../database');
const { t } = require('../lang');
const { grantUnit } = require('../services/grantService');
const { sendGrantNotifications } = require('../services/notificationService');
const { AppError } = require('../utils/errors');
const { logger } = require('../utils/logger');
const { assertReviewer } = require('../utils/permissions');
const { errorMessage } = require('../utils/responses');
const { validateUnit } = require('../utils/validators');

const data = new SlashCommandBuilder()
  .setName('unit-grant')
  .setDescription(t('commands.grant.description'))
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addUserOption((option) =>
    option.setName('user').setDescription(t('commands.grant.options.user')).setRequired(true),
  )
  .addStringOption((option) =>
    option
      .setName('unit')
      .setDescription(t('commands.grant.options.unit'))
      .setRequired(true)
      .setMaxLength(200),
  )
  .addRoleOption((option) => option.setName('role').setDescription(t('commands.grant.options.role')))
  .addStringOption((option) =>
    option.setName('note').setDescription(t('commands.grant.options.note')).setMaxLength(500),
  );

async function execute(interaction) {
  if (!interaction.guild) throw new AppError('errors.guildOnly');

  const guildConfig = store.getGuild(interaction.guildId);
  if (!guildConfig) throw new AppError('errors.noConfig');
  assertReviewer(interaction.member, guildConfig);

  if (guildConfig.channels?.review && interaction.channelId !== guildConfig.channels.review) {
    throw new AppError('errors.notReviewChannel');
  }

  const user = interaction.options.getUser('user', true);
  const unit = validateUnit(interaction.options.getString('unit', true));
  const role = interaction.options.getRole('role');
  const note = (interaction.options.getString('note') ?? '').trim();

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const member = await interaction.guild.members
      .fetch(user.id)
      .catch(() => interaction.guild.members.cache.get(user.id));
    if (!member) throw new AppError('errors.memberNotFound');

    const grant = await grantUnit({
      guild: interaction.guild,
      member,
      unit,
      roleId: role?.id ?? null,
      admin: interaction.user,
      guildConfig,
    });

    let notifications = { warnings: [] };
    try {
      notifications = await sendGrantNotifications({
        client: interaction.client,
        guild: interaction.guild,
        guildConfig,
        user: member.user,
        admin: interaction.user,
        unit,
        reason: note,
        request: null,
      });
    } catch (error) {
      logger.error('Failed to deliver grant notifications', error);
    }

    const warnings = [...grant.warnings, ...notifications.warnings];
    const content = warnings.length
      ? t('grant.successWithWarnings', { warnings: warnings.join(' | ') })
      : t('grant.success', { user: `<@${member.id}>` });

    await interaction.editReply({ content });
  } catch (error) {
    await interaction.editReply({ content: t('grant.failed', { reason: errorMessage(error) }) }).catch(() => {});
  }
}

module.exports = { data, execute };
