'use strict';

const { EmbedBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');

const queues = new Map();
const logChannelCache = new Map();

function clip(value, max = 900) {
  return String(value ?? '—').replace(/```/g, "''' ").slice(0, max);
}

function actor(value) {
  if (!value) return 'غير معروف';
  return value.id ? `<@${value.id}> (${clip(value.tag || value.username || value.user?.tag || value.user?.username || value.id, 80)})` : clip(value);
}

function findConfiguredChannel(guild, db, security) {
  const ticketSettings = db?.getSettings?.(guild.id);
  const securitySettings = security?.getSecurity?.(db.db, guild.id);
  const id = ticketSettings?.log_channel_id || securitySettings?.log_channel_id;
  const configured = id && guild.channels.cache.get(id);
  return configured?.isTextBased?.() ? configured : null;
}

async function ensureLogChannel(guild, db, security) {
  const cached = logChannelCache.get(guild.id);
  if (cached && guild.channels.cache.has(cached.id)) return cached;
  const configured = findConfiguredChannel(guild, db, security);
  if (configured) { logChannelCache.set(guild.id, configured); return configured; }
  const existing = guild.channels.cache.find(channel => channel.isTextBased?.() && ['📝・سجل-البوت', '📝・سجل-الإدارة'].includes(channel.name));
  if (existing) { logChannelCache.set(guild.id, existing); return existing; }
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels)) return null;
  try {
    let category = guild.channels.cache.find(channel => channel.type === ChannelType.GuildCategory && channel.name === '🗄️・السجلات');
    if (!category) category = await guild.channels.create({ name: '🗄️・السجلات', type: ChannelType.GuildCategory, reason: 'Create audit log category' });
    const everyone = guild.roles.everyone;
    const adminRoles = guild.roles.cache.filter(role => !role.managed && /مالك|إدارة|اداري|مشرف|moderator|admin/i.test(role.name));
    const permissionOverwrites = [
      { id: everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory] },
      { id: guild.ownerId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] },
      ...adminRoles.map(role => ({ id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] }))
    ];
    const channel = await guild.channels.create({ name: '📝・سجل-البوت', type: ChannelType.GuildText, parent: category.id, permissionOverwrites, reason: 'Create audit log channel' });
    db?.updateSettings?.(guild.id, { log_channel_id: channel.id });
    security?.updateSecurity?.(db.db, guild.id, { log_channel_id: channel.id });
    logChannelCache.set(guild.id, channel);
    return channel;
  } catch (error) { console.warn(`[audit-log] cannot create channel in ${guild.id}:`, error.message); return null; }
}

function send(guild, payload, db, security) {
  if (!guild) return Promise.resolve();
  const previous = queues.get(guild.id) || Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const channel = await ensureLogChannel(guild, db, security);
    if (!channel?.send) return;
    await channel.send({ embeds: [new EmbedBuilder().setColor(payload.color || '#5865F2').setTitle(`📋 ${clip(payload.title, 240)}`).setDescription(clip(payload.description, 3900)).addFields((payload.fields || []).slice(0, 25)).setTimestamp()], allowedMentions: { parse: [] } }).catch(error => console.warn(`[audit-log] send failed in ${guild.id}:`, error.message));
  });
  queues.set(guild.id, next);
  return next;
}

function event(guild, title, description, options = {}, db, security) {
  return send(guild, { title, description, ...options }, db, security);
}

function attach(client, { db, security }) {
  const log = (guild, title, description, options) => event(guild, title, description, options, db, security);
  client.on('guildCreate', guild => log(guild, 'انضمام البوت إلى سيرفر', `السيرفر: **${clip(guild.name)}**\nالمعرّف: ${guild.id}\nالأعضاء: ${guild.memberCount || 'غير معروف'}`, { color: '#57F287' }));
  client.on('guildDelete', guild => log(guild, 'إزالة البوت من سيرفر', `السيرفر: **${clip(guild.name)}**\nالمعرّف: ${guild.id}`, { color: '#ED4245' }));
  client.on('interactionCreate', interaction => {
    if (!interaction.guild) return;
    const name = interaction.isChatInputCommand?.() ? `/${interaction.commandName}` : interaction.customId ? `تفاعل: ${interaction.customId}` : 'تفاعل غير معروف';
    const user = actor(interaction.user);
    log(interaction.guild, 'تنفيذ أمر أو تفاعل', `المنفذ: ${user}\nالأمر: **${clip(name)}**\nالقناة: <#${interaction.channelId || 'غير معروفة'}>`, { color: '#5865F2' });
  });
  client.on('messageCreate', message => { if (!message.guild || message.author?.bot) return; log(message.guild, 'رسالة جديدة', `المرسل: ${actor(message.author)}\nالقناة: <#${message.channelId}>\nالمحتوى: ${clip(message.content || '(بدون نص)')}`, { color: '#5865F2' }); });
  client.on('messageDelete', message => { if (!message.guild || message.author?.bot) return; log(message.guild, 'حذف رسالة', `الكاتب: ${actor(message.author)}\nالقناة: <#${message.channelId}>\nالمحتوى المحفوظ: ${clip(message.content || '(غير متاح بسبب partial)')}`, { color: '#ED4245' }); });
  client.on('messageUpdate', (oldMessage, newMessage) => { if (!newMessage.guild || newMessage.author?.bot || oldMessage.content === newMessage.content) return; log(newMessage.guild, 'تعديل رسالة', `الكاتب: ${actor(newMessage.author)}\nالقناة: <#${newMessage.channelId}>\nقبل: ${clip(oldMessage.content)}\nبعد: ${clip(newMessage.content)}`, { color: '#FEE75C' }); });
  client.on('guildMemberAdd', member => log(member.guild, 'دخول عضو', `العضو: ${actor(member.user)}\nالمعرّف: ${member.id}`, { color: '#57F287' }));
  client.on('guildMemberRemove', member => log(member.guild, 'خروج عضو', `العضو: ${actor(member.user)}\nالمعرّف: ${member.id}`, { color: '#ED4245' }));
  client.on('guildMemberUpdate', (oldMember, newMember) => { const oldRoles = oldMember.roles?.cache?.map(role => role.name).join(', '); const newRoles = newMember.roles?.cache?.map(role => role.name).join(', '); if (oldRoles === newRoles && oldMember.nickname === newMember.nickname) return; log(newMember.guild, 'تعديل عضو أو رتب', `العضو: ${actor(newMember.user)}\nالاسم السابق: ${clip(oldMember.nickname || oldMember.user?.username)}\nالاسم الحالي: ${clip(newMember.nickname || newMember.user?.username)}\nالرتب الحالية: ${clip(newRoles || 'لا توجد')}`, { color: '#FEE75C' }); });
  client.on('guildBanAdd', ban => log(ban.guild, 'حظر عضو', `العضو: ${actor(ban.user)}\nالمعرّف: ${ban.user.id}`, { color: '#ED4245' }));
  client.on('guildBanRemove', ban => log(ban.guild, 'إلغاء حظر عضو', `العضو: ${actor(ban.user)}\nالمعرّف: ${ban.user.id}`, { color: '#57F287' }));
  client.on('channelCreate', channel => channel.guild && log(channel.guild, 'إنشاء قناة', `القناة: <#${channel.id}>\nالاسم: ${clip(channel.name)}\nالنوع: ${channel.type}`, { color: '#57F287' }));
  client.on('channelDelete', channel => channel.guild && log(channel.guild, 'حذف قناة', `القناة: **${clip(channel.name)}**\nالمعرّف: ${channel.id}`, { color: '#ED4245' }));
  client.on('channelUpdate', (oldChannel, newChannel) => newChannel.guild && oldChannel.name !== newChannel.name && log(newChannel.guild, 'تعديل قناة', `القناة: <#${newChannel.id}>\nقبل: ${clip(oldChannel.name)}\nبعد: ${clip(newChannel.name)}`, { color: '#FEE75C' }));
  client.on('roleCreate', role => log(role.guild, 'إنشاء رتبة', `الرتبة: <@&${role.id}>\nالاسم: ${clip(role.name)}\nالمعرّف: ${role.id}`, { color: '#57F287' }));
  client.on('roleDelete', role => log(role.guild, 'حذف رتبة', `الرتبة: **${clip(role.name)}**\nالمعرّف: ${role.id}`, { color: '#ED4245' }));
  client.on('roleUpdate', (oldRole, newRole) => newRole.guild && (oldRole.name !== newRole.name || oldRole.position !== newRole.position || oldRole.permissions?.bitfield !== newRole.permissions?.bitfield) && log(newRole.guild, 'تعديل رتبة', `الرتبة: <@&${newRole.id}>\nالاسم: ${clip(oldRole.name)} ← ${clip(newRole.name)}\nالموضع: ${oldRole.position} ← ${newRole.position}`, { color: '#FEE75C' }));
  client.on('voiceStateUpdate', (oldState, newState) => { if (!newState.guild || newState.member?.user?.bot) return; if (oldState.channelId === newState.channelId && oldState.serverMute === newState.serverMute && oldState.serverDeaf === newState.serverDeaf) return; log(newState.guild, 'تغيير حالة صوتية', `العضو: ${actor(newState.member?.user)}\nمن: ${oldState.channelId ? `<#${oldState.channelId}>` : 'خارج الصوت'}\nإلى: ${newState.channelId ? `<#${newState.channelId}>` : 'خارج الصوت'}\nكتم السيرفر: ${newState.serverMute ? 'نعم' : 'لا'}\nسماعة السيرفر: ${newState.serverDeaf ? 'نعم' : 'لا'}`, { color: '#5865F2' }); });
  client.on('webhookUpdate', channel => channel.guild && log(channel.guild, 'تعديل Webhook', `القناة المتأثرة: <#${channel.id}>`, { color: '#FEE75C' }));
  client.on('threadCreate', thread => thread.guild && log(thread.guild, 'إنشاء Thread', `الاسم: ${clip(thread.name)}\nالقناة الأصلية: <#${thread.parentId || 'غير معروفة'}>`, { color: '#57F287' }));
  client.on('threadDelete', thread => thread.guild && log(thread.guild, 'حذف Thread', `الاسم: ${clip(thread.name)}\nالمعرّف: ${thread.id}`, { color: '#ED4245' }));
  client.on('threadUpdate', (oldThread, newThread) => newThread.guild && oldThread.name !== newThread.name && log(newThread.guild, 'تعديل Thread', `قبل: ${clip(oldThread.name)}\nبعد: ${clip(newThread.name)}`, { color: '#FEE75C' }));
  client.on('inviteCreate', invite => invite.guild && log(invite.guild, 'إنشاء دعوة', `الرمز: ${invite.code}\nالمنشئ: ${actor(invite.inviter)}\nالقناة: <#${invite.channelId}>`, { color: '#57F287' }));
  client.on('inviteDelete', invite => invite.guild && log(invite.guild, 'حذف دعوة', `الرمز: ${invite.code}\nالقناة: <#${invite.channelId}>`, { color: '#ED4245' }));
  client.on('emojiCreate', emoji => log(emoji.guild, 'إنشاء Emoji', `الاسم: ${clip(emoji.name)}\nالمعرّف: ${emoji.id}`, { color: '#57F287' }));
  client.on('emojiDelete', emoji => log(emoji.guild, 'حذف Emoji', `الاسم: ${clip(emoji.name)}\nالمعرّف: ${emoji.id}`, { color: '#ED4245' }));
  client.on('emojiUpdate', (oldEmoji, newEmoji) => log(newEmoji.guild, 'تعديل Emoji', `قبل: ${clip(oldEmoji.name)}\nبعد: ${clip(newEmoji.name)}`, { color: '#FEE75C' }));
  client.on('clientReady', () => { for (const guild of client.guilds.cache.values()) ensureLogChannel(guild, db, security).catch(() => {}); });
}

module.exports = { attach, ensureLogChannel, event, clip };
