'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { AttachmentBuilder } = require('discord.js');

const { config } = require('../config');
const { LIMITS } = require('../constants');
const { store } = require('../database');
const { buildPanelRow } = require('../utils/components');
const { buildPanelEmbed } = require('../utils/embeds');
const { AppError } = require('../utils/errors');
const { logger } = require('../utils/logger');
const {
  extensionForContentType,
  isSendableChannel,
  validateImageAttachment,
} = require('../utils/validators');

async function fetchTextChannel(client, channelId) {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || !isSendableChannel(channel)) throw new AppError('errors.channelNotText');
  return channel;
}

function panelImagePath(filename) {
  return path.join(config.assetsDir, path.basename(String(filename)));
}

async function removePanelImages(guildId) {
  try {
    const files = await fs.promises.readdir(config.assetsDir);
    const matching = files.filter((file) => file.startsWith(`${guildId}-panel.`));
    await Promise.all(
      matching.map((file) => fs.promises.unlink(path.join(config.assetsDir, file)).catch(() => {})),
    );
  } catch (error) {
    if (error.code !== 'ENOENT') logger.warn('Failed to clean up panel images', error);
  }
}

async function savePanelImage(guildId, attachment) {
  validateImageAttachment(attachment);
  let response;
  try {
    response = await fetch(attachment.url, {
      signal: AbortSignal.timeout(LIMITS.imageDownloadTimeoutMs),
    });
  } catch (error) {
    throw new AppError('errors.invalidImage');
  }
  if (!response.ok) throw new AppError('errors.invalidImage');

  const contentLength = Number(response.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > LIMITS.imageBytes) {
    throw new AppError('errors.imageTooLarge', { max: Math.round(LIMITS.imageBytes / 1024 / 1024) });
  }

  let buffer;
  try {
    buffer = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    throw new AppError('errors.invalidImage');
  }
  if (buffer.byteLength > LIMITS.imageBytes) {
    throw new AppError('errors.imageTooLarge', { max: Math.round(LIMITS.imageBytes / 1024 / 1024) });
  }

  const extension = extensionForContentType(attachment.contentType);
  await fs.promises.mkdir(config.assetsDir, { recursive: true, mode: 0o700 });
  const filename = `${guildId}-panel.${extension}`;
  await fs.promises.writeFile(panelImagePath(filename), buffer, { mode: 0o600 });

  const files = await fs.promises.readdir(config.assetsDir).catch(() => []);
  await Promise.all(
    files
      .filter((file) => file.startsWith(`${guildId}-panel.`) && file !== filename)
      .map((file) => fs.promises.unlink(path.join(config.assetsDir, file)).catch(() => {})),
  );
  return filename;
}

async function deletePanelImage(guildId) {
  await removePanelImages(guildId);
}

function buildPanelPayload(guildConfig) {
  const embed = buildPanelEmbed(guildConfig);
  const data = embed.data;
  if (!data.title && !data.description && !data.image && !data.thumbnail) {
    throw new AppError('errors.emptyPanel');
  }

  const files = [];
  const image = guildConfig?.panel?.image;
  if (image?.kind === 'file') {
    if (!image.value) throw new AppError('errors.invalidImage');
    const filename = path.basename(String(image.value));
    const filePath = panelImagePath(filename);
    if (!fs.existsSync(filePath)) throw new AppError('errors.invalidImage');
    files.push(new AttachmentBuilder(filePath, { name: filename }));
  }

  return {
    embeds: [embed],
    components: [buildPanelRow(guildConfig)],
    files,
    allowedMentions: { parse: [] },
  };
}

async function publishPanel(client, guildId, guildConfig) {
  const channelId = guildConfig?.channels?.panel;
  if (!channelId) throw new AppError('errors.missingPanelChannel');

  const channel = await fetchTextChannel(client, channelId);
  const payload = buildPanelPayload(guildConfig);

  const oldMessageId = guildConfig?.panel?.messageId;
  const oldChannelId = guildConfig?.panel?.messageChannelId;
  let message = null;

  if (oldMessageId && oldChannelId === channel.id) {
    message = await channel.messages.fetch(oldMessageId).catch(() => null);
  }

  try {
    if (message) {
      const oldMessage = message;
      try {
        await oldMessage.edit({ ...payload, attachments: [] });
      } catch (editError) {
        logger.warn('Failed to edit the existing panel, sending a new one', editError);
        message = await channel.send(payload);
        await oldMessage.delete().catch(() => {});
      }
    } else {
      message = await channel.send(payload);
    }
  } catch (error) {
    logger.error('Failed to publish panel', error);
    throw new AppError('errors.sendFailed', { reason: error.message ?? String(error) });
  }

  if (oldMessageId && oldChannelId && oldChannelId !== channel.id) {
    const oldChannel = await client.channels.fetch(oldChannelId).catch(() => null);
    if (oldChannel?.messages) {
      const oldMessage = await oldChannel.messages.fetch(oldMessageId).catch(() => null);
      if (oldMessage) await oldMessage.delete().catch(() => {});
    }
  }

  store.updateGuild(guildId, {
    panel: { messageId: message.id, messageChannelId: channel.id },
  });

  return message;
}

module.exports = { publishPanel, savePanelImage, deletePanelImage, buildPanelPayload };
