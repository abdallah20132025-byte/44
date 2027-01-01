'use strict';

const dutyService = require('../../services/dutyService');
const { rosterComponents, rosterEmbed } = require('../../utils/embeds');
const { safeEphemeral } = require('../../utils/responses');

async function handleRosterButton(interaction) {
  if (!interaction.inGuild()) {
    return safeEphemeral(interaction, { content: 'هذا الزر يعمل داخل السيرفر فقط.' });
  }

  const payload = {
    embeds: [rosterEmbed(dutyService.listActive(interaction.guildId))],
    components: rosterComponents(),
  };

  if (interaction.message) {
    return interaction.update(payload).catch(() => interaction.reply({ ...payload, ephemeral: true }));
  }
  return interaction.reply(payload);
}

module.exports = { handleRosterButton };
