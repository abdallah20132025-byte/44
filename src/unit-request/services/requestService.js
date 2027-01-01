'use strict';

const crypto = require('node:crypto');

const { LIMITS } = require('../constants');
const { store } = require('../database');
const { buildReviewRow } = require('../utils/components');
const { buildReviewEmbed } = require('../utils/embeds');
const { AppError } = require('../utils/errors');
const { logger } = require('../utils/logger');
const { isSendableChannel } = require('../utils/validators');

function questionsWithKeys(guildConfig) {
  const questions = Array.isArray(guildConfig?.questions) ? guildConfig.questions : [];
  return questions
    .filter((question) => question && typeof question === 'object')
    .slice(0, LIMITS.maxQuestions)
    .map((question, index) => ({ ...question, key: `q${index}` }));
}

async function sendReviewMessage(client, guildConfig, request) {
  const channelId = guildConfig?.channels?.review;
  if (!channelId) throw new AppError('errors.missingReviewChannel');

  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || !isSendableChannel(channel)) throw new AppError('errors.channelNotText');

  const message = await channel.send({
    embeds: [buildReviewEmbed(request, guildConfig)],
    components: [buildReviewRow(request)],
    allowedMentions: { parse: [] },
  });
  return { message, channelId: channel.id };
}

async function createRequest({ client, guild, member, answers, guildConfig }) {
  if (!guildConfig?.channels?.review) throw new AppError('errors.missingReviewChannel');

  const pending = store.findPendingRequest(guild.id, member.id);
  if (pending) throw new AppError('request.alreadyPending');

  const questions = questionsWithKeys(guildConfig);
  if (!questions.length) throw new AppError('errors.noQuestions');

  const now = new Date().toISOString();
  const record = {
    id: crypto.randomUUID(),
    guildId: guild.id,
    userId: member.id,
    username: member.user?.username ?? '',
    displayName: member.displayName ?? '',
    answers: Object.fromEntries(questions.map((question) => [question.key, answers[question.key] ?? ''])),
    questions: questions.map((question) => ({
      key: question.key,
      label: question.label,
      style: question.style,
    })),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  store.createRequest(record);

  try {
    const { message, channelId } = await sendReviewMessage(client, guildConfig, record);
    return store.updateRequest(record.id, {
      reviewMessageId: message.id,
      reviewChannelId: channelId,
    });
  } catch (error) {
    store.deleteRequest(record.id);
    if (error instanceof AppError) throw error;
    logger.error('Failed to send request to review channel', error);
    throw new AppError('errors.reviewSendFailed', { reason: error.message ?? String(error) });
  }
}

async function updateReviewMessage(client, request, guildConfig) {
  if (!request?.reviewMessageId || !request?.reviewChannelId) return false;

  const channel = await client.channels.fetch(request.reviewChannelId).catch(() => null);
  if (!channel?.messages) return false;

  const message = await channel.messages.fetch(request.reviewMessageId).catch(() => null);
  if (!message) return false;

  const components = request.status === 'pending' ? [buildReviewRow(request)] : [];
  try {
    await message.edit({ embeds: [buildReviewEmbed(request, guildConfig)], components });
    return true;
  } catch (error) {
    logger.warn('Failed to update review message', error);
    return false;
  }
}

module.exports = { createRequest, updateReviewMessage, questionsWithKeys };
