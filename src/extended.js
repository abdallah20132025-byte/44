const http = require('http');
const fs = require('fs');
const path = require('path');
const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  PermissionFlagsBits, ChannelType, Events
} = require('discord.js');

const XP_COOLDOWN = 60_000;
const xpCache = new Map();
const giveawayTimers = new Map();
function safeJson(value, fallback=[]) { try { return JSON.parse(value || '[]'); } catch { return fallback; } }
function hash(value) { const crypto = require('crypto'); return crypto.createHash('sha256').update(String(value || '')).digest('hex').slice(0, 24); }

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, actor_id TEXT,
      action TEXT NOT NULL, target_id TEXT, details TEXT, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS member_levels (
      guild_id TEXT NOT NULL, user_id TEXT NOT NULL, xp INTEGER NOT NULL DEFAULT 0,
      level INTEGER NOT NULL DEFAULT 0, messages INTEGER NOT NULL DEFAULT 0,
      voice_minutes INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
      PRIMARY KEY(guild_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS feature_settings (
      guild_id TEXT PRIMARY KEY, log_channel_id TEXT, welcome_channel_id TEXT,
      goodbye_channel_id TEXT, autorole_id TEXT, level_channel_id TEXT,
      suggestion_channel_id TEXT, giveaway_channel_id TEXT, xp_enabled INTEGER DEFAULT 1,
      automod_enabled INTEGER DEFAULT 1, retention_days INTEGER DEFAULT 30,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL,
      channel_id TEXT, message_id TEXT, content TEXT NOT NULL, status TEXT DEFAULT 'pending',
      votes_up INTEGER DEFAULT 0, votes_down INTEGER DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS giveaways (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL,
      message_id TEXT, prize TEXT NOT NULL, winner_count INTEGER NOT NULL DEFAULT 1,
      ends_at INTEGER NOT NULL, ended INTEGER DEFAULT 0, winners TEXT, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS integrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, provider TEXT NOT NULL,
      channel_id TEXT NOT NULL, url TEXT NOT NULL, last_key TEXT, enabled INTEGER DEFAULT 1,
      created_at INTEGER NOT NULL, UNIQUE(guild_id,provider,url)
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_guild_time ON audit_logs(guild_id,created_at);
    CREATE INDEX IF NOT EXISTS idx_levels_guild_xp ON member_levels(guild_id,xp DESC);
    CREATE INDEX IF NOT EXISTS idx_giveaways_due ON giveaways(ended,ends_at);
  `);
}

function settings(db, guildId) {
  let row = db.prepare('SELECT * FROM feature_settings WHERE guild_id=?').get(guildId);
  if (!row) {
    db.prepare('INSERT INTO feature_settings(guild_id,updated_at) VALUES(?,?)').run(guildId, Date.now());
    row = db.prepare('SELECT * FROM feature_settings WHERE guild_id=?').get(guildId);
  }
  return row;
}
function updateSettings(db, guildId, values) {
  settings(db, guildId);
  const allowed = ['log_channel_id','welcome_channel_id','goodbye_channel_id','autorole_id','level_channel_id','suggestion_channel_id','giveaway_channel_id','goodbye_template','xp_enabled','automod_enabled','retention_days'];
  const entries = Object.entries(values).filter(([k]) => allowed.includes(k));
  if (!entries.length) return settings(db, guildId);
  db.prepare(`UPDATE feature_settings SET ${entries.map(([k])=>`${k}=@${k}`).join(',')},updated_at=@updated_at WHERE guild_id=@guild_id`).run({guild_id:guildId,updated_at:Date.now(),...Object.fromEntries(entries)});
  return settings(db, guildId);
}
function audit(db, guildId, action, actorId, targetId, details={}) {
  db.prepare('INSERT INTO audit_logs(guild_id,actor_id,action,target_id,details,created_at) VALUES(?,?,?,?,?,?)').run(guildId,actorId||null,action,targetId||null,JSON.stringify(details),Date.now());
}
function levelForXp(xp) { return Math.max(0, Math.floor(Math.sqrt(Math.max(0,xp)/100))); }
function xpForLevel(level) { return level * level * 100; }
function addXp(db, guildId, userId, amount=10) {
  const old = db.prepare('SELECT * FROM member_levels WHERE guild_id=? AND user_id=?').get(guildId,userId) || {xp:0,level:0,messages:0,voice_minutes:0};
  const xp = old.xp + amount, level = levelForXp(xp);
  db.prepare(`INSERT INTO member_levels(guild_id,user_id,xp,level,messages,voice_minutes,updated_at) VALUES(@guild_id,@user_id,@xp,@level,@messages,@voice_minutes,@updated_at)
    ON CONFLICT(guild_id,user_id) DO UPDATE SET xp=@xp,level=@level,messages=member_levels.messages+1,updated_at=@updated_at`).run({guild_id:guildId,user_id:userId,xp,level,messages:(old.messages||0)+1,voice_minutes:old.voice_minutes||0,updated_at:Date.now()});
  return {oldLevel:old.level||0,level,xp,nextXp:xpForLevel(level+1)};
}
function rowsForSettings(s) { return `سجل: ${s.log_channel_id?`<#${s.log_channel_id}>`:'غير محدد'}\nترحيب: ${s.welcome_channel_id?`<#${s.welcome_channel_id}>`:'غير محدد'}\nمغادرة: ${s.goodbye_channel_id?`<#${s.goodbye_channel_id}>`:'غير محدد'}\nAuto-role: ${s.autorole_id?`<@&${s.autorole_id}>`:'غير محدد'}\nXP: ${s.xp_enabled?'مفعل':'متوقف'}\nAutoMod: ${s.automod_enabled?'مفعل':'متوقف'}\nاحتفاظ التسجيلات: ${s.retention_days} يوم` }

const commands = [
  new SlashCommandBuilder().setName('bot-settings').setDescription('ضبط السجلات والمستويات والـ AutoMod والرتبة التلقائية').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption(o=>o.setName('log').setDescription('قناة السجلات').addChannelTypes(ChannelType.GuildText).setRequired(false))
    .addChannelOption(o=>o.setName('goodbye').setDescription('قناة المغادرة').addChannelTypes(ChannelType.GuildText).setRequired(false))
    .addChannelOption(o=>o.setName('levels').setDescription('قناة إشعارات المستويات').addChannelTypes(ChannelType.GuildText).setRequired(false))
    .addChannelOption(o=>o.setName('suggestions').setDescription('قناة الاقتراحات').addChannelTypes(ChannelType.GuildText).setRequired(false))
    .addRoleOption(o=>o.setName('autorole').setDescription('الرتبة التلقائية').setRequired(false))
    .addIntegerOption(o=>o.setName('retention_days').setDescription('مدة الاحتفاظ بالتسجيلات الصوتية بالأيام').setMinValue(1).setMaxValue(3650).setRequired(false))
    .addBooleanOption(o=>o.setName('xp_enabled').setDescription('تفعيل XP').setRequired(false))
    .addBooleanOption(o=>o.setName('automod_enabled').setDescription('تفعيل AutoMod').setRequired(false)),
  new SlashCommandBuilder().setName('server-info').setDescription('عرض إحصاءات السيرفر والنشاط والاقتراحات والسحوبات').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('rank').setDescription('عرض مستواك ونقاط XP والتقدم للمستوى التالي'),
  new SlashCommandBuilder().setName('leaderboard').setDescription('عرض قائمة أعلى أعضاء السيرفر في نقاط XP'),
  new SlashCommandBuilder().setName('suggest').setDescription('إرسال اقتراح جديد إلى إدارة السيرفر').addStringOption(o=>o.setName('text').setDescription('نص الاقتراح').setRequired(true).setMaxLength(1800)),
  new SlashCommandBuilder().setName('suggestion-review').setDescription('تحديث حالة اقتراح ومراجعة نتيجته').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).addIntegerOption(o=>o.setName('id').setDescription('رقم الاقتراح').setRequired(true)).addStringOption(o=>o.setName('status').setDescription('الحالة').setRequired(true).addChoices({name:'قبول',value:'accepted'},{name:'رفض',value:'rejected'},{name:'قيد المراجعة',value:'pending'})),
  new SlashCommandBuilder().setName('giveaway-start').setDescription('إنشاء سحب جديد وتحديد الجائزة والمدة والفائزين').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).addStringOption(o=>o.setName('prize').setDescription('الجائزة').setRequired(true)).addIntegerOption(o=>o.setName('minutes').setDescription('المدة بالدقائق').setRequired(true).setMinValue(1).setMaxValue(10080)).addIntegerOption(o=>o.setName('winners').setDescription('عدد الفائزين').setRequired(false).setMinValue(1).setMaxValue(20)),
  new SlashCommandBuilder().setName('giveaway-end').setDescription('إنهاء سحب نشط واختيار الفائزين الآن').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).addIntegerOption(o=>o.setName('id').setDescription('رقم السحب').setRequired(true)),
  new SlashCommandBuilder().setName('integration-add').setDescription('إعداد إشعار Twitch أو YouTube وإرساله إلى قناة').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).addStringOption(o=>o.setName('provider').setDescription('المصدر').setRequired(true).addChoices({name:'Twitch',value:'twitch'},{name:'YouTube',value:'youtube'})).addStringOption(o=>o.setName('url').setDescription('رابط RSS أو Webhook').setRequired(true)).addChannelOption(o=>o.setName('channel').setDescription('قناة الإشعارات').addChannelTypes(ChannelType.GuildText).setRequired(true)),
  new SlashCommandBuilder().setName('integration-list').setDescription('عرض تكاملات وإشعارات Twitch وYouTube المفعلة').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('mod').setDescription('تنفيذ تحذير أو Timeout أو Kick أو Ban على عضو').setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers).addUserOption(o=>o.setName('member').setDescription('العضو').setRequired(true)).addStringOption(o=>o.setName('action').setDescription('الإجراء').setRequired(true).addChoices({name:'تحذير',value:'warn'},{name:'Timeout',value:'timeout'},{name:'Kick',value:'kick'},{name:'Ban',value:'ban'})).addIntegerOption(o=>o.setName('minutes').setDescription('مدة Timeout بالدقائق').setMinValue(1).setMaxValue(40320)).addStringOption(o=>o.setName('reason').setDescription('السبب').setMaxLength(500)),
].map(c=>c.toJSON());
const commandNames = new Set(commands.map(c=>c.name));

async function sendLog(client, guild, action, actorId, targetId, details={}) {
  const db=client.db, s=settings(db,guild.id); audit(db,guild.id,action,actorId,targetId,details);
  const ch=s.log_channel_id && guild.channels.cache.get(s.log_channel_id); if(!ch?.isTextBased()) return;
  await ch.send({embeds:[new EmbedBuilder().setColor('#5865F2').setTitle(`📋 ${action}`).setDescription(Object.entries(details).map(([k,v])=>`**${k}:** ${String(v).slice(0,500)}`).join('\n')||'—').setFooter({text:`المنفذ: ${actorId||'system'}`}).setTimestamp()]}).catch(()=>{});
}

async function endGiveaway(client, row) {
  const guild=client.guilds.cache.get(row.guild_id), channel=guild?.channels.cache.get(row.channel_id); if(!guild||!channel) return;
  const message=await channel.messages.fetch(row.message_id).catch(()=>null); if(!message) return;
  const users=[...message.reactions.cache.get('🎉')?.users.cache.values()||[]].filter(u=>!u.bot);
  const winners=[]; const pool=[...users]; while(pool.length&&winners.length<row.winner_count) winners.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);
  client.db.prepare('UPDATE giveaways SET ended=1,winners=? WHERE id=?').run(JSON.stringify(winners.map(w=>w.id)),row.id);
  await channel.send(`🎉 انتهى السحب **#${row.id}** على **${row.prize}**\nالفائزون: ${winners.length?winners.map(w=>`<@${w.id}>`).join(', '):'لا يوجد مشاركون'}`).catch(()=>{});
}
function scheduleGiveaways(client) {
  for (const row of client.db.prepare('SELECT * FROM giveaways WHERE ended=0 AND ends_at<=?').all(Date.now())) endGiveaway(client,row).catch(()=>{});
  for (const row of client.db.prepare('SELECT * FROM giveaways WHERE ended=0 AND ends_at>?').all(Date.now())) { if(!giveawayTimers.has(row.id)) giveawayTimers.set(row.id,setTimeout(()=>{giveawayTimers.delete(row.id);endGiveaway(client,row).catch(()=>{});},Math.min(row.ends_at-Date.now(),2**31-1)).unref()); }
}

async function handleCommand(i) {
  const db=i.client.db, guild=i.guild, s=settings(db,guild.id);
  if(i.commandName==='bot-settings') {
    const values={}; const channelMap=[['log','log_channel_id'],['goodbye','goodbye_channel_id'],['levels','level_channel_id'],['suggestions','suggestion_channel_id']];
    for(const [key,column] of channelMap){const ch=i.options.getChannel(key);if(ch)values[column]=ch.id;}
    const role=i.options.getRole('autorole');if(role)values.autorole_id=role.id;
    for(const [key,column] of [['retention_days','retention_days'],['xp_enabled','xp_enabled'],['automod_enabled','automod_enabled']]){const value=key.endsWith('enabled')?i.options.getBoolean(key):i.options.getInteger(key);if(value!==null)values[column]=value?1:0;}
    if(values.retention_days)values.retention_days=i.options.getInteger('retention_days');
    const fresh=Object.keys(values).length?updateSettings(db,guild.id,values):s;
    return i.reply({content:`⚙️ **إعدادات الميزات**\n${rowsForSettings(fresh)}\n\nتم حفظ التغييرات.`,ephemeral:true});
  }
  if(i.commandName==='rank'||i.commandName==='leaderboard') {
    if(i.commandName==='rank'){const r=db.prepare('SELECT * FROM member_levels WHERE guild_id=? AND user_id=?').get(guild.id,i.user.id)||{xp:0,level:0,messages:0}; return i.reply({embeds:[new EmbedBuilder().setColor('#f1c40f').setTitle(`🏆 مستوى ${i.user.username}`).setDescription(`المستوى: **${r.level}**\nXP: **${r.xp}**\nالتقدم للمستوى التالي: **${r.xp-xpForLevel(r.level)} / ${xpForLevel(r.level+1)-xpForLevel(r.level)}**\nالرسائل المحتسبة: **${r.messages}**`)],ephemeral:true});}
    const list=db.prepare('SELECT * FROM member_levels WHERE guild_id=? ORDER BY xp DESC LIMIT 10').all(guild.id); return i.reply({content:list.length?list.map((r,n)=>`**${n+1}.** <@${r.user_id}> — مستوى ${r.level} (${r.xp} XP)`).join('\n'):'لا توجد بيانات XP بعد.',ephemeral:true});
  }
  if(i.commandName==='server-info') {
    const members=guild.memberCount||guild.members.cache.size, channels=guild.channels.cache.size, roles=guild.roles.cache.size;
    const logs=db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE guild_id=?').get(guild.id).n;
    const suggestions=db.prepare('SELECT COUNT(*) n FROM suggestions WHERE guild_id=?').get(guild.id).n;
    const giveaways=db.prepare('SELECT COUNT(*) n FROM giveaways WHERE guild_id=?').get(guild.id).n;
    return i.reply({embeds:[new EmbedBuilder().setColor('#5865F2').setTitle(`📊 تحليلات ${guild.name}`).addFields({name:'السيرفر',value:`الأعضاء: ${members}\nالقنوات: ${channels}\nالرتب: ${roles}`,inline:true},{name:'النشاط',value:`سجلات: ${logs}\nاقتراحات: ${suggestions}\nسحوبات: ${giveaways}`,inline:true}).setTimestamp()],ephemeral:true});
  }
  if(i.commandName==='suggest') {
    const text=i.options.getString('text'), row=db.prepare('INSERT INTO suggestions(guild_id,user_id,content,created_at) VALUES(?,?,?,?)').run(guild.id,i.user.id,text,Date.now()), id=row.lastInsertRowid;
    const ch=s.suggestion_channel_id?guild.channels.cache.get(s.suggestion_channel_id):i.channel; const msg=await ch.send({embeds:[new EmbedBuilder().setColor('#3498db').setTitle(`💡 اقتراح #${id}`).setDescription(text).setFooter({text:`من ${i.user.tag} • قيد المراجعة`})],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`suggest_up:${id}`).setLabel('مؤيد 0').setEmoji('👍').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId(`suggest_down:${id}`).setLabel('غير مؤيد 0').setEmoji('👎').setStyle(ButtonStyle.Danger))]}).catch(()=>null);
    if(msg) db.prepare('UPDATE suggestions SET channel_id=?,message_id=? WHERE id=?').run(ch.id,msg.id,id); await sendLog(i.client,guild,'اقتراح جديد',i.user.id,null,{id,content:text}); return i.reply({content:`✅ تم إرسال اقتراحك برقم **#${id}**.`,ephemeral:true});
  }
  if(i.commandName==='suggestion-review'){const id=i.options.getInteger('id'),status=i.options.getString('status'),row=db.prepare('SELECT * FROM suggestions WHERE id=? AND guild_id=?').get(id,guild.id);if(!row)return i.reply({content:'❌ الاقتراح غير موجود.',ephemeral:true});db.prepare('UPDATE suggestions SET status=? WHERE id=?').run(status,id);await sendLog(i.client,guild,'تحديث اقتراح',i.user.id,row.user_id,{id,status});return i.reply(`✅ تم تحديث الاقتراح #${id} إلى **${status}**.`);}
  if(i.commandName==='giveaway-start'){const prize=i.options.getString('prize'),minutes=i.options.getInteger('minutes'),winners=i.options.getInteger('winners')||1;const row=db.prepare('INSERT INTO giveaways(guild_id,channel_id,prize,winner_count,ends_at,created_at) VALUES(?,?,?,?,?,?)').run(guild.id,i.channel.id,prize,winners,Date.now()+minutes*60000,Date.now()),id=row.lastInsertRowid;const msg=await i.channel.send({embeds:[new EmbedBuilder().setColor('#e91e63').setTitle(`🎉 سحب #${id}`).setDescription(`الجائزة: **${prize}**\nالفائزون: **${winners}**\nينتهي بعد: **${minutes} دقيقة**\nاضغط 🎉 للمشاركة.`)]});await msg.react('🎉');db.prepare('UPDATE giveaways SET message_id=? WHERE id=?').run(msg.id,id);scheduleGiveaways(i.client);return i.reply({content:`✅ بدأ السحب #${id}.`,ephemeral:true});}
  if(i.commandName==='giveaway-end'){const row=db.prepare('SELECT * FROM giveaways WHERE id=? AND guild_id=?').get(i.options.getInteger('id'),guild.id);if(!row||row.ended)return i.reply({content:'❌ السحب غير موجود أو منتهٍ.',ephemeral:true});await endGiveaway(i.client,row);return i.reply({content:'✅ تم إنهاء السحب.',ephemeral:true});}
  if(i.commandName==='integration-add'){const provider=i.options.getString('provider'),url=i.options.getString('url'),ch=i.options.getChannel('channel');try{db.prepare('INSERT OR REPLACE INTO integrations(guild_id,provider,channel_id,url,created_at) VALUES(?,?,?,?,?)').run(guild.id,provider,ch.id,url,Date.now());return i.reply({content:`✅ تمت إضافة إشعارات ${provider} إلى ${ch}.\nملاحظة: يُستخدم الرابط كـ RSS/Webhook ويحتاج عامل polling خارجي أو Webhook مستلم.`,ephemeral:true});}catch(e){return i.reply({content:'❌ تعذر حفظ التكامل.',ephemeral:true});}}
  if(i.commandName==='integration-list'){const rows=db.prepare('SELECT * FROM integrations WHERE guild_id=? AND enabled=1').all(guild.id);return i.reply({content:rows.length?rows.map(r=>`#${r.id} ${r.provider} → <#${r.channel_id}> — ${r.url}`).join('\n'):'لا توجد تكاملات.',ephemeral:true});}
  if(i.commandName==='mod'){const member=await guild.members.fetch(i.options.getUser('member').id).catch(()=>null),action=i.options.getString('action'),reason=i.options.getString('reason')||'بدون سبب';if(!member)return i.reply({content:'❌ العضو غير موجود.',ephemeral:true});try{if(action==='warn')await member.send(`⚠️ تم تحذيرك في ${guild.name}: ${reason}`).catch(()=>{});if(action==='timeout')await member.timeout((i.options.getInteger('minutes')||10)*60000,reason);if(action==='kick')await member.kick(reason);if(action==='ban')await member.ban({reason});await sendLog(i.client,guild,`Moderation: ${action}`,i.user.id,member.id,{reason});return i.reply(`✅ تم تنفيذ **${action}** على <@${member.id}>.`);}catch(e){return i.reply({content:`❌ تعذر التنفيذ: ${e.message}`,ephemeral:true});}}
}

async function handleButton(i) {
  const db=i.client.db;
  if(i.customId.startsWith('suggest_')){const [kind,id]=i.customId.split(':'),suggestionId=Number(id),row=db.prepare('SELECT * FROM suggestions WHERE id=?').get(suggestionId);if(!row)return i.reply({content:'❌ الاقتراح غير موجود.',ephemeral:true});const vote=kind==='suggest_up'?'up':'down',existing=db.prepare('SELECT vote FROM suggestion_votes WHERE suggestion_id=? AND user_id=?').get(suggestionId,i.user.id);if(existing?.vote===vote)return i.reply({content:'ℹ️ صوتك مسجل مسبقًا لهذا الخيار.',ephemeral:true});if(existing){const previous=existing.vote==='up'?'votes_up':'votes_down';db.prepare(`UPDATE suggestions SET ${previous}=${previous}-1 WHERE id=?`).run(suggestionId);db.prepare('UPDATE suggestion_votes SET vote=?,created_at=? WHERE suggestion_id=? AND user_id=?').run(vote,Date.now(),suggestionId,i.user.id);}else{db.prepare('INSERT INTO suggestion_votes(suggestion_id,user_id,vote,created_at) VALUES(?,?,?,?)').run(suggestionId,i.user.id,vote,Date.now());}const col=vote==='up'?'votes_up':'votes_down';db.prepare(`UPDATE suggestions SET ${col}=${col}+1 WHERE id=?`).run(suggestionId);const fresh=db.prepare('SELECT * FROM suggestions WHERE id=?').get(suggestionId);return i.update({components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`suggest_up:${id}`).setLabel(`مؤيد ${fresh.votes_up}`).setEmoji('👍').setStyle(ButtonStyle.Success),new ButtonBuilder().setCustomId(`suggest_down:${id}`).setLabel(`غير مؤيد ${fresh.votes_down}`).setEmoji('👎').setStyle(ButtonStyle.Danger))]});}
}
function attach(client) {
  client.on('messageCreate', async message=>{
    try {
      if(!message.guild||message.author.bot)return;
      const s=settings(client.db,message.guild.id), c=client.db.prepare('SELECT * FROM xp_config WHERE guild_id=?').get(message.guild.id)||{enabled:s.xp_enabled,cooldown_seconds:60,daily_cap:1000,base_xp:10,ignored_channels:'[]'};
      const ignored=safeJson(c.ignored_channels); if(!s.xp_enabled||c.enabled===0||ignored.includes(message.channel.id))return;
      const key=`${message.guild.id}:${message.author.id}`,now=Date.now(),last=xpCache.get(key)||0,contentHash=hash(message.content.trim().toLowerCase());
      if(now-last<Math.max(5,Number(c.cooldown_seconds)||60)*1000)return;
      const day=new Date(now).toISOString().slice(0,10),daily=client.db.prepare('SELECT * FROM xp_daily WHERE guild_id=? AND user_id=? AND day=?').get(message.guild.id,message.author.id,day);
      if(daily?.last_hash===contentHash||Number(daily?.earned||0)>=Number(c.daily_cap||1000))return;
      const amount=Math.max(1,Number(c.base_xp)||10)+Math.floor(Math.random()*6),allowed=Math.min(amount,Math.max(0,Number(c.daily_cap||1000)-Number(daily?.earned||0)));if(!allowed)return;
      xpCache.set(key,now);client.db.prepare('INSERT INTO xp_daily(guild_id,user_id,day,earned,last_hash,last_at) VALUES(?,?,?,?,?,?) ON CONFLICT(guild_id,user_id,day) DO UPDATE SET earned=xp_daily.earned+excluded.earned,last_hash=excluded.last_hash,last_at=excluded.last_at').run(message.guild.id,message.author.id,day,allowed,contentHash,now);
      const r=addXp(client.db,message.guild.id,message.author.id,allowed);if(r.level>r.oldLevel){const ch=c.level_channel_id?message.guild.channels.cache.get(c.level_channel_id):(s.level_channel_id?message.guild.channels.cache.get(s.level_channel_id):message.channel);ch?.send(`🎉 مبروك <@${message.author.id}>! وصلت إلى المستوى **${r.level}**.`).catch(()=>{});}
    } catch (error) {
      console.error('[XP] message processing failed:', error);
    }
  });
  client.on('guildMemberAdd',member=>{const s=settings(client.db,member.guild.id);if(s.autorole_id){const role=member.guild.roles.cache.get(s.autorole_id);if(role&&role.position<member.guild.members.me?.roles.highest.position)member.roles.add(role,'Auto-role').catch(()=>{});}});
  client.on('guildMemberRemove',member=>{const s=settings(client.db,member.guild.id),ch=s.goodbye_channel_id&&member.guild.channels.cache.get(s.goodbye_channel_id);ch?.send(`👋 غادر السيرفر **${member.user?.tag||member.id}**.`).catch(()=>{});});
  client.once(Events.ClientReady,()=>{scheduleGiveaways(client);setInterval(()=>scheduleGiveaways(client),60_000).unref();});
}
function startDashboard(client) {
  const port=Number(process.env.DASHBOARD_PORT||0);if(!port)return null;
  const server=http.createServer((req,res)=>{if(req.url!=='/api/analytics'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});return res.end('<h1>DarkBot Analytics</h1><p>استخدم /api/analytics</p>');}const data=client.guilds.cache.map(g=>{const s=client.db.prepare('SELECT COUNT(*) n FROM audit_logs WHERE guild_id=?').get(g.id).n,xp=client.db.prepare('SELECT COALESCE(SUM(xp),0) n FROM member_levels WHERE guild_id=?').get(g.id).n;return {id:g.id,name:g.name,members:g.memberCount,auditLogs:s,totalXp:xp};});res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(data));});server.on('error',error=>console.error('[Analytics] server error:',error));server.listen(port,()=>console.log(`Dashboard listening on ${port}`));return server;
}
module.exports={ensureSchema,commands,commandNames,handleCommand,handleButton,attach,startDashboard,settings,updateSettings,audit};
