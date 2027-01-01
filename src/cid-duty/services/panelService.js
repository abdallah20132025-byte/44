'use strict';

const { store } = require('../storage/store');
const { panelComponents, panelEmbed, rosterComponents, rosterEmbed } = require('../utils/embeds');
const { logger } = require('../utils/logger');

async function fetchTextChannel(client, channelId) {
  if (!channelId) return null;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || typeof channel.send !== 'function') return null;
  return channel;
}

async function publishPanel(client, guildId) {
  const settings = store.getSettings(guildId);
  const channel = await fetchTextChannel(client, settings.panelChannelId);
  if (!channel) return { published: false, reason: 'no-channel' };

  const payload = { embeds: [panelEmbed()], components: panelComponents() };
  let message = null;
  if (settings.panelMessageId) {
    message = await channel.messages.fetch(settings.panelMessageId).catch(() => null);
  }
  if (message) {
    const edited = await message
      .edit(payload)
      .then(() => true)
      .catch((error) => {
        logger.warn('CID duty panel edit failed', error);
        return false;
      });
    if (!edited) message = null;
  }
  if (!message) {
    message = await channel.send(payload).catch((error) => {
      logger.warn('CID duty panel send failed', error);
      return null;
    });
    if (!message) return { published: false, reason: 'send-failed' };
    store.updateSettings(guildId, { panelMessageId: message.id });
    await message.pin().catch(() => {});
  }
  return { published: true, message };
}

async function refreshRoster(client, guildId) {
  const settings = store.getSettings(guildId);
  const channel = await fetchTextChannel(client, settings.rosterChannelId);
  if (!channel) return { updated: false, reason: 'no-channel' };

  const payload = { embeds: [rosterEmbed(store.listActive(guildId))], components: rosterComponents() };
  let message = null;
  if (settings.rosterMessageId) {
    message = await channel.messages.fetch(settings.rosterMessageId).catch(() => null);
  }
  if (message) {
    const edited = await message
      .edit(payload)
      .then(() => true)
      .catch((error) => {
        logger.warn('CID duty roster edit failed', error);
        return false;
      });
    if (!edited) message = null;
  }
  if (!message) {
    message = await channel.send(payload).catch((error) => {
      logger.warn('CID duty roster send failed', error);
      return null;
    });
    if (!message) return { updated: false, reason: 'send-failed' };
    store.updateSettings(guildId, { rosterMessageId: message.id });
    await message.pin().catch(() => {});
  }
  return { updated: true, message };
}

module.exports = { publishPanel, refreshRoster, fetchTextChannel };
