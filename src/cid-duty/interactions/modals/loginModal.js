'use strict';

const { IDS } = require('../../constants');
const dutyService = require('../../services/dutyService');
const { sendToChannel } = require('../../services/messageService');
const { refreshRoster } = require('../../services/panelService');
const { store } = require('../../storage/store');
const { errorEmbed, loginLogEmbed, successEmbed } = require('../../utils/embeds');
const { logger } = require('../../utils/logger');
const { safeEphemeral } = require('../../utils/responses');

async function handleLoginModal(interaction) {
  if (!interaction.inGuild()) {
    return safeEphemeral(interaction, { embeds: [errorEmbed('هذا النموذج يعمل داخل السيرفر فقط.')] });
  }

  const type = String(interaction.customId).slice(IDS.loginModalPrefix.length);
  const unit = interaction.fields.getTextInputValue('unit_code');
  const result = dutyService.login({
    guildId: interaction.guildId,
    userId: interaction.user.id,
    unit,
    type,
  });

  if (!result.ok) {
    const message =
      result.reason === 'already-active'
        ? 'لديك مناوبة نشطة بالفعل. سجّل الخروج أولاً.'
        : 'كود اليونت غير صالح. أدخل كوداً واضحاً ثم أعد المحاولة.';
    return safeEphemeral(interaction, { embeds: [errorEmbed(message)] });
  }

  await safeEphemeral(interaction, {
    embeds: [
      successEmbed(
        'تم تسجيل الدخول',
        `تم فتح مناوبتك بنجاح.\nاليونت: \`${result.session.unit}\`\nنوع الوحدة: **${result.session.type === 'direct' ? 'مباشرة' : 'غير مباشرة'}**\nمعرّف الجلسة: \`${result.session.id}\``,
      ),
    ],
  });

  const settings = store.getSettings(interaction.guildId);
  if (settings.loginLogChannelId) {
    await sendToChannel(interaction.client, settings.loginLogChannelId, {
      embeds: [loginLogEmbed(result.session, interaction.user, interaction.guild)],
    }).catch((error) => logger.warn('CID duty login log failed', error));
  }

  await refreshRoster(interaction.client, interaction.guildId).catch((error) =>
    logger.warn('CID duty roster refresh failed', error),
  );
}

module.exports = { handleLoginModal };
