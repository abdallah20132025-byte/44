'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const { IDS, LIMITS } = require('../constants');
const { t } = require('../lang');
const { AppError } = require('./errors');
const { parseEmoji, truncate } = require('./validators');

const BUTTON_STYLE_MAP = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
};

function buildPanelButton(guildConfig) {
  const panel = guildConfig?.panel ?? {};
  const button = new ButtonBuilder()
    .setCustomId(IDS.requestButton)
    .setStyle(BUTTON_STYLE_MAP[panel.buttonStyle] ?? ButtonStyle.Primary);

  const emoji = parseEmoji(panel.buttonEmoji);
  if (panel.buttonLabel) button.setLabel(truncate(panel.buttonLabel, LIMITS.buttonLabel));
  if (emoji) button.setEmoji(emoji);
  if (!panel.buttonLabel && !emoji) throw new AppError('errors.emptyButton');
  return button;
}

function buildPanelRow(guildConfig) {
  return new ActionRowBuilder().addComponents(buildPanelButton(guildConfig));
}

function buildReviewRow(request) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${IDS.acceptButtonPrefix}${request.id}`)
      .setStyle(ButtonStyle.Success)
      .setLabel(t('request.buttons.accept')),
    new ButtonBuilder()
      .setCustomId(`${IDS.rejectButtonPrefix}${request.id}`)
      .setStyle(ButtonStyle.Danger)
      .setLabel(t('request.buttons.reject')),
  );
}

module.exports = { buildPanelButton, buildPanelRow, buildReviewRow };
