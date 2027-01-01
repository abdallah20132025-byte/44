'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} = require('discord.js');

const { COLORS, DECOR, IDS, LIMITS, UNIT_TYPES } = require('../constants');
const { discordTimestamp, formatDuration, formatExactDuration, isoSeconds } = require('./time');
const { memberMention, truncate, unitCode, userName } = require('./text');

function footer() {
  return { text: `${DECOR.DIAMOND}قطاع التحقيقات الجنائية — CID` };
}

function timestampValue(ms) {
  return `${discordTimestamp(ms, 'F')}\n\`${isoSeconds(ms)}\``;
}

function typeTitle(type) {
  return UNIT_TYPES[type]?.title ?? 'غير محددة';
}

function panelEmbed() {
  return new EmbedBuilder()
    .setColor(COLORS.GOLD)
    .setTitle(`${DECOR.STAR}قطاع التحقيقات الجنائية | منصة المناوبات`)
    .setDescription(
      [
        `${DECOR.DIAMOND}منصة رسمية لتسجيل مناوبات قطاع التحقيقات الجنائية.`,
        'يرجى اختيار نوع الوحدة عند الدخول، والالتزام بتسجيل الخروج بعد انتهاء المناوبة.',
        '',
        `${DECOR.STAR}الوحدة المباشرة: للمهام الميدانية والتحقيقات.`,
        `${DECOR.DIAMOND}الوحدة غير المباشرة: للأعمال المساندة والدعم.`,
        '',
        'تنبيه: لا يُسمح بتسجيل دخول مزدوج، ولا يُقبل تسجيل الخروج دون مناوبة نشطة.',
      ].join('\n'),
    )
    .addFields(
      {
        name: `${DECOR.STAR}الوحدة المباشرة`,
        value: 'تسجيل الدخول عبر زر «تسجيل دخول — مباشرة».',
        inline: true,
      },
      {
        name: `${DECOR.DIAMOND}الوحدة غير المباشرة`,
        value: 'تسجيل الدخول عبر زر «تسجيل دخول — غير مباشرة».',
        inline: true,
      },
      {
        name: `${DECOR.DIAMOND}آلية العمل`,
        value: 'يُسجّل وقت الدخول والخروج بدقة، ويُرسل تقرير المناوبة إلى الخاص عند الخروج.',
        inline: false,
      },
    )
    .setFooter(footer());
}

function panelComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(IDS.panelLoginDirect)
        .setLabel('تسجيل دخول — مباشرة')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(IDS.panelLoginIndirect)
        .setLabel('تسجيل دخول — غير مباشرة')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(IDS.panelLogout)
        .setLabel('تسجيل خروج')
        .setStyle(ButtonStyle.Danger),
    ),
  ];
}

function rosterComponents() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(IDS.rosterRefresh)
        .setLabel('تحديث الكشف')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

function successEmbed(title, description) {
  return new EmbedBuilder()
    .setColor(COLORS.GOLD)
    .setTitle(`${DECOR.STAR}${title}`)
    .setDescription(description)
    .setFooter(footer());
}

function errorEmbed(description) {
  return new EmbedBuilder()
    .setColor(COLORS.NAVY)
    .setTitle(`${DECOR.DIAMOND}تعذر إكمال العملية`)
    .setDescription(description)
    .setFooter(footer());
}

function loginLogEmbed(session, user, guild) {
  return new EmbedBuilder()
    .setColor(COLORS.GOLD)
    .setTitle(`${DECOR.STAR}تسجيل دخول وحدة`)
    .addFields(
      { name: 'العضو', value: memberMention(user), inline: true },
      { name: 'اليونت', value: unitCode(session.unit), inline: true },
      { name: 'نوع الوحدة', value: typeTitle(session.type), inline: true },
      { name: 'وقت الدخول', value: timestampValue(session.startedAtMs), inline: true },
      { name: 'معرّف الجلسة', value: `\`${session.id}\``, inline: true },
      { name: 'السيرفر', value: truncate(guild?.name ?? '—', 100), inline: true },
    )
    .setFooter(footer())
    .setTimestamp(new Date());
}

function logoutLogEmbed(record, user, guild, warning = null) {
  const embed = new EmbedBuilder()
    .setColor(COLORS.NAVY)
    .setTitle(`${DECOR.DIAMOND}تسجيل خروج وحدة`)
    .addFields(
      { name: 'العضو', value: memberMention(user), inline: true },
      { name: 'اليونت', value: unitCode(record.unit), inline: true },
      { name: 'نوع الوحدة', value: typeTitle(record.type), inline: true },
      { name: 'وقت الدخول', value: timestampValue(record.startedAtMs), inline: true },
      { name: 'وقت الخروج', value: timestampValue(record.endedAtMs), inline: true },
      { name: 'المدة', value: formatDuration(record.durationMs), inline: true },
      { name: 'المدة الدقيقة', value: formatExactDuration(record.durationMs), inline: true },
      { name: 'معرّف الجلسة', value: `\`${record.id}\``, inline: true },
      { name: 'السيرفر', value: truncate(guild?.name ?? '—', 100), inline: true },
    )
    .setFooter(footer())
    .setTimestamp(new Date());

  if (warning) embed.addFields({ name: 'تنبيه', value: truncate(warning, 1024), inline: false });
  return embed;
}

function dmReportEmbed(record, user, guild) {
  return new EmbedBuilder()
    .setColor(COLORS.GOLD)
    .setTitle(`${DECOR.STAR}تقرير إغلاق المناوبة`)
    .setDescription('تحية طيبة، تجدون أدناه تفاصيل مناوبتكم المعتمدة في قطاع التحقيقات الجنائية.')
    .addFields(
      { name: 'السيرفر', value: truncate(guild?.name ?? '—', 100), inline: true },
      { name: 'العضو', value: memberMention(user), inline: true },
      { name: 'اليونت', value: unitCode(record.unit), inline: true },
      { name: 'نوع الوحدة', value: typeTitle(record.type), inline: true },
      { name: 'وقت الدخول', value: timestampValue(record.startedAtMs), inline: true },
      { name: 'وقت الخروج', value: timestampValue(record.endedAtMs), inline: true },
      { name: 'المدة', value: formatDuration(record.durationMs), inline: true },
      { name: 'المدة الدقيقة', value: formatExactDuration(record.durationMs), inline: true },
      { name: 'معرّف الجلسة', value: `\`${record.id}\``, inline: true },
    )
    .setFooter(footer())
    .setTimestamp(new Date());
}

function rosterEntry(session) {
  return [
    `${memberMention({ id: session.userId })} — ${unitCode(session.unit)}`,
    `${DECOR.DIAMOND}منذ ${discordTimestamp(session.startedAtMs, 'R')} • ${discordTimestamp(session.startedAtMs, 'T')}`,
  ].join('\n');
}

function chunkLines(lines, maxLength) {
  const chunks = [];
  let current = '';
  for (const line of lines) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length <= maxLength) {
      current = next;
      continue;
    }
    if (current) chunks.push(current);
    current = truncate(line, maxLength);
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : ['—'];
}

function addRosterSection(embed, label, sessions, emptyText) {
  if (!sessions.length) {
    embed.addFields({ name: label, value: emptyText, inline: false });
    return;
  }
  const chunks = chunkLines(sessions.map(rosterEntry), LIMITS.rosterField);
  chunks.forEach((chunk, index) => {
    embed.addFields({
      name: chunks.length > 1 ? `${label} (${index + 1})` : label,
      value: chunk,
      inline: false,
    });
  });
}

function rosterEmbed(active) {
  const direct = active.filter((session) => session.type === 'direct');
  const indirect = active.filter((session) => session.type === 'indirect');
  const embed = new EmbedBuilder()
    .setColor(COLORS.NAVY)
    .setTitle(`${DECOR.DIAMOND}كشف الوحدات الميدانية`)
    .setDescription('الحالة المحدثة للوحدات المسجلة حالياً في قطاع التحقيقات الجنائية.')
    .setFooter({ text: `${DECOR.DIAMOND}آخر تحديث: ${discordTimestamp(Date.now(), 'T')}` })
    .setTimestamp(new Date());

  addRosterSection(
    embed,
    `${DECOR.STAR}الوحدات المباشرة (${direct.length})`,
    direct,
    'لا توجد وحدات مباشرة في الخدمة حالياً.',
  );
  addRosterSection(
    embed,
    `${DECOR.DIAMOND}الوحدات غير المباشرة (${indirect.length})`,
    indirect,
    'لا توجد وحدات غير مباشرة في الخدمة حالياً.',
  );
  return embed;
}

function setupViewEmbed(settings, activeCount) {
  const channel = (id) => (id ? `<#${id}>` : '—');
  return new EmbedBuilder()
    .setColor(COLORS.NAVY)
    .setTitle(`${DECOR.DIAMOND}إعدادات نظام المناوبات`)
    .addFields(
      { name: 'روم البانل', value: channel(settings.panelChannelId), inline: true },
      { name: 'لوق الدخول', value: channel(settings.loginLogChannelId), inline: true },
      { name: 'لوق الخروج', value: channel(settings.logoutLogChannelId), inline: true },
      { name: 'روم الكشف', value: channel(settings.rosterChannelId), inline: true },
      { name: 'الوحدات النشطة', value: String(activeCount), inline: true },
      { name: 'حالة البانل', value: settings.panelMessageId ? 'منشور' : 'غير منشور', inline: true },
    )
    .setFooter(footer());
}

module.exports = {
  panelEmbed,
  panelComponents,
  rosterComponents,
  successEmbed,
  errorEmbed,
  loginLogEmbed,
  logoutLogEmbed,
  dmReportEmbed,
  rosterEmbed,
  setupViewEmbed,
  typeTitle,
  userName,
};
