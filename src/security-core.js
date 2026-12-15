'use strict';

class SlidingWindowLimiter {
  constructor() { this.events = new Map(); }
  add(key, now = Date.now(), value = 1) {
    const bucket = this.events.get(key) || [];
    bucket.push({ at: now, value });
    this.events.set(key, bucket);
    return bucket.length;
  }
  count(key, windowMs, now = Date.now()) {
    const bucket = (this.events.get(key) || []).filter(item => now - item.at < windowMs);
    if (bucket.length) this.events.set(key, bucket); else this.events.delete(key);
    return bucket.length;
  }
  prune(maxAgeMs, now = Date.now()) {
    for (const [key, bucket] of this.events) {
      const fresh = bucket.filter(item => now - item.at < maxAgeMs);
      if (fresh.length) this.events.set(key, fresh); else this.events.delete(key);
    }
  }
}

function calculateJoinRisk(member, context = {}) {
  const now = context.now ?? Date.now();
  const accountCreated = Number(member?.user?.createdTimestamp ?? member?.createdTimestamp ?? now);
  const ageDays = Math.max(0, (now - accountCreated) / 86400000);
  let score = 0;
  const reasons = [];
  if (member?.user?.bot) { score += 45; reasons.push('bot-account'); }
  if (ageDays < 1) { score += 35; reasons.push('account-under-1-day'); }
  else if (ageDays < 7) { score += 25; reasons.push('account-under-7-days'); }
  else if (ageDays < 30) { score += 10; reasons.push('account-under-30-days'); }
  if (!member?.user?.avatar) { score += 8; reasons.push('no-avatar'); }
  if (context.raidActive) { score += 25; reasons.push('raid-active'); }
  if (Number(context.joinsInWindow || 0) >= Number(context.raidThreshold || 8)) { score += 15; reasons.push('rapid-joins'); }
  const name = `${member?.user?.username || ''} ${member?.user?.globalName || ''}`;
  if (/(discord\.(gg|com\/invite)|nitro|free[_ -]?gift|steamcommunit|airdrop)/i.test(name)) { score += 20; reasons.push('suspicious-name'); }
  if (member?.user?.system) { score += 5; reasons.push('system-account'); }
  return { score: Math.min(100, score), ageDays: Math.floor(ageDays), reasons };
}

class HeatTracker {
  constructor({ decayPerMinute = 1 } = {}) { this.decayPerMinute = decayPerMinute; this.users = new Map(); }
  measure(message, now = Date.now()) {
    const content = String(message?.content || '');
    const mentions = (message?.mentions?.users?.size || 0) + (message?.mentions?.roles?.size || 0);
    const urls = (content.match(/https?:\/\/\S+/gi) || []).length;
    const customEmoji = (content.match(/<a?:[a-zA-Z0-9_]+:\d+>/g) || []).length;
    return {
      rapid: Boolean(message?.rapid), repeated: Boolean(message?.repeated),
      links: urls, mentions, massMention: Boolean(message?.mentions?.everyone),
      attachments: message?.attachments?.size || 0, customEmoji, at: now
    };
  }
  observe(key, message, now = Date.now()) {
    const previous = this.users.get(key) || { heat: 0, lastAt: now, lastContent: '', lastLink: '' };
    const elapsedMinutes = Math.max(0, (now - previous.lastAt) / 60000);
    let heat = Math.max(0, previous.heat - elapsedMinutes * this.decayPerMinute);
    const signal = this.measure(message, now);
    const content = String(message?.content || '');
    const same = Boolean(content && content === previous.lastContent);
    const weights = (signal.rapid ? 2 : 0) + (same ? 3 : 0) + Math.min(6, signal.links * 2) + Math.min(10, signal.mentions) + (signal.massMention ? 10 : 0) + Math.min(4, signal.attachments) + Math.min(4, signal.customEmoji);
    heat = Math.min(100, heat + weights);
    this.users.set(key, { heat, lastAt: now, lastContent: content, lastLink: signal.links ? content.match(/https?:\/\/\S+/i)?.[0] : previous.lastLink });
    return { heat, signal, repeated: same, level: heat >= 30 ? 'high' : heat >= 15 ? 'medium' : 'low' };
  }
  get(key, now = Date.now()) {
    const item = this.users.get(key);
    if (!item) return 0;
    return Math.max(0, item.heat - Math.max(0, now - item.lastAt) / 60000 * this.decayPerMinute);
  }
  prune(maxAgeMs = 3600000, now = Date.now()) {
    for (const [key, item] of this.users) if (now - item.lastAt >= maxAgeMs) this.users.delete(key);
  }
}

class KeyedQueue {
  constructor({ minIntervalMs = 0, max429 = 3, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
    this.tails = new Map(); this.activeKeys = new Set(); this.minIntervalMs = minIntervalMs; this.max429 = max429; this.sleep = sleep; this.lastRun = new Map();
  }
  run(key, idempotencyKey, task) {
    const composite = `${key}:${idempotencyKey}`;
    if (this.activeKeys.has(composite)) return Promise.resolve({ duplicate: true });
    this.activeKeys.add(composite);
    const previous = this.tails.get(key) || Promise.resolve();
    const next = previous.catch(() => {}).then(async () => {
      const elapsed = Date.now() - (this.lastRun.get(key) || 0);
      if (elapsed < this.minIntervalMs) await this.sleep(this.minIntervalMs - elapsed);
      let retries = 0;
      while (true) {
        try {
          const result = await task();
          this.lastRun.set(key, Date.now());
          return { duplicate: false, result };
        } catch (error) {
          const status = Number(error?.status || error?.httpStatus || error?.code);
          if (status !== 429 || retries >= this.max429) throw error;
          const retryAfter = Math.max(250, Math.min(60000, Number(error.retryAfter || error.retry_after || 1) * (Number(error.retryAfter || error.retry_after || 1) < 100 ? 1000 : 1)));
          await this.sleep(retryAfter * (2 ** retries));
          retries += 1;
        }
      }
    }).finally(() => this.activeKeys.delete(composite));
    this.tails.set(key, next);
    next.finally(() => { if (this.tails.get(key) === next) this.tails.delete(key); }).catch(() => {});
    return next;
  }
}

function actorHasExemption({ actorId, botId, ownerId, member, whitelistUser = false, whitelistRole = false }) {
  if (!actorId || actorId === botId) return 'bot-or-unknown';
  if (actorId === ownerId) return 'owner';
  if (whitelistUser || whitelistRole) return 'whitelist';
  return null;
}

function canModerateTarget(guild, botMember, targetMember) {
  if (!targetMember || targetMember.id === guild?.ownerId) return false;
  return Boolean(botMember?.roles?.highest && targetMember.roles?.highest && botMember.roles.highest.comparePositionTo(targetMember.roles.highest) > 0);
}

module.exports = { SlidingWindowLimiter, calculateJoinRisk, HeatTracker, KeyedQueue, actorHasExemption, canModerateTarget };
