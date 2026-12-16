'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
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

  if (interaction.commandName === 'radio') {
    const stations = listStations(db, guildId).filter(station => accessibleTo(station, interaction.member));
    if (!stations.length) return reply(interaction, '📻 لا توجد موجات متاحة لك حاليًا. اطلب من إدارة السيرفر إعداد موجة أو منحك رتبة الاستماع.');
    const select = new StringSelectMenuBuilder()
      .setCustomId('radio_station_select')
      .setPlaceholder('اختر ترددًا لضبط جهاز الراديو')
      .setMinValues(1).setMaxValues(1)
      .addOptions(stations.slice(0, MAX_STATIONS).map(station => ({
        label: `${station.frequency} — ${station.name}`.slice(0, 100),
        description: `قناة الصوت: ${interaction.guild.channels.cache.get(station.channel_id)?.name || 'غير متاحة'}`.slice(0, 100),
        value: station.frequency,
      })));
    const embed = new EmbedBuilder().setColor(0x2E86AB).setTitle('📻 جهاز الراديو').setDescription('اختر الموجة التي تريد الانضمام إليها. سيطلب البوت نقلك إلى قناة صوتها إذا كانت صلاحياته تسمح؛ وإلا سيعرض لك القناة لتدخلها بنفسك.');
    return interaction.reply({ embeds: [embed], components: [new ActionRowBuilder().addComponents(select)], ephemeral: true });
  }
  return false;
}

async function handleSelect(interaction, db = require('./db').db) {
  if (!interaction?.guild || interaction.customId !== 'radio_station_select') return false;
  ensureSchema(db);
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
};
