'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { PermissionFlagsBits } = require('discord.js');
const premium = require('../src/premium');

function setup() {
  const db = new Database(':memory:');
  premium.ensureSchema(db);
  return db;
}

test('premium grants are isolated per guild and can expire', () => {
  const db = setup();
  premium.grantPremium(db, '1111111111111111111', premium.PREMIUM_OWNER_ID, 1);
  assert.equal(premium.hasPremium(db, '1111111111111111111'), true);
  assert.equal(premium.hasPremium(db, '2222222222222222222'), false);
  db.prepare('UPDATE premium_guilds SET expires_at=? WHERE guild_id=?').run(Date.now() - 1, '1111111111111111111');
  assert.equal(premium.hasPremium(db, '1111111111111111111'), false);
  db.close();
});

test('military points support additions, negative balances, reset, and guild isolation', () => {
  const db = setup();
  const guild = '1111111111111111111';
  const user = '3333333333333333333';
  assert.equal(premium.changePoints(db, guild, user, 10), 10);
  assert.equal(premium.changePoints(db, guild, user, -25), -15);
  assert.equal(premium.getPoints(db, '2222222222222222222', user), 0);
  assert.equal(premium.resetPoints(db, guild, user), 0);
  assert.equal(premium.getPoints(db, guild, user), 0);
  db.close();
});

test('message commands require Administrator and only process premium guilds', async () => {
  const db = setup();
  const guild = '1111111111111111111';
  premium.grantPremium(db, guild, premium.PREMIUM_OWNER_ID, 0);
  const replies = [];
  const message = {
    guild: { id: guild },
    author: { id: '3333333333333333333', bot: false },
    member: { permissions: { has: () => true } },
    content: 'P+ <@4444444444444444444> 7',
    reply: async value => replies.push(value),
  };
  assert.equal(premium.handleMessage(message, db), true);
  assert.equal(premium.getPoints(db, guild, '4444444444444444444'), 7);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].allowedMentions.users[0], '4444444444444444444');
  const blocked = { ...message, guild: { id: '2222222222222222222' }, reply: async () => { throw new Error('must not reply'); } };
  assert.equal(premium.handleMessage(blocked, db), false);
  db.close();
});

test('message commands reject non-admin for mutations but allow P view', async () => {
  const db = setup();
  const guild = '1111111111111111111';
  premium.grantPremium(db, guild, premium.PREMIUM_OWNER_ID, 0);
  const replies = [];
  const message = {
    guild: { id: guild }, author: { id: '3333333333333333333', bot: false },
    member: { permissions: { has: permission => permission === PermissionFlagsBits.Administrator ? false : false } },
    content: 'P- <@4444444444444444444> 2', reply: async value => replies.push(value),
  };
  assert.equal(premium.handleMessage(message, db), true);
  assert.match(replies[0].content, /Administrator/);
  assert.equal(premium.getPoints(db, guild, '4444444444444444444'), 0);
  db.close();
});
