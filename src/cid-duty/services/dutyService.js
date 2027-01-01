'use strict';

const crypto = require('node:crypto');

const { LIMITS, UNIT_TYPES } = require('../constants');
const { store } = require('../storage/store');
const { formatDuration, formatExactDuration, isoSeconds } = require('../utils/time');

function normalizeUnit(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/`/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LIMITS.unit);
}

function createSessionId(now = Date.now()) {
  const date = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CID-${date}-${suffix}`;
}

function login({ guildId, userId, unit, type, now = Date.now() }) {
  const cleanUnit = normalizeUnit(unit);
  if (!cleanUnit) return { ok: false, reason: 'invalid-unit' };
  if (!UNIT_TYPES[type]) return { ok: false, reason: 'invalid-type' };

  const existing = store.getActive(guildId, userId);
  if (existing) return { ok: false, reason: 'already-active', session: existing };

  const session = {
    id: createSessionId(now),
    guildId: String(guildId),
    userId: String(userId),
    unit: cleanUnit,
    type,
    startedAt: isoSeconds(now),
    startedAtMs: now,
  };

  const result = store.startSession(guildId, session);
  if (!result.created) return { ok: false, reason: 'already-active', session: result.session };
  return { ok: true, session: result.session };
}

function logout({ guildId, userId, now = Date.now() }) {
  const record = store.endSession(guildId, userId, now);
  if (!record) return { ok: false, reason: 'not-active' };
  return {
    ok: true,
    record,
    durationMs: record.durationMs,
    durationText: formatDuration(record.durationMs),
    exactDurationText: formatExactDuration(record.durationMs),
  };
}

function getActive(guildId, userId) {
  return store.getActive(guildId, userId);
}

function listActive(guildId) {
  return store.listActive(guildId);
}

function stats(guildId) {
  const active = listActive(guildId);
  return {
    active: active.length,
    direct: active.filter((session) => session.type === 'direct').length,
    indirect: active.filter((session) => session.type === 'indirect').length,
  };
}

module.exports = { login, logout, getActive, listActive, stats, normalizeUnit, createSessionId };
