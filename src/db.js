const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'tickets.db'));
try { fs.chmodSync(path.join(dataDir, 'tickets.db'), 0o600); } catch (error) { console.warn('Could not restrict SQLite file permissions:', error.message); }
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS guild_settings (
  guild_id TEXT PRIMARY KEY,
  support_role_id TEXT,
  log_channel_id TEXT,
  panel_channel_id TEXT,
  panel_message_id TEXT,
  transcript_enabled INTEGER DEFAULT 1,
  auto_close_minutes INTEGER DEFAULT 0,
  max_tickets_per_user INTEGER DEFAULT 1,
  panel_title TEXT DEFAULT 'الدعم الفني',
  panel_description TEXT DEFAULT 'أهلاً بك في الدعم الفني\n\nفريقنا جاهز لخدمتك على مدار الساعة! اختر ما تحتاجه من الخيارات الموضحة بالأسفل:\n\n🛠️ الدعم الفني: حل كافة المشاكل البرمجية والتقنية.\n⚖️ إدارة: للإبلاغ عن إساءة استخدام للسلطة من الإداريين.\n🚫 بلاغ: للإبلاغ عن الأعضاء المزعجين أو المخالفين للقوانين.\n🛡️ احتيال: للتبليغ عن المحتالين لضمان سلامة الجميع.\n🏆 جوائز: لاستلام مكافآت الفوز في الفعاليات والمسابقات.\n💬 سؤال: للاستفسار عن أي شيء يخص السيرفر.\n\nنتمنى لك تجربة ممتعة! 🚀',
  panel_color TEXT DEFAULT '#8e44ad',
  panel_image TEXT,
  role_panel_title TEXT DEFAULT 'خذ رتبة',
  role_panel_description TEXT DEFAULT 'يمكنك أخذ رتبة من هنا بالضغط على الزر المناسب.',
  role_panel_color TEXT DEFAULT '#2f3136',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ticket_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  category_key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  emoji TEXT DEFAULT '🎫',
  category_channel_id TEXT,
  enabled INTEGER DEFAULT 1,
  position INTEGER DEFAULT 0,
  UNIQUE(guild_id, category_key)
);
CREATE TABLE IF NOT EXISTS role_buttons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  role_key TEXT NOT NULL,
  label TEXT NOT NULL,
  role_id TEXT NOT NULL,
  emoji TEXT,
  style TEXT DEFAULT 'Danger',
  enabled INTEGER DEFAULT 1,
  position INTEGER DEFAULT 0,
  UNIQUE(guild_id, role_key)
);
CREATE TABLE IF NOT EXISTS tickets (
  channel_id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  category_key TEXT NOT NULL,
  status TEXT DEFAULT 'open',
  claimed_by TEXT,
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE TABLE IF NOT EXISTS voice_consents (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, consented_at INTEGER NOT NULL, PRIMARY KEY(guild_id, user_id));
CREATE TABLE IF NOT EXISTS voice_sessions (guild_id TEXT PRIMARY KEY, text_channel_id TEXT NOT NULL, notice_message_id TEXT NOT NULL, started_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS voice_stays (guild_id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, updated_at INTEGER NOT NULL);
`);


// Lightweight migration for databases created by earlier versions.
const columns = db.prepare('PRAGMA table_info(guild_settings)').all().map(c => c.name);
if (!columns.includes('panel_image')) db.exec('ALTER TABLE guild_settings ADD COLUMN panel_image TEXT');
if (!columns.includes('role_panel_title')) db.exec("ALTER TABLE guild_settings ADD COLUMN role_panel_title TEXT DEFAULT 'خذ رتبة'");
if (!columns.includes('role_panel_description')) db.exec("ALTER TABLE guild_settings ADD COLUMN role_panel_description TEXT DEFAULT 'يمكنك أخذ رتبة من هنا بالضغط على الزر المناسب.'");
if (!columns.includes('role_panel_color')) db.exec("ALTER TABLE guild_settings ADD COLUMN role_panel_color TEXT DEFAULT '#2f3136'");

db.exec(`CREATE INDEX IF NOT EXISTS idx_categories_guild ON ticket_categories(guild_id, enabled, position); CREATE INDEX IF NOT EXISTS idx_roles_guild ON role_buttons(guild_id, enabled, position); CREATE INDEX IF NOT EXISTS idx_tickets_user_status ON tickets(guild_id, user_id, status); CREATE INDEX IF NOT EXISTS idx_tickets_guild_status ON tickets(guild_id, status);`);

const now = () => Date.now();

function getSettings(guildId) { return db.prepare('SELECT * FROM guild_settings WHERE guild_id=?').get(guildId); }
function ensureSettings(guildId) {
  let s = getSettings(guildId);
  if (!s) {
    db.prepare(`INSERT INTO guild_settings (guild_id, created_at, updated_at) VALUES (?, ?, ?)`).run(guildId, now(), now());
    s = getSettings(guildId);
  }
  return s;
}
function updateSettings(guildId, values) {
  ensureSettings(guildId);
  const allowed = ['support_role_id','log_channel_id','panel_channel_id','panel_message_id','transcript_enabled','auto_close_minutes','max_tickets_per_user','panel_title','panel_description','panel_color','panel_image','role_panel_title','role_panel_description','role_panel_color'];
  const entries = Object.entries(values).filter(([k]) => allowed.includes(k));
  if (!entries.length) return getSettings(guildId);
  const sql = `UPDATE guild_settings SET ${entries.map(([k]) => `${k}=@${k}`).join(', ')}, updated_at=@updated_at WHERE guild_id=@guild_id`;
  db.prepare(sql).run({ guild_id: guildId, updated_at: now(), ...Object.fromEntries(entries) });
  return getSettings(guildId);
}
function getCategories(guildId) { return db.prepare('SELECT * FROM ticket_categories WHERE guild_id=? AND enabled=1 ORDER BY position, id').all(guildId); }
function getRoleButtons(guildId) { return db.prepare('SELECT * FROM role_buttons WHERE guild_id=? AND enabled=1 ORDER BY position, id').all(guildId); }
function findRoleButtonByRole(guildId, roleId) { return db.prepare('SELECT * FROM role_buttons WHERE guild_id=? AND role_id=? AND enabled=1').get(guildId, roleId); }
function upsertRoleButton(guildId, role) { db.prepare(`INSERT INTO role_buttons (guild_id, role_key, label, role_id, emoji, style, position) VALUES (@guild_id,@role_key,@label,@role_id,@emoji,@style,@position) ON CONFLICT(guild_id, role_key) DO UPDATE SET label=@label, role_id=@role_id, emoji=@emoji, style=@style, position=@position`).run({guild_id:guildId, emoji:null, style:'Danger', position:0, ...role}); }
function claimTicket(channelId, userId) { return db.prepare("UPDATE tickets SET status='claimed', claimed_by=@userId WHERE channel_id=@channelId AND status='open'").run({channelId,userId}).changes; }
function closeTicket(channelId) { return db.prepare("UPDATE tickets SET status='closed', closed_at=? WHERE channel_id=? AND status IN ('open','claimed')").run(now(), channelId).changes; }
function upsertCategory(guildId, category) {
  db.prepare(`INSERT INTO ticket_categories (guild_id, category_key, label, description, emoji, category_channel_id, position) VALUES (@guild_id,@category_key,@label,@description,@emoji,@category_channel_id,@position)
  ON CONFLICT(guild_id, category_key) DO UPDATE SET label=@label, description=@description, emoji=@emoji, category_channel_id=@category_channel_id, position=@position`).run({guild_id:guildId, category_channel_id:null, position:0, ...category});
}
function findOpenTickets(guildId, userId) { return db.prepare("SELECT * FROM tickets WHERE guild_id=? AND user_id=? AND status IN ('open','claimed')").all(guildId, userId); }
function createTicket(t) { db.prepare('INSERT INTO tickets (channel_id,guild_id,user_id,category_key,created_at) VALUES (?,?,?,?,?)').run(t.channel_id,t.guild_id,t.user_id,t.category_key,now()); }
function getTicket(channelId) { return db.prepare('SELECT * FROM tickets WHERE channel_id=?').get(channelId); }
function setTicket(channelId, values) { const allowed=['status','claimed_by','closed_at']; const entries=Object.entries(values).filter(([k])=>allowed.includes(k)); if(!entries.length) return; db.prepare(`UPDATE tickets SET ${entries.map(([k])=>`${k}=@${k}`).join(', ')} WHERE channel_id=@channel_id`).run({channel_id:channelId,...Object.fromEntries(entries)}); }
function deleteTicket(channelId) { db.prepare('DELETE FROM tickets WHERE channel_id=?').run(channelId); }
function stats(guildId) { return db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('open','claimed') THEN 1 ELSE 0 END) AS open, SUM(CASE WHEN status='closed' THEN 1 ELSE 0 END) AS closed FROM tickets WHERE guild_id=?").get(guildId); }
function setVoiceConsent(guildId, userId, enabled) { if (enabled) db.prepare('INSERT INTO voice_consents (guild_id,user_id,consented_at) VALUES (?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET consented_at=excluded.consented_at').run(guildId,userId,now()); else db.prepare('DELETE FROM voice_consents WHERE guild_id=? AND user_id=?').run(guildId,userId); }
function hasVoiceConsent(guildId, userId) { return Boolean(db.prepare('SELECT 1 FROM voice_consents WHERE guild_id=? AND user_id=?').get(guildId,userId)); }
function startVoiceSession(guildId, textChannelId, noticeMessageId) { db.prepare('INSERT INTO voice_sessions (guild_id,text_channel_id,notice_message_id,started_at) VALUES (?,?,?,?) ON CONFLICT(guild_id) DO UPDATE SET text_channel_id=excluded.text_channel_id,notice_message_id=excluded.notice_message_id,started_at=excluded.started_at').run(guildId,textChannelId,noticeMessageId,now()); }
function getVoiceSession(guildId) { return db.prepare('SELECT * FROM voice_sessions WHERE guild_id=?').get(guildId); }
function stopVoiceSession(guildId) { db.prepare('DELETE FROM voice_sessions WHERE guild_id=?').run(guildId); }
function setVoiceStay(guildId, channelId) { db.prepare('INSERT INTO voice_stays(guild_id,channel_id,updated_at) VALUES(?,?,?) ON CONFLICT(guild_id) DO UPDATE SET channel_id=excluded.channel_id,updated_at=excluded.updated_at').run(guildId,channelId,now()); }
function getVoiceStay(guildId) { return db.prepare('SELECT * FROM voice_stays WHERE guild_id=?').get(guildId); }
function getVoiceStays() { return db.prepare('SELECT * FROM voice_stays').all(); }
function clearVoiceStay(guildId) { db.prepare('DELETE FROM voice_stays WHERE guild_id=?').run(guildId); }
module.exports = { db, getSettings, ensureSettings, updateSettings, getCategories, upsertCategory, getRoleButtons, findRoleButtonByRole, upsertRoleButton, findOpenTickets, createTicket, getTicket, setTicket, claimTicket, closeTicket, deleteTicket, stats, setVoiceConsent, hasVoiceConsent, startVoiceSession, getVoiceSession, stopVoiceSession, setVoiceStay, getVoiceStay, getVoiceStays, clearVoiceStay };
