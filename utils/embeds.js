'use strict';

const { EmbedBuilder } = require('discord.js');

const { config } = require('../config');
const { LIMITS } = require('../constants');
const { t } = require('../lang');
const { formatDateTime } = require('./datetime');
const { applyPlaceholders } = require('./placeholders');
const { truncate } = require('./validators');

function buildPanelEmbed(guildConfig) {
  const panel = guildConfig?.panel ?? {};
  const embed = new EmbedBuilder();

  if (panel.title) embed.setTitle(truncate(panel.title, LIMITS.embedTitle));
  if (panel.description) embed.setDescription(truncate(panel.description, LIMITS.embedDescription));
  if (typeof panel.color === 'number') embed.setColor(panel.color);
  if (panel.footer) embed.setFooter({ text: truncate(panel.footer, LIMITS.footer) });

  const image = panel.image;
  if (image?.value) {
    const url = image.kind === 'file' ? `attachment://${image.value}` : image.value;
    if (image.position === 'thumbnail') embed.setThumbnail(url);
    else embed.setImage(url);
  }

  return embed;
}

function statusLabel(status) {
  if (status === 'approved') return t('request.statusApproved');
  if (status === 'rejected') return t('request.statusRejected');
  return t('request.statusPending');
}

function buildReviewEmbed(request, guildConfig) {
  const submitted = formatDateTime(new Date(request.createdAt), {
    timeZone: guildConfig?.timezone,
    locale: config.dateLocale,
  });

  const embed = new EmbedBuilder()
    .setTitle(t('request.reviewTitle'))
    .setDescription(t('request.reviewDescription', { user: `<@${request.userId}>` }))
    .addFields(
      { name: t('request.requester'), value: `<@${request.userId}>`, inline: true },
      { name: t('request.submittedAt'), value: `${submitted.date} ${submitted.time}`, inline: true },
      { name: t('request.status'), value: statusLabel(request.status), inline: true },
    );

  for (const question of Array.isArray(request.questions) ? request.questions : []) {
    if (!question || typeof question !== 'object') continue;
    const answer = request.answers?.[question.key] || t('review.emptyAnswer');
    const fieldName = truncate(question.label ?? '', LIMITS.embedFieldName) || t('common.unset');
    embed.addFields({
      name: fieldName,
      value: truncate(answer, LIMITS.reviewAnswer),
      inline: false,
    });
  }

  if (request.unit) {
    embed.addFields({ name: t('request.unit'), value: truncate(request.unit, LIMITS.embedFieldValue), inline: true });
  }
  if (request.reviewedBy) {
    embed.addFields({
      name: t('request.reviewedBy'),
      value: `<@${request.reviewedBy}>`,
      inline: true,
    });
  }
  if (request.note) {
    embed.addFields({
      name: request.status === 'rejected' ? t('request.reason') : t('request.note'),
      value: truncate(request.note, LIMITS.embedFieldValue),
    });
  }

  embed.setFooter({ text: t('request.footer', { id: request.id }) });
  return embed;
}

function buildLogEmbed({ title, color, template, context }) {
  const description = truncate(applyPlaceholders(template, context).trim(), LIMITS.embedDescription);
  const embed = new EmbedBuilder().setDescription(description);
  const renderedTitle = title ? truncate(applyPlaceholders(title, context).trim(), LIMITS.embedTitle) : '';
  if (renderedTitle) embed.setTitle(renderedTitle);
  if (typeof color === 'number') embed.setColor(color);
  return embed;
}

module.exports = { buildPanelEmbed, buildReviewEmbed, buildLogEmbed };
