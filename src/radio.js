'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
  UserSelectMenuBuilder,
  OverwriteType,
} = require('discord.js');

const MAX_STATIONS = 25;
const commands = [
  new SlashCommandBuilder()
    .setName('radio')
    .setDescription('افتح جهاز الراديو واختر موجة مسموحًا لك باستخدامها'),
  new SlashCommandBuilder()
    .setName('radio-station-add')
    .setDescription('إنشاء موجة رول بلاي وقناة صوتية مع أدوار الاستماع والإرسال')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(o => o.setName('frequency').setDescription('رقم الموجة، مثال 911.1').setRequired(true).setMaxLength(12))
    .addStringOption(o => o.setName('name').setDescription('اسم الموجة، مثال شرطة المدينة').setRequired(true).setMaxLength(60))
    .addRoleOption(o => o.setName('listen_role').setDescription('رتبة يحق لها الاستماع؛ اتركها فارغة للموجة العامة').setRequired(false))
    .addRoleOption(o => o.setName('transmit_role').setDescription('رتبة يحق لها التحدث؛ اختيارية').setRequired(false))
    .addChannelOption(o => o.setName('category').setDescription('الفئة التي ستنشأ بداخلها قناة الموجة').addChannelTypes(ChannelType.GuildCategory).setRequired(false)),
  new SlashCommandBuilder()
    .setName('radio-station-list')
    .setDescription('عرض موجات الراديو وقنواتها وأدوار الوصول')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName('radio-station-remove')
    .setDescription('إزالة موجة من جهاز الراديو دون حذف قناتها الصوتية')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(o => o.setName('frequency').setDescription('رقم الموجة المراد إزالتها').setRequired(true).setMaxLength(12)),
  new SlashCommandBuilder()
    .setName('radio-panel')
    .setDescription('نشر لوحة الراديو التفاعلية وتخصيصها')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(o => o.setName('title').setDescription('عنوان اللوحة').setRequired(false).setMaxLength(256))
    .addStringOption(o => o.setName('description').setDescription('وصف اللوحة').setRequired(false).setMaxLength(4000))
    .addStringOption(o => o.setName('color').setDescription('اختر لون اللوحة من القائمة').setRequired(false).addChoices(
      { name: 'برتقالي', value: '#ff7a00' },
      { name: 'أزرق', value: '#3498db' },
      { name: 'بنفسجي', value: '#9b59b6' },
      { name: 'أخضر', value: '#2ecc71' },
      { name: 'أحمر', value: '#e74c3c' },
      { name: 'ذهبي', value: '#f1c40f' },
      { name: 'رمادي داكن', value: '#2f3136' },
    ))
    .addStringOption(o => o.setName('image').setDescription('رابط صورة اختياري؛ اتركه فارغًا بدون صورة').setRequired(false).setMaxLength(2000)),
].map(command => command.toJSON());
const commandNames = commands.map(command => command.name);

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS radio_stations (
    guild_id TEXT NOT NULL,
    frequency TEXT NOT NULL,
    name TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    listen_role_id TEXT,
    transmit_role_id TEXT,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, frequency),
    UNIQUE (guild_id, channel_id)
  );
  CREATE TABLE IF NOT EXISTS radio_panel_settings (
    guild_id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT 'نظام الراديو',
    description TEXT NOT NULL DEFAULT 'اختر الإجراء المناسب من الأزرار بالأسفل لإدارة نظام الراديو.',
    color TEXT NOT NULL DEFAULT '#ff7a00',
    image_url TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS radio_blocks (
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  );`);
}

function normalizeFrequency(value) {
  const raw = String(value ?? '').trim();
  if (!/^\d{2,3}(?:\.\d{1,3})?$/.test(raw)) throw new Error('اكتب ترددًا من رقمين أو ثلاثة، مع جزء عشري اختياري (مثال 911.1).');
  const number = Number(raw);
  if (!Number.isFinite(number) || number < 10 || number > 999) throw new Error('يجب أن يكون التردد بين 10 و999.');
  return Number.isInteger(number) ? String(number) : String(number);
}

function listStations(db, guildId) {
  return db.prepare('SELECT * FROM radio_stations WHERE guild_id=? ORDER BY CAST(frequency AS REAL), frequency').all(guildId);
}

function accessibleTo(station, member) {
  if (!station.listen_role_id) return true;
  if (member?.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
  const roles = member?.roles?.cache;
  if (!roles) return false;
  return Boolean(roles.has(station.listen_role_id) || (station.transmit_role_id && roles.has(station.transmit_role_id)));
}

function buildPermissionOverwrites({ guildId, botId, listenRoleId, transmitRoleId }) {
  const connect = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect];
  const everyoneAllow = listenRoleId ? [] : [...connect];
  const everyoneDeny = listenRoleId ? [...connect] : [];
  if (listenRoleId || transmitRoleId) everyoneDeny.push(PermissionFlagsBits.Speak);
  else everyoneAllow.push(PermissionFlagsBits.Speak);
  const overwrites = [{ id: guildId, type: OverwriteType.Role, allow: everyoneAllow, deny: everyoneDeny }];
  if (listenRoleId && listenRoleId !== transmitRoleId) overwrites.push({
    id: listenRoleId,
    type: OverwriteType.Role,
    allow: [...connect, ...(!transmitRoleId ? [PermissionFlagsBits.Speak] : [])],
    deny: transmitRoleId ? [PermissionFlagsBits.Speak] : [],
  });
  if (transmitRoleId) overwrites.push({
    id: transmitRoleId,
    type: OverwriteType.Role,
    allow: [...connect, PermissionFlagsBits.Speak],
    deny: [],
  });
  if (botId) overwrites.push({
    id: botId,
    type: OverwriteType.Member,
    allow: [...connect, PermissionFlagsBits.ManageChannels],
    deny: [],
  });
  return overwrites;
}

function safeChannelName(frequency, name) {
  const clean = String(name).replace(/@everyone|@here|[\r\n]/gi, '').replace(/[<>:#`]/g, '').trim().slice(0, 65) || 'موجة';
  return `📻・${frequency}・${clean}`.slice(0, 100);
}

function canManage(interaction) {
  return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

function reply(interaction, content, extra = {}) {
  return interaction.reply({ content, ephemeral: true, ...extra });
}
function panelSettings(db, guildId) {
  let row = db.prepare('SELECT * FROM radio_panel_settings WHERE guild_id=?').get(guildId);
  if (!row) {
    db.prepare('INSERT INTO radio_panel_settings(guild_id,updated_at) VALUES(?,?)').run(guildId, Date.now());
    row = db.prepare('SELECT * FROM radio_panel_settings WHERE guild_id=?').get(guildId);
  }
  return row;
}
function panelButtons() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('radio_create').setLabel('إنشاء راديو').setEmoji('📻').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('radio_join').setLabel('دخول راديو').setEmoji('🎶').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('radio_give_role').setLabel('إعطاء رتبة').setEmoji('🤝').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('radio_remove_role').setLabel('إزالة رتبة').setEmoji('🚫').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('radio_ban').setLabel('حظر').setEmoji('⛔').setStyle(ButtonStyle.Danger),
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('radio_unban').setLabel('إزالة حظر').setEmoji('♻️').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('radio_kick').setLabel('طرد').setEmoji('👢').setStyle(ButtonStyle.Danger),
    ),
  ];
}
function panelEmbed(settings, guild) {
  const color = /^#[0-9a-f]{6}$/i.test(settings.color) ? settings.color : '#ff7a00';
  const embed = new EmbedBuilder().setColor(color).setTitle(settings.title).setDescription(settings.description).setFooter({text:`${guild.name} • الراديو`}).setTimestamp();
  if (settings.image_url) embed.setImage(settings.image_url);
  return embed;
}
function rolePicker(customId, placeholder) {
  return new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1));
}
function userPicker(customId, placeholder) {
  return new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1));
}
function stationPicker(interaction, db) {
  const stations = listStations(db, interaction.guild.id).filter(station => accessibleTo(station, interaction.member));
  if (!stations.length) return null;
  const select = new StringSelectMenuBuilder().setCustomId('radio_station_select').setPlaceholder('اختر ترددًا لضبط جهاز الراديو').setMinValues(1).setMaxValues(1)
    .addOptions(stations.slice(0, MAX_STATIONS).map(station => ({
      label: `${station.frequency} — ${station.name}`.slice(0, 100),
      description: `قناة الصوت: ${interaction.guild.channels.cache.get(station.channel_id)?.name || 'غير متاحة'}`.slice(0, 100),
      value: station.frequency,
    })));
  return { embeds: [new EmbedBuilder().setColor(0x2E86AB).setTitle('📻 جهاز الراديو').setDescription('اختر الموجة التي تريد الانضمام إليها. سيطلب البوت نقلك إلى قناة صوتها إذا كانت صلاحياته تسمح؛ وإلا سيعرض لك القناة لتدخلها بنفسك.')], components: [new ActionRowBuilder().addComponents(select)], ephemeral: true };
}

async function handleCommand(interaction, db = require('./db').db) {
  if (!interaction?.guild || !commandNames.includes(interaction.commandName)) return false;
  ensureSchema(db);
  const guildId = interaction.guild.id;

  if (interaction.commandName === 'radio-station-add') {
    if (!canManage(interaction)) return reply(interaction, '❌ يتطلب إنشاء الموجات صلاحية Manage Server.');
    let frequency;
    try { frequency = normalizeFrequency(interaction.options.getString('frequency')); }
    catch (error) { return reply(interaction, `❌ ${error.message}`); }
    const name = interaction.options.getString('name').trim();
    if (!name) return reply(interaction, '❌ أدخل اسمًا للموجة.');
    if (listStations(db, guildId).length >= MAX_STATIONS) return reply(interaction, `❌ وصل السيرفر إلى الحد الأقصى (${MAX_STATIONS} موجة).`);
    if (db.prepare('SELECT 1 FROM radio_stations WHERE guild_id=? AND frequency=?').get(guildId, frequency)) return reply(interaction, '❌ هذا التردد مستخدم بالفعل في هذا السيرفر.');
    const category = interaction.options.getChannel('category');
    const listenRole = interaction.options.getRole('listen_role');
    const transmitRole = interaction.options.getRole('transmit_role');
    if (listenRole?.id === guildId || transmitRole?.id === guildId) return reply(interaction, '❌ لا يمكن استخدام @everyone كرتبة استماع أو إرسال؛ اترك الخيار فارغًا للموجة العامة.');
    const botId = interaction.client?.user?.id || interaction.guild.members?.me?.id;
    let channel;
    await interaction.deferReply({ ephemeral: true });
    try {
      channel = await interaction.guild.channels.create({
        name: safeChannelName(frequency, name),
        type: ChannelType.GuildVoice,
        parent: category?.id,
        permissionOverwrites: buildPermissionOverwrites({ guildId, botId, listenRoleId: listenRole?.id, transmitRoleId: transmitRole?.id }),
        reason: `Radio station ${frequency} created by ${interaction.user.id}`,
      });
      db.prepare('INSERT INTO radio_stations(guild_id,frequency,name,channel_id,listen_role_id,transmit_role_id,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)')
        .run(guildId, frequency, name.slice(0, 60), channel.id, listenRole?.id || null, transmitRole?.id || null, interaction.user.id, Date.now());
    } catch (error) {
      if (channel) await channel.delete('Radio setup could not be saved').catch(() => {});
      console.warn('[radio] station creation failed:', error.message);
      return interaction.editReply(`❌ تعذر إنشاء الموجة. تحقق من صلاحية Manage Channels: ${error.message}`);
    }
    const access = listenRole ? `الاستماع: <@&${listenRole.id}>` : 'الاستماع: مفتوح لأعضاء السيرفر';
    const transmit = transmitRole ? `الإرسال: <@&${transmitRole.id}>` : (listenRole ? 'الإرسال: رتبة الاستماع' : 'الإرسال: مفتوح');
    return interaction.editReply(`✅ أُنشئت موجة **${frequency} — ${name}** في <#${channel.id}>.\n${access}\n${transmit}\nيمكن إزالة الموجة لاحقًا دون حذف قناة الصوت.`);
  }

  if (interaction.commandName === 'radio-station-list') {
    if (!canManage(interaction)) return reply(interaction, '❌ يتطلب عرض إعدادات الموجات صلاحية Manage Server.');
    const stations = listStations(db, guildId);
    if (!stations.length) return reply(interaction, 'لا توجد موجات بعد. أنشئ أول موجة باستخدام `/radio-station-add`.');
    const embed = new EmbedBuilder().setColor(0x2E86AB).setTitle('موجات الراديو').setDescription(stations.map(s => {
      const listen = s.listen_role_id ? `<@&${s.listen_role_id}>` : 'الجميع';
      const transmit = s.transmit_role_id ? `<@&${s.transmit_role_id}>` : (s.listen_role_id ? 'رتبة الاستماع' : 'الجميع');
      return `**${s.frequency} — ${s.name}**\nالقناة: <#${s.channel_id}>\nاستماع: ${listen} · إرسال: ${transmit}`;
    }).join('\n\n').slice(0, 4000)).setFooter({ text: `${stations.length}/${MAX_STATIONS} موجة` });
    return interaction.reply({ embeds: [embed], ephemeral: true, allowedMentions: { parse: [] } });
  }

  if (interaction.commandName === 'radio-station-remove') {
    if (!canManage(interaction)) return reply(interaction, '❌ يتطلب تعديل الموجات صلاحية Manage Server.');
    let frequency;
    try { frequency = normalizeFrequency(interaction.options.getString('frequency')); }
    catch (error) { return reply(interaction, `❌ ${error.message}`); }
    const station = db.prepare('SELECT * FROM radio_stations WHERE guild_id=? AND frequency=?').get(guildId, frequency);
    if (!station) return reply(interaction, `❌ لم أجد موجة بالتردد ${frequency}.`);
    db.prepare('DELETE FROM radio_stations WHERE guild_id=? AND frequency=?').run(guildId, frequency);
    return reply(interaction, `✅ أُزيل التردد **${frequency} — ${station.name}** من جهاز الراديو. لم تُحذف القناة الصوتية ${`<#${station.channel_id}>`}؛ يمكنك حذفها يدويًا إن لم تعد بحاجة إليها.`, { allowedMentions: { parse: [] } });
  }

  if (interaction.commandName === 'radio-panel') {
    if (!canManage(interaction)) return reply(interaction, '❌ يتطلب نشر لوحة الراديو صلاحية Manage Server.');
    const old = panelSettings(db, guildId);
    const title = interaction.options.getString('title') ?? old.title;
    const description = interaction.options.getString('description') ?? old.description;
    const color = interaction.options.getString('color') ?? old.color;
    const image = interaction.options.getString('image');
    if (!/^#[0-9a-f]{6}$/i.test(color)) return reply(interaction, '❌ اختر لونًا من قائمة الألوان المتاحة.');
    if (image && !/^https?:\/\//i.test(image)) return reply(interaction, '❌ رابط الصورة يجب أن يبدأ بـ `https://` أو `http://`، ويمكن تركه فارغًا.');
    db.prepare('UPDATE radio_panel_settings SET title=?,description=?,color=?,image_url=?,updated_at=? WHERE guild_id=?').run(title.trim() || 'نظام الراديو', description.trim() || 'اختر الإجراء المناسب من الأزرار بالأسفل لإدارة نظام الراديو.', color, image || null, Date.now(), guildId);
    await interaction.deferReply({ ephemeral: true });
    try {
      await interaction.channel.send({ embeds: [panelEmbed(panelSettings(db, guildId), interaction.guild)], components: panelButtons() });
      return interaction.editReply(image ? '✅ تم نشر لوحة الراديو مع الصورة المحددة.' : '✅ تم نشر لوحة الراديو بدون صورة.');
    } catch (error) {
      return interaction.editReply(`❌ تعذر نشر اللوحة: ${error.message}`);
    }
  }

  if (interaction.commandName === 'radio') {
    const payload = stationPicker(interaction, db);
    if (!payload) return reply(interaction, '📻 لا توجد موجات متاحة لك حاليًا. اطلب من إدارة السيرفر إعداد موجة أو منحك رتبة الاستماع.');
    return interaction.reply(payload);
  }
  return false;
}

async function handleSelect(interaction, db = require('./db').db) {
  if (!interaction?.guild || !String(interaction.customId || '').startsWith('radio_')) return false;
  ensureSchema(db);
  if (interaction.customId === 'radio_give_role_pick' || interaction.customId === 'radio_remove_role_pick') {
    if (!canManage(interaction)) return reply(interaction, '❌ هذا الإجراء مخصص لإدارة السيرفر.');
    const action = interaction.customId === 'radio_give_role_pick' ? 'give' : 'remove';
    const roleId = interaction.values?.[0];
    return interaction.reply({ content: action === 'give' ? 'اختر العضو الذي سيحصل على الرتبة.' : 'اختر العضو الذي ستزال منه الرتبة.', components: [userPicker(`radio_role_user:${action}:${roleId}`, 'اختر عضوًا')], ephemeral: true });
  }
  if (interaction.customId.startsWith('radio_role_user:')) {
    if (!canManage(interaction)) return reply(interaction, '❌ هذا الإجراء مخصص لإدارة السيرفر.');
    const [, action, roleId] = interaction.customId.split(':');
    const role = interaction.guild.roles.cache.get(roleId);
    const member = await interaction.guild.members.fetch(interaction.values?.[0]).catch(() => null);
    const me = interaction.guild.members.me;
    if (!role || !member || !me?.permissions.has(PermissionFlagsBits.ManageRoles) || role.managed || role.id === interaction.guild.id || role.position >= me.roles.highest.position) return reply(interaction, '❌ لا يستطيع البوت إدارة هذه الرتبة؛ تحقق من Manage Roles وهرمية الرتب.');
    try { if (action === 'give') await member.roles.add(role, `Radio panel by ${interaction.user.id}`); else await member.roles.remove(role, `Radio panel by ${interaction.user.id}`); return reply(interaction, `✅ ${action === 'give' ? 'تم إعطاء' : 'تمت إزالة'} رتبة **${role.name}** من ${member}.`); }
    catch (error) { return reply(interaction, `❌ تعذر تعديل الرتبة: ${error.message}`); }
  }
  if (interaction.customId.startsWith('radio_moderation:')) {
    if (!canManage(interaction)) return reply(interaction, '❌ هذا الإجراء مخصص لإدارة السيرفر.');
    const action = interaction.customId.split(':')[1], userId = interaction.values?.[0];
    if (action === 'unban') { try { await interaction.guild.members.unban(userId, `Radio panel by ${interaction.user.id}`); return reply(interaction, '✅ تمت إزالة الحظر عن المستخدم.'); } catch { return reply(interaction, '❌ لم أجد حظرًا لهذا المستخدم أو لا أملك Ban Members.'); } }
    const member = await interaction.guild.members.fetch(userId).catch(() => null), me = interaction.guild.members.me;
    if (!member || member.id === interaction.guild.ownerId || member.id === me?.id || !me || member.roles.highest.position >= me.roles.highest.position) return reply(interaction, '❌ لا يمكن تنفيذ العملية بسبب العضو أو هرمية الرتب.');
    try {
      if (action === 'ban') { if (!me.permissions.has(PermissionFlagsBits.BanMembers) || !member.bannable) return reply(interaction, '❌ يحتاج البوت صلاحية Ban Members ولا يمكنه حظر هذا العضو.'); await member.ban({ reason: `Radio panel by ${interaction.user.id}` }); db.prepare('INSERT OR REPLACE INTO radio_blocks(guild_id,user_id,created_by,created_at) VALUES(?,?,?,?)').run(interaction.guild.id, member.id, interaction.user.id, Date.now()); return reply(interaction, '✅ تم حظر العضو.'); }
      if (!me.permissions.has(PermissionFlagsBits.KickMembers) || !member.kickable) return reply(interaction, '❌ يحتاج البوت صلاحية Kick Members ولا يمكنه طرد هذا العضو.'); await member.kick(`Radio panel by ${interaction.user.id}`); return reply(interaction, '✅ تم طرد العضو.');
    } catch (error) { return reply(interaction, `❌ تعذر تنفيذ العملية: ${error.message}`); }
  }
  if (interaction.customId !== 'radio_station_select') return false;
  let frequency;
  try { frequency = normalizeFrequency(interaction.values?.[0]); }
  catch { return reply(interaction, '❌ التردد المحدد غير صالح. افتح `/radio` وحاول مجددًا.'); }
  const station = db.prepare('SELECT * FROM radio_stations WHERE guild_id=? AND frequency=?').get(interaction.guild.id, frequency);
  if (!station || !accessibleTo(station, interaction.member)) return reply(interaction, '❌ لم تعد هذه الموجة متاحة لك. حدّث قائمة الراديو وحاول مجددًا.');
  const channel = interaction.guild.channels.cache.get(station.channel_id);
  if (!channel || channel.type !== ChannelType.GuildVoice) return reply(interaction, '❌ قناة هذه الموجة غير موجودة. أخبر إدارة السيرفر لإزالة الموجة وإعدادها مجددًا.');
  const mention = `<#${channel.id}>`;
  const voice = interaction.member?.voice;
  if (!voice?.channelId) return reply(interaction, `📻 التردد **${station.frequency} — ${station.name}** مضبوط. انضم إلى ${mention} للاستماع والتحدث حسب رتبتك.`);
  if (voice.channelId === channel.id) return reply(interaction, `✅ أنت على موجة **${station.frequency} — ${station.name}** بالفعل.`);
  const botMember = interaction.guild.members.me;
  if (!botMember?.permissions?.has(PermissionFlagsBits.MoveMembers) || !voice.setChannel) {
    return reply(interaction, `📻 موجتك **${station.frequency} — ${station.name}**. انتقل يدويًا إلى ${mention}؛ لا يملك البوت صلاحية Move Members لنقلك تلقائيًا.`);
  }
  try {
    await voice.setChannel(channel, `Radio tune ${station.frequency} by ${interaction.user.id}`);
    return reply(interaction, `✅ تم ضبط موجتك على **${station.frequency} — ${station.name}** ونقلك إلى ${mention}.`);
  } catch (error) {
    console.warn('[radio] member tune failed:', error.message);
    return reply(interaction, `📻 موجتك **${station.frequency} — ${station.name}**. لم أتمكن من نقلك؛ انتقل يدويًا إلى ${mention} وتحقق من صلاحية Move Members.`);
  }
}

async function handleButton(interaction, db = require('./db').db) {
  if (!interaction?.guild || !String(interaction.customId || '').startsWith('radio_')) return false;
  ensureSchema(db);
  if (interaction.customId === 'radio_join') {
    const payload = stationPicker(interaction, db);
    return payload ? interaction.reply(payload) : reply(interaction, '📻 لا توجد موجات متاحة لك حاليًا.');
  }
  if (interaction.customId === 'radio_create') return reply(interaction, '📻 لإنشاء موجة، استخدم الأمر `/radio-station-add` وحدد التردد والاسم والرتب الاختيارية.');
  if (!canManage(interaction)) return reply(interaction, '❌ هذا الإجراء مخصص لإدارة السيرفر.');
  if (interaction.customId === 'radio_give_role') return interaction.reply({ content: 'اختر الرتبة التي ستمنح للأعضاء.', components: [rolePicker('radio_give_role_pick', 'اختر رتبة لمنحها')], ephemeral: true });
  if (interaction.customId === 'radio_remove_role') return interaction.reply({ content: 'اختر الرتبة التي ستزال من العضو.', components: [rolePicker('radio_remove_role_pick', 'اختر رتبة لإزالتها')], ephemeral: true });
  const action = { radio_ban: 'ban', radio_unban: 'unban', radio_kick: 'kick' }[interaction.customId];
  if (action) return interaction.reply({ content: action === 'ban' ? 'اختر عضوًا لحظره.' : action === 'unban' ? 'اختر مستخدمًا لإزالة حظره.' : 'اختر عضوًا لطرده.', components: [userPicker(`radio_moderation:${action}`, 'اختر مستخدمًا')], ephemeral: true });
  return false;
}

module.exports = {
  MAX_STATIONS,
  commands,
  commandNames,
  ensureSchema,
  normalizeFrequency,
  listStations,
  accessibleTo,
  buildPermissionOverwrites,
  safeChannelName,
  handleCommand,
  handleSelect,
  handleButton,
  panelButtons,
  panelEmbed,
};
