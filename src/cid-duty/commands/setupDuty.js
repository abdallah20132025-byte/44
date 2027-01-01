'use strict';

const {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');

const { store } = require('../storage/store');
const { publishPanel, refreshRoster } = require('../services/panelService');
const { errorEmbed, setupViewEmbed, successEmbed } = require('../utils/embeds');
const { requireAdministrator } = require('../utils/permissions');
const { safeEphemeral } = require('../utils/responses');

const data = new SlashCommandBuilder()
  .setName('setup-duty')
  .setDescription('إعداد نظام مناوبات قطاع التحقيقات الجنائية')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addSubcommand((subcommand) =>
    subcommand
      .setName('channels')
      .setDescription('تحديد رومات البانل واللوقات والكشف')
      .addChannelOption((option) =>
        option
          .setName('panel_channel')
          .setDescription('روم نشر بانل المناوبات')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addChannelOption((option) =>
        option
          .setName('login_logs')
          .setDescription('روم سجل تسجيل الدخول')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addChannelOption((option) =>
        option
          .setName('logout_logs')
          .setDescription('روم سجل تسجيل الخروج')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addChannelOption((option) =>
        option
          .setName('roster_channel')
          .setDescription('روم كشف الوحدات المحدث تلقائياً')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      )
      .addBooleanOption((option) =>
        option.setName('clear_optional').setDescription('مسح لوقات الدخول والخروج وروم الكشف'),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand.setName('publish').setDescription('نشر أو تحديث بانل المناوبات والكشف'),
  )
  .addSubcommand((subcommand) =>
    subcommand.setName('view').setDescription('عرض إعدادات نظام المناوبات الحالية'),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName('reset')
      .setDescription('حذف إعدادات النظام والجلسات المسجلة لهذا السيرفر')
      .addBooleanOption((option) =>
        option.setName('confirm').setDescription('تأكيد الحذف الكامل').setRequired(true),
      ),
  );

async function handleChannels(interaction) {
  const guildId = interaction.guildId;
  const current = store.getSettings(guildId);
  const patch = {};
  const panelChannel = interaction.options.getChannel('panel_channel');
  const loginLogs = interaction.options.getChannel('login_logs');
  const logoutLogs = interaction.options.getChannel('logout_logs');
  const rosterChannel = interaction.options.getChannel('roster_channel');
  const clearOptional = interaction.options.getBoolean('clear_optional');

  if (panelChannel) {
    patch.panelChannelId = panelChannel.id;
    if (panelChannel.id !== current.panelChannelId) patch.panelMessageId = null;
  }
  if (loginLogs) patch.loginLogChannelId = loginLogs.id;
  if (logoutLogs) patch.logoutLogChannelId = logoutLogs.id;
  if (rosterChannel) {
    patch.rosterChannelId = rosterChannel.id;
    if (rosterChannel.id !== current.rosterChannelId) patch.rosterMessageId = null;
  }
  if (clearOptional) {
    patch.loginLogChannelId = null;
    patch.logoutLogChannelId = null;
    patch.rosterChannelId = null;
    patch.rosterMessageId = null;
  }

  if (!Object.keys(patch).length) {
    const settings = store.getSettings(guildId);
    return safeEphemeral(interaction, {
      embeds: [setupViewEmbed(settings, store.listActive(guildId).length)],
    });
  }

  const settings = store.updateSettings(guildId, patch);
  return safeEphemeral(interaction, {
    embeds: [setupViewEmbed(settings, store.listActive(guildId).length)],
  });
}

async function handlePublish(interaction) {
  const settings = store.getSettings(interaction.guildId);
  if (!settings.panelChannelId) {
    return safeEphemeral(interaction, {
      embeds: [errorEmbed('حدد روم البانل أولاً عبر /setup-duty channels.')],
    });
  }

  const panel = await publishPanel(interaction.client, interaction.guildId);
  if (!panel.published) {
    return safeEphemeral(interaction, {
      embeds: [errorEmbed('تعذر نشر البانل. تحقق من صلاحيات البوت في الروم.')],
    });
  }

  let rosterText = 'لم يتم تحديد روم كشف، لذلك لن يتم تحديث كشف تلقائي.';
  if (settings.rosterChannelId) {
    const roster = await refreshRoster(interaction.client, interaction.guildId);
    rosterText = roster.updated ? 'تم تحديث كشف الوحدات أيضاً.' : 'تعذر تحديث كشف الوحدات.';
  }

  return safeEphemeral(interaction, {
    embeds: [successEmbed('تم نشر البانل', `${rosterText}\nالبانل متاح الآن في <#${settings.panelChannelId}>.`)],
  });
}

async function execute(interaction) {
  if (!interaction.inGuild()) {
    return safeEphemeral(interaction, { embeds: [errorEmbed('هذا الأمر يعمل داخل السيرفر فقط.')] });
  }
  if (!(await requireAdministrator(interaction))) return;

  const subcommand = interaction.options.getSubcommand();
  if (subcommand === 'channels') return handleChannels(interaction);
  if (subcommand === 'publish') return handlePublish(interaction);
  if (subcommand === 'view') {
    return safeEphemeral(interaction, {
      embeds: [setupViewEmbed(store.getSettings(interaction.guildId), store.listActive(interaction.guildId).length)],
    });
  }
  if (subcommand === 'reset') {
    if (!interaction.options.getBoolean('confirm')) {
      return safeEphemeral(interaction, { embeds: [errorEmbed('يجب تأكيد الحذف عبر خيار confirm.')] });
    }
    store.resetGuild(interaction.guildId);
    return safeEphemeral(interaction, {
      embeds: [successEmbed('تم تصفير النظام', 'تم حذف الإعدادات والجلسات النشطة والسجل لهذا السيرفر.')],
    });
  }
  return safeEphemeral(interaction, { embeds: [errorEmbed('أمر غير معروف.')] });
}

module.exports = { data, execute };
