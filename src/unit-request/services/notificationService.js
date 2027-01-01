'use strict';

const { LIMITS } = require('../constants');
const { t } = require('../lang');
const { buildLogEmbed } = require('../utils/embeds');
const { logger } = require('../utils/logger');
const { applyPlaceholders, buildPlaceholderContext } = require('../utils/placeholders');
const { isSendableChannel, truncate } = require('../utils/validators');

async function sendLogMessage({ client, guild, guildConfig, user, admin, unit, reason, request, status }) {
  const channelId = guildConfig?.channels?.logs;
  if (!channelId) return { sent: false, reason: 'no-channel' };

  const template = status === 'rejected' ? guildConfig?.templates?.rejectLog : guildConfig?.templates?.log;
  if (!template) return { sent: false, reason: 'no-template' };

  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || !isSendableChannel(channel)) return { sent: false, reason: 'bad-channel' };

  const context = buildPlaceholderContext({ guild, user, admin, unit, reason, request, guildConfig });
  const description = applyPlaceholders(template, context);
  if (!description) return { sent: false, reason: 'empty' };

  const embed = buildLogEmbed({
    title: guildConfig?.templates?.logTitle,
    color: guildConfig?.templates?.logColor,
    template,
    context,
  });

  try {
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    return { sent: true };
  } catch (error) {
    logger.error('Failed to send log message', error);
    return { sent: false, reason: 'send-failed', error };
  }
}

async function sendDirectMessage({ user, template, context }) {
  if (!user) return { sent: false, reason: 'no-user' };
  if (!template) return { sent: false, reason: 'no-template' };
  const content = truncate(applyPlaceholders(template, context).trim(), LIMITS.dmTemplate);
  if (!content) return { sent: false, reason: 'empty' };

  try {
    await user.send({ content, allowedMentions: { parse: [] } });
    return { sent: true };
  } catch (error) {
    if (error.code === 50007) return { sent: false, reason: 'closed' };
    logger.warn('Failed to send direct message', error);
    return { sent: false, reason: 'send-failed', error };
  }
}

function collectWarnings({ guildConfig, log, dm }) {
  const warnings = [];
  if (guildConfig?.channels?.logs && !log.sent) {
    if (log.reason === 'no-template') warnings.push(t('errors.missingLogTemplate'));
    else warnings.push(t('errors.sendFailed', { reason: log.error?.message ?? log.reason }));
  }
  if (!dm.sent) {
    if (dm.reason === 'no-template') warnings.push(t('errors.missingDmTemplate'));
    else if (dm.reason === 'closed') warnings.push(t('errors.dmClosed'));
    else warnings.push(t('errors.dmFailed', { reason: dm.error?.message ?? dm.reason }));
  }
  return warnings;
}

async function sendGrantNotifications({ client, guild, guildConfig, user, admin, unit, reason, request }) {
  const context = buildPlaceholderContext({ guild, user, admin, unit, reason, request, guildConfig });
  const log = await sendLogMessage({
    client,
    guild,
    guildConfig,
    user,
    admin,
    unit,
    reason,
    request,
    status: 'approved',
  });
  const dm = await sendDirectMessage({ user, template: guildConfig?.templates?.dm, context });
  return { log, dm, warnings: collectWarnings({ guildConfig, log, dm }) };
}

async function sendRejectNotifications({ client, guild, guildConfig, user, admin, reason, request }) {
  const context = buildPlaceholderContext({
    guild,
    user,
    admin,
    unit: request?.unit ?? '',
    reason,
    request,
    guildConfig,
  });
  const log = await sendLogMessage({
    client,
    guild,
    guildConfig,
    user,
    admin,
    unit: request?.unit ?? '',
    reason,
    request,
    status: 'rejected',
  });
  const dm = user
    ? await sendDirectMessage({ user, template: guildConfig?.templates?.rejectDm, context })
    : { sent: false, reason: 'no-user' };
  return { log, dm, warnings: collectWarnings({ guildConfig, log, dm }) };
}

module.exports = { sendGrantNotifications, sendRejectNotifications };
