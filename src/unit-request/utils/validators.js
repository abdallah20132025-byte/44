'use strict';

const { ChannelType } = require('discord.js');

const { LIMITS, GRANT_MODES, IMAGE_POSITIONS, BUTTON_STYLES } = require('../constants');
const { ValidationError } = require('./errors');

function parseColor(input) {
  if (input === undefined || input === null || input === '') return null;
  const value = String(input).trim();
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return parseInt(value.slice(1), 16);
  if (/^0x[0-9a-fA-F]{6}$/.test(value)) return parseInt(value.slice(2), 16);
  if (/^[0-9a-fA-F]{6}$/.test(value) && /[a-fA-F]/.test(value)) return parseInt(value, 16);
  if (/^\d{1,8}$/.test(value)) {
    const number = Number(value);
    if (number >= 0 && number <= 0xffffff) return number;
  }
  throw new ValidationError('errors.invalidColor');
}

function parseRoleId(input) {
  if (input === undefined || input === null || input === '') return null;
  const value = String(input).trim();
  const mention = /^<@&(\d{5,25})>$/.exec(value);
  if (mention) return mention[1];
  if (/^\d{5,25}$/.test(value)) return value;
  throw new ValidationError('errors.invalidRoleInput');
}

function parseEmoji(input) {
  if (input === undefined || input === null || input === '') return null;
  const value = String(input).trim();
  const custom = /^<(a?):([A-Za-z0-9_]{2,32}):(\d{5,25})>$/.exec(value);
  if (custom) return { animated: custom[1] === 'a', name: custom[2], id: custom[3] };
  if (/^\d{5,25}$/.test(value)) return { id: value };
  if (value.length > 16 || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(value)) {
    throw new ValidationError('errors.invalidEmoji');
  }
  return value;
}

function parseGrantMode(input) {
  const value = String(input ?? '').trim();
  if (!GRANT_MODES.includes(value)) throw new ValidationError('errors.invalidGrantMode');
  return value;
}

function parseImagePosition(input) {
  if (input === undefined || input === null || input === '') return 'image';
  const value = String(input).trim();
  if (!IMAGE_POSITIONS.includes(value)) throw new ValidationError('errors.invalidImagePosition');
  return value;
}

function parseButtonStyle(input) {
  if (input === undefined || input === null || input === '') return null;
  const value = String(input).trim().toLowerCase();
  if (!BUTTON_STYLES.includes(value)) throw new ValidationError('errors.invalidButtonStyle');
  return value;
}

function validateTimezone(input) {
  if (input === undefined || input === null || input === '') return null;
  const value = String(input).trim();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
  } catch (error) {
    throw new ValidationError('errors.invalidTimezone');
  }
  return value;
}

const IMAGE_CONTENT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);

function isSupportedImageType(contentType) {
  const type = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  return IMAGE_CONTENT_TYPES.has(type);
}

function validateImageAttachment(attachment) {
  if (!attachment) return null;
  if (!isSupportedImageType(attachment.contentType)) throw new ValidationError('errors.invalidImage');
  if (attachment.size && attachment.size > LIMITS.imageBytes) {
    throw new ValidationError('errors.imageTooLarge', { max: Math.round(LIMITS.imageBytes / 1024 / 1024) });
  }
  return attachment;
}

async function validateImageUrl(input) {
  if (!input) return null;
  let parsed;
  try {
    parsed = new URL(String(input).trim());
  } catch (error) {
    throw new ValidationError('errors.invalidImageUrl');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('errors.invalidImageUrl');
  }

  const signal = AbortSignal.timeout(LIMITS.imageCheckTimeoutMs);
  try {
    let response = await fetch(parsed, { method: 'HEAD', redirect: 'follow', signal });
    let contentType = String(response.headers.get('content-type') ?? '');
    if (!response.ok || !isSupportedImageType(contentType)) {
      response = await fetch(parsed, {
        method: 'GET',
        redirect: 'follow',
        headers: { Range: 'bytes=0-1023' },
        signal,
      });
      contentType = String(response.headers.get('content-type') ?? '');
      if (!response.ok || !isSupportedImageType(contentType)) {
        await response.body?.cancel().catch(() => {});
        throw new ValidationError('errors.invalidImageUrl');
      }
    }
    await response.body?.cancel().catch(() => {});
    return parsed.toString();
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError('errors.invalidImageUrl');
  }
}

function extensionForContentType(contentType) {
  const map = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
  };
  const type = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  return map[type] ?? 'png';
}

function truncate(value, max) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  const sliced = text.slice(0, max);
  const last = sliced.charCodeAt(sliced.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? sliced.slice(0, -1) : sliced;
}

const SENDABLE_TYPES = new Set([
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildPublicThread,
  ChannelType.GuildPrivateThread,
]);

function isSendableChannel(channel) {
  return Boolean(channel && SENDABLE_TYPES.has(channel.type));
}

function validateUnit(input) {
  const value = String(input ?? '').trim();
  if (!value) throw new ValidationError('errors.invalidUnit');
  if (value.length > 200) throw new ValidationError('errors.invalidUnit');
  return value;
}

function isHttpUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (error) {
    return false;
  }
}

module.exports = {
  parseColor,
  parseRoleId,
  parseEmoji,
  parseGrantMode,
  parseImagePosition,
  parseButtonStyle,
  validateTimezone,
  validateImageAttachment,
  validateImageUrl,
  extensionForContentType,
  truncate,
  isSendableChannel,
  validateUnit,
  isHttpUrl,
};
