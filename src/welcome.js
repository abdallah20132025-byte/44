'use strict';

const DEFAULTS = Object.freeze({
  enabled: 0,
  channel_id: null,
  log_channel_id: null,
  rules_channel_id: null,
  auto_role_id: null,
  card_enabled: 1,
  dm_enabled: 0,
  include_bots: 0,
  card_theme: 'nebula',
  card_color: '#7c5ce7',
  card_title: '{username} نوّر السيرفر',
  message_template: '🎉 أهلًا بك في {server}، {user}!\nيرجى الاطلاع على القوانين: {rules}\nأنت العضو رقم **{count}**.',
  dm_template: 'أهلًا بك في {server}! سعداء بانضمامك. اقرأ القوانين: {rules}',
  updated_at: null
});
const ALLOWED_FIELDS = new Set(Object.keys(DEFAULTS).filter(key => key !== 'updated_at'));

function ensureWelcomeSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS welcome_schema_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS welcome_settings (
    guild_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    channel_id TEXT,
    log_channel_id TEXT,
    rules_channel_id TEXT,
    auto_role_id TEXT,
    card_enabled INTEGER NOT NULL DEFAULT 1,
    dm_enabled INTEGER NOT NULL DEFAULT 0,
    include_bots INTEGER NOT NULL DEFAULT 0,
    card_theme TEXT NOT NULL DEFAULT 'nebula',
    card_color TEXT NOT NULL DEFAULT '#7c5ce7',
    card_title TEXT NOT NULL DEFAULT '{username} نوّر السيرفر',
    message_template TEXT NOT NULL DEFAULT 'أهلًا بك {user}',
    dm_template TEXT NOT NULL DEFAULT 'أهلًا بك في {server}! سعداء بانضمامك. اقرأ القوانين: {rules}',
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS welcome_phrases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    phrase TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(guild_id,phrase)
  );
  CREATE TABLE IF NOT EXISTS welcome_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    joined_at INTEGER NOT NULL,
    delivered_at INTEGER NOT NULL,
    channel_id TEXT,
    role_result TEXT,
    dm_result TEXT,
    message_result TEXT,
    UNIQUE(guild_id,user_id,joined_at)
  );
  CREATE INDEX IF NOT EXISTS idx_welcome_events_guild_date ON welcome_events(guild_id,delivered_at);`);
  const columns=db.prepare('PRAGMA table_info(welcome_settings)').all().map(row=>row.name);
  if(!columns.includes('card_theme'))db.exec("ALTER TABLE welcome_settings ADD COLUMN card_theme TEXT NOT NULL DEFAULT 'nebula'");
  if(!columns.includes('card_color'))db.exec("ALTER TABLE welcome_settings ADD COLUMN card_color TEXT NOT NULL DEFAULT '#7c5ce7'");
  if(!columns.includes('card_title'))db.exec("ALTER TABLE welcome_settings ADD COLUMN card_title TEXT NOT NULL DEFAULT '{username} نوّر السيرفر'");
  // Images are opt-in: migrate legacy rows once, then respect later admin choices.
  const migration=db.prepare("INSERT OR IGNORE INTO welcome_schema_meta(key,value) VALUES('images_opt_in','1')").run();
  if(migration.changes===1) db.exec('UPDATE welcome_settings SET card_enabled=0 WHERE card_enabled=1');
}

function ensureSettings(db, guildId) {
  let row = db.prepare('SELECT * FROM welcome_settings WHERE guild_id=?').get(guildId);
  if (!row) {
    db.prepare(`INSERT INTO welcome_settings(guild_id,enabled,channel_id,log_channel_id,rules_channel_id,auto_role_id,card_enabled,dm_enabled,include_bots,message_template,dm_template,updated_at)
      VALUES(@guild_id,@enabled,@channel_id,@log_channel_id,@rules_channel_id,@auto_role_id,@card_enabled,@dm_enabled,@include_bots,@message_template,@dm_template,@updated_at)`)
      .run({guild_id:guildId,...DEFAULTS,updated_at:Date.now()});
    row = db.prepare('SELECT * FROM welcome_settings WHERE guild_id=?').get(guildId);
  }
  return { ...DEFAULTS, ...row };
}

function getSettings(db, guildId) { return db.prepare('SELECT * FROM welcome_settings WHERE guild_id=?').get(guildId) || null; }

function updateSettings(db, guildId, values) {
  ensureSettings(db,guildId);
  const entries=Object.entries(values).filter(([key])=>ALLOWED_FIELDS.has(key));
  for (const [key,value] of entries) {
    if (['enabled','card_enabled','dm_enabled','include_bots'].includes(key) && ![0,1,false,true].includes(value)) throw new Error(`قيمة غير صالحة للخيار ${key}.`);
    if (key.endsWith('_id') && value !== null && !/^\d{17,20}$/.test(String(value))) throw new Error(`معرّف غير صالح للخيار ${key}.`);
    if(key==='card_theme'&&!['nebula','oasis','aurora'].includes(value))throw new Error('قالب الصورة غير معروف.');
    if(key==='card_color'&&!/^#[\da-fA-F]{6}$/.test(String(value)))throw new Error('اللون يجب أن يكون بصيغة HEX مثل #7c5ce7.');
    if(key==='card_title'&&(!String(value).trim()||String(value).length>100))throw new Error('عنوان البطاقة مطلوب وأقصاه 100 حرف.');
  }
  if (!entries.length) return ensureSettings(db,guildId);
  const updates=Object.fromEntries(entries.map(([k,v])=>[k,['enabled','card_enabled','dm_enabled','include_bots'].includes(k)?Number(Boolean(v)):v]));
  db.prepare(`UPDATE welcome_settings SET ${entries.map(([key])=>`${key}=@${key}`).join(',')},updated_at=@updated_at WHERE guild_id=@guild_id`).run({guild_id:guildId,updated_at:Date.now(),...updates});
  return ensureSettings(db,guildId);
}

function setTemplate(db,guildId,field,value) {
  if (!['message_template','dm_template'].includes(field)) throw new Error('نوع قالب غير معروف.');
  const text=String(value||'').trim();
  if (!text || text.length>1000) throw new Error('القالب مطلوب ويجب ألا يتجاوز 1000 حرف.');
  if (/@everyone|@here/i.test(text)) throw new Error('القالب لا يسمح بمنشن everyone أو here.');
  return updateSettings(db,guildId,{[field]:text});
}

function addPhrase(db,guildId,phrase) {
  const text=String(phrase||'').trim();
  if (!text || text.length>500) throw new Error('النص البديل مطلوب وأقصاه 500 حرف.');
  if (/@everyone|@here/i.test(text)) throw new Error('النص لا يسمح بمنشن everyone أو here.');
  const count=db.prepare('SELECT COUNT(*) AS count FROM welcome_phrases WHERE guild_id=?').get(guildId).count;
  if(count>=10) throw new Error('الحد الأقصى 10 نصوص ترحيب إضافية لكل سيرفر.');
  db.prepare('INSERT OR IGNORE INTO welcome_phrases(guild_id,phrase,created_at) VALUES(?,?,?)').run(guildId,text,Date.now());
  return listPhrases(db,guildId);
}
function listPhrases(db,guildId) { return db.prepare('SELECT id,phrase,created_at FROM welcome_phrases WHERE guild_id=? ORDER BY id').all(guildId); }
function clearPhrases(db,guildId) { return db.prepare('DELETE FROM welcome_phrases WHERE guild_id=?').run(guildId).changes; }
function pickTemplate(db,guildId,settings,random=Math.random) {
  const variants=listPhrases(db,guildId).map(row=>row.phrase);
  const choices=[settings.message_template,...variants].filter(Boolean);
  return choices[Math.floor(random()*choices.length)] || DEFAULTS.message_template;
}
function formatTemplate(template, values) {
  const allowed=new Set(['user','username','server','count','id','created_at','account_age','rules']);
  return String(template||'').replace(/\{([a-z_]+)\}/gi,(match,key)=>allowed.has(key.toLowerCase())?String(values[key.toLowerCase()]??''):match).slice(0,1900);
}
function claimEvent(db,guildId,userId,joinedAt,channelId) {
  const stamp=Number(joinedAt)||Date.now();
  const result=db.prepare('INSERT OR IGNORE INTO welcome_events(guild_id,user_id,joined_at,delivered_at,channel_id) VALUES(?,?,?,?,?)').run(guildId,userId,stamp,Date.now(),channelId||null);
  return result.changes===1;
}
function updateEventResults(db,guildId,userId,joinedAt,values) {
  const allowed=['role_result','dm_result','message_result','channel_id'];
  const entries=Object.entries(values).filter(([key])=>allowed.includes(key));
  if(!entries.length)return;
  db.prepare(`UPDATE welcome_events SET ${entries.map(([key])=>`${key}=@${key}`).join(',')} WHERE guild_id=@guild_id AND user_id=@user_id AND joined_at=@joined_at`).run({guild_id:guildId,user_id:userId,joined_at:Number(joinedAt)||Date.now(),...Object.fromEntries(entries)});
}
function stats(db,guildId) {
  const row=db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN delivered_at>=? THEN 1 ELSE 0 END) AS last_24h FROM welcome_events WHERE guild_id=?`).get(Date.now()-86400000,guildId);
  return {total:row.total||0,last24h:row.last_24h||0};
}
function resetSettings(db,guildId) {
  db.prepare('DELETE FROM welcome_settings WHERE guild_id=?').run(guildId);
  db.prepare('DELETE FROM welcome_phrases WHERE guild_id=?').run(guildId);
  return ensureSettings(db,guildId);
}

module.exports={DEFAULTS,ensureWelcomeSchema,ensureSettings,getSettings,updateSettings,setTemplate,addPhrase,listPhrases,clearPhrases,pickTemplate,formatTemplate,claimEvent,updateEventResults,stats,resetSettings};
