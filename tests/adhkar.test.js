const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const adhkar = require('../src/adhkar');

test('adhkar schema is idempotent and seeds verified categories', () => {
  const db = new Database(':memory:');
  adhkar.ensureSchema(db);
  adhkar.ensureSchema(db);
  const count = db.prepare('SELECT COUNT(*) AS n FROM adhkar_items').get().n;
  assert.ok(count >= 13);
  assert.deepEqual(db.prepare('SELECT DISTINCT kind FROM adhkar_items ORDER BY kind').all().map(x => x.kind), ['evening', 'general', 'morning', 'sleep']);
});

test('adhkar commands are unique and expose user/admin flows', () => {
  const commands = adhkar.commands();
  const names = commands.map(c => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const name of ['setup-adhkar', 'adhkar-panel', 'adhkar-config', 'adhkar-now', 'adhkar-subscribe', 'adhkar-stats']) assert.ok(names.includes(name));
});

test('adhkar settings and subscriptions persist safely', () => {
  const db = new Database(':memory:');
  adhkar.ensureSchema(db);
  const s = adhkar.settings(db, 'guild-1');
  assert.equal(s.timezone, 'Asia/Riyadh');
  db.prepare("UPDATE adhkar_settings SET morning_time='05:45' WHERE guild_id='guild-1'").run();
  const before = db.prepare('SELECT morning_time FROM adhkar_settings WHERE guild_id=?').get('guild-1');
  assert.equal(before.morning_time, '05:45');
  db.prepare(`INSERT INTO adhkar_subscriptions(guild_id,user_id,enabled,updated_at) VALUES ('guild-1','user-1',1,?)`).run(Date.now());
  assert.equal(db.prepare('SELECT enabled FROM adhkar_subscriptions WHERE guild_id=? AND user_id=?').get('guild-1','user-1').enabled, 1);
});
