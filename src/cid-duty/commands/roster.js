'use strict';

const { SlashCommandBuilder } = require('discord.js');

const { store } = require('../storage/store');
const { rosterComponents, rosterEmbed } = require('../utils/embeds');
const { safeEphemeral } = require('../utils/responses');

const data = new SlashCommandBuilder()
  .setName('roster')
  .setDescription('عرض كشف الوحدات المباشرة وغير المباشرة حالياً')
  .setDMPermission(false);

async function execute(interaction) {
  if (!interaction.inGuild()) {
    return safeEphemeral(interaction, { content: 'هذا الأمر يعمل داخل السيرفر فقط.' });
  }
  return interaction.reply({
    embeds: [rosterEmbed(store.listActive(interaction.guildId))],
    components: rosterComponents(),
  });
}

module.exports = { data, execute };
