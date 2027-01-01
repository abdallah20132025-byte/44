'use strict';

const path = require('node:path');

const rootDir = path.join(__dirname, '..', '..');

require('dotenv').config({ path: path.join(rootDir, '.env') });

function readString(name) {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

function readNumber(name, fallback) {
  const raw = readString(name);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

const dataFile = readString('UNIT_REQUEST_DATA_FILE')
  ? path.resolve(rootDir, readString('UNIT_REQUEST_DATA_FILE'))
  : path.join(rootDir, 'data', 'unit-request.json');

const config = {
  rootDir,
  token: readString('DISCORD_TOKEN') || readString('TOKEN'),
  clientId: readString('CLIENT_ID') || readString('APPLICATION_ID'),
  guildId: readString('GUILD_ID') || readString('DISCORD_GUILD_ID'),
  unitGuildId: readString('UNIT_REQUEST_GUILD_ID') || '1587856040127369400',
  dataFile,
  assetsDir: path.join(path.dirname(dataFile), 'unit-request-assets'),
  locale: readString('UNIT_REQUEST_LOCALE') || 'ar',
  dateLocale: readString('UNIT_REQUEST_DATE_LOCALE') || 'en-GB',
  logLevel: readString('UNIT_REQUEST_LOG_LEVEL') || 'info',
  requestRetentionDays: readNumber('UNIT_REQUEST_RETENTION_DAYS', 30),
};

module.exports = { config };
