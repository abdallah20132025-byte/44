const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const adhkar = require('../src/adhkar');

test('adhkar schema is idempotent and seeds verified categories', () => {
  const db = new Database(':memory:');
  adhkar.ensureSchema(db);
  adhkar.ensureSchema(db);
  const count = db.prepare('SELECT COUNT(*) AS n FROM adhkar_items').get().n;
  assert.ok(count >= 600);
  assert.deepEqual(db.prepare('SELECT DISTINCT kind FROM adhkar_items ORDER BY kind').all().map(x => x.kind), ['evening', 'general', 'morning', 'sleep']);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM adhkar_items WHERE kind='evening'").get().n >= 50);
  assert.ok(adhkar.catalogStats(db).every(row => row.count > 0));
  assert.ok(adhkar.searchItems(db, 'الله').length > 0);
});

test('adhkar commands are unique and expose user/admin flows', () => {
  const commands = adhkar.commands();
  const names = commands.map(c => c.name);
  assert.equal(new Set(names).size, names.length);
  for (const name of ['adhkar-setup', 'adhkar-panel', 'adhkar-config', 'adhkar-now', 'adhkar-subscribe', 'adhkar-stats']) assert.ok(names.includes(name));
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

test('timezone and time validators reject invalid schedules', () => {
  assert.equal(adhkar.validTimezone('Asia/Riyadh'), true);
  assert.equal(adhkar.validTimezone('not/a-zone'), false);
  assert.equal(adhkar.validTime('23:59'), true);
  assert.equal(adhkar.validTime('24:00'), false);
});

test('scheduled reminders honor each subscriber time and do not require a public channel', async () => {
  const db = new Database(':memory:');
  adhkar.ensureSchema(db);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date()).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`, time = `${parts.hour}:${parts.minute}`;
  db.prepare("INSERT INTO adhkar_settings(guild_id,enabled,channel_id,timezone,updated_at) VALUES('g',1,NULL,'UTC',?)").run(Date.now());
  const alternatives=['00:00','00:01','00:02','00:03'].filter(value=>value!==time);
  for (const [user,at] of [['due',time],['not-due',alternatives[0]]]) db.prepare('INSERT INTO adhkar_subscriptions(guild_id,user_id,enabled,morning_time,evening_time,sleep_time,delivery,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('g',user,1,at,alternatives[1],alternatives[2],'dm',Date.now());
  const sent=[];const client={users:{fetch:async id=>({send:async()=>sent.push(id)})}};
  await adhkar.schedulerTick(client,db);
  assert.deepEqual(sent,['due']);
  assert.equal(db.prepare('SELECT last_morning FROM adhkar_subscriptions WHERE guild_id=? AND user_id=?').get('g','due').last_morning,date);
  assert.equal(db.prepare('SELECT last_morning FROM adhkar_subscriptions WHERE guild_id=? AND user_id=?').get('g','not-due').last_morning,null);
  db.close();
});
