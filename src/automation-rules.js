'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');

const MAX_RULES_PER_GUILD = 25;
const MAX_TRIGGER_LENGTH = 100;
const MAX_MESSAGE_LENGTH = 1000;
const MAX_EXECUTIONS = 5000;
const MAX_COOLDOWN_KEYS = 10000;
const COOLDOWN_MS = 30_000;
const EVENT_TYPES = ['member_join', 'keyword_message'];
const ACTION_TYPES = ['welcome_message', 'log_message', 'assign_role'];
const cooldowns = new Map();

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS automation_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      event TEXT NOT NULL CHECK(event IN ('member_join','keyword_message')),
      trigger_text TEXT,
      action TEXT NOT NULL CHECK(action IN ('welcome_message','log_message','assign_role')),
      channel_id TEXT,
      role_id TEXT,
      message TEXT,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
      created_by TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_automation_rules_guild_enabled ON automation_rules(guild_id,enabled);
    CREATE TABLE IF NOT EXISTS automation_executions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id INTEGER NOT NULL,
      guild_id TEXT NOT NULL,
      member_id TEXT,
      status TEXT NOT NULL,
      detail TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_automation_executions_created ON automation_executions(created_at);
  `);
}

function validPlainText(value, max, allowEmpty = false) {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  return (allowEmpty || text.length > 0) && text.length <= max && !/@(?:everyone|here)\b/i.test(text) && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text);
}
function getPerm(i) {
  try { return Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)); } catch { return false; }
}
function reply(i, content) { return i.reply({ content, ephemeral: true, allowedMentions: { parse: [] } }); }
function getRule(db, id, guildId) {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  return db.prepare('SELECT * FROM automation_rules WHERE id=? AND guild_id=?').get(id, guildId) || null;
}

const admin = builder => builder.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
const commands = [
  admin(new SlashCommandBuilder().setName('automation-add').setDescription('إنشاء قاعدة تلقائية لحدث انضمام أو كلمة مفتاحية')
    .addStringOption(o=>o.setName('event').setDescription('الحدث').setRequired(true).addChoices({name:'انضمام عضو',value:'member_join'},{name:'رسالة تحتوي كلمة',value:'keyword_message'}))
    .addStringOption(o=>o.setName('action').setDescription('الإجراء').setRequired(true).addChoices({name:'رسالة ترحيب',value:'welcome_message'},{name:'رسالة سجل',value:'log_message'},{name:'إسناد رتبة',value:'assign_role'}))
    .addStringOption(o=>o.setName('trigger').setDescription('النص المطابق للحدث keyword_message').setMaxLength(MAX_TRIGGER_LENGTH))
    .addChannelOption(o=>o.setName('channel').setDescription('قناة الرسالة').addChannelTypes(ChannelType.GuildText))
    .addRoleOption(o=>o.setName('role').setDescription('الرتبة لإجراء assign_role'))
    .addStringOption(o=>o.setName('message').setDescription('نص الرسالة (يدعم {user} و{server})').setMaxLength(MAX_MESSAGE_LENGTH))),
  admin(new SlashCommandBuilder().setName('automation-list').setDescription('عرض قواعد الأتمتة وحالتها وإجراءاتها')),
  admin(new SlashCommandBuilder().setName('automation-toggle').setDescription('تشغيل قاعدة أتمتة أو إيقافها')
    .addIntegerOption(o=>o.setName('id').setDescription('رقم القاعدة').setRequired(true).setMinValue(1))
    .addBooleanOption(o=>o.setName('enabled').setDescription('تفعيل؟').setRequired(true))),
  admin(new SlashCommandBuilder().setName('automation-delete').setDescription('حذف قاعدة أتمتة من هذا السيرفر')
    .addIntegerOption(o=>o.setName('id').setDescription('رقم القاعدة').setRequired(true).setMinValue(1)))
].map(c=>c.toJSON());
const commandNames = new Set(commands.map(c=>c.name));

async function handleCommand(i) {
  if (!commandNames.has(i.commandName)) return false;
  if (!i.guild || !i.guildId) return reply(i, 'هذه الأوامر متاحة داخل السيرفر فقط.');
  if (!getPerm(i)) return reply(i, 'تحتاج إلى صلاحية ManageGuild لاستخدام هذا الأمر.');
  const db=i.client.db;
  if (!db) return reply(i, 'قاعدة البيانات غير متاحة.');
  ensureSchema(db);
  try {
    if (i.commandName === 'automation-add') {
      const event=i.options.getString('event'), action=i.options.getString('action');
      const rawTrigger=i.options.getString('trigger'), channel=i.options.getChannel('channel'), role=i.options.getRole('role'), rawMessage=i.options.getString('message');
      const trigger=rawTrigger?.trim() || null, message=rawMessage?.trim() || null;
      if (!EVENT_TYPES.includes(event) || !ACTION_TYPES.includes(action)) return reply(i,'اختيار الحدث أو الإجراء غير صالح.');
      if (event==='keyword_message' && (!trigger || !validPlainText(trigger,MAX_TRIGGER_LENGTH))) return reply(i,'حدث keyword_message يتطلب trigger صالحاً بطول 1–100 حرف ومن دون منشن عام.');
      if (event==='member_join' && trigger) return reply(i,'لا يمكن تحديد trigger لحدث member_join.');
      if (rawTrigger && !validPlainText(rawTrigger,MAX_TRIGGER_LENGTH)) return reply(i,'النص trigger غير صالح أو يتجاوز الحد.');
      if (rawMessage && !validPlainText(rawMessage,MAX_MESSAGE_LENGTH)) return reply(i,'نص الرسالة غير صالح أو يتجاوز 1000 حرف.');
      if ((action==='welcome_message'||action==='log_message') && (!channel || channel.guildId!==i.guildId || !channel.isTextBased?.())) return reply(i,'هذا الإجراء يتطلب قناة نصية من السيرفر نفسه.');
      if (action==='assign_role' && !role) return reply(i,'إجراء assign_role يتطلب رتبة.');
      if (action!=='assign_role' && role) return reply(i,'الخيار role مخصص لإجراء assign_role فقط.');
      if (action==='assign_role' && (channel || message)) return reply(i,'إجراء assign_role لا يقبل channel أو message.');
      if (action!=='assign_role' && !message) return reply(i,'يتطلب إجراء الرسالة نصاً صالحاً.');
      if (action==='assign_role' && (role.managed || role.id===i.guildId || !i.guild.members.me?.permissions?.has(PermissionFlagsBits.ManageRoles) || !i.guild.members.me?.roles?.highest || role.position>=i.guild.members.me.roles.highest.position)) return reply(i,'لا أستطيع إسناد هذه الرتبة: تحقق من ManageRoles وأن الرتبة أدنى من أعلى رتبة للبوت.');
      const count=db.prepare('SELECT COUNT(*) AS n FROM automation_rules WHERE guild_id=?').get(i.guildId).n;
      if (count>=MAX_RULES_PER_GUILD) return reply(i,`الحد الأقصى ${MAX_RULES_PER_GUILD} قاعدة لكل سيرفر.`);
      const result=db.prepare('INSERT INTO automation_rules(guild_id,event,trigger_text,action,channel_id,role_id,message,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(i.guildId,event,trigger,action,channel?.id||null,role?.id||null,message,i.user.id,Date.now());
      return reply(i,`تمت إضافة قاعدة الأتمتة #${result.lastInsertRowid}.`);
    }
    if (i.commandName==='automation-list') {
      const rows=db.prepare('SELECT id,event,trigger_text,action,channel_id,role_id,message,enabled FROM automation_rules WHERE guild_id=? ORDER BY id').all(i.guildId);
      if (!rows.length) return reply(i,'لا توجد قواعد أتمتة.');
      const body=rows.map(r=>`#${r.id} ${r.enabled?'مفعلة':'متوقفة'} | ${r.event}${r.trigger_text?` (${r.trigger_text})`:''} → ${r.action}${r.channel_id?` <#${r.channel_id}>`:''}${r.role_id?` <@&${r.role_id}>`:''}${r.message?` — ${r.message}`:''}`).join('\n');
      return reply(i,body.slice(0,1900));
    }
    const id=i.options.getInteger('id'), row=getRule(db,id,i.guildId);
    if (!row) return reply(i,'القاعدة غير موجودة في هذا السيرفر.');
    if (i.commandName==='automation-delete') {
      db.prepare('DELETE FROM automation_rules WHERE id=? AND guild_id=?').run(id,i.guildId);
      return reply(i,`تم حذف القاعدة #${id}.`);
    }
    const enabled=i.options.getBoolean('enabled');
    db.prepare('UPDATE automation_rules SET enabled=? WHERE id=? AND guild_id=?').run(enabled?1:0,id,i.guildId);
    return reply(i,`تم ${enabled?'تفعيل':'إيقاف'} القاعدة #${id}.`);
  } catch (err) {
    console.error('automation command failed:',err);
    return reply(i,'تعذر تنفيذ أمر الأتمتة.');
  }
}

function logExecution(db, rule, memberId, status, detail='') {
  try {
    db.prepare('INSERT INTO automation_executions(rule_id,guild_id,member_id,status,detail,created_at) VALUES(?,?,?,?,?,?)').run(rule.id,rule.guild_id,memberId||null,status,String(detail).slice(0,500),Date.now());
    db.prepare('DELETE FROM automation_executions WHERE id NOT IN (SELECT id FROM automation_executions ORDER BY id DESC LIMIT ?)').run(MAX_EXECUTIONS);
  } catch (e) { console.error('automation execution log failed:',e); }
}
function interpolate(text, member) {
  return text.replace(/\{user\}/g,`<@${member.id}>`).replace(/\{server\}/g,String(member.guild.name||'السيرفر').slice(0,100));
}
function remember(key, now) {
  const previous=cooldowns.get(key)||0;
  if (now-previous<COOLDOWN_MS) return false;
  if (cooldowns.size>=MAX_COOLDOWN_KEYS) {
    for (const [k,t] of cooldowns) { if (now-t>=COOLDOWN_MS) cooldowns.delete(k); if(cooldowns.size<MAX_COOLDOWN_KEYS) break; }
    if (cooldowns.size>=MAX_COOLDOWN_KEYS) cooldowns.delete(cooldowns.keys().next().value);
  }
  cooldowns.set(key,now); return true;
}
async function runRules(client, guild, member, event, content='') {
  const db=client.db; let rules;
  try { ensureSchema(db); rules=db.prepare('SELECT * FROM automation_rules WHERE guild_id=? AND enabled=1 AND event=? ORDER BY id').all(guild.id,event); }
  catch(e) { console.error('automation rules read failed:',e); return; }
  for (const rule of rules) {
    try {
      if (event==='keyword_message' && (!rule.trigger_text || !content.toLowerCase().includes(rule.trigger_text.toLowerCase()))) continue;
      const key=`${rule.id}:${member.id}`;
      if (!remember(key,Date.now())) { logExecution(db,rule,member.id,'deduplicated','cooldown'); continue; }
      if (rule.action==='assign_role') {
        const role=guild.roles.cache.get(rule.role_id), me=guild.members.me;
        if (!role || role.managed || !me?.permissions?.has(PermissionFlagsBits.ManageRoles) || !me.roles?.highest || role.position>=me.roles.highest.position) throw new Error('role missing or not assignable by bot hierarchy');
        await member.roles.add(role,'Automation rule');
      } else {
        const channel=guild.channels.cache.get(rule.channel_id);
        if (!channel?.isTextBased?.() || typeof rule.message!=='string') throw new Error('text channel or message unavailable');
        const text=interpolate(rule.message,member).slice(0,MAX_MESSAGE_LENGTH);
        if (!validPlainText(text,MAX_MESSAGE_LENGTH)) throw new Error('unsafe message text');
        await channel.send({content:text,allowedMentions:{parse:[],users:[],roles:[],repliedUser:false}});
      }
      logExecution(db,rule,member.id,'success');
    } catch (e) { logExecution(db,rule,member.id,'error',e.message||String(e)); console.error(`automation rule ${rule.id} failed:`,e); }
  }
}
function attach(client) {
  client.on('guildMemberAdd', member=>{ if(!member?.guild||member.user?.bot)return; void runRules(client,member.guild,member,'member_join'); });
  client.on('messageCreate', message=>{ if(!message?.guild||message.author?.bot)return; void runRules(client,message.guild,message.member||{id:message.author.id,guild:message.guild},'keyword_message',String(message.content||'').slice(0,2000)); });
}

module.exports={ensureSchema,commands,commandNames,handleCommand,attach};
