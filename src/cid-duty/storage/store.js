'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { config } = require('../config');
const { LIMITS } = require('../constants');

function emptyData() {
  return { version: 1, guilds: {} };
}

function defaultGuild() {
  return {
    settings: {
      panelChannelId: null,
      loginLogChannelId: null,
      logoutLogChannelId: null,
      rosterChannelId: null,
      panelMessageId: null,
      rosterMessageId: null,
    },
    active: {},
    history: [],
  };
}

class DutyStore {
  constructor(filePath = config.dataFile) {
    this.filePath = filePath;
    this.data = this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || !parsed.guilds || typeof parsed.guilds !== 'object') {
        return emptyData();
      }
      return parsed;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('CID duty store could not be read:', error.message);
      return emptyData();
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(temporary, this.filePath);
  }

  ensureGuild(guildId) {
    const key = String(guildId);
    if (!this.data.guilds[key]) this.data.guilds[key] = defaultGuild();
    const guild = this.data.guilds[key];
    guild.settings = { ...defaultGuild().settings, ...(guild.settings ?? {}) };
    guild.active = guild.active && typeof guild.active === 'object' ? guild.active : {};
    guild.history = Array.isArray(guild.history) ? guild.history : [];
    return guild;
  }

  getSettings(guildId) {
    return { ...this.ensureGuild(guildId).settings };
  }

  updateSettings(guildId, patch) {
    const guild = this.ensureGuild(guildId);
    guild.settings = { ...guild.settings, ...patch };
    this.save();
    return { ...guild.settings };
  }

  getActive(guildId, userId) {
    return this.ensureGuild(guildId).active[String(userId)] ?? null;
  }

  listActive(guildId) {
    return Object.values(this.ensureGuild(guildId).active).sort((a, b) => a.startedAtMs - b.startedAtMs);
  }

  startSession(guildId, session) {
    const guild = this.ensureGuild(guildId);
    const key = String(session.userId);
    if (guild.active[key]) return { created: false, session: guild.active[key] };
    guild.active[key] = session;
    this.save();
    return { created: true, session };
  }

  endSession(guildId, userId, endedAtMs) {
    const guild = this.ensureGuild(guildId);
    const key = String(userId);
    const session = guild.active[key];
    if (!session) return null;

    delete guild.active[key];
    const startedAtMs = Number.isFinite(Number(session.startedAtMs))
      ? Number(session.startedAtMs)
      : Date.parse(session.startedAt) || endedAtMs;
    const safeEndedAtMs = Math.max(startedAtMs, Number(endedAtMs));
    const record = {
      ...session,
      endedAt: new Date(safeEndedAtMs).toISOString(),
      endedAtMs: safeEndedAtMs,
      durationMs: safeEndedAtMs - startedAtMs,
      durationSeconds: Math.floor((safeEndedAtMs - startedAtMs) / 1000),
    };

    guild.history.unshift(record);
    if (guild.history.length > LIMITS.maxHistory) guild.history.length = LIMITS.maxHistory;
    this.save();
    return record;
  }

  resetGuild(guildId) {
    this.data.guilds[String(guildId)] = defaultGuild();
    this.save();
  }
}

const store = new DutyStore();

module.exports = { DutyStore, store, defaultGuild };
