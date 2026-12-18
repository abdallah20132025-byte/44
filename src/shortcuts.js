'use strict';

const { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');

const aliases = Object.freeze({
  p: 'ping',
  h: 'help',
  ts: 'ticket-setup',
  tp: 'ticket-panel',
  sc: 'security-status'
});

const command = new SlashCommandBuilder()
  .setName('shortcuts')
  .setDescription('عرض اختصارات أوامر البوت السريعة');

const shortcutCommands = [
  new SlashCommandBuilder().setName('p').setDescription('اختصار لأمر ping'),
  new SlashCommandBuilder().setName('h').setDescription('اختصار لأمر help'),
  new SlashCommandBuilder().setName('ts').setDescription('اختصار لأمر ticket-setup').setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName('tp').setDescription('اختصار لأمر ticket-panel').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('sc').setDescription('اختصار لأمر security-status').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
].map(item => item.toJSON());

function embed() {
  return new EmbedBuilder().setColor('#5865F2').setTitle('⚡ اختصارات الأوامر').setDescription([
    '`/p` ← `/ping` فحص الاستجابة',
    '`/h` ← `/help` دليل الأوامر',
    '`/ts` ← `/ticket-setup` إعداد التذاكر',
    '`/tp` ← `/ticket-panel` نشر لوحة التذاكر',
    '`/sc` ← `/security-status` حالة الحماية'
  ].join('\n')).setFooter({ text: 'الاختصارات تستخدم نفس صلاحيات الأمر الأصلي.' });
}

module.exports = { aliases, command: command.toJSON(), commands: shortcutCommands, embed };
