const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const rules = require('../src/rules');

test('rules schema is idempotent and seeds usable defaults', () => {
  const db = new Database(':memory:');
  rules.ensureSchema(db);
  rules.ensureSchema(db);
  rules.seedDefaults(db, 'guild-1');
  rules.seedDefaults(db, 'guild-1');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rules_categories WHERE guild_id=?').get('guild-1').n, 4);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rules_entries WHERE guild_id=?').get('guild-1').n, 6);
});

test('rules commands are unique and cover setup, publishing and management', () => {
  const names = rules.commands().map(c => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const name of ['rules-setup','rules-panel','rules-config','rules-add-category','rules-add','rules-list']) assert.ok(names.includes(name));
});

test('rules settings persist custom presentation safely', () => {
  const db = new Database(':memory:');
  rules.ensureSchema(db);
  rules.seedDefaults(db, 'guild-1');
  db.prepare("UPDATE rules_settings SET title=?,color=? WHERE guild_id=?").run('قوانين جديدة', '#F97316', 'guild-1');
  const s = rules.settings(db, 'guild-1');
  assert.equal(s.title, 'قوانين جديدة');
  assert.equal(s.color, '#F97316');
});

test('support guild receives specialized rules without changing other guild defaults', () => {
  const db = new Database(':memory:');
  rules.ensureSchema(db);
  rules.seedDefaults(db, '1553488665941115052');
  rules.seedDefaults(db, 'another-guild');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rules_categories WHERE guild_id=?').get('1553488665941115052').n, 5);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rules_entries WHERE guild_id=?').get('1553488665941115052').n, 15);
  assert.equal(db.prepare('SELECT title FROM rules_settings WHERE guild_id=?').get('1553488665941115052').title, 'قوانين الدعم الفني | Support Rules');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rules_categories WHERE guild_id=?').get('another-guild').n, 4);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rules_entries WHERE guild_id=?').get('another-guild').n, 6);
  db.close();
});
