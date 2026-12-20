'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  LabelBuilder,
  FileUploadBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
} = require('discord.js');
const premium = require('./premium');

const pendingEvidence = new Map();

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS achievement_settings (
      guild_id TEXT PRIMARY KEY,
      panel_channel_id TEXT,
      panel_message_id TEXT,
      manager_role_id TEXT,
      log_channel_id TEXT,
      delete_on_award INTEGER NOT NULL DEFAULT 0,
      dm_on_award INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS achievements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      achievement TEXT NOT NULL,
      evidence TEXT,
      evidence_url TEXT,
      evidence_urls TEXT DEFAULT '[]',
      channel_id TEXT,
      message_id TEXT,
      points INTEGER NOT NULL DEFAULT 0,
      awarded_by TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS achievement_managers (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      granted_by TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_achievements_guild ON achievements(guild_id, created_at);
  `);
  const columns = db.prepare('PRAGMA table_info(achievement_settings)').all().map(column => column.name);
  if (!columns.includes('log_channel_id')) db.exec('ALTER TABLE achievement_settings ADD COLUMN log_channel_id TEXT');
  if (!columns.includes('delete_on_award')) db.exec('ALTER TABLE achievement_settings ADD COLUMN delete_on_award INTEGER NOT NULL DEFAULT 0');
  if (!columns.includes('dm_on_award')) db.exec('ALTER TABLE achievement_settings ADD COLUMN dm_on_award INTEGER NOT NULL DEFAULT 0');
  const achievementColumns = db.prepare('PRAGMA table_info(achievements)').all().map(column => column.name);
  if (!achievementColumns.includes('evidence_urls')) db.exec("ALTER TABLE achievements ADD COLUMN evidence_urls TEXT DEFAULT '[]'");
}

function commands() {
  return [
    new SlashCommandBuilder().setName('premium-achievements-panel').setDescription('إنشاء لوحة نشر الإنجازات في روم محدد').setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addChannelOption(o => o.setName('channel').setDescription('الروم الذي ستُنشر فيه اللوحة').addChannelTypes(ChannelType.GuildText).setRequired(false)).addBooleanOption(o => o.setName('delete_on_award').setDescription('حذف منشور الإنجاز بعد منح النقاط').setRequired(false)).addBooleanOption(o => o.setName('dm_on_award').setDescription('إرسال تفاصيل النقاط للعضو في الخاص').setRequired(false)),
    new SlashCommandBuilder().setName('premium-achievement-role').setDescription('تحديد رتبة مسؤول الإنجازات').setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addRoleOption(o => o.setName('role').setDescription('الرتبة التي يسمح لها بمنح النقاط').setRequired(true)),
    new SlashCommandBuilder().setName('premium-achievements-log').setDescription('تحديد روم لوقات الإنجازات واعتماد النقاط').setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addChannelOption(o => o.setName('channel').setDescription('الروم الذي ستصل إليه كل لوقات الإنجازات').addChannelTypes(ChannelType.GuildText).setRequired(true)),
    new SlashCommandBuilder().setName('premium-manager-add').setDescription('منح صلاحية مسؤول إنجازات لعضو في سيرفر محدد — للمالك فقط').addStringOption(o => o.setName('guild_id').setDescription('معرّف السيرفر الهدف').setRequired(true).setMinLength(17).setMaxLength(20)).addStringOption(o => o.setName('member_id').setDescription('منشن العضو أو معرّفه، حتى لو لم يكن في سيرفر التحكم').setRequired(true).setMinLength(17).setMaxLength(30)),
    new SlashCommandBuilder().setName('premium-manager-remove').setDescription('سحب صلاحية مسؤول إنجازات — للمالك فقط').addStringOption(o => o.setName('guild_id').setDescription('معرّف السيرفر الهدف').setRequired(true).setMinLength(17).setMaxLength(20)).addStringOption(o => o.setName('member_id').setDescription('منشن العضو أو معرّفه').setRequired(true).setMinLength(17).setMaxLength(30)),
    new SlashCommandBuilder().setName('premium-manager-list').setDescription('عرض مسؤولي الإنجازات لسيرفر — للمالك فقط').addStringOption(o => o.setName('guild_id').setDescription('معرّف السيرفر الهدف').setRequired(true).setMinLength(17).setMaxLength(20)),
  ];
}

function settings(db, guildId) {
  return db.prepare('SELECT * FROM achievement_settings WHERE guild_id=?').get(guildId);
}

async function achievementLog(guild, db, title, description, color = '#3498DB') {
  try {
    const configured = settings(db, guild.id);
    const channel = configured?.log_channel_id && guild.channels.cache.get(configured.log_channel_id);
    if (channel?.isTextBased()) await channel.send({ embeds: [new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setTimestamp().setFooter({ text: 'Achievement Logs' })] });
  } catch (error) {
    console.error('Achievement log failed:', error.message);
  }
}

function hasManagerAccess(db, interaction) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const row = settings(db, interaction.guild.id);
  return Boolean((row?.manager_role_id && interaction.member?.roles?.cache?.has(row.manager_role_id)) || db.prepare('SELECT 1 FROM achievement_managers WHERE guild_id=? AND user_id=?').get(interaction.guild.id, interaction.user.id));
}

function normalizeId(value) {
  return String(value || '').match(/\d{17,20}/)?.[0] || null;
}

function ownerInControl(i) {
  return i.guild?.id === premium.PREMIUM_CONTROL_GUILD_ID && i.user.id === premium.PREMIUM_OWNER_ID;
}

function manageRemoteManager(i, db, action) {
  if (!ownerInControl(i)) return i.reply({ content: `❌ هذا الأمر متاح للمالك ${premium.PREMIUM_OWNER_ID} داخل سيرفر التحكم فقط.`, ephemeral: true });
  const guildId = normalizeId(i.options.getString('guild_id', true));
  if (!guildId) return i.reply({ content: '❌ معرّف السيرفر غير صالح.', ephemeral: true });
  if (action === 'list') {
    const rows = db.prepare('SELECT user_id,granted_by,created_at FROM achievement_managers WHERE guild_id=? ORDER BY created_at').all(guildId);
    return i.reply({ content: rows.length ? `👑 مسؤولو الإنجازات في **${guildId}**:\n${rows.map(row => `• <@${row.user_id}> — ${row.user_id}`).join('\n')}` : 'لا يوجد مسؤولو إنجازات مسجلون لهذا السيرفر.', ephemeral: true, allowedMentions: { users: rows.map(row => row.user_id) } });
  }
  const userId = normalizeId(i.options.getString('member_id', true));
  if (!userId) return i.reply({ content: '❌ منشن العضو أو أدخل معرّفه بشكل صحيح.', ephemeral: true });
  if (action === 'add') {
    db.prepare(`INSERT INTO achievement_managers(guild_id,user_id,granted_by,created_at) VALUES(?,?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET granted_by=excluded.granted_by,created_at=excluded.created_at`).run(guildId, userId, i.user.id, Date.now());
    return i.reply({ content: `✅ تم منح <@${userId}> صلاحية مسؤول الإنجازات في السيرفر **${guildId}**.`, ephemeral: true, allowedMentions: { users: [userId] } });
  }
  const removed = db.prepare('DELETE FROM achievement_managers WHERE guild_id=? AND user_id=?').run(guildId, userId).changes > 0;
  return i.reply({ content: removed ? `✅ تم سحب صلاحية مسؤول الإنجازات من <@${userId}> في السيرفر **${guildId}**.` : 'ℹ️ لا توجد صلاحية مسجلة لهذا العضو في السيرفر.', ephemeral: true, allowedMentions: { users: [userId] } });
}

function panelComponents() {
  return [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('achievement_submit').setLabel('نشر إنجاز').setEmoji('🏆').setStyle(ButtonStyle.Primary))];
}

function panelEmbed() {
  return new EmbedBuilder().setColor('#F1C40F').setTitle('🏆 لوحة الإنجازات').setDescription('اضغط على **نشر إنجاز** وأرسل اسمك والإنجاز والدليل.\n\nالدليل يمكن أن يكون نصًا أو رابطًا أو ملفًا مرفقًا برسالة لاحقة. بعد النشر يستطيع مسؤول الإنجازات اعتماد نقاطك.').setFooter({ text: 'PGS' });
}

async function createPanel(i, db) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return i.reply({ content: '❌ يتطلب إنشاء اللوحة صلاحية Administrator.', ephemeral: true });
  const channel = i.options.getChannel('channel') || i.channel;
  if (!channel?.isTextBased() || channel.guild.id !== i.guild.id) return i.reply({ content: '❌ اختر رومًا نصيًا صالحًا داخل السيرفر.', ephemeral: true });
  const old = settings(db, i.guild.id);
  const deleteOnAward = i.options.getBoolean('delete_on_award') ?? Boolean(old?.delete_on_award);
  const dmOnAward = i.options.getBoolean('dm_on_award') ?? Boolean(old?.dm_on_award);
  const message = await channel.send({ embeds: [panelEmbed()], components: panelComponents() });
  db.prepare(`INSERT INTO achievement_settings(guild_id,panel_channel_id,panel_message_id,manager_role_id,delete_on_award,dm_on_award,updated_at) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET panel_channel_id=excluded.panel_channel_id,panel_message_id=excluded.panel_message_id,delete_on_award=excluded.delete_on_award,dm_on_award=excluded.dm_on_award,updated_at=excluded.updated_at`)
    .run(i.guild.id, channel.id, message.id, old?.manager_role_id || null, Number(deleteOnAward), Number(dmOnAward), Date.now());
  await achievementLog(i.guild, db, '🧩 تم نشر لوحة الإنجازات', `القناة: ${channel}\nالمنفذ: <@${i.user.id}>`, '#F1C40F');
  return i.reply({ content: `✅ تم نشر لوحة الإنجازات في ${channel}.`, ephemeral: true });
}

async function setManagerRole(i, db) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return i.reply({ content: '❌ يتطلب تحديد مسؤول الإنجازات صلاحية Administrator.', ephemeral: true });
  const role = i.options.getRole('role', true);
  if (role.managed || role.id === i.guild.roles.everyone.id) return i.reply({ content: '❌ لا يمكن استخدام رتبة Discord المدمجة أو رتبة Managed.', ephemeral: true });
  const old = settings(db, i.guild.id);
  db.prepare(`INSERT INTO achievement_settings(guild_id,panel_channel_id,panel_message_id,manager_role_id,updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET manager_role_id=excluded.manager_role_id,updated_at=excluded.updated_at`)
    .run(i.guild.id, old?.panel_channel_id || null, old?.panel_message_id || null, role.id, Date.now());
  return i.reply({ content: `✅ تم تحديد مسؤول الإنجازات: ${role}.`, ephemeral: true });
}

function achievementModal(useFileUpload = true) {
  if (useFileUpload) {
    return new ModalBuilder().setCustomId('achievement_submit_modal').setTitle('نشر إنجاز').addLabelComponents(
      new LabelBuilder().setLabel('اسمك').setTextInputComponent(new TextInputBuilder().setCustomId('name').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100)),
      new LabelBuilder().setLabel('الإنجاز').setTextInputComponent(new TextInputBuilder().setCustomId('achievement').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)),
      new LabelBuilder().setLabel('الدليل النصي (اختياري)').setTextInputComponent(new TextInputBuilder().setCustomId('evidence').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1900)),
      new LabelBuilder().setLabel('ملف الدليل (اختياري)').setDescription('يمكنك رفع حتى 10 ملفات مباشرة.').setFileUploadComponent(new FileUploadBuilder({ custom_id: 'evidence_files', min_values: 0, max_values: 10 }).setRequired(false)),
    );
  }

  // Discord deployments that have not enabled the new modal components can still
  // publish achievements; the attachment is accepted in the follow-up message.
  return new ModalBuilder().setCustomId('achievement_submit_modal').setTitle('نشر إنجاز').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('name').setLabel('اسمك').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('achievement').setLabel('الإنجاز').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('evidence').setLabel('الدليل: نص أو رابط (اختياري)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1900)),
  );
}

async function setLogChannel(i, db) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return i.reply({ content: '❌ يتطلب تحديد روم اللوقات صلاحية Administrator.', ephemeral: true });
  const channel = i.options.getChannel('channel', true);
  if (!channel.isTextBased() || channel.guild.id !== i.guild.id) return i.reply({ content: '❌ اختر رومًا نصيًا صالحًا داخل السيرفر.', ephemeral: true });
  const old = settings(db, i.guild.id);
  db.prepare(`INSERT INTO achievement_settings(guild_id,panel_channel_id,panel_message_id,manager_role_id,log_channel_id,delete_on_award,dm_on_award,updated_at) VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(guild_id) DO UPDATE SET log_channel_id=excluded.log_channel_id,updated_at=excluded.updated_at`)
    .run(i.guild.id, old?.panel_channel_id || null, old?.panel_message_id || null, old?.manager_role_id || null, channel.id, Number(old?.delete_on_award || 0), Number(old?.dm_on_award || 0), Date.now());
  await achievementLog(i.guild, db, '⚙️ تم إعداد لوقات الإنجازات', `تم تحديد قناة اللوقات: ${channel}\nبواسطة: <@${i.user.id}>`, '#9B59B6');
  return i.reply({ content: `✅ تم تحديد روم لوقات الإنجازات: ${channel}.`, ephemeral: true });
}

async function showAchievementModal(i) {
  try {
    return await i.showModal(achievementModal(true));
  } catch (error) {
    console.error('Achievement file modal unavailable, using compatibility modal:', error.code || error.message);
    return i.showModal(achievementModal(false));
  }
}

function evidenceLabel(row) {
  const parts = [];
  if (row.evidence) parts.push(row.evidence);
  let files = [];
  try { files = JSON.parse(row.evidence_urls || '[]'); } catch { files = row.evidence_url ? [row.evidence_url] : []; }
  if (files.length) parts.push(`📎 تم إرفاق **${files.length}** ملف${files.length === 1 ? '' : 'ات'} (صور/فيديو/ملفات)`);
  return parts.join('\n') || 'لم يتم إرفاق دليل.';
}

function achievementEmbed(row) {
  return new EmbedBuilder().setColor(row.points ? '#2ECC71' : '#F1C40F').setTitle(`🏆 إنجاز #${row.id}`).addFields(
    { name: 'الاسم', value: `<@${row.user_id}>\n${row.display_name}`, inline: true },
    { name: 'الإنجاز', value: row.achievement.slice(0, 1024), inline: false },
    { name: 'الدليل', value: evidenceLabel(row).slice(0, 1024), inline: false },
    { name: 'النقاط', value: row.points ? `✅ ${row.points} نقطة بواسطة <@${row.awarded_by}>` : '⏳ بانتظار اعتماد مسؤول الإنجازات', inline: false },
  ).setFooter({ text: 'PGS' });
}

function awardComponents(row) {
  if (row.points) return [];
  return [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`achievement_award:${row.id}`).setLabel('اعتماد ومنح نقاط').setEmoji('⭐').setStyle(ButtonStyle.Success))];
}

async function publishAchievement(i, db) {
  const name = i.fields.getTextInputValue('name').trim();
  const achievement = i.fields.getTextInputValue('achievement').trim();
  const evidence = i.fields.getTextInputValue('evidence')?.trim() || null;
  // File-upload components are not used in the compatibility modal, but keep this
  // optional so submissions from a newer cached modal remain harmless.
  const uploaded = [...(i.fields.getUploadedFiles?.('evidence_files')?.values?.() || [])];
  const uploadedUrls = uploaded.map(attachment => attachment.url);
  const settingsRow = settings(db, i.guild.id);
  if (!settingsRow?.panel_channel_id) return i.reply({ content: '❌ لم يتم إعداد لوحة الإنجازات بعد. اطلب من الإدارة استخدام /premium-achievements-panel.', ephemeral: true });
  const channel = i.guild.channels.cache.get(settingsRow.panel_channel_id);
  if (!channel?.isTextBased()) return i.reply({ content: '❌ روم لوحة الإنجازات غير متاح حاليًا.', ephemeral: true });
  const result = db.prepare(`INSERT INTO achievements(guild_id,user_id,display_name,achievement,evidence,evidence_url,evidence_urls,channel_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)`).run(i.guild.id, i.user.id, name, achievement, evidence, uploadedUrls[0] || null, JSON.stringify(uploadedUrls), channel.id, Date.now());
  const row = db.prepare('SELECT * FROM achievements WHERE id=?').get(result.lastInsertRowid);
  const message = await channel.send({ embeds: [achievementEmbed(row)], components: awardComponents(row), files: uploaded.map(attachment => ({ attachment: attachment.url, name: attachment.name || `evidence-${Date.now()}` })) });
  db.prepare('UPDATE achievements SET message_id=? WHERE id=?').run(message.id, row.id);
  await achievementLog(i.guild, db, `🏆 تم نشر إنجاز #${row.id}`, `صاحب الإنجاز: <@${i.user.id}>\nالاسم: **${name}**\nالإنجاز: ${achievement.slice(0, 1500)}\nالقناة: ${channel}`, '#F1C40F');
  if (evidence || uploaded.length) return i.reply({ content: `✅ تم نشر إنجازك وملفاته في ${channel}.`, ephemeral: true });
  pendingEvidence.set(`${i.guild.id}:${i.user.id}`, { achievementId: row.id, channelId: channel.id, expiresAt: Date.now() + 120000 });
  return i.reply({ content: `✅ تم حفظ إنجازك. أرسل الآن رسالة واحدة في هذا الروم تحتوي على الدليل كنص أو أرفق أي ملف خلال دقيقتين.`, ephemeral: true });
}

async function attachEvidence(message, db) {
  const key = `${message.guild.id}:${message.author.id}`;
  const pending = pendingEvidence.get(key);
  if (!pending) return false;
  pendingEvidence.delete(key);
  if (pending.expiresAt < Date.now()) return false;
  const evidence = message.content?.trim() || null;
  const attachments = [...(message.attachments?.values?.() || [])];
  const evidenceUrl = attachments[0]?.url || null;
  const evidenceUrls = attachments.map(attachment => attachment.url);
  if (!evidence && !evidenceUrl) {
    pendingEvidence.set(key, pending);
    return false;
  }
  db.prepare('UPDATE achievements SET evidence=?,evidence_url=?,evidence_urls=? WHERE id=? AND guild_id=?').run(evidence, evidenceUrl, JSON.stringify(evidenceUrls), pending.achievementId, message.guild.id);
  const row = db.prepare('SELECT * FROM achievements WHERE id=?').get(pending.achievementId);
  const channel = message.guild.channels.cache.get(pending.channelId);
  const published = channel?.messages?.cache?.get(row.message_id) || await channel?.messages?.fetch(row.message_id).catch(() => null);
  if (published) await published.edit({ embeds: [achievementEmbed(row)], components: awardComponents(row), files: attachments.map(attachment => ({ attachment: attachment.url, name: attachment.name || `evidence-${Date.now()}` })) }).catch(() => {});
  await achievementLog(message.guild, db, `📎 اكتمل دليل الإنجاز #${row.id}`, `العضو: <@${message.author.id}>\nالملفات: **${attachments.length}**`, '#3498DB');
  return true;
}

async function awardPoints(i, db) {
  const id = Number(i.customId.split(':')[1]);
  if (!hasManagerAccess(db, i)) return i.reply({ content: '❌ لا تملك رتبة مسؤول إنجازات أو صلاحية Administrator.', ephemeral: true });
  const row = db.prepare('SELECT * FROM achievements WHERE id=? AND guild_id=?').get(id, i.guild.id);
  if (!row) return i.reply({ content: '❌ هذا الإنجاز غير موجود.', ephemeral: true });
  if (row.points) return i.reply({ content: 'ℹ️ تم اعتماد نقاط هذا الإنجاز مسبقًا.', ephemeral: true });
  return i.showModal(new ModalBuilder().setCustomId(`achievement_award_modal:${id}`).setTitle('اعتماد نقاط الإنجاز').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('points').setLabel('عدد النقاط').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10))));
}

async function completeAward(i, db) {
  if (!hasManagerAccess(db, i)) return i.reply({ content: '❌ لا تملك صلاحية منح النقاط.', ephemeral: true });
  const id = Number(i.customId.split(':')[1]);
  const points = Number(i.fields.getTextInputValue('points').trim());
  if (!Number.isSafeInteger(points) || points < 0 || points > 1000000) return i.reply({ content: '❌ أدخل عدد نقاط صحيحًا من 0 إلى 1000000.', ephemeral: true });
  const row = db.prepare('SELECT * FROM achievements WHERE id=? AND guild_id=?').get(id, i.guild.id);
  if (!row || row.points) return i.reply({ content: '❌ الإنجاز غير موجود أو تم اعتماده مسبقًا.', ephemeral: true });
  const now = Date.now();
  db.prepare(`INSERT INTO military_points(guild_id,user_id,points,updated_at) VALUES(?,?,?,?) ON CONFLICT(guild_id,user_id) DO UPDATE SET points=military_points.points+excluded.points,updated_at=excluded.updated_at`).run(i.guild.id, row.user_id, points, now);
  db.prepare('UPDATE achievements SET points=?,awarded_by=? WHERE id=?').run(points, i.user.id, id);
  const fresh = db.prepare('SELECT * FROM achievements WHERE id=?').get(id);
  const config = settings(db, i.guild.id);
  const message = i.channel?.messages?.cache?.get(fresh.message_id) || await i.channel?.messages?.fetch(fresh.message_id).catch(() => null);
  if (config?.delete_on_award) {
    if (message) await message.delete().catch(() => {});
  } else if (message) {
    await message.edit({ embeds: [achievementEmbed(fresh)], components: [] }).catch(() => {});
  }
  if (config?.dm_on_award) {
    const member = await i.client.users.fetch(row.user_id).catch(() => null);
    if (member) await member.send({ embeds: [new EmbedBuilder().setColor('#2ECC71').setTitle('✅ تم اعتماد إنجازك').setDescription(`تم منحك **${points}** نقطة في سيرفر **${i.guild.name}**.`).addFields({ name: 'الإنجاز', value: row.achievement.slice(0, 1024) }, { name: 'المنفذ', value: `<@${i.user.id}>` }).setFooter({ text: 'PGS' })] }).catch(() => {});
  }
  await achievementLog(i.guild, db, `⭐ تم اعتماد الإنجاز #${id}`, `صاحب الإنجاز: <@${row.user_id}>\nالنقاط: **${points}**\nالمعتمد: <@${i.user.id}>`, '#2ECC71');
  return i.reply({ content: `✅ تم اعتماد الإنجاز ومنح <@${row.user_id}> **${points}** نقطة.`, ephemeral: true, allowedMentions: { users: [row.user_id], repliedUser: false } });
}

async function handleCommand(i, db) {
  if (i.commandName === 'premium-manager-add') return manageRemoteManager(i, db, 'add');
  if (i.commandName === 'premium-manager-remove') return manageRemoteManager(i, db, 'remove');
  if (i.commandName === 'premium-manager-list') return manageRemoteManager(i, db, 'list');
  if (!db.prepare('SELECT 1 FROM premium_guilds WHERE guild_id=? AND (expires_at IS NULL OR expires_at>?)').get(i.guild.id, Date.now())) return i.reply({ content: '❌ هذه الميزة متاحة لسيرفرات Premium فقط.', ephemeral: true });
  if (i.commandName === 'premium-achievements-panel') return createPanel(i, db);
  if (i.commandName === 'premium-achievement-role') return setManagerRole(i, db);
  if (i.commandName === 'premium-achievements-log') return setLogChannel(i, db);
}

async function handleInteraction(i, db) {
  if (i.isButton() && i.customId === 'achievement_submit') return showAchievementModal(i);
  if (i.isButton() && i.customId.startsWith('achievement_award:')) return awardPoints(i, db);
  if (i.isModalSubmit() && i.customId === 'achievement_submit_modal') return publishAchievement(i, db);
  if (i.isModalSubmit() && i.customId.startsWith('achievement_award_modal:')) return completeAward(i, db);
  return false;
}

function attach(client, db) {
  client.on('messageCreate', message => {
    if (!message.guild || message.author.bot) return;
    attachEvidence(message, db).catch(error => console.error('Achievement evidence failed:', error.message));
  });
}

module.exports = { ensureSchema, commands, commandNames: new Set(commands().map(command => command.name)), handleCommand, handleInteraction, attach, panelEmbed, achievementEmbed };
