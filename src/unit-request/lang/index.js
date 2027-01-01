'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { config } = require('../config');
const { logger } = require('../utils/logger');

function loadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return null;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(base, extra) {
  if (!isPlainObject(extra)) return extra;
  const result = isPlainObject(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(extra)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    result[key] = isPlainObject(value) ? deepMerge(result[key], value) : value;
  }
  return result;
}

const baseMessages = loadJson(path.join(__dirname, 'ar.json')) ?? {};
let messages = baseMessages;

if (!/^[a-zA-Z0-9_-]+$/.test(config.locale)) {
  logger.warn(`Ignoring invalid BOT_LOCALE value "${config.locale}", using "ar"`);
} else if (config.locale !== 'ar') {
  const localized = loadJson(path.join(__dirname, `${config.locale}.json`));
  if (localized) messages = deepMerge(baseMessages, localized);
  else logger.warn(`Locale "${config.locale}" was not found, falling back to "ar"`);
}

function resolve(key) {
  if (typeof key !== 'string') return undefined;
  return key
    .split('.')
    .reduce((current, part) => (current && typeof current === 'object' ? current[part] : undefined), messages);
}

function t(key, params = {}) {
  const template = resolve(key);
  if (typeof template !== 'string') return key;
  return template.replace(/\{(\w+)\}/g, (match, name) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

module.exports = { t, messages, locale: config.locale };
