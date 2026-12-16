'use strict';

const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, OverwriteType } = require('discord.js');

function ensureSchema(db = require('./db').db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tempvoice_settings (
      guild_id TEXT PRIMARY KEY,
      lobby_channel_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      name_template TEXT NOT NULL DEFAULT 'Room of {username}',
      user_limit INTEGER NOT NULL DEFAULT 0 CHECK(user_limit BETWEEN 0 AND 99),
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tempvoice_rooms (
      channel_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tempvoice_rooms_guild_owner ON tempvoice_rooms(guild_id, owner_id);
  `);
  return db;
}

const commands = [
  new SlashCommandBuilder().setName('tempvoice-setup').setDescription('إعداد لوبي الغرف المؤقتة والفئة وقالب اسم الغرفة')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption(o => o.setName('lobby').setDescription('قناة الانضمام').addChannelTypes(ChannelType.GuildVoice).setRequired(true))
    .addChannelOption(o => o.setName('category').setDescription('فئة إنشاء الغرف').addChannelTypes(ChannelType.GuildCategory).setRequired(true))
    .addStringOption(o => o.setName('template').setDescription('قالب الاسم (استخدم {username})').setRequired(true).setMaxLength(90))
    .addIntegerOption(o => o.setName('limit').setDescription('الحد الافتراضي للأعضاء (0 بلا حد)').setMinValue(0).setMaxValue(99)),
  new SlashCommandBuilder().setName('tempvoice-room').setDescription('إدارة غرفتك المؤقتة: الاسم والحد والقفل والنقل والحذف')
    .addStringOption(o => o.setName('action').setDescription('الإجراء').setRequired(true)
      .addChoices(...['name','limit','lock','unlock','transfer','delete'].map(x => ({name:x,value:x}))))
    .addStringOption(o => o.setName('value').setDescription('اسم جديد أو حد أعضاء'))
    .addUserOption(o => o.setName('member').setDescription('المالك الجديد عند النقل')),
  new SlashCommandBuilder().setName('tempvoice-status').setDescription('عرض إعدادات لوبي الغرف الصوتية المؤقتة')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
].map(c => c.toJSON());
const commandNames = commands.map(c => c.name);
const owns = (db, channelId) => db.prepare('SELECT * FROM tempvoice_rooms WHERE channel_id=?').get(channelId);
const setting = (db, guildId) => db.prepare('SELECT * FROM tempvoice_settings WHERE guild_id=?').get(guildId);
const has = (member, permission) => Boolean(member?.permissions?.has?.(permission));
const respond = (i, content) => i.reply({content, ephemeral:true});
const canManage = i => has(i.memberPermissions ? {permissions:i.memberPermissions} : i.member, PermissionFlagsBits.ManageGuild);

async function handleCommand(interaction, db = require('./db').db) {
  if (!interaction?.guild || !commandNames.includes(interaction.commandName)) return false;
  if (interaction.commandName !== 'tempvoice-room' && !canManage(interaction)) return respond(interaction, '❌ يتطلب هذا الأمر صلاحية Manage Server.');
  ensureSchema(db);
  const guildId = interaction.guild.id;
  if (interaction.commandName === 'tempvoice-setup') {
    const lobby = interaction.options.getChannel('lobby'), category = interaction.options.getChannel('category');
    const template = interaction.options.getString('template').trim();
    const limit = interaction.options.getInteger('limit') ?? 0;
    if (!lobby || lobby.type !== ChannelType.GuildVoice || !category || category.type !== ChannelType.GuildCategory || !template || !template.includes('{username}')) return respond(interaction, '❌ اختر قناة صوتية وفئة صالحتين، ويجب أن يتضمن القالب {username}.');
    db.prepare(`INSERT INTO tempvoice_settings(guild_id,lobby_channel_id,category_id,name_template,user_limit,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(guild_id) DO UPDATE SET lobby_channel_id=excluded.lobby_channel_id,category_id=excluded.category_id,name_template=excluded.name_template,user_limit=excluded.user_limit,updated_at=excluded.updated_at`).run(guildId,lobby.id,category.id,template,limit,Date.now());
    return respond(interaction, `✅ تم إعداد قناة الانضمام ${lobby} والفئة ${category}.`);
  }
  if (interaction.commandName === 'tempvoice-status') {
    const s = setting(db,guildId);
    return respond(interaction, s ? `قناة الانضمام: <#${s.lobby_channel_id}>\nالفئة: <#${s.category_id}>\nالقالب: ${s.name_template}\nالحد الافتراضي: ${s.user_limit || 'بلا حد'}` : 'لم يتم إعداد النظام بعد.');
  }
  const action = interaction.options.getString('action');
  const voiceChannel = interaction.member?.voice?.channel;
  const room = voiceChannel && owns(db,voiceChannel.id);
  if (!room || room.guild_id !== guildId) return respond(interaction, '❌ يجب أن تكون داخل غرفة مؤقتة مسجلة.');
  if (room.owner_id !== interaction.user.id && !has(interaction.memberPermissions ? {permissions:interaction.memberPermissions} : interaction.member, PermissionFlagsBits.ManageChannels)) return respond(interaction, '❌ هذا الإجراء متاح لمالك الغرفة أو لمن يملك Manage Channels.');
  const value = interaction.options.getString('value');
  try {
    if (action === 'name') {
      if (!value?.trim()) return respond(interaction, '❌ أدخل الاسم الجديد.');
      await voiceChannel.setName(value.trim().slice(0,100));
    } else if (action === 'limit') {
      const limit = Number(value);
      if (!Number.isInteger(limit) || limit < 0 || limit > 99) return respond(interaction, '❌ أدخل حدًا صحيحًا من 0 إلى 99.');
      await voiceChannel.setUserLimit(limit);
    } else if (action === 'lock' || action === 'unlock') {
      const everyoneId = guildId;
      await voiceChannel.permissionOverwrites.edit(everyoneId, { Connect: action === 'unlock' ? null : false });
    } else if (action === 'transfer') {
      const member = interaction.options.getMember('member');
      if (!member || member.user?.bot) return respond(interaction, '❌ اختر عضوًا بشريًا صالحًا.');
      db.prepare('UPDATE tempvoice_rooms SET owner_id=? WHERE channel_id=?').run(member.id,voiceChannel.id);
      await voiceChannel.permissionOverwrites.edit(member.id,{ViewChannel:true,Connect:true,ManageChannels:true,MoveMembers:true});
      await voiceChannel.permissionOverwrites.edit(room.owner_id,{ManageChannels:false,MoveMembers:false});
    } else if (action === 'delete') {
      await voiceChannel.delete('Temporary voice room deleted by owner or manager');
      db.prepare('DELETE FROM tempvoice_rooms WHERE channel_id=?').run(voiceChannel.id);
    }
    return respond(interaction, '✅ تم تنفيذ الإجراء.');
  } catch (error) { return respond(interaction, `❌ تعذر تنفيذ الإجراء. تحقق من صلاحيات البوت وترتيب الرتب: ${error.message}`); }
}

function attach(client, db = require('./db').db) {
  ensureSchema(db);
  const listener = async (oldState, newState) => {
    try {
      const guild = newState.guild || oldState.guild;
      if (!guild) return;
      if (oldState.channelId) {
        const prior = owns(db,oldState.channelId);
        if (prior && oldState.channel?.members?.size === 0) {
          try { await oldState.channel.delete('Temporary voice room is empty'); }
          catch (e) { if (e.code !== 10003 && e.code !== 50001 && e.code !== 50013) throw e; }
          db.prepare('DELETE FROM tempvoice_rooms WHERE channel_id=?').run(oldState.channelId);
        }
      }
      if (!newState.channelId || newState.member?.user?.bot) return;
      const s = setting(db,guild.id);
      if (!s || newState.channelId !== s.lobby_channel_id) return;
      const category = guild.channels.cache.get(s.category_id);
      const botMember = guild.members.me;
      if (!category || category.type !== ChannelType.GuildCategory || !botMember?.permissions?.has(PermissionFlagsBits.ManageChannels)) return;
      const display = newState.member.displayName || newState.member.user.username;
      const name = s.name_template.replaceAll('{username}',display).slice(0,100);
      const channel = await guild.channels.create({name,type:ChannelType.GuildVoice,parent:category.id,userLimit:s.user_limit,
        permissionOverwrites:[
          {id:guild.id,type:OverwriteType.Role,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect],deny:[PermissionFlagsBits.ManageChannels,PermissionFlagsBits.MoveMembers]},
          {id:newState.id,type:OverwriteType.Member,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.MoveMembers]}
        ]});
      db.prepare('INSERT INTO tempvoice_rooms(channel_id,guild_id,owner_id,created_at) VALUES(?,?,?,?)').run(channel.id,guild.id,newState.id,Date.now());
      try { await newState.setChannel(channel); }
      catch (error) {
        try { await channel.delete('Could not move room owner'); } catch {}
        db.prepare('DELETE FROM tempvoice_rooms WHERE channel_id=?').run(channel.id);
        throw error;
      }
    } catch (error) { console.warn('[temp-voice] voiceStateUpdate failed:',error.message); }
  };
  client.on('voiceStateUpdate',listener);
  return () => client.off('voiceStateUpdate',listener);
}

module.exports = { ensureSchema, commands, commandNames, handleCommand, attach };
