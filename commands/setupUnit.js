'use strict';

const {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');

const { LIMITS } = require('../constants');
const { store } = require('../database');
const { openBuilder } = require('../interactions/buttons/questionBuilder');
const { t } = require('../lang');
const { deletePanelImage, publishPanel, savePanelImage } = require('../services/panelService');
const { AppError } = require('../utils/errors');
const { assertSetupPermission } = require('../utils/permissions');
const { safeReply } = require('../utils/responses');
const {
  isSendableChannel,
  parseColor,
  parseEmoji,
  parseGrantMode,
  parseImagePosition,
  parseButtonStyle,
  truncate,
  validateImageUrl,
  validateTimezone,
} = require('../utils/validators');

const MODE_LABEL_KEYS = {
  role: 'commands.setup.grant.options.modeRole',
  nickname: 'commands.setup.grant.options.modeNickname',
  both: 'commands.setup.grant.options.modeBoth',
  none: 'commands.setup.grant.options.modeNone',
};

const IMAGE_POSITION_LABEL_KEYS = {
  image: 'commands.setup.panel.options.imagePositionImage',
  thumbnail: 'commands.setup.panel.options.imagePositionThumbnail',
};

const IMAGE_KIND_LABEL_KEYS = {
  file: 'setup.imageKinds.file',
  url: 'setup.imageKinds.url',
};

const data = new SlashCommandBuilder()
  .setName('setup-unit')
  .setDescription(t('commands.setup.description'))
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((subcommand) =>
    subcommand
      .setName('channels')
      .setDescription(t('commands.setup.channels.description'))
      .addChannelOption((option) =>
        option
          .setName('panel_channel')
          .setDescription(t('commands.setup.channels.options.panelChannel'))
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addChannelOption((option) =>
        option
          .setName('review_channel')
          .setDescription(t('commands.setup.channels.options.reviewChannel'))
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addChannelOption((option) =>
        option
          .setName('logs_channel')
          .setDescription(t('commands.setup.channels.options.logsChannel'))
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addRoleOption((option) =>
        option.setName('reviewer_role').setDescription(t('commands.setup.channels.options.reviewerRole')),
      )
      .addBooleanOption((option) =>
        option.setName('clear_optional').setDescription(t('commands.setup.channels.options.clearOptional')),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName('grant')
      .setDescription(t('commands.setup.grant.description'))
      .addStringOption((option) =>
        option
          .setName('mode')
          .setDescription(t('commands.setup.grant.options.mode'))
          .setRequired(true)
          .addChoices(
            { name: t('commands.setup.grant.options.modeRole'), value: 'role' },
            { name: t('commands.setup.grant.options.modeNickname'), value: 'nickname' },
            { name: t('commands.setup.grant.options.modeBoth'), value: 'both' },
            { name: t('commands.setup.grant.options.modeNone'), value: 'none' },
          ),
      )
      .addRoleOption((option) =>
        option.setName('role').setDescription(t('commands.setup.grant.options.role')),
      )
      .addStringOption((option) =>
        option
          .setName('nickname_format')
          .setDescription(t('commands.setup.grant.options.nicknameFormat'))
          .setMaxLength(100),
      )
      .addIntegerOption((option) =>
        option
          .setName('unit_question')
          .setDescription(t('commands.setup.grant.options.unitQuestion'))
          .setMinValue(1)
          .setMaxValue(LIMITS.maxQuestions),
      )
      .addBooleanOption((option) =>
        option.setName('clear_role').setDescription(t('commands.setup.grant.options.clearRole')),
      )
      .addBooleanOption((option) =>
        option.setName('clear_unit_question').setDescription(t('commands.setup.grant.options.clearUnitQuestion')),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName('panel')
      .setDescription(t('commands.setup.panel.description'))
      .addStringOption((option) =>
        option
          .setName('title')
          .setDescription(t('commands.setup.panel.options.title'))
          .setMaxLength(LIMITS.embedTitle),
      )
      .addStringOption((option) =>
        option
          .setName('description')
          .setDescription(t('commands.setup.panel.options.description'))
          .setMaxLength(LIMITS.embedDescription),
      )
      .addStringOption((option) =>
        option.setName('color').setDescription(t('commands.setup.panel.options.color')).setMaxLength(9),
      )
      .addStringOption((option) =>
        option
          .setName('footer')
          .setDescription(t('commands.setup.panel.options.footer'))
          .setMaxLength(LIMITS.footer),
      )
      .addStringOption((option) =>
        option
          .setName('button_label')
          .setDescription(t('commands.setup.panel.options.buttonLabel'))
          .setMaxLength(LIMITS.buttonLabel),
      )
      .addStringOption((option) =>
        option
          .setName('button_emoji')
          .setDescription(t('commands.setup.panel.options.buttonEmoji'))
          .setMaxLength(100),
      )
      .addStringOption((option) =>
        option
          .setName('button_style')
          .setDescription(t('commands.setup.panel.options.buttonStyle'))
          .addChoices(
            { name: t('commands.setup.panel.options.buttonStylePrimary'), value: 'primary' },
            { name: t('commands.setup.panel.options.buttonStyleSecondary'), value: 'secondary' },
            { name: t('commands.setup.panel.options.buttonStyleSuccess'), value: 'success' },
            { name: t('commands.setup.panel.options.buttonStyleDanger'), value: 'danger' },
          ),
      )
      .addAttachmentOption((option) =>
        option.setName('image').setDescription(t('commands.setup.panel.options.image')),
      )
      .addStringOption((option) =>
        option
          .setName('image_url')
          .setDescription(t('commands.setup.panel.options.imageUrl'))
          .setMaxLength(2048),
      )
      .addStringOption((option) =>
        option
          .setName('image_position')
          .setDescription(t('commands.setup.panel.options.imagePosition'))
          .addChoices(
            { name: t('commands.setup.panel.options.imagePositionImage'), value: 'image' },
            { name: t('commands.setup.panel.options.imagePositionThumbnail'), value: 'thumbnail' },
          ),
      )
      .addStringOption((option) =>
        option
          .setName('modal_title')
          .setDescription(t('commands.setup.panel.options.modalTitle'))
          .setMaxLength(LIMITS.modalTitle),
      )
      .addBooleanOption((option) =>
        option.setName('remove_image').setDescription(t('commands.setup.panel.options.removeImage')),
      )
      .addBooleanOption((option) =>
        option.setName('publish').setDescription(t('commands.setup.panel.options.publish')),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand.setName('questions').setDescription(t('commands.setup.questions.description')),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName('log')
      .setDescription(t('commands.setup.log.description'))
      .addStringOption((option) =>
        option
          .setName('title')
          .setDescription(t('commands.setup.log.options.title'))
          .setMaxLength(LIMITS.embedTitle),
      )
      .addStringOption((option) =>
        option.setName('color').setDescription(t('commands.setup.log.options.color')).setMaxLength(9),
      )
      .addStringOption((option) =>
        option
          .setName('template')
          .setDescription(t('commands.setup.log.options.template'))
          .setMaxLength(LIMITS.logTemplate),
      )
      .addStringOption((option) =>
        option
          .setName('reject_template')
          .setDescription(t('commands.setup.log.options.rejectTemplate'))
          .setMaxLength(LIMITS.logTemplate),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName('dm')
      .setDescription(t('commands.setup.dm.description'))
      .addStringOption((option) =>
        option
          .setName('grant_message')
          .setDescription(t('commands.setup.dm.options.grantMessage'))
          .setMaxLength(LIMITS.dmTemplate),
      )
      .addStringOption((option) =>
        option
          .setName('reject_message')
          .setDescription(t('commands.setup.dm.options.rejectMessage'))
          .setMaxLength(LIMITS.dmTemplate),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName('timezone')
      .setDescription(t('commands.setup.timezone.description'))
      .addStringOption((option) =>
        option
          .setName('timezone')
          .setDescription(t('commands.setup.timezone.options.timezone'))
          .setRequired(true),
      ),
  )
  .addSubcommand((subcommand) => subcommand.setName('view').setDescription(t('commands.setup.view.description')))
  .addSubcommand((subcommand) =>
    subcommand.setName('publish').setDescription(t('commands.setup.publish.description')),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName('reset')
      .setDescription(t('commands.setup.reset.description'))
      .addBooleanOption((option) =>
        option
          .setName('confirm')
          .setDescription(t('commands.setup.reset.options.confirm'))
          .setRequired(true),
      ),
  );

function channelText(channelId) {
  return channelId ? `<#${channelId}>` : t('common.unset');
}

function roleText(roleId) {
  return roleId ? `<@&${roleId}>` : t('common.unset');
}

function buildConfigView(guildConfig) {
  const settings = guildConfig ?? {};
  const embed = new EmbedBuilder().setTitle(t('setup.viewTitle'));
  if (typeof settings.panel?.color === 'number') embed.setColor(settings.panel.color);

  const mode = settings.grant?.mode;
  const modeText = mode ? t(MODE_LABEL_KEYS[mode] ?? 'common.unset') : t('common.unset');

  embed.addFields(
    { name: t('setup.fields.panelChannel'), value: channelText(settings.channels?.panel), inline: true },
    { name: t('setup.fields.reviewChannel'), value: channelText(settings.channels?.review), inline: true },
    { name: t('setup.fields.logsChannel'), value: channelText(settings.channels?.logs), inline: true },
    { name: t('setup.fields.reviewerRole'), value: roleText(settings.roles?.reviewer), inline: true },
    { name: t('setup.fields.grantRole'), value: roleText(settings.roles?.grant), inline: true },
    { name: t('setup.fields.grantMode'), value: modeText, inline: true },
    { name: t('setup.fields.nicknameFormat'), value: settings.grant?.nicknameFormat || t('common.unset'), inline: true },
    {
      name: t('setup.fields.unitQuestion'),
      value: settings.grant?.unitQuestion ? String(settings.grant.unitQuestion) : t('common.unset'),
      inline: true,
    },
    { name: t('setup.fields.timezone'), value: settings.timezone || t('common.unset'), inline: true },
  );

  const validQuestions = (Array.isArray(settings.questions) ? settings.questions : []).filter(
    (question) => question && typeof question === 'object',
  );
  const questionsText = validQuestions.length
    ? validQuestions
        .map((question, index) => {
          const marker =
            settings.grant?.unitQuestion === index + 1 ? ` ${t('setup.unitQuestionMarker')}` : '';
          return `${index + 1}. ${question.label ?? ''}${marker}`;
        })
        .join('\n')
    : t('common.unset');
  embed.addFields({ name: t('setup.fields.questions'), value: truncate(questionsText, LIMITS.embedFieldValue) });

  const image = settings.panel?.image;
  const imageText = image
    ? `${t(IMAGE_POSITION_LABEL_KEYS[image.position] ?? 'common.unset')}: ${t(IMAGE_KIND_LABEL_KEYS[image.kind] ?? 'common.unset')}`
    : null;
  const panelParts = [
    settings.panel?.title,
    settings.panel?.description,
    settings.panel?.footer,
    settings.panel?.buttonLabel,
    settings.panel?.buttonEmoji,
    settings.panel?.modalTitle,
    imageText,
  ].filter(Boolean);
  embed.addFields({
    name: t('setup.fields.panel'),
    value: truncate(panelParts.length ? panelParts.join('\n') : t('common.unset'), LIMITS.embedFieldValue),
  });

  embed.addFields(
    {
      name: t('setup.fields.logTemplate'),
      value: settings.templates?.log ? t('common.enabled') : t('common.unset'),
      inline: true,
    },
    {
      name: t('setup.fields.grantDm'),
      value: settings.templates?.dm ? t('common.enabled') : t('common.unset'),
      inline: true,
    },
    {
      name: t('setup.fields.rejectDm'),
      value: settings.templates?.rejectDm ? t('common.enabled') : t('common.unset'),
      inline: true,
    },
    {
      name: t('setup.fields.rejectLog'),
      value: settings.templates?.rejectLog ? t('common.enabled') : t('common.unset'),
      inline: true,
    },
  );

  const warnings = [];
  if (!settings.channels?.panel) warnings.push(t('setup.warnings.noPanelChannel'));
  if (!settings.channels?.review) warnings.push(t('setup.warnings.noReviewChannel'));
  if (!settings.channels?.logs) warnings.push(t('setup.warnings.noLogsChannel'));
  if (!settings.templates?.log) warnings.push(t('setup.warnings.noLogTemplate'));
  if (!settings.templates?.dm) warnings.push(t('setup.warnings.noDmTemplate'));
  if (!settings.templates?.rejectDm) warnings.push(t('setup.warnings.noRejectDm'));
  if (!validQuestions.length) warnings.push(t('setup.warnings.noQuestions'));
  if (!settings.grant?.mode || settings.grant.mode === 'none') warnings.push(t('setup.warnings.noGrant'));
  if (!settings.roles?.reviewer) warnings.push(t('setup.warnings.noReviewerRole'));
  if (!settings.panel?.title && !settings.panel?.description && !settings.panel?.image) {
    warnings.push(t('setup.warnings.noPanelContent'));
  }
  if (!settings.panel?.buttonLabel && !settings.panel?.buttonEmoji) warnings.push(t('setup.warnings.noButton'));
  if (!settings.panel?.modalTitle && !settings.panel?.title) warnings.push(t('setup.warnings.noModalTitle'));
  if (warnings.length) {
    embed.addFields({
      name: t('setup.fields.warnings'),
      value: truncate(warnings.join('\n'), LIMITS.embedFieldValue),
    });
  }

  return embed;
}

async function handleChannels(interaction) {
  const panelChannel = interaction.options.getChannel('panel_channel');
  const reviewChannel = interaction.options.getChannel('review_channel');
  const logsChannel = interaction.options.getChannel('logs_channel');
  const reviewerRole = interaction.options.getRole('reviewer_role');
  const clearOptional = interaction.options.getBoolean('clear_optional') ?? false;

  for (const channel of [panelChannel, reviewChannel, logsChannel]) {
    if (channel && !isSendableChannel(channel)) throw new AppError('errors.channelNotText');
  }

  const patch = { channels: {}, roles: {} };
  if (panelChannel) patch.channels.panel = panelChannel.id;
  if (reviewChannel) patch.channels.review = reviewChannel.id;
  if (logsChannel) patch.channels.logs = logsChannel.id;
  if (reviewerRole) patch.roles.reviewer = reviewerRole.id;
  if (clearOptional) {
    patch.channels.logs = null;
    patch.roles.reviewer = null;
  }

  store.updateGuild(interaction.guildId, patch);
  await safeReply(interaction, t('setup.channelsSaved'));
}

async function handleGrant(interaction) {
  const mode = parseGrantMode(interaction.options.getString('mode', true));
  const role = interaction.options.getRole('role');
  const nicknameFormat = interaction.options.getString('nickname_format');
  const unitQuestion = interaction.options.getInteger('unit_question');
  const clearRole = interaction.options.getBoolean('clear_role') ?? false;
  const clearUnitQuestion = interaction.options.getBoolean('clear_unit_question') ?? false;

  const patch = { grant: { mode } };
  if (role) patch.roles = { grant: role.id };
  if (clearRole) patch.roles = { grant: null };
  if (nicknameFormat !== null) patch.grant.nicknameFormat = nicknameFormat.trim() || null;
  if (unitQuestion !== null) patch.grant.unitQuestion = unitQuestion;
  if (clearUnitQuestion) patch.grant.unitQuestion = null;

  store.updateGuild(interaction.guildId, patch);
  await safeReply(interaction, t('setup.grantSaved'));
}

async function handlePanel(interaction) {
  const title = interaction.options.getString('title');
  const description = interaction.options.getString('description');
  const colorRaw = interaction.options.getString('color');
  const footer = interaction.options.getString('footer');
  const buttonLabel = interaction.options.getString('button_label');
  const buttonEmojiRaw = interaction.options.getString('button_emoji');
  const buttonStyleRaw = interaction.options.getString('button_style');
  const attachment = interaction.options.getAttachment('image');
  const imageUrl = interaction.options.getString('image_url');
  const imagePositionRaw = interaction.options.getString('image_position');
  const modalTitle = interaction.options.getString('modal_title');
  const removeImage = interaction.options.getBoolean('remove_image') ?? false;
  const publish = interaction.options.getBoolean('publish') ?? false;

  if (removeImage && (attachment || imageUrl)) throw new AppError('errors.bothImages');
  if (attachment && imageUrl) throw new AppError('errors.bothImages');

  const color = colorRaw !== null ? parseColor(colorRaw) : undefined;
  if (buttonEmojiRaw !== null) parseEmoji(buttonEmojiRaw);
  const buttonStyle = buttonStyleRaw !== null ? parseButtonStyle(buttonStyleRaw) : undefined;

  const position = parseImagePosition(imagePositionRaw);
  const patch = { panel: {} };

  if (title !== null) patch.panel.title = title.trim() || null;
  if (description !== null) patch.panel.description = description.trim() || null;
  if (color !== undefined) patch.panel.color = color;
  if (footer !== null) patch.panel.footer = footer.trim() || null;
  if (buttonLabel !== null) patch.panel.buttonLabel = buttonLabel.trim() || null;
  if (buttonEmojiRaw !== null) patch.panel.buttonEmoji = buttonEmojiRaw.trim() || null;
  if (buttonStyle !== undefined) patch.panel.buttonStyle = buttonStyle;
  if (modalTitle !== null) patch.panel.modalTitle = modalTitle.trim() || null;

  let imageSaved = false;
  if (removeImage) {
    await deletePanelImage(interaction.guildId);
    patch.panel.image = null;
  } else if (attachment) {
    const filename = await savePanelImage(interaction.guildId, attachment);
    patch.panel.image = { kind: 'file', value: filename, position };
    imageSaved = true;
  } else if (imageUrl) {
    const validatedUrl = await validateImageUrl(imageUrl);
    await deletePanelImage(interaction.guildId);
    patch.panel.image = { kind: 'url', value: validatedUrl, position };
  } else if (imagePositionRaw !== null) {
    const existingImage = store.getGuild(interaction.guildId)?.panel?.image;
    if (existingImage) patch.panel.image = { ...existingImage, position };
  }

  store.updateGuild(interaction.guildId, patch);

  const lines = [t('setup.panelSaved')];
  if (imageSaved) lines.push(t('setup.imageSaved'));
  if (removeImage) lines.push(t('setup.imageRemoved'));

  if (publish) {
    const message = await publishPanel(interaction.client, interaction.guildId, store.getGuild(interaction.guildId));
    lines.push(t('setup.published', { channel: `<#${message.channelId}>` }));
  }

  await safeReply(interaction, lines.join('\n'));
}

async function handleLog(interaction) {
  const title = interaction.options.getString('title');
  const colorRaw = interaction.options.getString('color');
  const template = interaction.options.getString('template');
  const rejectTemplate = interaction.options.getString('reject_template');

  const patch = { templates: {} };
  if (title !== null) patch.templates.logTitle = title.trim() || null;
  if (colorRaw !== null) patch.templates.logColor = parseColor(colorRaw);
  if (template !== null) patch.templates.log = template.trim() || null;
  if (rejectTemplate !== null) patch.templates.rejectLog = rejectTemplate.trim() || null;

  store.updateGuild(interaction.guildId, patch);
  await safeReply(interaction, t('setup.templatesSaved'));
}

async function handleDm(interaction) {
  const grantMessage = interaction.options.getString('grant_message');
  const rejectMessage = interaction.options.getString('reject_message');

  const patch = { templates: {} };
  if (grantMessage !== null) patch.templates.dm = grantMessage.trim() || null;
  if (rejectMessage !== null) patch.templates.rejectDm = rejectMessage.trim() || null;

  store.updateGuild(interaction.guildId, patch);
  await safeReply(interaction, t('setup.templatesSaved'));
}

async function handleTimezone(interaction) {
  const timezone = validateTimezone(interaction.options.getString('timezone', true));
  store.updateGuild(interaction.guildId, { timezone });
  await safeReply(interaction, t('setup.timezoneSaved', { timezone }));
}

async function handleView(interaction) {
  const guildConfig = store.getGuild(interaction.guildId);
  await safeReply(interaction, { embeds: [buildConfigView(guildConfig)] });
}

async function handlePublish(interaction) {
  const guildConfig = store.getGuild(interaction.guildId);
  if (!guildConfig) throw new AppError('errors.noConfig');
  const message = await publishPanel(interaction.client, interaction.guildId, guildConfig);
  await safeReply(interaction, t('setup.published', { channel: `<#${message.channelId}>` }));
}

async function handleReset(interaction) {
  const confirm = interaction.options.getBoolean('confirm', true);
  if (!confirm) throw new AppError('errors.resetConfirm');
  await deletePanelImage(interaction.guildId);
  store.deleteGuildRequests(interaction.guildId);
  store.deleteGuild(interaction.guildId);
  await safeReply(interaction, t('setup.resetDone'));
}

async function execute(interaction) {
  if (!interaction.guild) throw new AppError('errors.guildOnly');
  assertSetupPermission(interaction.member);

  const subcommand = interaction.options.getSubcommand();
  switch (subcommand) {
    case 'channels':
      return handleChannels(interaction);
    case 'grant':
      return handleGrant(interaction);
    case 'panel':
      return handlePanel(interaction);
    case 'questions':
      return openBuilder(interaction);
    case 'log':
      return handleLog(interaction);
    case 'dm':
      return handleDm(interaction);
    case 'timezone':
      return handleTimezone(interaction);
    case 'view':
      return handleView(interaction);
    case 'publish':
      return handlePublish(interaction);
    case 'reset':
      return handleReset(interaction);
    default:
      throw new AppError('errors.unknownSubcommand');
  }
}

module.exports = { data, execute, buildConfigView };
