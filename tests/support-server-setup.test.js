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
  await setup.handleCommand(owner, []);
  assert.ok(owner.replies[0].embeds?.length);
  setup.locks.clear();
});

test('preview never deletes and confirmation/cancel controls are explicit', async () => {
  const guild = { id: setup.TARGET_GUILD_ID, ownerId: 'owner', channels: { cache: new Map([['current', { id: 'current', name: 'current', deletable: true }]]) }, roles: { cache: new Map() } };
  let deleted = false;
  guild.channels.cache.get('current').delete = async () => { deleted = true; };
  const preview = setup.plan(guild, 'current');
  assert.equal(preview.channelsToDelete, 0);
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
  const experiments = setup.categoryDefinitions.find(category => category.key === 'experiments');
  assert.ok(admin.channels.includes('💬・شات-الإدارة'));
  assert.ok(admin.channels.includes('🗂️・خطط-الإدارة'));
  assert.ok(experiments.channels.includes('🧪・مختبر-التجارب'));
  assert.ok(experiments.channels.includes('🤖・تجارب-البوت'));
});

test('role definitions are ordered from highest to lowest with suspended near the bottom', () => {
  assert.equal(setup.roleDefinitions[0][0], '👑・المالك');
  assert.equal(setup.roleDefinitions.findIndex(([name]) => name === '🧰・الإداري') < setup.roleDefinitions.findIndex(([name]) => name === '🚫・موقوف'), true);
  assert.equal(setup.roleDefinitions.at(-1)[0], '🚫・موقوف');
});

test('same guild cannot start a second preview while the first operation is locked', async () => {
  setup.locks.clear();
  const first = interaction({ userId: 'owner' });
  const second = interaction({ userId: 'owner' });
  await setup.handleCommand(first, []);
  await setup.handleCommand(second, []);
  assert.match(second.replies[0].content, /عملية إعداد أخرى/);
  setup.locks.clear();
});
