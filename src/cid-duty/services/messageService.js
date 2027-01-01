'use strict';

const { logger } = require('../utils/logger');

function canSend(channel) {
  return Boolean(channel && typeof channel.send === 'function');
}

async function sendToChannel(client, channelId, payload) {
  if (!channelId) return { sent: false, reason: 'no-channel' };
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!canSend(channel)) return { sent: false, reason: 'bad-channel' };
  try {
    await channel.send(payload);
    return { sent: true };
  } catch (error) {
    logger.warn('CID duty channel message failed', error);
    return { sent: false, reason: 'send-failed', error };
  }
}

async function sendDirectMessage(user, payload) {
  if (!user) return { sent: false, reason: 'no-user' };
  try {
    await user.send(payload);
    return { sent: true };
  } catch (error) {
    if (error?.code === 50007) return { sent: false, reason: 'closed' };
    logger.warn('CID duty direct message failed', error);
    return { sent: false, reason: 'send-failed', error };
  }
}

module.exports = { sendToChannel, sendDirectMessage };
