const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  ChannelType,
} = require('discord.js');
const fs = require('fs');
const path = require('path');

const TYPES = {
  morning: { label: 'أذكار الصباح', emoji: '🌤️', color: '#D6A84F', window: 'morning' },
  evening: { label: 'أذكار المساء', emoji: '🌙', color: '#5865F2', window: 'evening' },
  sleep: { label: 'أذكار النوم', emoji: '🛌', color: '#6C5CE7', window: 'sleep' },
  general: { label: 'أذكار متنوعة', emoji: '📿', color: '#2E8B75', window: 'general' },
};

const DEFAULTS = [
  ['morning','أصبحنا وأصبح الملك لله، والحمد لله، لا إله إلا الله وحده لا شريك له، له الملك وله الحمد وهو على كل شيء قدير.','صحيح مسلم',1],
  ['morning','اللهم بك أصبحنا وبك أمسينا، وبك نحيا وبك نموت وإليك النشور.','سنن الترمذي',1],
  ['morning','رضيت بالله ربًا، وبالإسلام دينًا، وبمحمد ﷺ نبيًا.','سنن أبي داود والترمذي',3],
  ['morning','حسبي الله لا إله إلا هو، عليه توكلت وهو رب العرش العظيم.','القرآن الكريم، سورة التوبة 129',7],
  ['evening','أمسينا وأمسى الملك لله، والحمد لله، لا إله إلا الله وحده لا شريك له، له الملك وله الحمد وهو على كل شيء قدير.','صحيح مسلم',1],
  ['evening','اللهم بك أمسينا وبك أصبحنا، وبك نحيا وبك نموت وإليك المصير.','سنن الترمذي',1],
  ['evening','رضيت بالله ربًا، وبالإسلام دينًا، وبمحمد ﷺ نبيًا.','سنن أبي داود والترمذي',3],
  ['sleep','باسمك اللهم أموت وأحيا.','صحيح البخاري',1],
  ['sleep','اللهم قني عذابك يوم تبعث عبادك.','سنن أبي داود والترمذي',3],
  ['sleep','آية الكرسي: الله لا إله إلا هو الحي القيوم، لا تأخذه سنة ولا نوم...','صحيح؛ البقرة 255',1],
  ['general','سبحان الله وبحمده.','صحيح البخاري ومسلم',100],
  ['general','لا إله إلا الله وحده لا شريك له، له الملك وله الحمد وهو على كل شيء قدير.','صحيح البخاري ومسلم',100],
  ['general','أستغفر الله وأتوب إليه.','صحيح البخاري',100],
];

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS adhkar_settings (
      guild_id TEXT PRIMARY KEY,
      enabled INTEGER DEFAULT 1,
      channel_id TEXT,
      timezone TEXT DEFAULT 'Asia/Riyadh',
      morning_time TEXT DEFAULT '06:00',
      evening_time TEXT DEFAULT '17:30',
      sleep_time TEXT DEFAULT '22:30',
      panel_message_id TEXT,
      panel_channel_id TEXT,
      daily_limit INTEGER DEFAULT 3,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS adhkar_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      source TEXT NOT NULL,
      count INTEGER DEFAULT 1,
      enabled INTEGER DEFAULT 1,
      position INTEGER DEFAULT 0,
      UNIQUE(kind, text)
    );
    CREATE TABLE IF NOT EXISTS adhkar_subscriptions (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      enabled INTEGER DEFAULT 1,
      morning_time TEXT DEFAULT '06:00',
      evening_time TEXT DEFAULT '17:30',
      sleep_time TEXT DEFAULT '22:30',
      delivery TEXT DEFAULT 'dm',
      last_morning TEXT,
      last_evening TEXT,
      last_sleep TEXT,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS adhkar_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT,
      kind TEXT NOT NULL,
      item_id INTEGER,
      event_type TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_adhkar_events_guild ON adhkar_events(guild_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_adhkar_subs_enabled ON adhkar_subscriptions(guild_id, enabled);
  `);
  const insert = db.prepare('INSERT OR IGNORE INTO adhkar_items(kind,text,source,count,position) VALUES (?,?,?,?,?)');
  DEFAULTS.forEach((row, i) => insert.run(row[0], row[1], row[2], row[3], i));
  const catalogPath = path.join(__dirname, '..', 'data', 'adhkar-catalog.json');
  if (fs.existsSync(catalogPath)) {
    try {
      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      const rows = Array.isArray(catalog.items) ? catalog.items : [];
      rows.forEach((row, i) => {
        if (!row?.text || !['morning','evening','sleep','general'].includes(row.kind)) return;
        insert.run(row.kind, String(row.text).slice(0, 10000), String(row.source || 'حصن المسلم').slice(0, 1000), Math.max(1, Number(row.count) || 1), 1000 + i);
      });
    } catch (error) { console.warn('Could not load adhkar catalog:', error.message); }
  }
}

function now() { return Date.now(); }
function settings(db, guildId) {
  let row = db.prepare('SELECT * FROM adhkar_settings WHERE guild_id=?').get(guildId);
  if (!row) {
    db.prepare('INSERT INTO adhkar_settings(guild_id,updated_at) VALUES (?,?)').run(guildId, now());
    row = db.prepare('SELECT * FROM adhkar_settings WHERE guild_id=?').get(guildId);
  }
  return row;
}
function updateSettings(db, guildId, values) {
  settings(db, guildId);
  const allowed = ['enabled','channel_id','timezone','morning_time','evening_time','sleep_time','daily_limit','panel_message_id','panel_channel_id'];
  const entries = Object.entries(values).filter(([k]) => allowed.includes(k));
  if (!entries.length) return settings(db, guildId);
  db.prepare(`UPDATE adhkar_settings SET ${entries.map(([k]) => `${k}=@${k}`).join(',')}, updated_at=@updated_at WHERE guild_id=@guild_id`).run({ guild_id:guildId, updated_at:now(), ...Object.fromEntries(entries) });
  return settings(db, guildId);
}
function validTime(value) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
function validTimezone(value) { try { new Intl.DateTimeFormat('en-US', { timeZone: value }).format(); return true; } catch { return false; } }
function getItem(db, kind, offset = 0) {
  const rows = db.prepare('SELECT * FROM adhkar_items WHERE kind IN (?,?) AND enabled=1 ORDER BY position,id').all(kind, kind === 'sleep' ? 'general' : 'general');
  if (!rows.length) return null;
  return rows[Math.abs(Number(offset) || 0) % rows.length];
}
function catalogStats(db) {
  return db.prepare('SELECT kind, COUNT(*) AS count FROM adhkar_items WHERE enabled=1 GROUP BY kind ORDER BY kind').all();
}
function searchItems(db, query, kind = null, limit = 8) {
  const text = String(query || '').trim();
  if (!text) return [];
  const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  const max = Math.max(1, Math.min(20, Number(limit) || 8));
  if (kind && TYPES[kind]) return db.prepare("SELECT * FROM adhkar_items WHERE enabled=1 AND kind IN (?, 'general') AND text LIKE ? ESCAPE '\\' ORDER BY position,id LIMIT ?").all(kind, like, max);
  return db.prepare("SELECT * FROM adhkar_items WHERE enabled=1 AND text LIKE ? ESCAPE '\\' ORDER BY position,id LIMIT ?").all(like, max);
}
function record(db, guildId, userId, kind, itemId, eventType) {
  db.prepare('INSERT INTO adhkar_events(guild_id,user_id,kind,item_id,event_type,created_at) VALUES (?,?,?,?,?,?)').run(guildId, userId || null, kind, itemId || null, eventType, now());
}
function subscription(db, guildId, userId) {
  return db.prepare('SELECT * FROM adhkar_subscriptions WHERE guild_id=? AND user_id=?').get(guildId, userId);
}
function upsertSubscription(db, guildId, userId, values = {}) {
  const existing = subscription(db, guildId, userId);
  const row = { guild_id:guildId, user_id:userId, enabled:1, morning_time:'06:00', evening_time:'17:30', sleep_time:'22:30', delivery:'dm', ...existing, ...values, updated_at:now() };
  db.prepare(`INSERT INTO adhkar_subscriptions(guild_id,user_id,enabled,morning_time,evening_time,sleep_time,delivery,updated_at)
    VALUES(@guild_id,@user_id,@enabled,@morning_time,@evening_time,@sleep_time,@delivery,@updated_at)
    ON CONFLICT(guild_id,user_id) DO UPDATE SET enabled=@enabled,morning_time=@morning_time,evening_time=@evening_time,sleep_time=@sleep_time,delivery=@delivery,updated_at=@updated_at`).run(row);
  return subscription(db, guildId, userId);
}

function panelEmbed(s, guild) {
  return new EmbedBuilder().setColor('#2E8B75').setTitle('📿 نظام الأذكار').setDescription('اجعل لسانك رطبًا بذكر الله\n\nاختر نوع الذكر من الأزرار بالأسفل، ويمكنك تفعيل التذكيرات الخاصة بك.\n\n**المحتوى:** أذكار الصباح والمساء والنوم وأذكار متنوعة\n**المصدر:** يُعرض مصدر مختصر مع كل ذكر، ولا تُرسل صور أو مرفقات تلقائيًا.').addFields({name:'الحالة',value:s.enabled?'🟢 التذكيرات مفعّلة':'⚪ التذكيرات متوقفة',inline:true},{name:'المنطقة الزمنية',value:s.timezone||'Asia/Riyadh',inline:true}).setFooter({text:`${guild.name} • نظام أذكار احترافي`}).setTimestamp();
}
function panelRows() {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('adhkar_show:morning').setLabel('أذكار الصباح').setEmoji('🌤️').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('adhkar_show:evening').setLabel('أذكار المساء').setEmoji('🌙').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('adhkar_show:sleep').setLabel('أذكار النوم').setEmoji('🛌').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('adhkar_show:general').setLabel('ذكر متنوع').setEmoji('📿').setStyle(ButtonStyle.Secondary)
  ), new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('adhkar_subscribe').setLabel('تفعيل التذكيرات').setEmoji('🔔').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('adhkar_unsubscribe').setLabel('إيقاف التذكيرات').setEmoji('🔕').setStyle(ButtonStyle.Danger)
  )];
}
function itemEmbed(item, kind, guild) {
  const meta = TYPES[kind] || TYPES.general;
  return new EmbedBuilder().setColor(meta.color).setTitle(`${meta.emoji} ${meta.label}`).setDescription(`> ${item.text}`).addFields({name:'التكرار المقترح',value:`${item.count} مرة`,inline:true},{name:'المصدر',value:item.source,inline:true}).setFooter({text:`${guild.name} • اضغط «التالي» لذكر آخر`}).setTimestamp();
}
function itemRows(kind, itemId) {
  return [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`adhkar_next:${kind}:${itemId}`).setLabel('ذكر آخر').setEmoji('➡️').setStyle(ButtonStyle.Primary), new ButtonBuilder().setCustomId(`adhkar_repeat:${kind}:${itemId}`).setLabel('تثبيت الذكر').setEmoji('📌').setStyle(ButtonStyle.Secondary))];
}
function commands() {
  return [
    new SlashCommandBuilder().setName('adhkar-setup').setDescription('تشغيل نظام الأذكار وإعداد القناة واللوحة الأولية').setDefaultMemberPermissions(32),
    new SlashCommandBuilder().setName('adhkar-panel').setDescription('نشر لوحة أذكار الصباح والمساء والنوم والذكر المتنوع').setDefaultMemberPermissions(32),
    new SlashCommandBuilder().setName('adhkar-config').setDescription('عرض أو ضبط أوقات الأذكار والمنطقة الزمنية للسيرفر').setDefaultMemberPermissions(32).addStringOption(o=>o.setName('timezone').setDescription('المنطقة الزمنية IANA مثل Asia/Riyadh').setRequired(false)).addStringOption(o=>o.setName('morning').setDescription('وقت الصباح HH:MM').setRequired(false)).addStringOption(o=>o.setName('evening').setDescription('وقت المساء HH:MM').setRequired(false)).addStringOption(o=>o.setName('sleep').setDescription('وقت النوم HH:MM').setRequired(false)),
    new SlashCommandBuilder().setName('adhkar-now').setDescription('عرض ذكر الآن حسب النوع الذي تختاره').addStringOption(o=>o.setName('type').setDescription('نوع الذكر').setRequired(false).addChoices({name:'الصباح',value:'morning'},{name:'المساء',value:'evening'},{name:'النوم',value:'sleep'},{name:'متنوع',value:'general'})),
    new SlashCommandBuilder().setName('adhkar-subscribe').setDescription('تشغيل أو إيقاف تذكيرات الأذكار الخاصة وضبط أوقاتها').addBooleanOption(o=>o.setName('enabled').setDescription('تفعيل التذكيرات').setRequired(true)).addStringOption(o=>o.setName('morning').setDescription('وقت الصباح HH:MM، حسب منطقة السيرفر').setRequired(false)).addStringOption(o=>o.setName('evening').setDescription('وقت المساء HH:MM، حسب منطقة السيرفر').setRequired(false)).addStringOption(o=>o.setName('sleep').setDescription('وقت النوم HH:MM، حسب منطقة السيرفر').setRequired(false)),
    new SlashCommandBuilder().setName('adhkar-search').setDescription('البحث في كتالوج الأذكار').addStringOption(o=>o.setName('query').setDescription('كلمة أو عبارة للبحث').setRequired(true).setMaxLength(80)).addStringOption(o=>o.setName('type').setDescription('تقييد البحث حسب النوع').setRequired(false).addChoices({name:'الصباح',value:'morning'},{name:'المساء',value:'evening'},{name:'النوم',value:'sleep'},{name:'متنوع',value:'general'})),
    new SlashCommandBuilder().setName('adhkar-stats').setDescription('عرض إحصاءات استخدام الأذكار والاشتراكات النشطة').setDefaultMemberPermissions(32),
  ].map(c=>c.toJSON());
}
function isAdmin(i) { return i.memberPermissions?.has(32); }
async function sendItem(i, kind, offset = 0, mode = 'reply') {
  const item = getItem(i.client.db, kind, offset);
  if (!item) return i.reply({content:'لا يوجد ذكر متاح لهذا النوع حاليًا.',ephemeral:true});
  record(i.client.db, i.guild.id, i.user.id, kind, item.id, 'view');
  const payload = {embeds:[itemEmbed(item,kind,i.guild)],components:itemRows(kind,item.id)};
  return mode === 'update' ? i.update(payload) : i.reply(payload);
}
async function handleCommand(i) {
  const database = i.client.db;
  if (['adhkar-setup','adhkar-panel','adhkar-config','adhkar-stats'].includes(i.commandName) && !isAdmin(i)) return i.reply({content:'❌ هذا الأمر مخصص لإدارة السيرفر.',ephemeral:true});
  if (i.commandName === 'adhkar-setup') { updateSettings(database,i.guild.id,{enabled:1,channel_id:i.channel.id}); return i.reply({embeds:[panelEmbed(settings(database,i.guild.id),i.guild)],components:panelRows(),ephemeral:true}); }
  if (i.commandName === 'adhkar-panel') { const s=updateSettings(database,i.guild.id,{channel_id:i.channel.id,enabled:1}); const msg=await i.channel.send({embeds:[panelEmbed(s,i.guild)],components:panelRows()}); updateSettings(database,i.guild.id,{panel_channel_id:i.channel.id,panel_message_id:msg.id}); return i.reply({content:`✅ تم إرسال لوحة الأذكار: ${msg}`,ephemeral:true}); }
  if (i.commandName === 'adhkar-config') { const values={}; for (const [key,opt] of [['timezone','timezone'],['morning','morning_time'],['evening','evening_time'],['sleep','sleep_time']]) { const v=i.options.getString(key); if(v){ if(key==='timezone'&&!validTimezone(v)) return i.reply({content:'❌ المنطقة الزمنية غير صالحة. استخدم اسم IANA مثل Asia/Riyadh أو Europe/London.',ephemeral:true}); if(key!=='timezone'&&!validTime(v)) return i.reply({content:`❌ وقت ${key} يجب أن يكون بصيغة HH:MM.`,ephemeral:true}); values[opt]=v; }} const s=updateSettings(database,i.guild.id,values); return i.reply({content:`📿 **إعدادات الأذكار**\nالحالة: ${s.enabled?'مفعلة':'متوقفة'}\nالقناة: ${s.channel_id ? '<#'+s.channel_id+'>' : 'غير محددة'}\nالمنطقة: ${s.timezone}\nالصباح: ${s.morning_time}\nالمساء: ${s.evening_time}\nالنوم: ${s.sleep_time}\n\nلتغييرها: /adhkar-config timezone:Asia/Riyadh morning:06:00 evening:17:30 sleep:22:30`,ephemeral:true}); }
  if (i.commandName === 'adhkar-now') return sendItem(i, i.options.getString('type') || 'general');
  if (i.commandName === 'adhkar-search') {
    const rows = searchItems(database, i.options.getString('query'), i.options.getString('type'));
    if (!rows.length) return i.reply({content:'🔎 لم أعثر على ذكر مطابق. جرّب كلمة أقصر أو ابحث في نوع آخر.',ephemeral:true});
    return i.reply({content:rows.map((item,n)=>`${n+1}. **${TYPES[item.kind]?.label||'ذكر'}**\n${item.text}\n_المصدر: ${item.source} — التكرار: ${item.count}_`).join('\n\n').slice(0,3900),ephemeral:true});
  }
  if (i.commandName === 'adhkar-subscribe') { const enabled=i.options.getBoolean('enabled'), server=settings(database,i.guild.id), values={enabled:enabled?1:0}; for(const [option,key] of [['morning','morning_time'],['evening','evening_time'],['sleep','sleep_time']]){const value=i.options.getString(option);if(value){if(!validTime(value))return i.reply({content:`❌ وقت ${option} يجب أن يكون بصيغة HH:MM.`,ephemeral:true});values[key]=value;}} if(enabled){const existing=subscription(database,i.guild.id,i.user.id);for(const [key,serverKey] of [['morning_time','morning_time'],['evening_time','evening_time'],['sleep_time','sleep_time']])if(!existing?.[key]&&!values[key])values[key]=server[serverKey];} upsertSubscription(database,i.guild.id,i.user.id,values); return i.reply({content:enabled?'🔔 تم تفعيل تذكيرات الأذكار لك. ستصلك في الخاص حسب الأوقات المحفوظة.':'🔕 تم إيقاف التذكيرات لك.',ephemeral:true}); }
  if (i.commandName === 'adhkar-stats') { const s=database.prepare('SELECT COUNT(*) AS total, COUNT(DISTINCT user_id) AS users FROM adhkar_events WHERE guild_id=?').get(i.guild.id); const subs=database.prepare('SELECT COUNT(*) AS n FROM adhkar_subscriptions WHERE guild_id=? AND enabled=1').get(i.guild.id); return i.reply({content:`📊 **إحصائيات الأذكار**\nالمشاهدات: **${s.total||0}**\nالمستفيدون: **${s.users||0}**\nالتذكيرات المفعلة: **${subs.n||0}**`,ephemeral:true}); }
}
async function handleButton(i) {
  if (i.customId === 'adhkar_subscribe' || i.customId === 'adhkar_unsubscribe') { const enabled=i.customId==='adhkar_subscribe'; upsertSubscription(i.client.db,i.guild.id,i.user.id,{enabled:enabled?1:0}); return i.reply({content:enabled?'🔔 فُعّلت التذكيرات الخاصة بك.':'🔕 أُوقفت التذكيرات الخاصة بك.',ephemeral:true}); }
  if (i.customId.startsWith('adhkar_show:')) return sendItem(i,i.customId.split(':')[1]);
  if (i.customId.startsWith('adhkar_next:')) { const [,kind,id]=i.customId.split(':'); return sendItem(i,kind,Number(id)+1,'update'); }
  if (i.customId.startsWith('adhkar_repeat:')) { const [,kind,id]=i.customId.split(':'); const item=i.client.db.prepare('SELECT * FROM adhkar_items WHERE id=?').get(Number(id)); if(!item) return i.reply({content:'لم يعد هذا الذكر متاحًا.',ephemeral:true}); record(i.client.db,i.guild.id,i.user.id,kind,item.id,'repeat'); return i.reply({content:`📿 **${item.text}**\n\nالتكرار المقترح: **${item.count}** مرة\nالمصدر: ${item.source}`,ephemeral:true}); }
}
function localParts(date, timeZone) { const f=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}); const p=Object.fromEntries(f.formatToParts(date).filter(x=>x.type!=='literal').map(x=>[x.type,x.value])); return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`}; }
async function schedulerTick(client, database) {
  for (const s of database.prepare('SELECT * FROM adhkar_settings WHERE enabled=1').all()) {
    let parts;try{parts=localParts(new Date(),s.timezone||'Asia/Riyadh')}catch(error){console.warn('[adhkar] invalid timezone for guild',s.guild_id);continue;}
    const subs=database.prepare('SELECT * FROM adhkar_subscriptions WHERE guild_id=? AND enabled=1').all(s.guild_id);
    for (const sub of subs) {
      const due=[['morning',sub.morning_time||s.morning_time],['evening',sub.evening_time||s.evening_time],['sleep',sub.sleep_time||s.sleep_time]].find(([,t])=>t===parts.time);
      if(!due)continue;
      const key=`last_${due[0]}`;
      if(sub[key]===parts.date)continue;
      const user=await client.users.fetch(sub.user_id).catch(()=>null); if(!user) continue;
      const item=getItem(database,due[0]); if(!item) continue;
      await user.send({embeds:[itemEmbed(item,due[0],{name:'تذكيرك اليوم'})],components:itemRows(due[0],item.id)}).then(()=>{database.prepare(`UPDATE adhkar_subscriptions SET ${key}=?,updated_at=? WHERE guild_id=? AND user_id=?`).run(parts.date,now(),s.guild_id,sub.user_id); record(database,s.guild_id,sub.user_id,due[0],item.id,'scheduled');}).catch(()=>{});
    }
  }
}
module.exports={ensureSchema,commands,handleCommand,handleButton,schedulerTick,settings,panelEmbed,panelRows,validTime,validTimezone,catalogStats,searchItems};
