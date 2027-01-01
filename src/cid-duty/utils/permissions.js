'use strict';

const { PermissionFlagsBits } = require('discord.js');

const { errorEmbed } = require('./embeds');

function isAdministrator(member) {
  const permissions = member?.permissions;
  return Boolean(
    permissions?.has?.(PermissionFlagsBits.Administrator) ||
      permissions?.has?.(PermissionFlagsBits.ManageGuild),
  );
}

async function requireAdministrator(interaction) {
  if (isAdministrator(interaction.member)) return true;
  const reply = { embeds: [errorEmbed('هذا الأمر مخصص لإدارة السيرفر فقط.')], ephemeral: true };
  if (interaction.deferred || interaction.replied) await interaction.editReply(reply).catch(() => {});
  else await interaction.reply(reply).catch(() => {});
  return false;
}

module.exports = { isAdministrator, requireAdministrator };
