'use strict';

const { LIMITS } = require('../../constants');
const { store } = require('../../database');
const { t } = require('../../lang');
const { AppError } = require('../../utils/errors');
const { assertSetupPermission } = require('../../utils/permissions');
const { safeReply, safeUpdate } = require('../../utils/responses');
const { truncate } = require('../../utils/validators');
const { buildBuilderView } = require('../buttons/questionBuilder');

function readField(interaction, id) {
  if (!interaction.fields.fields.has(id)) return '';
  return interaction.fields.getTextInputValue(id).trim();
}

async function handleQuestionModal(interaction) {
  assertSetupPermission(interaction.member);

  const guildConfig = store.getGuild(interaction.guildId);
  const questions = Array.isArray(guildConfig?.questions) ? [...guildConfig.questions] : [];
  if (questions.length >= LIMITS.maxQuestions) {
    return safeReply(interaction, t('setup.questionLimit'));
  }

  const label = readField(interaction, 'label');
  if (!label) throw new AppError('errors.emptyQuestion');

  const placeholder = readField(interaction, 'placeholder');
  const styleValue = readField(interaction, 'style').toLowerCase();
  const requiredValue = readField(interaction, 'required').toLowerCase();
  const unitSourceValue = readField(interaction, 'unitSource').toLowerCase();

  const style = styleValue === 'paragraph' ? 'paragraph' : 'short';
  const required = !['no', 'false', '0'].includes(requiredValue);
  const isUnitSource = ['yes', 'true', '1'].includes(unitSourceValue);

  questions.push({
    label: truncate(label, LIMITS.questionLabel),
    placeholder: placeholder ? truncate(placeholder, LIMITS.questionPlaceholder) : null,
    style,
    required,
  });

  const patch = { questions };
  if (isUnitSource) patch.grant = { unitQuestion: questions.length };
  store.updateGuild(interaction.guildId, patch);

  await safeUpdate(interaction, buildBuilderView(store.getGuild(interaction.guildId)));
}

module.exports = { handleQuestionModal };
