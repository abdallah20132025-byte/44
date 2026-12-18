'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const shortcuts = require('../src/shortcuts');
const auditLog = require('../src/audit-log');

test('shortcut aliases map to existing canonical commands', () => {
  assert.deepEqual(shortcuts.aliases, { p: 'ping', h: 'help', ts: 'ticket-setup', tp: 'ticket-panel', sc: 'security-status' });
  assert.equal(shortcuts.commands.length, 5);
  assert.match(shortcuts.embed().data.description, /`\/p`/);
});

test('audit log clips unsafe code fences and preserves bounded output', () => {
  const value = auditLog.clip('```secret```' + 'x'.repeat(2000), 50);
  assert.ok(value.length <= 50);
  assert.doesNotMatch(value, /```/);
});
