'use strict';

const { MessageFlags } = require('discord.js');

const { store } = require('../../database');
const { t } = require('../../lang');
const { AppError } = require('../../utils/errors');
const { errorMessage } = require('../../utils/responses');
const { createRequest, questionsWithKeys } = require('../../services/requestService');

async function handleRequestModal(interaction) {
  if (!interaction.guild) throw new AppError('errors.guildOnly');

  const guildConfig = store.getGuild(interaction.guildId);
  if (!guildConfig) throw new AppError('errors.noConfig');

  const questions = questionsWithKeys(guildConfig);
  if (!questions.length) throw new AppError('errors.noQuestions');

  const answers = {};
  for (const question of questions) {
    answers[question.key] = interaction.fields.fields.has(question.key)
      ? interaction.fields.getTextInputValue(question.key) ?? ''
      : '';
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => interaction.member);
    if (!member) throw new AppError('errors.memberNotFound');
    await createRequest({
      client: interaction.client,
      guild: interaction.guild,
      member,
      answers,
      guildConfig,
    });
    await interaction.editReply({ content: t('request.submitted') });
  } catch (error) {
    await interaction.editReply({ content: t('request.submitFailed', { reason: errorMessage(error) }) });
  }
}

module.exports = { handleRequestModal };
