'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');
const { PermissionsBitField, PermissionFlagsBits, ChannelType } = require('discord.js');
const { SlidingWindowLimiter, calculateJoinRisk, HeatTracker, KeyedQueue, actorHasExemption, canModerateTarget } = require('../src/security-core');
const security = require('../src/security');

const fake = (id, extras={}) => ({id,...extras});
const mapCache = entries => ({...new Map(entries),get(id){return new Map(entries).get(id);},values(){return new Map(entries).values();},find(fn){return [...entries.values()].find(fn);}});

test('join risk score reflects account age, bot flag, raid and never exceeds 100', () => {
  const now = 2_000_000_000_000;
  const newUser = { user:{createdTimestamp:now-3*86400000,username:'normal',avatar:null} };
  const normal = calculateJoinRisk(newUser,{now});
  assert.equal(normal.score,33);
  assert.ok(normal.reasons.includes('account-under-7-days'));
  const raid = calculateJoinRisk({user:{...newUser.user,bot:true,username:'free nitro'}},{now,raidActive:true,joinsInWindow:20,raidThreshold:8});
  assert.equal(raid.score,100);
  assert.ok(raid.reasons.includes('raid-active'));
  assert.equal(calculateJoinRisk({user:{createdTimestamp:now,username:'x'}},{now}).score<=100,true);
});

test('Heat accumulates repeated text, rapid messages and mentions then decays over time', () => {
  const tracker = new HeatTracker({decayPerMinute:2});
  const first = tracker.observe('g:u',{content:'same https://example.com',rapid:true,mentions:{users:{size:2},roles:{size:0},everyone:false},attachments:{size:1}},1000);
  assert.ok(first.heat>0);
  const repeated = tracker.observe('g:u',{content:'same https://example.com',rapid:true,mentions:{users:{size:2},roles:{size:0},everyone:false},attachments:{size:1}},2000);
  assert.equal(repeated.repeated,true);
  assert.ok(repeated.heat>first.heat);
  assert.ok(repeated.signal.links===1);
  assert.equal(tracker.get('g:u',2000+60_000),Math.max(0,repeated.heat-2));
});

test('sliding window limiter counts and expires records', () => {
  const limiter = new SlidingWindowLimiter();
  limiter.add('actor',1000); limiter.add('actor',1500); limiter.add('other',1600);
  assert.equal(limiter.count('actor',1000,1800),2);
  assert.equal(limiter.count('actor',500,1800),1);
  limiter.prune(500,1800);
  assert.equal(limiter.count('actor',1000,1800),1);
});

test('keyed queue serializes tasks, suppresses duplicate in-flight keys and retries 429', async () => {
  const sleeps=[]; const queue=new KeyedQueue({sleep:async ms=>sleeps.push(ms),max429:2});
  let running=0,maxRunning=0,attempts=0;
  const task=()=>queue.run('guild','op-1',async()=>{running++;maxRunning=Math.max(maxRunning,running);await Promise.resolve();running--;if(attempts++===0)throw Object.assign(new Error('limited'),{status:429,retryAfter:0.5});return 'ok';});
  const a=task(), b=task();
  const values=await Promise.all([a,b]);
  assert.equal(values.filter(x=>x.duplicate).length,1);
  assert.equal(values.find(x=>!x.duplicate).result,'ok');
  assert.equal(maxRunning,1);
  assert.ok(sleeps.length>=1);
  const parallel=await Promise.all(Array.from({length:100},(_,i)=>queue.run('stress',`item-${i}`,async()=>i)));
  assert.equal(parallel.length,100);
});

test('actor safety does not exempt administrators, logs owners, excludes bot and whitelisted identities', () => {
  assert.equal(actorHasExemption({actorId:'bot',botId:'bot'}),'bot-or-unknown');
  assert.equal(actorHasExemption({actorId:'owner',ownerId:'owner'}),'owner');
  assert.equal(actorHasExemption({actorId:'admin',member:{admin:true}}),null);
  assert.equal(actorHasExemption({actorId:'trusted',whitelistRole:true}),'whitelist');
});

test('moderation hierarchy rejects owner and equal/higher targets', () => {
  const role = position => ({highest:{comparePositionTo:other=>Math.sign(position-other.position),position}});
  const guild={ownerId:'owner'};
  const bot={permissions:{has:()=>true},roles:role(5)};
  assert.equal(canModerateTarget(guild,bot,{id:'owner',roles:role(1)}),false);
  assert.equal(canModerateTarget(guild,bot,{id:'high',roles:role(5)}),false);
  assert.equal(canModerateTarget(guild,bot,{id:'low',roles:role(2)}),true);
  assert.equal(canModerateTarget(guild,{roles:role(5)},{id:'lower',roles:role(2)}),true);
});

test('SQLite schema migrates, enforces policy bounds and stores quarantine state', () => {
  const db=new Database(':memory:');
  security.ensureSecuritySchema(db);
  const settings=security.getSecurity(db,'100000000000000001');
  assert.equal(settings.enabled,0);
  security.updateSecurity(db,'100000000000000001',{enabled:1,emergency_channel_id:'100000000000000002'});
  assert.equal(security.getSecurity(db,'100000000000000001').emergency_channel_id,'100000000000000002');
  security.addWhitelist(db,'100000000000000001','100000000000000003','role','unit test');
  assert.equal(security.isWhitelisted(db,'100000000000000001','100000000000000003','role'),true);
  security.recordEvent(db,{guild_id:'100000000000000001',event_type:'ROLE_DELETE',actor_id:'100000000000000004',target_id:'100000000000000005'});
  assert.equal(security.recentEvents(db,'100000000000000001','ROLE_DELETE',0,'100000000000000004').length,1);
  security.setPolicyLimit(db,'100000000000000001','ROLE_DELETE',3,40,'panic');
  assert.equal(security.getPolicyLimit(db,'100000000000000001','ROLE_DELETE').policy,'panic');
  assert.throws(()=>security.setPolicyLimit(db,'100000000000000001','ROLE_DELETE',5,4,'panic'));
  security.saveQuarantine(db,{guildId:'100000000000000001',userId:'100000000000000006',roleIds:['100000000000000007'],actorId:'100000000000000008',reason:'test'});
  assert.deepEqual(security.getQuarantine(db,'100000000000000001','100000000000000006').role_ids,['100000000000000007']);
  assert.equal(security.releaseQuarantine(db,'100000000000000001','100000000000000006'),1);
  assert.equal(security.getQuarantine(db,'100000000000000001','100000000000000006'),null);
  db.close();
});

test('legacy SQLite migration adds security columns idempotently without dropping existing rows', () => {
  const db=new Database(':memory:');
  db.exec(`CREATE TABLE security_settings(guild_id TEXT PRIMARY KEY,enabled INTEGER DEFAULT 0,anti_nuke_enabled INTEGER DEFAULT 1,anti_raid_enabled INTEGER DEFAULT 1,anti_spam_enabled INTEGER DEFAULT 1,anti_webhook_enabled INTEGER DEFAULT 1,log_channel_id TEXT,quarantine_role_id TEXT,join_limit INTEGER DEFAULT 8,join_window_seconds INTEGER DEFAULT 20,spam_limit INTEGER DEFAULT 6,spam_window_seconds INTEGER DEFAULT 8,mention_limit INTEGER DEFAULT 5,nuke_limit INTEGER DEFAULT 4,punishment TEXT DEFAULT 'quarantine',lockdown_active INTEGER DEFAULT 0,updated_at INTEGER NOT NULL);
    CREATE TABLE lockdown_snapshots(guild_id TEXT NOT NULL,channel_id TEXT NOT NULL,allow TEXT NOT NULL,deny TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(guild_id,channel_id));
    CREATE TABLE server_backups(id INTEGER PRIMARY KEY AUTOINCREMENT,guild_id TEXT NOT NULL,file_name TEXT NOT NULL,created_at INTEGER NOT NULL,created_by TEXT NOT NULL,channel_count INTEGER DEFAULT 0,role_count INTEGER DEFAULT 0);
    INSERT INTO security_settings(guild_id,enabled,updated_at) VALUES('100000000000000021',1,1);`);
  security.ensureSecuritySchema(db); security.ensureSecuritySchema(db);
  assert.equal(security.getSecurity(db,'100000000000000021').enabled,1);
  assert.ok(db.prepare('PRAGMA table_info(security_settings)').all().some(c=>c.name==='emergency_channel_id'));
  assert.ok(db.prepare('PRAGMA table_info(server_backups)').all().some(c=>c.name==='sha256'));
  assert.ok(db.prepare('PRAGMA table_info(lockdown_snapshots)').all().some(c=>c.name==='existed'));
  db.close();
});

test('snapshot is integrity checked, secret-free, plan is dry-run and never schedules deletion', async t => {
  const db=new Database(':memory:');security.ensureSecuritySchema(db);
  const guildId='100000000000000011'; const roleId='100000000000000012'; const channelId='100000000000000013';
  const role={id:roleId,name:'Admins',managed:false,permissions:new PermissionsBitField(PermissionFlagsBits.Administrator),hexColor:'#ff0000',hoist:true,mentionable:false,position:2};
  const everyone={id:guildId,name:'@everyone',managed:false,permissions:new PermissionsBitField(0n),hexColor:'#000000',hoist:false,mentionable:false,position:0};
  const channel={id:channelId,name:'general',type:ChannelType.GuildText,parentId:null,rawPosition:0,topic:null,nsfw:false,rateLimitPerUser:0,isThread:()=>false,permissionOverwrites:{cache:{map:()=>[]}}};
  const guild={id:guildId,name:'Mock Guild',verificationLevel:0,roles:{cache:mapCache([[guildId,everyone],[roleId,role]])},channels:{cache:mapCache([[channelId,channel]])}};
  const result=security.createBackup(db,guild,'100000000000000014',{retention:1});
  const backupId=db.prepare('SELECT id FROM server_backups WHERE guild_id=?').get(guildId).id;
  const loaded=security.loadBackup(db,guildId,backupId);
  assert.equal(loaded.data.roles.length,1);
  assert.doesNotMatch(JSON.stringify(loaded.data), /(?:bot|oauth|webhook)_token|access_token/i);
  const plan=security.planRestore({roles:{cache:mapCache([])},channels:{cache:mapCache([])}},loaded.data);
  assert.equal(plan.adminRoles.includes('Admins'),true);
  assert.equal(plan.willDelete,0);
  const dryRun=await security.restoreBackup(db,guild,loaded.data,{dryRun:true});
  assert.equal(dryRun.dryRun,true);
  assert.equal(dryRun.plan.willDelete,0);
  fs.appendFileSync(result.file,' ');
  assert.throws(()=>security.loadBackup(db,guildId,backupId),/سلامة النسخة/);
  t.after(()=>{db.close();fs.rmSync(path.dirname(result.file),{recursive:true,force:true});});
});

test('load simulation for 1000 members produces bounded risk and heat scores', () => {
  const now=2_000_000_000_000, tracker=new HeatTracker();
  for(let i=0;i<1000;i++){
    const member={user:{createdTimestamp:now-i*1000,username:`user${i}`,avatar:i%2?'a':null,bot:false}};
    const risk=calculateJoinRisk(member,{now,joinsInWindow:i%20,raidThreshold:8,raidActive:i%2===0});
    assert.ok(risk.score>=0&&risk.score<=100);
    const heat=tracker.observe(`guild:${i}`,{content:`message ${i}`,rapid:i%3===0,mentions:{users:{size:i%4},roles:{size:0},everyone:false},attachments:{size:0}},now);
    assert.ok(heat.heat>=0&&heat.heat<=100);
  }
});

test('application entry point loads and initializes slash-command schemas without credentials', t => {
  const root=path.resolve(__dirname,'..');
  const result=spawnSync(process.execPath,['-e',`require(${JSON.stringify(path.join(root,'src/index.js'))});console.log('boot-ok')`],{
    cwd:root,encoding:'utf8',timeout:30000,env:{...process.env,DISCORD_TOKEN:'',CLIENT_ID:'',DASHBOARD_PORT:'0',BOT_API_PORT:'0'}
  });
  assert.equal(result.status,0,`application failed to load: ${result.stderr}`);
  assert.match(result.stdout,/boot-ok/);
  assert.match(result.stderr,/DISCORD_TOKEN/);
  t.after(()=>{for(const suffix of ['','-wal','-shm'])fs.rmSync(path.join(root,'data',`tickets.db${suffix}`),{force:true});});
});
