'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  Routes,
} = require('discord.js');

const PREMIUM_OWNER_ID = '1404970046253699146';
const PREMIUM_CONTROL_GUILD_ID = '1584001269885046838';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS premium_guilds (
      guild_id TEXT PRIMARY KEY,
      granted_by TEXT NOT NULL,
      granted_at INTEGER NOT NULL,
      expires_at INTEGER,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS military_points (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_premium_expires ON premium_guilds(expires_at);
  `);
}

function isOwner(userId) {
  return String(userId) === PREMIUM_OWNER_ID;
}

function isControlGuild(guildId) {
  return String(guildId) === PREMIUM_CONTROL_GUILD_ID;
}

function premiumRow(db, guildId) {
  const row = db.prepare('SELECT * FROM premium_guilds WHERE guild_id=?').get(String(guildId));
  if (!row) return null;
  if (row.expires_at !== null && Number(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM premium_guilds WHERE guild_id=?').run(String(guildId));
    return null;
  }
  return row;
}

function hasPremium(db, guildId) {
  return Boolean(premiumRow(db, guildId));
}

function grantPremium(db, guildId, actorId, durationDays = 0) {
  const days = Number(durationDays);
  if (!Number.isInteger(days) || days < 0 || days > 3650) throw new Error('مدة البريميوم يجب أن تكون من 0 إلى 3650 يومًا. استخدم 0 لمدة غير محددة.');
  const now = Date.now();
  const expiresAt = days === 0 ? null : now + days * 86400000;
  db.prepare(`INSERT INTO premium_guilds(guild_id,granted_by,granted_at,expires_at,updated_at)
    VALUES(?,?,?,?,?) ON CONFLICT(guild_id) DO UPDATE SET granted_by=excluded.granted_by,granted_at=excluded.granted_at,expires_at=excluded.expires_at,updated_at=excluded.updated_at`)
    .run(String(guildId), String(actorId), now, expiresAt, now);
  return premiumRow(db, guildId);
}

function revokePremium(db, guildId) {
  return db.prepare('DELETE FROM premium_guilds WHERE guild_id=?').run(String(guildId)).changes > 0;
}

function getPoints(db, guildId, userId) {
  return Number(db.prepare('SELECT points FROM military_points WHERE guild_id=? AND user_id=?').get(String(guildId), String(userId))?.points || 0);
}

function changePoints(db, guildId, userId, delta) {
  const amount = Number(delta);
  if (!Number.isSafeInteger(amount)) throw new Error('عدد النقاط يجب أن يكون عددًا صحيحًا صالحًا.');
  const now = Date.now();
  db.prepare(`INSERT INTO military_points(guild_id,user_id,points,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(guild_id,user_id) DO UPDATE SET points=military_points.points+excluded.points,updated_at=excluded.updated_at`)
    .run(String(guildId), String(userId), amount, now);
  return getPoints(db, guildId, userId);
}

function resetPoints(db, guildId, userId) {
  const now = Date.now();
  db.prepare(`INSERT INTO military_points(guild_id,user_id,points,updated_at) VALUES(?,?,0,?)
    ON CONFLICT(guild_id,user_id) DO UPDATE SET points=0,updated_at=excluded.updated_at`)
    .run(String(guildId), String(userId), now);
  return 0;
}

function isAdministrator(message) {
  return Boolean(message.member?.permissions?.has(PermissionFlagsBits.Administrator));
}

function canManageMilitaryPoints(db, message) {
  if (isAdministrator(message)) return true;
  try {
    const allowlisted = db.prepare('SELECT 1 FROM achievement_managers WHERE guild_id=? AND user_id=?').get(message.guild.id, message.author.id);
    if (allowlisted) return true;
    const settings = db.prepare('SELECT manager_role_id FROM achievement_settings WHERE guild_id=?').get(message.guild.id);
    return Boolean(settings?.manager_role_id && message.member?.roles?.cache?.has(settings.manager_role_id));
  } catch {
    return false;
  }
}

async function attachmentDataUri(attachment) {
  const contentType = String(attachment.contentType || '').toLowerCase();
  if (!contentType.startsWith('image/')) throw new Error('الملف يجب أن يكون صورة.');
  if (Number(attachment.size || 0) > 8 * 1024 * 1024) throw new Error('حجم الصورة يجب ألا يتجاوز 8MB.');
  const response = await fetch(attachment.url);
  if (!response.ok) throw new Error('تعذر تحميل الصورة من Discord.');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > 8 * 1024 * 1024) throw new Error('حجم الصورة يجب ألا يتجاوز 8MB.');
  return `data:${contentType};base64,${buffer.toString('base64')}`;
}

async function editGuildBotProfile(interaction, body) {
  return interaction.client.rest.patch(Routes.guildMember(interaction.guild.id, '@me'), {
    body,
    reason: `Premium guild bot profile update by ${interaction.user.id}`,
  });
}

function commands() {
  return [
    new SlashCommandBuilder().setName('premium-grant').setDescription('منح البريميوم لسيرفر — للمالك وفي سيرفر التحكم فقط').addStringOption(o => o.setName('guild_id').setDescription('معرّف السيرفر المستفيد').setRequired(true).setMinLength(17).setMaxLength(20)).addIntegerOption(o => o.setName('days').setDescription('المدة بالأيام؛ 0 = غير محددة').setRequired(false).setMinValue(0).setMaxValue(3650)),
    new SlashCommandBuilder().setName('premium-revoke').setDescription('سحب البريميوم من سيرفر — للمالك وفي سيرفر التحكم فقط').addStringOption(o => o.setName('guild_id').setDescription('معرّف السيرفر').setRequired(true).setMinLength(17).setMaxLength(20)),
    new SlashCommandBuilder().setName('premium-status').setDescription('عرض حالة البريميوم للسيرفر الحالي'),
    new SlashCommandBuilder().setName('premium-name').setDescription('تغيير اسم السيرفر الحالي مع البريميوم').addStringOption(o => o.setName('name').setDescription('الاسم الجديد').setRequired(true).setMaxLength(100)),
    new SlashCommandBuilder().setName('premium-logo').setDescription('تغيير شعار السيرفر الحالي مع البريميوم').addAttachmentOption(o => o.setName('image').setDescription('الصورة الجديدة').setRequired(true)),
    new SlashCommandBuilder().setName('premium-banner').setDescription('تغيير بانر السيرفر الحالي مع البريميوم').addAttachmentOption(o => o.setName('image').setDescription('البانر الجديد').setRequired(true)),
    new SlashCommandBuilder().setName('premium-bio').setDescription('تغيير وصف البوت داخل السيرفر الحالي فقط').addStringOption(o => o.setName('text').setDescription('الوصف؛ اتركه فارغًا لمسحه').setRequired(false).setMaxLength(190)),
  ];
}

async function handleCommand(i, db, hooks = {}) {
  const name = i.commandName;
  if (name === 'premium-grant' || name === 'premium-revoke') {
    if (!isOwner(i.user.id) || !isControlGuild(i.guild.id)) return i.reply({ content: '❌ هذا الأمر متاح للمالك وفي سيرفر التحكم المحدد فقط.', ephemeral: true });
    const guildId = i.options.getString('guild_id', true);
    if (!/^\d{17,20}$/.test(guildId)) return i.reply({ content: '❌ معرّف السيرفر غير صالح.', ephemeral: true });
    if (name === 'premium-revoke') {
      const removed = revokePremium(db, guildId);
      if (removed && hooks.syncGuildCommands) await hooks.syncGuildCommands(guildId);
      return i.reply({ content: removed ? `✅ تم سحب البريميوم من السيرفر **${guildId}**.` : 'ℹ️ لا يوجد بريميوم مسجل لهذا السيرفر.', ephemeral: true });
    }
    const days = i.options.getInteger('days') ?? 0;
    grantPremium(db, guildId, i.user.id, days);
    if (hooks.syncGuildCommands) await hooks.syncGuildCommands(guildId);
    return i.reply({ content: `✅ تم منح البريميوم للسيرفر **${guildId}**${days ? ` لمدة **${days}** يومًا.` : ' بدون مدة انتهاء.'}`, ephemeral: true });
  }

  if (!hasPremium(db, i.guild.id)) return i.reply({ content: '❌ هذه الميزة متاحة لسيرفرات البريميوم فقط.', ephemeral: true });
  if (name === 'premium-status') {
    const row = premiumRow(db, i.guild.id);
    return i.reply({ content: `💎 البريميوم مفعل في هذا السيرفر.\nالانتهاء: ${row.expires_at ? `<t:${Math.floor(row.expires_at / 1000)}:F>` : 'غير محدد'}`, ephemeral: true });
  }
  if (!isAdministrator(i)) return i.reply({ content: '❌ يتطلب هذا الأمر صلاحية Administrator.', ephemeral: true });
  // Downloading an attachment and updating the guild member can take longer
  // than Discord's three-second initial response window.
  await i.deferReply({ ephemeral: true });
  try {
    if (name === 'premium-name') await editGuildBotProfile(i, { nick: i.options.getString('name', true).trim() });
    if (name === 'premium-logo') await editGuildBotProfile(i, { avatar: await attachmentDataUri(i.options.getAttachment('image', true)) });
    if (name === 'premium-banner') await editGuildBotProfile(i, { banner: await attachmentDataUri(i.options.getAttachment('image', true)) });
    if (name === 'premium-bio') await editGuildBotProfile(i, { bio: i.options.getString('text')?.trim() || null });
    return i.editReply({ content: '✅ تم تحديث هوية البوت داخل هذا السيرفر، ولن تتغير هويته في بقية السيرفرات.' });
  } catch (error) {
    console.error('Premium guild branding failed:', error.code || error.message);
    return i.editReply({ content: `❌ تعذر تحديث هوية البوت داخل السيرفر: ${error.message}` });
  }
}

function replyToMessage(message, payload) {
  try {
    const result = message.reply(payload);
    if (result && typeof result.catch === 'function') result.catch(error => console.error('Points reply failed:', error.message));
    return result;
  } catch (error) {
    console.error('Points reply failed:', error.message);
    return null;
  }
}

function handleMessage(message, db) {
  if (!message.guild || message.author.bot || !hasPremium(db, message.guild.id)) return false;
  const content = String(message.content || '').replace(/[\u200B\u200C\u200D\uFEFF]/g, '').trim().replace(/\s+/g, ' ');
  if (/^p$/i.test(content)) {
    replyToMessage(message, { content: `📊 نقاطك العسكرية: **${getPoints(db, message.guild.id, message.author.id)}**`, allowedMentions: { repliedUser: false } });
    return true;
  }
  // Discord may render a user mention as <@id> or <@!id>. Accept a raw ID too
  // so commands copied from logs, dashboards, or mobile clients still work.
  const match = content.match(/^(P\+|P-|0-)\s+(?:<@!?([0-9]{17,20})>|([0-9]{17,20}))(?:\s+([+-]?\d+))?$/i);
  if (!match) return false;
  if (!canManageMilitaryPoints(db, message)) {
    replyToMessage(message, { content: '❌ يتطلب هذا الأمر صلاحية Administrator أو رتبة/صلاحية إدارة الإنجازات.', allowedMentions: { repliedUser: false } });
    return true;
  }
  const targetId = match[2] || match[3], action = match[1].toUpperCase();
  try {
    if (action === '0-') {
      resetPoints(db, message.guild.id, targetId);
      replyToMessage(message, { content: `✅ تم تصفير نقاط <@${targetId}>.`, allowedMentions: { users: [targetId], repliedUser: false } });
    } else {
      const amount = Number(match[4]);
      if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('استخدم عدد نقاط صحيحًا موجبًا أو صفرًا.');
      const points = changePoints(db, message.guild.id, targetId, action === 'P-' ? -amount : amount);
      replyToMessage(message, { content: `✅ تم ${action === 'P+' ? 'إضافة' : 'خصم'} **${amount}** نقطة لـ <@${targetId}>. الرصيد الآن: **${points}**.`, allowedMentions: { users: [targetId], repliedUser: false } });
    }
  } catch (error) {
    replyToMessage(message, { content: `❌ ${error.message}`, allowedMentions: { repliedUser: false } });
  }
  return true;
}

module.exports = { PREMIUM_OWNER_ID, PREMIUM_CONTROL_GUILD_ID, ensureSchema, commands, handleCommand, handleMessage, hasPremium, premiumRow, grantPremium, revokePremium, getPoints, changePoints, resetPoints };
