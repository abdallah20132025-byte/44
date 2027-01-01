'use strict';

const {
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const { IDS, UNIT_TYPES } = require('../../constants');
const dutyService = require('../../services/dutyService');
const { sendDirectMessage, sendToChannel } = require('../../services/messageService');
const { refreshRoster } = require('../../services/panelService');
const { store } = require('../../storage/store');
const { dmReportEmbed, errorEmbed, loginLogEmbed, logoutLogEmbed, successEmbed } = require('../../utils/embeds');
const { logger } = require('../../utils/logger');
const { safeEphemeral } = require('../../utils/responses');

async function showLoginModal(interaction, type) {
  const active = dutyService.getActive(interaction.guildId, interaction.user.id);
  if (active) {
    return safeEphemeral(interaction, {
      embeds: [
        errorEmbed(
          `لديك مناوبة نشطة بالفعل منذ <t:${Math.floor(active.startedAtMs / 1000)}:R>. سجّل الخروج أولاً.`,
        ),
      ],
    });
  }

  const typeInfo = UNIT_TYPES[type];
  const modal = new ModalBuilder()
    .setCustomId(`${IDS.loginModalPrefix}${type}`)
    .setTitle(`تسجيل دخول — ${typeInfo.title}`)
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('unit_code')
          .setLabel('كود اليونت / الوحدة')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100)
          .setPlaceholder('أدخل كود اليونت الرسمي'),
      ),
    );

  return interaction.showModal(modal);
}

async function handleLogout(interaction) {
  const result = dutyService.logout({
    guildId: interaction.guildId,
    userId: interaction.user.id,
  });

  if (!result.ok) {
    return safeEphemeral(interaction, {
      embeds: [errorEmbed('لا توجد لديك مناوبة نشطة لتسجيل الخروج منها.')],
    });
  }

  await safeEphemeral(interaction, {
    embeds: [
      successEmbed(
        'تم تسجيل الخروج',
        `تم إغلاق مناوبتك بنجاح.\nالمدة: **${result.durationText}**\nمعرّف الجلسة: \`${result.record.id}\``,
      ),
    ],
  });

  const settings = store.getSettings(interaction.guildId);
  let warning = null;
  const dm = await sendDirectMessage(interaction.user, {
    embeds: [dmReportEmbed(result.record, interaction.user, interaction.guild)],
  });
  if (!dm.sent) {
    warning =
      dm.reason === 'closed'
        ? 'تعذر إرسال تقرير المناوبة إلى الخاص لأن رسائل الخاص مغلقة.'
        : 'تعذر إرسال تقرير المناوبة إلى الخاص.';
  }

  if (settings.logoutLogChannelId) {
    await sendToChannel(interaction.client, settings.logoutLogChannelId, {
      embeds: [logoutLogEmbed(result.record, interaction.user, interaction.guild, warning)],
    }).catch((error) => logger.warn('CID duty logout log failed', error));
  }

  await refreshRoster(interaction.client, interaction.guildId).catch((error) =>
    logger.warn('CID duty roster refresh failed', error),
  );
}

async function handlePanelButton(interaction) {
  if (!interaction.inGuild()) {
    return safeEphemeral(interaction, { embeds: [errorEmbed('هذه اللوحة تعمل داخل السيرفر فقط.')] });
  }

  if (interaction.customId === IDS.panelLoginDirect) return showLoginModal(interaction, 'direct');
  if (interaction.customId === IDS.panelLoginIndirect) return showLoginModal(interaction, 'indirect');
  if (interaction.customId === IDS.panelLogout) return handleLogout(interaction);
  return null;
}

module.exports = { handlePanelButton, showLoginModal, handleLogout };
