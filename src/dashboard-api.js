'use strict';

const http = require('http');
const crypto = require('crypto');
const welcome = require('./welcome');
const adminSuite = require('./admin-suite');

const AUTOMOD_FIELDS = ['enabled', 'block_links', 'block_invites', 'max_mentions', 'max_messages', 'window_seconds', 'action'];
const XP_FIELDS = ['enabled', 'cooldown_seconds', 'daily_cap', 'base_xp', 'level_channel_id'];
const WELCOME_FIELDS = ['enabled', 'channel_id', 'log_channel_id', 'rules_channel_id', 'auto_role_id', 'card_enabled', 'dm_enabled', 'include_bots', 'message_template', 'dm_template'];
const FEATURE_FIELDS = ['log_channel_id', 'welcome_channel_id', 'goodbye_channel_id', 'autorole_id', 'level_channel_id', 'suggestion_channel_id', 'giveaway_channel_id', 'goodbye_template', 'xp_enabled', 'automod_enabled', 'retention_days'];

function allowedOrigin(req) {
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return null;
  const configured = String(process.env.BOT_API_ORIGIN || '').split(',').map(value => value.trim()).filter(Boolean);
  if (!configured.length || configured.includes('*')) return '*';
  return configured.includes(origin) ? origin : null;
}
function corsHeaders(req) {
  const origin = allowedOrigin(req);
  return {
    ...(origin ? { 'access-control-allow-origin': origin } : {}),
    'access-control-allow-methods': 'GET,PATCH,OPTIONS',
    'access-control-allow-headers': 'content-type,x-dashboard-api-secret',
    'access-control-max-age': '600',
    ...(origin && origin !== '*' ? { vary: 'Origin' } : {}),
  };
}
function json(req, res, status, value) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  for (const [key, value] of Object.entries(corsHeaders(req))) if (value) headers[key] = value;
  res.writeHead(status, headers);
  res.end(JSON.stringify(value));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '', size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 64 * 1024) { reject(new Error('PAYLOAD_TOO_LARGE')); req.destroy(); return; }
      body += chunk;
    });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('INVALID_JSON')); } });
    req.on('error', reject);
  });
}
function sameSecret(received, expected) {
  const a = Buffer.from(String(received || ''));
  const b = Buffer.from(String(expected || ''));
  return Boolean(expected) && a.length === b.length && crypto.timingSafeEqual(a, b);
}
function row(db, sql, ...params) { try { return db.prepare(sql).get(...params) || null; } catch { return null; } }
function count(db, sql, ...params) { return Number(row(db, sql, ...params)?.n || 0); }
function list(db, sql, ...params) { try { return db.prepare(sql).all(...params); } catch { return []; } }
function numericOrBoolean(value) {
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  return value;
}
function cleanValues(values, fields) {
  const clean = {};
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(values || {}, field)) continue;
    const value = values[field];
    if (typeof value === 'string' && value.length > 2000) continue;
    clean[field] = numericOrBoolean(value);
  }
  return clean;
}
function updateRow(db, table, key, guildId, values) {
  const entries = Object.entries(values);
  if (!entries.length) return;
  const assignments = entries.map(([field]) => `${field}=@${field}`).join(',');
  db.prepare(`UPDATE ${table} SET ${assignments},updated_at=@updated_at WHERE guild_id=@guild_id`).run({ guild_id: guildId, updated_at: Date.now(), ...values });
}
function isDiscordId(value) { return value == null || value === '' || /^\d{17,20}$/.test(String(value)); }
function validateSettings(section, values) {
  const booleanFields = section === 'automod'
    ? ['enabled', 'block_links', 'block_invites']
    : section === 'xp' ? ['enabled']
    : section === 'welcome' ? ['enabled', 'card_enabled', 'dm_enabled', 'include_bots']
    : section === 'features' ? ['xp_enabled', 'automod_enabled'] : [];
  for (const field of booleanFields) if (Object.prototype.hasOwnProperty.call(values, field) && ![0, 1].includes(values[field])) throw new Error('INVALID_SETTINGS');
  const ranges = section === 'automod'
    ? [['max_mentions', 1, 50], ['max_messages', 2, 30], ['window_seconds', 2, 60]]
    : section === 'xp' ? [['cooldown_seconds', 5, 3600], ['daily_cap', 0, 100000], ['base_xp', 1, 100]]
    : section === 'features' ? [['retention_days', 1, 3650]] : [];
  for (const [field, min, max] of ranges) if (Object.prototype.hasOwnProperty.call(values, field) && (!Number.isInteger(values[field]) || values[field] < min || values[field] > max)) throw new Error('INVALID_SETTINGS');
  if (section === 'automod' && values.action !== undefined && !['delete', 'timeout', 'quarantine'].includes(values.action)) throw new Error('INVALID_SETTINGS');
  const idFields = ['level_channel_id', 'channel_id', 'log_channel_id', 'rules_channel_id', 'auto_role_id', 'welcome_channel_id', 'goodbye_channel_id', 'autorole_id', 'suggestion_channel_id', 'giveaway_channel_id'];
  for (const field of idFields) if (Object.prototype.hasOwnProperty.call(values, field) && !isDiscordId(values[field])) throw new Error('INVALID_SETTINGS');
}
function guildFor(client, guildId) { return client.guilds.cache.get(guildId) || null; }
function allowedGuild(guildId) { const configured=String(process.env.BOT_API_ALLOWED_GUILDS||'').split(',').map(x=>x.trim()).filter(Boolean); return !configured.length || configured.includes(String(guildId)); }
function settingsFor(client, guildId) {
  const db = client.db;
  let featureSettings = row(db, 'SELECT * FROM feature_settings WHERE guild_id=?', guildId);
  if (!featureSettings) {
    try { db.prepare('INSERT OR IGNORE INTO feature_settings(guild_id,updated_at) VALUES(?,?)').run(guildId, Date.now()); } catch {}
    featureSettings = row(db, 'SELECT * FROM feature_settings WHERE guild_id=?', guildId) || {};
  }
  return {
    automod: adminSuite.automod(db, guildId),
    xp: adminSuite.xpConfig(db, guildId),
    welcome: welcome.ensureSettings(db, guildId),
    features: featureSettings,
  };
}
function overviewFor(client, guildId) {
  const guild = guildFor(client, guildId), db = client.db;
  if (!guild) return null;
  const logs = list(db, 'SELECT action,actor_id,target_id,details,created_at FROM audit_logs WHERE guild_id=? ORDER BY id DESC LIMIT 30', guildId);
  return {
    guild: { id: guild.id, name: guild.name, icon: guild.iconURL?.({ size: 128 }) || null },
    stats: {
      members: guild.memberCount || guild.members.cache.size,
      channels: guild.channels.cache.size,
      messages: count(db, 'SELECT COALESCE(SUM(messages),0) n FROM member_levels WHERE guild_id=?', guildId),
      totalXp: count(db, 'SELECT COALESCE(SUM(xp),0) n FROM member_levels WHERE guild_id=?', guildId),
      logs: count(db, 'SELECT COUNT(*) n FROM audit_logs WHERE guild_id=?', guildId),
      suggestions: count(db, 'SELECT COUNT(*) n FROM suggestions WHERE guild_id=?', guildId),
      openTickets: count(db, "SELECT COUNT(*) n FROM tickets WHERE guild_id=? AND status IN ('open','claimed')", guildId),
    },
    settings: settingsFor(client, guildId),
    logs,
  };
}
function applySettings(client, guildId, section, values) {
  const db = client.db;
  if (!['automod', 'xp', 'welcome', 'features'].includes(section)) throw new Error('UNSUPPORTED_SECTION');
  const fields = section === 'automod' ? AUTOMOD_FIELDS : section === 'xp' ? XP_FIELDS : section === 'welcome' ? WELCOME_FIELDS : FEATURE_FIELDS;
  const clean = cleanValues(values, fields);
  validateSettings(section, clean);
  if (section === 'automod') { const current = adminSuite.automod(db, guildId); updateRow(db, 'automod_rules', 'guild_id', guildId, clean); return adminSuite.automod(db, guildId) || current; }
  if (section === 'xp') { const current = adminSuite.xpConfig(db, guildId); updateRow(db, 'xp_config', 'guild_id', guildId, clean); return adminSuite.xpConfig(db, guildId) || current; }
  if (section === 'welcome') return welcome.updateSettings(db, guildId, clean);
  settingsFor(client, guildId); updateRow(db, 'feature_settings', 'guild_id', guildId, clean); return row(db, 'SELECT * FROM feature_settings WHERE guild_id=?', guildId) || {};
}

function startExternalApi(client) {
  const port = Number(process.env.BOT_API_PORT || 0);
  const secret = process.env.BOT_API_SECRET || '';
  if (!port) return null;
  if (!secret) { console.warn('[Dashboard API] BOT_API_PORT is set but BOT_API_SECRET is missing; API disabled.'); return null; }
  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      const headers = corsHeaders(req);
      if (req.headers.origin && !headers['access-control-allow-origin']) return json(req, res, 403, { error: 'origin_not_allowed' });
      res.writeHead(204, headers); res.end(); return;
    }
    if (req.headers.origin && !corsHeaders(req)['access-control-allow-origin']) return json(req, res, 403, { error: 'origin_not_allowed' });
    if (!sameSecret(req.headers['x-dashboard-api-secret'], secret)) { json(req, res, 401, { error: 'unauthorized' }); return; }
    const parsed = new URL(req.url || '/', 'http://localhost');
    const match = parsed.pathname.match(/^\/api\/external\/guilds(?:\/([^/]+)(?:\/(overview|settings))?)?$/);
    if (!match) { json(req, res, 404, { error: 'not_found' }); return; }
    const guildId = match[1];
    try {
      if (!guildId && req.method === 'GET') return json(req, res, 200, { guilds: client.guilds.cache.map(g => ({ id: g.id, name: g.name, icon: g.iconURL?.({ size: 128 }) || null })) });
      if (!guildId || !allowedGuild(guildId) || !guildFor(client, guildId)) return json(req, res, 404, { error: 'guild_not_found' });
      if (req.method === 'GET' && (!match[2] || match[2] === 'overview')) return json(req, res, 200, overviewFor(client, guildId));
      if (req.method === 'GET' && match[2] === 'settings') return json(req, res, 200, { settings: settingsFor(client, guildId) });
      if (req.method === 'PATCH' && match[2] === 'settings') {
        const body = await readBody(req);
        const section = typeof body.section === 'string' ? body.section : '';
        const updated = applySettings(client, guildId, section, body.values && typeof body.values === 'object' ? body.values : {});
        return json(req, res, 200, { settings: { [section]: updated } });
      }
      return json(req, res, 405, { error: 'method_not_allowed' });
    } catch (error) {
      const code = error?.message === 'UNSUPPORTED_SECTION' ? 'unsupported_section' : error?.message === 'INVALID_SETTINGS' ? 'invalid_settings' : error?.message === 'INVALID_JSON' ? 'invalid_json' : 'update_failed';
      return json(req, res, ['unsupported_section', 'invalid_settings'].includes(code) ? 422 : 400, { error: code });
    }
  });
  server.on('error', error => console.error('[Dashboard API] server error:', error));
  const host = process.env.BOT_API_HOST || '127.0.0.1';
  server.listen(port, host, () => console.log(`[Dashboard API] listening on ${host}:${port}`));
  return server;
}

module.exports = { startExternalApi };
