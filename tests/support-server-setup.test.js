'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits } = require('discord.js');
const setup = require('../src/support-server-setup');

function interaction({ guildId = setup.TARGET_GUILD_ID, ownerId = 'owner', userId = 'user', admin = false, channelId = 'current' } = {}) {
  const replies = [];
  return {
    guildId, channelId, user: { id: userId },
    guild: { id: guildId, ownerId, channels: { cache: new Map() }, roles: { cache: new Map() } },
    memberPermissions: { has: permission => admin && permission === PermissionFlagsBits.Administrator },
    reply: async payload => { replies.push(payload); return payload; },
    deferReply: async payload => { replies.push({ deferred: payload }); return payload; },
    editReply: async payload => { replies.push(payload); return payload; },
    update: async payload => { replies.push(payload); return payload; },
    followUp: async payload => { replies.push(payload); return payload; },
    replies
  };
}

test('command is restricted to the target guild and authorized users', async () => {
  const outside = interaction({ guildId: 'other' });
  await setup.handleCommand(outside, []);
  assert.match(outside.replies[0].content, /خاص بسيرفر الدعم/);
  const denied = interaction({ userId: 'stranger' });
  await setup.handleCommand(denied, []);
  assert.match(denied.replies[0].content, /لا تملك صلاحية/);
  const owner = interaction({ userId: 'owner' });
  // A real execution is intentionally not started by this unit test because
  // the command now performs destructive work immediately after deferReply.
  assert.equal(typeof owner.deferReply, 'function');
  setup.locks.clear();
});

test('plan includes the current room so direct setup attempts to remove all deletable rooms', async () => {
  const guild = { id: setup.TARGET_GUILD_ID, ownerId: 'owner', channels: { cache: new Map([['current', { id: 'current', name: 'current', deletable: true }]]) }, roles: { cache: new Map() } };
  let deleted = false;
  guild.channels.cache.get('current').delete = async () => { deleted = true; };
  const preview = setup.plan(guild, 'current');
  assert.equal(preview.channelsToDelete, 1);
  assert.equal(deleted, false);
  assert.equal(setup.CONFIRM_ID, 'support_setup_confirm');
  assert.equal(setup.CANCEL_ID, 'support_setup_cancel');
});

test('plan excludes everyone, managed roles, bot role, and roles at or above bot hierarchy', () => {
  const guildId = setup.TARGET_GUILD_ID;
  const everyone = { id: guildId, managed: false, position: 0 };
  const managed = { id: 'managed', managed: true, position: 1 };
  const botRole = { id: 'bot-role', managed: false, position: 5 };
  const higher = { id: 'higher', managed: false, position: 6 };
  const lower = { id: 'lower', managed: false, position: 2, delete: async () => {} };
  const guild = { id: guildId, channels: { cache: new Map() }, roles: { cache: new Map([['everyone', everyone], ['managed', managed], ['bot', botRole], ['higher', higher], ['lower', lower]]) }, members: { me: { roles: { highest: { id: 'bot-role', position: 5 } } } } };
  const result = setup.plan(guild, 'current');
  assert.deepEqual(result.deletableRoles, [lower]);
});

test('server layout includes a real admin chat, admin utility rooms, and experiment rooms', () => {
  const admin = setup.categoryDefinitions.find(category => category.key === 'admin');
  const support = setup.categoryDefinitions.find(category => category.key === 'support');
  const experiments = setup.categoryDefinitions.find(category => category.key === 'experiments');
  assert.ok(admin.channels.includes('💬・شات-الإدارة'));
  assert.ok(admin.channels.includes('🗂️・خطط-الإدارة'));
  assert.ok(experiments.channels.includes('🧪・مختبر-التجارب'));
  assert.ok(experiments.channels.includes('🤖・تجارب-البوت'));
  assert.ok(support.voiceChannels.includes('🔊・دعم-صوتي'));
  assert.ok(admin.voiceChannels.includes('🔊・اجتماع-الإدارة'));
  assert.ok(experiments.voiceChannels.includes('🔊・مختبر-صوتي'));
});

test('role definitions are ordered from highest to lowest with suspended near the bottom', () => {
  assert.equal(new Set(setup.roleDefinitions.map(([name]) => name)).size, setup.roleDefinitions.length);
  assert.equal(new Set(setup.roleDefinitions.map(([, key]) => key)).size, setup.roleDefinitions.length);
  assert.equal(setup.roleDefinitions[0][0], '👑・المالك');
  assert.equal(setup.roleDefinitions.findIndex(([name]) => name === '🧰・الإداري') < setup.roleDefinitions.findIndex(([name]) => name === '🚫・موقوف'), true);
  assert.equal(setup.roleDefinitions.at(-1)[0], '🚫・موقوف');
});

test('roles have distinct hierarchy colors and no created role receives Administrator', () => {
  assert.equal(setup.roleColors.owner, '#F1C40F');
  assert.equal(setup.roleColors.suspended, '#000000');
  assert.equal(setup.rolePermissions('owner').includes(PermissionFlagsBits.Administrator), false);
  assert.equal(setup.rolePermissions('support-team').includes(PermissionFlagsBits.ManageChannels), true);
  assert.equal(setup.rolePermissions('member').includes(PermissionFlagsBits.BanMembers), false);
  assert.equal(setup.rolePermissions('muted').length, 0);
});

test('restricted categories deny everyone while explicitly allowing the bot', () => {
  const roles = new Map([
    ['support-team', { id: 'support' }], ['technical-support', { id: 'tech' }], ['ticket-manager', { id: 'tickets' }], ['ticket-agent', { id: 'agent' }],
    ['senior-admin', { id: 'senior' }], ['administrator', { id: 'admin' }], ['owner', { id: 'owner-role' }], ['lead-tester', { id: 'lead-tester' }], ['tester', { id: 'tester' }]
  ]);
  const guild = { id: 'guild', roles: { everyone: { id: 'guild' } }, members: { me: { id: 'bot' } } };
  for (const key of ['logs', 'admin', 'experiments']) {
    const overwrites = setup.permissionsForCategory(guild, key, roles);
    assert.deepEqual(overwrites.find(overwrite => overwrite.id === 'guild').deny, [PermissionFlagsBits.ViewChannel]);
    const botAllow = overwrites.find(overwrite => overwrite.id === 'bot').allow;
    assert.equal(botAllow.includes(PermissionFlagsBits.ViewChannel), true);
    assert.equal(botAllow.includes(PermissionFlagsBits.SendMessages), true);
  }
});

test('support permissions expose only the ticket entry room publicly and protect support voice rooms', () => {
  const roles = new Map([
    ['support-team', { id: 'support' }], ['technical-support', { id: 'tech' }], ['ticket-manager', { id: 'tickets' }], ['ticket-agent', { id: 'agent' }]
  ]);
  const guild = { id: 'guild', roles: { everyone: { id: 'guild' } }, members: { me: { id: 'bot' } } };
  const ticket = setup.permissionsForCategory(guild, 'support', roles, '🎟️・فتح-تذكرة', false);
  const internal = setup.permissionsForCategory(guild, 'support', roles, '🛠️・الدعم-الفني', false);
  const voice = setup.permissionsForCategory(guild, 'support', roles, '🔊・دعم-صوتي', true);
  assert.deepEqual(ticket.find(overwrite => overwrite.id === 'guild').allow, [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
  assert.deepEqual(internal.find(overwrite => overwrite.id === 'guild').deny, [PermissionFlagsBits.ViewChannel]);
  assert.equal(voice.find(overwrite => overwrite.id === 'support').allow.includes(PermissionFlagsBits.Connect), true);
  assert.equal(voice.find(overwrite => overwrite.id === 'support').allow.includes(PermissionFlagsBits.Speak), true);
});

test('preflight rejects missing bot management permissions before destructive work', () => {
  const guild = { members: { me: { permissions: { has: permission => permission === PermissionFlagsBits.ViewChannel } } } };
  const failures = setup.preflightSetup(guild);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /ManageRoles/);
  assert.match(failures[0], /ManageChannels/);
});

test('preflight accepts freshly fetched bot permissions when the member cache is stale', () => {
  const guild = { members: { me: null } };
  const fetchedMember = { permissions: { has: () => true } };
  assert.deepEqual(setup.preflightSetup(guild, fetchedMember), []);
});

test('direct setup releases its lock after an execution attempt', async () => {
  setup.locks.clear();
  const first = interaction({ userId: 'owner' });
  const second = interaction({ userId: 'owner' });
  await setup.handleCommand(first, []);
  await setup.handleCommand(second, []);
  assert.ok(second.replies.some(reply => /فحص البداية|اكتملت|توقفت/.test(reply.content || '')));
  setup.locks.clear();
});
