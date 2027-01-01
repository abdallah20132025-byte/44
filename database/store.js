'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { logger } = require('../utils/logger');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function deepMerge(base, patch) {
  if (!isPlainObject(patch)) return patch;
  const result = isPlainObject(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    result[key] = isPlainObject(value) ? deepMerge(result[key], value) : value;
  }
  return result;
}

class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = { guilds: {}, requests: {} };
    this.writeChain = Promise.resolve();
    this.load();
  }

  load() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw);
      this.data = {
        guilds: isPlainObject(parsed.guilds) ? parsed.guilds : {},
        requests: isPlainObject(parsed.requests) ? parsed.requests : {},
      };
    } catch (error) {
      const backup = `${this.filePath}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(this.filePath, backup);
      } catch (renameError) {
        // ignore: the file may be locked or already gone
      }
      logger.error(`Failed to read database file, starting with an empty database. Backup: ${backup}`, error);
      this.data = { guilds: {}, requests: {} };
    }
  }

  save() {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writeChain = this.writeChain
      .then(async () => {
        await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
        const tempFile = `${this.filePath}.${process.pid}.tmp`;
        await fs.promises.writeFile(tempFile, snapshot, { encoding: 'utf8', mode: 0o600 });
        await fs.promises.rename(tempFile, this.filePath);
      })
      .catch((error) => {
        logger.error('Failed to write database file', error);
      });
    return this.writeChain;
  }

  async flush() {
    await this.writeChain;
  }

  getGuild(guildId) {
    return this.data.guilds[guildId] ?? null;
  }

  setGuild(guildId, value) {
    this.data.guilds[guildId] = value;
    this.save();
    return value;
  }

  updateGuild(guildId, patch) {
    const current = this.getGuild(guildId) ?? {};
    const next = deepMerge(current, patch);
    next.updatedAt = new Date().toISOString();
    if (!next.createdAt) next.createdAt = next.updatedAt;
    this.data.guilds[guildId] = next;
    this.save();
    return next;
  }

  deleteGuild(guildId) {
    delete this.data.guilds[guildId];
    this.save();
  }

  deleteGuildRequests(guildId) {
    let removed = 0;
    for (const [requestId, request] of Object.entries(this.data.requests)) {
      if (request?.guildId === guildId) {
        delete this.data.requests[requestId];
        removed += 1;
      }
    }
    if (removed) this.save();
    return removed;
  }

  createRequest(record) {
    this.data.requests[record.id] = record;
    this.save();
    return record;
  }

  getRequest(requestId) {
    return this.data.requests[requestId] ?? null;
  }

  updateRequest(requestId, patch) {
    const current = this.getRequest(requestId);
    if (!current) return null;
    const next = deepMerge(current, patch);
    next.updatedAt = new Date().toISOString();
    this.data.requests[requestId] = next;
    this.save();
    return next;
  }

  deleteRequest(requestId) {
    delete this.data.requests[requestId];
    this.save();
  }

  findPendingRequest(guildId, userId) {
    return (
      Object.values(this.data.requests).find(
        (request) => request?.guildId === guildId && request?.userId === userId && request?.status === 'pending',
      ) ?? null
    );
  }

  pruneRequests(maxAgeDays) {
    if (!Number.isFinite(maxAgeDays) || maxAgeDays <= 0) return 0;
    const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    let removed = 0;
    for (const [requestId, request] of Object.entries(this.data.requests)) {
      if (!request || request.status === 'pending') continue;
      const createdAt = new Date(request.createdAt).getTime();
      if (Number.isFinite(createdAt) && createdAt < cutoff) {
        delete this.data.requests[requestId];
        removed += 1;
      }
    }
    if (removed) this.save();
    return removed;
  }
}

module.exports = { JsonStore, deepMerge };
