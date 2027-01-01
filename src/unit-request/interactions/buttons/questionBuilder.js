'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const { IDS, LIMITS } = require('../../constants');
const { store } = require('../../database');
const { t } = require('../../lang');
const { AppError } = require('../../utils/errors');
const { assertSetupPermission } = require('../../utils/permissions');
const { safeReply, safeUpdate } = require('../../utils/responses');
const { truncate } = require('../../utils/validators');

function buildBuilderView(guildConfig) {
  const questions = Array.isArray(guildConfig?.questions) ? guildConfig.questions : [];
  const lines = questions.length
    ? questions
        .map((question, index) =>
          t('setup.questionLine', {
            index: index + 1,
            label: question?.label ?? '',
            style: question?.style === 'paragraph' ? t('common.paragraph') : t('common.short'),
            required: question?.required !== false ? t('common.required') : t('common.optional'),
          }),
        )
        .join('\n')
    : t('setup.questionsEmpty');

  const embed = new EmbedBuilder()
    .setTitle(t('setup.questionsTitle'))
    .setDescription(`${t('setup.questionsDescription')}\n\n${lines}`);

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(IDS.builder.add)
      .setStyle(ButtonStyle.Primary)
      .setLabel(t('setup.buttons.add'))
      .setDisabled(questions.length >= LIMITS.maxQuestions),
    new ButtonBuilder()
      .setCustomId(IDS.builder.clear)
      .setStyle(ButtonStyle.Danger)
      .setLabel(t('setup.buttons.clear'))
      .setDisabled(questions.length === 0),
    new ButtonBuilder()
      .setCustomId(IDS.builder.done)
      .setStyle(ButtonStyle.Secondary)
      .setLabel(t('setup.buttons.done')),
  );

  const components = [buttons];
  if (questions.length) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(IDS.builder.remove)
      .setPlaceholder(t('setup.buttons.removePlaceholder'))
      .addOptions(
        questions.map((question, index) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(truncate(question?.label || `${index + 1}`, 100))
            .setValue(String(index)),
        ),
      );
    components.push(new ActionRowBuilder().addComponents(menu));
  }

  return { embeds: [embed], components };
}

async function openBuilder(interaction) {
  assertSetupPermission(interaction.member);
  const guildConfig = store.getGuild(interaction.guildId);
  await safeReply(interaction, buildBuilderView(guildConfig));
}

async function handleAddButton(interaction) {
  assertSetupPermission(interaction.member);
  const guildConfig = store.getGuild(interaction.guildId);
  const currentQuestions = Array.isArray(guildConfig?.questions) ? guildConfig.questions : [];
  if (currentQuestions.length >= LIMITS.maxQuestions) {
    return safeReply(interaction, t('setup.questionLimit'));
  }

  const modal = new ModalBuilder()
    .setCustomId(IDS.builder.modal)
    .setTitle(truncate(t('builder.title'), LIMITS.modalTitle));

  const label = new TextInputBuilder()
    .setCustomId('label')
    .setLabel(truncate(t('builder.label'), LIMITS.questionLabel))
    .setPlaceholder(truncate(t('builder.labelPlaceholder'), LIMITS.questionPlaceholder))
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(LIMITS.questionLabel);
  const placeholder = new TextInputBuilder()
    .setCustomId('placeholder')
    .setLabel(truncate(t('builder.placeholder'), LIMITS.questionLabel))
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(LIMITS.questionPlaceholder);
  const style = new TextInputBuilder()
    .setCustomId('style')
    .setLabel(truncate(t('builder.style'), LIMITS.questionLabel))
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(20);
  const required = new TextInputBuilder()
    .setCustomId('required')
    .setLabel(truncate(t('builder.required'), LIMITS.questionLabel))
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(10);
  const unitSource = new TextInputBuilder()
    .setCustomId('unitSource')
    .setLabel(truncate(t('builder.unitSource'), LIMITS.questionLabel))
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(10);

  modal.addComponents(
    new ActionRowBuilder().addComponents(label),
    new ActionRowBuilder().addComponents(placeholder),
    new ActionRowBuilder().addComponents(style),
    new ActionRowBuilder().addComponents(required),
    new ActionRowBuilder().addComponents(unitSource),
  );

  await interaction.showModal(modal);
}

async function handleClearButton(interaction) {
  assertSetupPermission(interaction.member);
  store.updateGuild(interaction.guildId, { questions: [], grant: { unitQuestion: null } });
  await safeUpdate(interaction, buildBuilderView(store.getGuild(interaction.guildId)));
}

async function handleDoneButton(interaction) {
  assertSetupPermission(interaction.member);
  await safeUpdate(interaction, {
    content: t('setup.questionsDone'),
    embeds: [],
    components: [],
  });
}

async function handleRemoveSelect(interaction) {
  assertSetupPermission(interaction.member);
  const index = Number(interaction.values?.[0]);
  const guildConfig = store.getGuild(interaction.guildId);
  const questions = Array.isArray(guildConfig?.questions) ? [...guildConfig.questions] : [];
  if (!Number.isInteger(index) || index < 0 || index >= questions.length) {
    throw new AppError('errors.unexpected');
  }

  questions.splice(index, 1);
  const unitQuestion = guildConfig?.grant?.unitQuestion ?? null;
  let nextUnitQuestion = unitQuestion;
  if (unitQuestion) {
    if (unitQuestion - 1 === index) nextUnitQuestion = null;
    else if (unitQuestion - 1 > index) nextUnitQuestion = unitQuestion - 1;
  }

  store.updateGuild(interaction.guildId, { questions, grant: { unitQuestion: nextUnitQuestion } });
  await safeUpdate(interaction, buildBuilderView(store.getGuild(interaction.guildId)));
}

module.exports = {
  buildBuilderView,
  openBuilder,
  handleAddButton,
  handleClearButton,
  handleDoneButton,
  handleRemoveSelect,
};
