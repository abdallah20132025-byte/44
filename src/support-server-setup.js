'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
} = require('discord.js');

const TARGET_GUILD_ID = '1553488665941115052';
const COMMAND_NAME = 'setup-support-server';
const CONFIRM_ID = 'support_setup_confirm';
const CANCEL_ID = 'support_setup_cancel';
const locks = new Set();
const lockTimers = new Map();
const activeExecutions = new Set();
const cancelRequests = new Set();
function releaseLock(guildId) { locks.delete(guildId); const timer = lockTimers.get(guildId); if (timer) clearTimeout(timer); lockTimers.delete(guildId); }
function requestCancel(guildId) {
  if (!activeExecutions.has(guildId)) return false;
  cancelRequests.add(guildId);
  return true;
}

const roleDefinitions = [
  ['👑・المالك', 'owner'], ['💎・نائب المالك', 'deputy-owner'], ['🏆・الشريك المؤسس', 'co-founder'],
  ['🛡️・الإدارة العليا', 'senior-admin'], ['⚙️・مدير السيرفر', 'server-manager'], ['🔧・مساعد المدير', 'assistant-manager'],
  ['📋・رئيس الإدارة', 'head-admin'], ['🧰・الإداري', 'administrator'], ['🔨・المشرف العام', 'head-moderator'],
  ['🔧・المشرف', 'moderator'], ['🛡️・مراقب الدردشة', 'chat-moderator'], ['🔇・مسؤول العقوبات', 'discipline-manager'],
  ['🎫・مدير التذاكر', 'ticket-manager'], ['🎟️・مسؤول التذاكر', 'ticket-agent'], ['💬・فريق الدعم', 'support-team'],
  ['🆘・الدعم الفني', 'technical-support'], ['🤝・مساعد الدعم', 'support-assistant'], ['🧪・المجرب الرئيسي', 'lead-tester'],
  ['🔬・مجرب', 'tester'], ['✅・عضو مجرب', 'tested-member'], ['🐛・باحث أخطاء', 'bug-hunter'],
  ['💡・فريق الاقتراحات', 'suggestions-team'], ['📢・فريق الإعلانات', 'announcements-team'], ['🎨・مصمم', 'designer'],
  ['📸・صانع المحتوى', 'content-creator'], ['🎥・فريق الإعلام', 'media-team'], ['🤝・شريك', 'partner'],
  ['🌟・داعم', 'booster'], ['💠・عضو مميز', 'vip-member'], ['🏅・عضو نشط', 'active-member'],
  ['🎉・عضو الفعاليات', 'events-member'], ['🎁・الفائز', 'winner'], ['👤・عضو', 'member'],
  ['🆕・عضو جديد', 'new-member'], ['🤖・البوتات', 'bots'], ['🔇・ممنوع من التحدث', 'muted'], ['🚫・موقوف', 'suspended']
];

const roleColors = {
  owner: '#F1C40F', 'deputy-owner': '#FFD700', 'co-founder': '#E67E22', 'senior-admin': '#E74C3C',
  'server-manager': '#C0392B', 'assistant-manager': '#D35400', 'head-admin': '#992D22', administrator: '#E91E63',
  'head-moderator': '#9B59B6', moderator: '#8E44AD', 'chat-moderator': '#71368A', 'discipline-manager': '#5B2C6F',
  'ticket-manager': '#3498DB', 'ticket-agent': '#2980B9', 'support-team': '#1ABC9C', 'technical-support': '#16A085',
  'support-assistant': '#2ECC71', 'lead-tester': '#00B0F4', tester: '#00A8FC', 'tested-member': '#5865F2', 'bug-hunter': '#7289DA',
  'suggestions-team': '#2ECC71', 'announcements-team': '#F39C12', designer: '#E91E63', 'content-creator': '#E91E63',
  'media-team': '#E67E22', partner: '#95A5A6', booster: '#FF73FA', 'vip-member': '#9B59B6', 'active-member': '#3498DB',
  'events-member': '#F1C40F', winner: '#F1C40F', member: '#95A5A6', 'new-member': '#7F8C8D', bots: '#5865F2', muted: '#2F3136', suspended: '#000000'
};

function rolePermissions(key) {
  const management = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages];
  const moderation = [...management, PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers, PermissionFlagsBits.ViewAuditLog];
  const senior = [...moderation, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.ManageGuild];
  if (['owner', 'deputy-owner', 'co-founder', 'senior-admin'].includes(key)) return senior;
  if (['server-manager', 'assistant-manager', 'head-admin', 'administrator'].includes(key)) return [...moderation, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageGuild];
  if (['head-moderator', 'moderator', 'chat-moderator', 'discipline-manager'].includes(key)) return moderation;
  if (['ticket-manager', 'ticket-agent', 'support-team', 'technical-support', 'support-assistant'].includes(key)) return [...management, PermissionFlagsBits.ManageChannels];
  if (['lead-tester', 'tester', 'tested-member', 'bug-hunter', 'suggestions-team', 'announcements-team', 'designer', 'content-creator', 'media-team'].includes(key)) return [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AddReactions, PermissionFlagsBits.UseApplicationCommands];
  if (['member', 'new-member', 'active-member', 'vip-member', 'booster', 'partner', 'events-member', 'winner'].includes(key)) return [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AddReactions, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.UseApplicationCommands];
  return [];
}

const categoryDefinitions = [
  { name: '📌・معلومات-السيرفر', key: 'info', channels: ['👋・الترحيب', '📜・القوانين', '📢・الإعلانات', '🧾・التحديثات', '🔗・روابط-مهمة', '🆘・مساعدة-السيرفر'] },
  { name: '💬・المجتمع', key: 'community', channels: ['💬・الدردشة-العامة', '🤖・أوامر-البوت', '💡・الاقتراحات', '🐛・بلاغات-الأخطاء', '❓・الأسئلة-الشائعة', '🎉・الفعاليات', '📸・مشاركة-المحتوى'] },
  { name: '🎫・الدعم-الفني', key: 'support', channels: ['🎟️・فتح-تذكرة', '🛠️・الدعم-الفني', '📂・التذاكر-المغلقة', '📚・دليل-الدعم', '📣・تنبيهات-الدعم'], voiceChannels: ['🔊・دعم-صوتي', '🎙️・غرفة-التذاكر'] },
  { name: '🗄️・السجلات', key: 'logs', channels: ['📋・سجل-التذاكر', '📝・سجل-الإدارة'] },
  { name: '🔒・الإدارة', key: 'admin', channels: ['🔐・غرفة-الإدارة', '💬・شات-الإدارة', '📢・إعلانات-الإدارة', '🗂️・خطط-الإدارة', '📝・ملاحظات-الإدارة'], voiceChannels: ['🔊・اجتماع-الإدارة'] },
  { name: '🧪・التجارب', key: 'experiments', channels: ['🧪・مختبر-التجارب', '🤖・تجارب-البوت', '🛠️・تجارب-الأوامر', '🎨・تجارب-التصميم', '🐛・اختبار-الأخطاء'], voiceChannels: ['🔊・مختبر-صوتي'] }
];

const command = new SlashCommandBuilder()
  .setName(COMMAND_NAME)
  .setDescription('معاينة ثم إعادة بناء بنية سيرفر الدعم المحدد فقط')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

function isAuthorized(interaction, ownerIds = []) {
  return interaction.guild?.ownerId === interaction.user?.id
    || ownerIds.includes(interaction.user?.id)
    || Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
}

function isProtectedChannel(channel, currentChannelId) {
  // Discord may still reject system/community channels, but they should be
  // attempted rather than silently excluded from the rebuild plan.
  return false;
}

function plan(guild, currentChannelId) {
  const channels = [...(guild.channels?.cache?.values?.() || [])];
  const roles = [...(guild.roles?.cache?.values?.() || [])];
  const deletableChannels = channels.filter(c => !isProtectedChannel(c, currentChannelId) && c.id !== guild.rulesChannelId && c.id !== guild.publicUpdatesChannelId && c.deletable !== false);
  const botMember = guild.members?.me;
  const botRoleId = botMember?.roles?.highest?.id;
  const deletableRoles = roles.filter(r => r.id !== guild.id && !r.managed && r.id !== botRoleId && (!botMember?.roles?.highest || r.position < botMember.roles.highest.position));
  return {
    channelsToDelete: deletableChannels.length,
    rolesToDelete: deletableRoles.length,
    categories: categoryDefinitions.map(c => c.name),
    channels: categoryDefinitions.flatMap(c => [...c.channels, ...(c.voiceChannels || [])]),
    roles: roleDefinitions.map(([name]) => name),
    deletableChannels,
    deletableRoles
  };
}

function previewEmbed(guild, data) {
  return new EmbedBuilder().setColor('#ed4245').setTitle('⚠️ معاينة حذف وإعادة بناء السيرفر')
    .setDescription('هذه العملية ستحذف بنية السيرفر القابلة للحذف ثم تنشئ البنية الجديدة. لا يمكن التراجع عنها بسهولة، ولن يبدأ أي حذف قبل التأكيد.')
    .addFields(
      { name: 'الحذف المخطط', value: `الرومات: **${data.channelsToDelete}**\nالرتب: **${data.rolesToDelete}**`, inline: true },
      { name: 'الكاتوقوري الجديدة', value: data.categories.join('\n').slice(0, 1024) },
      { name: 'الرومات الجديدة', value: data.channels.join('\n').slice(0, 1024) },
      { name: 'الرتب الجديدة', value: data.roles.join('\n').slice(0, 1024) },
      { name: 'الصلاحيات', value: '@everyone مشاهدة فقط في المعلومات والسجلات والإدارة حسب الحاجة؛ المجتمع للكتابة؛ فريق الدعم لإدارة التذاكر؛ لا توجد رتبة جديدة بصلاحية Administrator.' },
      { name: 'تنبيه أمني', value: 'سيتم استثناء @everyone والرتب المدارة ورتبة البوت والرتب الأعلى/المساوية له والقنوات المحمية أو غير القابلة للحذف. ستُسجل الإخفاقات ويستمر التنفيذ.' }
    ).setFooter({ text: `السيرفر: ${String(guild.name).slice(0, 180)}` }).setTimestamp();
}

function buttons() {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(CONFIRM_ID).setLabel('تأكيد حذف وإعادة بناء السيرفر').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(CANCEL_ID).setLabel('إلغاء العملية').setStyle(ButtonStyle.Secondary)
  )];
}

function everyone(guild) { return guild.roles.everyone || { id: guild.id }; }
function roleId(roles, key) { return roles.get(key)?.id; }
function permissionsForCategory(guild, key, roles, channelName = null, isVoice = false) {
  const e = everyone(guild).id;
  const support = [roleId(roles, 'support-team'), roleId(roles, 'technical-support'), roleId(roles, 'ticket-manager'), roleId(roles, 'ticket-agent')].filter(Boolean);
  const admin = ['senior-admin', 'server-manager', 'assistant-manager', 'head-admin', 'administrator', 'head-moderator', 'moderator', 'chat-moderator', 'discipline-manager'].map(k => roleId(roles, k)).filter(Boolean);
  const owner = ['owner', 'deputy-owner'].map(k => roleId(roles, k)).filter(Boolean);
  const testers = ['lead-tester', 'tester', 'tested-member', 'bug-hunter'].map(k => roleId(roles, k)).filter(Boolean);
  const restricted = ['logs', 'admin', 'experiments'].includes(key) || key === 'support' && !['🎟️・فتح-تذكرة', '📚・دليل-الدعم'].includes(channelName);
  const publicSupport = key === 'support' && ['🎟️・فتح-تذكرة', '📚・دليل-الدعم'].includes(channelName);
  const overwrites = [{ id: e, ...(restricted ? { deny: [PermissionFlagsBits.ViewChannel] } : { allow: [PermissionFlagsBits.ViewChannel] }) }];
  if (publicSupport) overwrites[0].allow = [PermissionFlagsBits.ViewChannel, ...(channelName === '🎟️・فتح-تذكرة' ? [PermissionFlagsBits.SendMessages] : [])];
  const botId = guild.members?.me?.id;
  const botAllow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageMessages];
  if (isVoice) botAllow.push(PermissionFlagsBits.Connect, PermissionFlagsBits.Speak);
  if (botId) overwrites.push({ id: botId, allow: botAllow });
  if (key === 'community' && !isVoice) overwrites[0].allow.push(PermissionFlagsBits.SendMessages);
  if (key === 'community' && isVoice) overwrites[0].allow.push(PermissionFlagsBits.Connect, PermissionFlagsBits.Speak);
  const supportAllow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages];
  if (isVoice) supportAllow.push(PermissionFlagsBits.Connect, PermissionFlagsBits.Speak);
  if (key === 'support') overwrites.push(...support.map(id => ({ id, allow: supportAllow })));
  if (key === 'logs') overwrites.push(...[...support, ...admin].map(id => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] })));
  if (key === 'admin') overwrites.push(...[...owner, ...admin].map(id => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, ...(isVoice ? [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] : [])] })));
  if (key === 'experiments') overwrites.push(...[...admin, ...testers].map(id => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, ...(isVoice ? [PermissionFlagsBits.Connect, PermissionFlagsBits.Speak] : [])] })));
  if (key === 'info') overwrites.push(...admin.map(id => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages] })));
  return overwrites;
}

function withTimeout(fn, label = 'Discord request') {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error(`${label} timed out after 15 seconds`);
      error.code = 'SETUP_TIMEOUT';
      reject(error);
    }, 15000);
    Promise.resolve().then(fn).then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

async function withRateLimitRetry(fn, label = 'Discord request') {
  for (let attempt = 0; attempt < 4; attempt++) {
    try { return await withTimeout(fn, label); } catch (error) {
      if (Number(error?.status || error?.code) !== 429 || attempt === 3) throw error;
      const rawRetryAfter = error?.retryAfter ?? error?.data?.retry_after ?? error?.rawError?.retry_after ?? 1000;
      // Discord REST payloads use seconds while discord.js usually exposes ms.
      const retryAfter = Number(rawRetryAfter);
      const wait = Math.min(30000, Math.max(1000, retryAfter < 100 ? retryAfter * 1000 : retryAfter));
      await new Promise(resolve => setTimeout(resolve, wait));
    }
  }
}

function overwriteHas(overwrite, field, permission) {
  return Boolean(overwrite?.[field]?.has?.(permission));
}

function verifyOverwrite(channel, expected) {
  const cache = channel?.permissionOverwrites?.cache;
  if (!cache?.get) return 'تعذر قراءة Permission Overwrites';
  for (const overwrite of expected) {
    const actual = cache.get(overwrite.id);
    if (!actual) return `Overwrite مفقود للمعرف ${overwrite.id}`;
    for (const permission of overwrite.allow || []) if (!overwriteHas(actual, 'allow', permission)) return `صلاحية سماح مفقودة للمعرف ${overwrite.id}`;
    for (const permission of overwrite.deny || []) if (!overwriteHas(actual, 'deny', permission)) return `صلاحية منع مفقودة للمعرف ${overwrite.id}`;
  }
  return null;
}

function verifySetup(guild, categories, createdRolesByKey) {
  const failures = [];
  const allRoles = [...(guild.roles?.cache?.values?.() || [])];
  for (const [name, key] of roleDefinitions) {
    const role = createdRolesByKey.get(key);
    if (!role) { failures.push(`تحقق رتبة ${name}: لم يتم إنشاؤها`); continue; }
    const duplicateCount = allRoles.filter(item => item.name === name).length;
    if (duplicateCount > 1) failures.push(`تحقق رتبة ${name}: يوجد ${duplicateCount} نسخ مكررة`);
    if (role.hexColor && role.hexColor.toUpperCase() !== roleColors[key].toUpperCase()) failures.push(`تحقق لون ${name}: اللون غير مطابق`);
    if (role.permissions?.has?.(PermissionFlagsBits.Administrator)) failures.push(`تحقق رتبة ${name}: تحتوي Administrator`);
    for (const permission of rolePermissions(key)) if (!role.permissions?.has?.(permission)) failures.push(`تحقق صلاحيات ${name}: صلاحية مطلوبة مفقودة`);
  }
  for (let index = 0; index < roleDefinitions.length - 1; index++) {
    const current = createdRolesByKey.get(roleDefinitions[index][1]);
    const next = createdRolesByKey.get(roleDefinitions[index + 1][1]);
    if (current && next && Number(current.position) <= Number(next.position)) failures.push(`تحقق الترتيب: ${current.name} ليست أعلى من ${next.name}`);
  }
  const channelCache = guild.channels?.cache;
  for (const definition of categoryDefinitions) {
    const category = categories.get(definition.key);
    if (!category) { failures.push(`تحقق كاتوقوري ${definition.name}: غير موجودة`); continue; }
    const expectedChannels = [
      ...definition.channels.map(name => ({ name, type: ChannelType.GuildText, voice: false })),
      ...(definition.voiceChannels || []).map(name => ({ name, type: ChannelType.GuildVoice, voice: true }))
    ];
    for (const expected of expectedChannels) {
      const channel = [...(channelCache?.values?.() || [])].find(item => item.name === expected.name && item.parentId === category.id);
      if (!channel) { failures.push(`تحقق روم ${expected.name}: غير موجود`); continue; }
      if (channel.type !== expected.type) failures.push(`تحقق روم ${expected.name}: نوع الروم غير صحيح`);
      const overwriteError = verifyOverwrite(channel, permissionsForCategory(guild, definition.key, createdRolesByKey, expected.name, expected.voice));
      if (overwriteError) failures.push(`تحقق صلاحيات ${expected.name}: ${overwriteError}`);
    }
  }
  return failures;
}

function preflightSetup(guild, memberOverride = null) {
  const member = memberOverride || guild.members?.me;
  if (!member) return ['فحص البداية: تعذر العثور على عضو البوت داخل السيرفر'];
  const required = [[PermissionFlagsBits.ViewChannel, 'ViewChannel'], [PermissionFlagsBits.ManageRoles, 'ManageRoles'], [PermissionFlagsBits.ManageChannels, 'ManageChannels']];
  const missing = required.filter(([permission]) => !member.permissions?.has?.(permission)).map(([, name]) => name);
  return missing.length ? [`فحص البداية: البوت يفتقد صلاحيات مطلوبة (${missing.join(', ')}) ولم يبدأ الحذف أو الإنشاء`] : [];
}

async function execute(guild, actor, currentChannelId, progress = () => {}) {
  const data = plan(guild, currentChannelId);
  const failures = [];
  // `guild.members.me` can be absent or stale when the bot has just restarted.
  // Fetch the bot member before deciding that the setup cannot run; otherwise a
  // valid confirmation silently returns without creating anything.
  let botMember = guild.members?.me;
  if (guild.members?.fetchMe) {
    botMember = await guild.members.fetchMe().catch(() => botMember);
  }
  const preflightFailures = preflightSetup(guild, botMember);
  // Do not abort the whole rebuild because one permission is missing. Discord
  // may still allow the other operation family (channels or roles), and each
  // failed request below is recorded with its exact Discord error.
  failures.push(...preflightFailures);
  const cancelled = () => cancelRequests.has(guild.id);
  let deletedChannels = 0; let deletedRoles = 0; let createdCategories = 0; let createdChannels = 0; let createdRoles = 0;
  const createdRolesByKey = new Map();
  const reusedRoleKeys = new Set();
  const deletableRoleIds = new Set(data.deletableRoles.map(role => role.id));
  for (const [name, key] of roleDefinitions.slice().reverse()) {
    if (cancelled()) break;
    const protectedExisting = [...(guild.roles?.cache?.values?.() || [])].find(role => role.name === name && role.id !== guild.id && !role.managed && !deletableRoleIds.has(role.id));
    if (protectedExisting) {
      createdRolesByKey.set(key, protectedExisting);
      reusedRoleKeys.add(key);
      continue;
    }
    try { const role = await withRateLimitRetry(() => guild.roles.create({ name, color: roleColors[key] || '#95A5A6', permissions: rolePermissions(key), reason: `Support server rebuild by ${actor.id}` }), `إنشاء رتبة ${name}`); createdRoles++; createdRolesByKey.set(key, role); progress(`✅ تم إنشاء الرتبة ${name} (${createdRoles}/${roleDefinitions.length})`); }
    catch (error) { failures.push(`رتبة ${name}: ${error.message}`); progress(`⚠️ تعذر إنشاء الرتبة ${name}: ${error.message}`); }
  }
  for (const channel of data.deletableChannels) {
    if (cancelled()) break;
    try { await withRateLimitRetry(() => channel.delete(`Support server rebuild by ${actor.id}`)); deletedChannels++; }
    catch (error) { failures.push(`حذف روم ${channel.name}: ${error.message}`); }
  }
  for (const role of data.deletableRoles) {
    if (cancelled()) break;
    try { await withRateLimitRetry(() => role.delete(`Support server rebuild by ${actor.id}`)); deletedRoles++; }
    catch (error) { failures.push(`حذف رتبة ${role.name}: ${error.message}`); }
  }
  // Discord recalculates every role position after deletions. Move the new roles only now,
  // from the bottom upward, so the first definition remains the highest role.
  if (createdRolesByKey.size) {
    for (let index = roleDefinitions.length - 1; index >= 0; index--) {
      if (cancelled()) break;
      const [name, key] = roleDefinitions[index];
      const role = createdRolesByKey.get(key);
      if (!role) continue;
      if (reusedRoleKeys.has(key)) continue;
      try {
        // Discord position 0 is @everyone; the first definition must be highest.
        const targetPosition = roleDefinitions.length - index;
        if (role.setPosition) await withRateLimitRetry(() => role.setPosition(targetPosition, `Set support role order: ${name}`));
        else if (guild.roles.setPositions) await withRateLimitRetry(() => guild.roles.setPositions([{ role: role.id, position: targetPosition }]));
        else failures.push(`ترتيب رتبة ${name}: RoleManager غير متاح`);
      } catch (error) { failures.push(`ترتيب رتبة ${name}: ${error.message}`); }
    }
  }
  const categories = new Map();
  for (const definition of categoryDefinitions) {
    if (cancelled()) break;
    try {
      const category = await withRateLimitRetry(() => guild.channels.create({ name: definition.name, type: ChannelType.GuildCategory, permissionOverwrites: permissionsForCategory(guild, definition.key, createdRolesByKey) }));
      createdCategories++; categories.set(definition.key, category);
      for (const name of definition.channels) {
        if (cancelled()) break;
        try {
          await withRateLimitRetry(() => guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: permissionsForCategory(guild, definition.key, createdRolesByKey, name, false) }));
          createdChannels++;
          progress(`✅ تم إنشاء الروم ${name}`);
        } catch (error) { failures.push(`إنشاء روم ${name}: ${error.message}`); }
      }
      for (const name of definition.voiceChannels || []) {
        if (cancelled()) break;
        try {
          await withRateLimitRetry(() => guild.channels.create({ name, type: ChannelType.GuildVoice, parent: category.id, permissionOverwrites: permissionsForCategory(guild, definition.key, createdRolesByKey, name, true) }));
          createdChannels++;
          progress(`✅ تم إنشاء الروم الصوتي ${name}`);
        } catch (error) { failures.push(`إنشاء روم صوتي ${name}: ${error.message}`); }
      }
    } catch (error) { failures.push(`إنشاء كاتوقوري ${definition.name}: ${error.message}`); }
  }
  const logCategory = categories.get('logs');
  let logChannel = [...(guild.channels?.cache?.values?.() || [])].find(c => c.name === '📝・سجل-الإدارة' && c.isTextBased?.());
  if (!logChannel && logCategory) {
    try { logChannel = await guild.channels.create({ name: '📝・سجل-الإدارة', type: ChannelType.GuildText, parent: logCategory.id, permissionOverwrites: permissionsForCategory(guild, 'logs', createdRolesByKey) }); createdChannels++; } catch (error) { failures.push(`إنشاء روم سجل الإدارة: ${error.message}`); }
  }
  failures.push(...verifySetup(guild, categories, createdRolesByKey));
  if (cancelled()) failures.unshift('🛑 أُلغي التنفيذ بواسطة أمر -الغاء.');
  const report = `**تقرير إعادة بناء السيرفر**\nالمنفذ: <@${actor.id}>\nوقت التنفيذ: ${new Date().toLocaleString('ar')}\nالرومات المحذوفة: ${deletedChannels}\nالرتب المحذوفة: ${deletedRoles}\nالكاتوقوري الجديدة: ${createdCategories}\nالرومات الجديدة: ${createdChannels}\nالرتب الجديدة: ${createdRoles}\nالعمليات الفاشلة: ${failures.length ? failures.slice(0, 30).join('\n') : 'لا توجد'}`;
  if (logChannel?.send) await logChannel.send({ content: report, allowedMentions: { parse: [] } }).catch(error => failures.push(`إرسال تقرير السجل: ${error.message}`));
  return { deletedChannels, deletedRoles, createdCategories, createdChannels, createdRoles, failures };
}

async function handleCommand(interaction, ownerIds = []) {
  if (interaction.guildId !== TARGET_GUILD_ID) return interaction.reply({ content: '❌ هذا الأمر خاص بسيرفر الدعم المحدد فقط.', ephemeral: true });
  if (!isAuthorized(interaction, ownerIds)) return interaction.reply({ content: '❌ لا تملك صلاحية استخدام هذا الأمر.', ephemeral: true });
  if (locks.has(interaction.guildId)) {
    if (activeExecutions.has(interaction.guildId)) return interaction.reply({ content: '⏳ توجد عملية إعداد أخرى قيد التنفيذ. انتظر حتى تنتهي.', ephemeral: true });
    // A preview lock is not an active operation. Clear abandoned previews so
    // a failed interaction, restart, or lost button cannot block setup forever.
    releaseLock(interaction.guildId);
  }
  locks.add(interaction.guildId);
  lockTimers.set(interaction.guildId, setTimeout(() => releaseLock(interaction.guildId), 15 * 60 * 1000).unref());
  activeExecutions.add(interaction.guildId);
  try {
    await interaction.deferReply({ ephemeral: true });
    const result = await execute(interaction.guild, interaction.user, interaction.channelId);
    return interaction.editReply({ content: `✅ اكتملت إعادة بناء السيرفر مباشرة. حُذفت ${result.deletedChannels} قناة و${result.deletedRoles} رتبة، وأُنشئت ${result.createdCategories} كاتوقوري و${result.createdChannels} روم و${result.createdRoles} رتبة.${result.failures.length ? `\n⚠️ تعذر تنفيذ ${result.failures.length} عملية: ${result.failures.slice(0, 10).join('\n')}` : ''}`, embeds: [], components: [] });
  } catch (error) {
    console.error('[support-server-setup] direct setup failed:', error);
    return interaction.editReply({ content: `❌ توقفت العملية بسبب خطأ غير متوقع: ${error.message}`, embeds: [], components: [] }).catch(() => {});
  } finally {
    activeExecutions.delete(interaction.guildId);
    cancelRequests.delete(interaction.guildId);
    releaseLock(interaction.guildId);
  }
}

async function handleButton(interaction, ownerIds = []) {
  if (![CONFIRM_ID, CANCEL_ID].includes(interaction.customId)) return false;
  if (interaction.guildId !== TARGET_GUILD_ID || !isAuthorized(interaction, ownerIds)) return interaction.reply({ content: '❌ لا تملك صلاحية هذه العملية.', ephemeral: true });
  if (interaction.customId === CANCEL_ID) { releaseLock(interaction.guildId); return interaction.update({ content: '✅ تم إلغاء العملية ولم يتم حذف أي شيء.', embeds: [], components: [] }); }
  if (activeExecutions.has(interaction.guildId)) return interaction.reply({ content: '⏳ توجد عملية إعداد أخرى قيد التنفيذ. انتظر حتى تنتهي.', ephemeral: true });
  activeExecutions.add(interaction.guildId);
  try {
    await interaction.update({ content: '⏳ بدأ التنفيذ بعد التأكيد. سيتم تسجيل الإخفاقات ومتابعة العمليات الممكنة.', embeds: [], components: [] });
    let progressMessage;
    await interaction.followUp({ content: '🔄 تم استلام التأكيد. جارٍ الآن إنشاء الرتب وترتيبها ثم إنشاء الكاتوقوري والرومات وتدقيق الصلاحيات. ستظهر النتيجة النهائية بعد اكتمال التحقق.', ephemeral: true, fetchReply: true }).then(message => { progressMessage = message; }).catch(() => {});
    const progress = content => { if (progressMessage?.edit) Promise.resolve(progressMessage.edit({ content })).catch(() => {}); };
    const result = await execute(interaction.guild, interaction.user, interaction.channelId, progress);
    return interaction.followUp({ content: `✅ اكتملت العملية. حُذفت ${result.deletedChannels} قناة و${result.deletedRoles} رتبة، وأُنشئت ${result.createdCategories} كاتوقوري و${result.createdChannels} روم و${result.createdRoles} رتبة.${result.failures.length ? `\n⚠️ إخفاقات مسجلة: ${result.failures.length}` : ''}`, ephemeral: true });
  } catch (error) {
    console.error('[support-server-setup] execution failed:', error);
    return interaction.followUp({ content: `❌ توقفت العملية بسبب خطأ غير متوقع: ${error.message}`, ephemeral: true });
  } finally {
    activeExecutions.delete(interaction.guildId);
    cancelRequests.delete(interaction.guildId);
    releaseLock(interaction.guildId);
  }
}

module.exports = { TARGET_GUILD_ID, COMMAND_NAME, command, categoryDefinitions, roleDefinitions, roleColors, rolePermissions, permissionsForCategory, verifySetup, preflightSetup, plan, isAuthorized, handleCommand, handleButton, execute, requestCancel, CONFIRM_ID, CANCEL_ID, locks };
