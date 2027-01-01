'use strict';

async function safeReply(interaction, payload) {
  try {
    if (interaction.deferred || interaction.replied) return await interaction.editReply(payload);
    return await interaction.reply(payload);
  } catch (error) {
    return null;
  }
}

async function safeEphemeral(interaction, payload) {
  return safeReply(interaction, { ...payload, ephemeral: true });
}

module.exports = { safeReply, safeEphemeral };
