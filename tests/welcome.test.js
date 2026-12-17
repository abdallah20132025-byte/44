'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const Database=require('better-sqlite3');
const welcome=require('../src/welcome');
const {safeImageURL,renderWelcomeCard,fontFamilyFor}=require('../src/welcome-card');
const welcomeService=require('../src/welcome-service');

function makeDb(){const db=new Database(':memory:');db.exec("CREATE TABLE tickets(channel_id TEXT PRIMARY KEY); CREATE TABLE role_buttons(role_id TEXT PRIMARY KEY);");return db;}

test('welcome schema migration is idempotent and preserves ticket and role tables',()=>{
  const db=makeDb();db.exec("INSERT INTO tickets VALUES('ticket-1'); INSERT INTO role_buttons VALUES('role-1');");
  welcome.ensureWelcomeSchema(db);welcome.ensureWelcomeSchema(db);
  assert.equal(db.prepare('SELECT channel_id FROM tickets').get().channel_id,'ticket-1');
  assert.equal(db.prepare('SELECT role_id FROM role_buttons').get().role_id,'role-1');
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='welcome_settings'").get());
  const defaults=welcome.ensureSettings(db,'100000000000000001');
  assert.equal(defaults.enabled,0);assert.equal(defaults.card_enabled,0);assert.match(defaults.message_template,/{count}/);
  assert.equal(defaults.card_theme,'nebula');assert.equal(defaults.card_color,'#7c5ce7');
  db.close();
});

test('welcome card design validates and persists independent themes, colors and titles',()=>{
  const db=makeDb();welcome.ensureWelcomeSchema(db);const guild='100000000000000001';
  const result=welcome.updateSettings(db,guild,{card_theme:'oasis',card_color:'#22aa88',card_title:'أهلًا {username}'});
  assert.equal(result.card_theme,'oasis');assert.equal(result.card_color,'#22aa88');assert.equal(result.card_title,'أهلًا {username}');
  assert.throws(()=>welcome.updateSettings(db,guild,{card_theme:'unknown'}),/قالب الصورة/);
  assert.throws(()=>welcome.updateSettings(db,guild,{card_color:'blue'}),/HEX/);
  assert.throws(()=>welcome.updateSettings(db,guild,{card_title:' '}),/عنوان البطاقة/);
  db.close();
});

test('welcome settings validate Discord IDs, persist toggles and can clear optional values',()=>{
  const db=makeDb();welcome.ensureWelcomeSchema(db);const guild='100000000000000001';
  const configured=welcome.updateSettings(db,guild,{enabled:true,channel_id:'100000000000000002',dm_enabled:true,auto_role_id:'100000000000000003'});
  assert.equal(configured.enabled,1);assert.equal(configured.channel_id,'100000000000000002');assert.equal(configured.dm_enabled,1);
  assert.throws(()=>welcome.updateSettings(db,guild,{channel_id:'not-an-id'}),/معرّف غير صالح/);
  assert.equal(welcome.updateSettings(db,guild,{auto_role_id:null}).auto_role_id,null);
  db.close();
});

test('welcome templates replace documented variables and reject mass mentions',()=>{
  const db=makeDb();welcome.ensureWelcomeSchema(db);const guild='100000000000000001';
  welcome.setTemplate(db,guild,'message_template','مرحبًا {username} في {server} — {count} — {unknown}');
  assert.equal(welcome.formatTemplate(welcome.getSettings(db,guild).message_template,{username:'ندى',server:'مجتمع',count:8}), 'مرحبًا ندى في مجتمع — 8 — {unknown}');
  assert.throws(()=>welcome.setTemplate(db,guild,'dm_template','@everyone مرحبًا'),/لا يسمح/);
  assert.throws(()=>welcome.setTemplate(db,guild,'message_template',''),/القالب مطلوب/);
  db.close();
});

test('welcome phrase alternatives have a bounded list and random selection',()=>{
  const db=makeDb();welcome.ensureWelcomeSchema(db);const guild='100000000000000001',settings=welcome.ensureSettings(db,guild);
  for(let i=0;i<10;i++)welcome.addPhrase(db,guild,`ترحيب ${i}`);
  assert.equal(welcome.listPhrases(db,guild).length,10);
  assert.throws(()=>welcome.addPhrase(db,guild,'ترحيب إضافي'),/الحد الأقصى/);
  assert.equal(welcome.pickTemplate(db,guild,settings,()=>.1),'ترحيب 0');
  assert.equal(welcome.pickTemplate(db,guild,settings,()=>.99),'ترحيب 9');
  assert.equal(welcome.clearPhrases(db,guild),10);assert.equal(welcome.listPhrases(db,guild).length,0);
  db.close();
});

test('welcome join event is idempotent per guild/member/join timestamp and records results',()=>{
  const db=makeDb();welcome.ensureWelcomeSchema(db);const guild='100000000000000001',user='100000000000000002',joined=1700000000000;
  assert.equal(welcome.claimEvent(db,guild,user,joined,'100000000000000003'),true);
  assert.equal(welcome.claimEvent(db,guild,user,joined,'100000000000000003'),false);
  welcome.updateEventResults(db,guild,user,joined,{role_result:'تم منحها',dm_result:'متوقف',message_result:'تم الإرسال'});
  const row=db.prepare('SELECT * FROM welcome_events').get();assert.equal(row.role_result,'تم منحها');assert.equal(row.message_result,'تم الإرسال');
  assert.deepEqual(welcome.stats(db,guild),{total:1,last24h:1});
  assert.equal(welcome.claimEvent(db,guild,user,joined+1,'100000000000000003'),true);
  assert.equal(welcome.stats(db,guild).total,2);
  db.close();
});

test('card image loader allows only Discord CDN and renderer returns a valid PNG without remote assets',async()=>{
  assert.equal(safeImageURL('https://cdn.discordapp.com/avatars/1/x.png'),'https://cdn.discordapp.com/avatars/1/x.png');
  assert.equal(safeImageURL('https://example.com/image.png'),null);
  assert.equal(safeImageURL('http://cdn.discordapp.com/image.png'),null);
  assert.equal(fontFamilyFor('مجتمع'),'WelcomeArabic');
  assert.equal(fontFamilyFor('new-member'),'WelcomeMixed');
  assert.equal(fontFamilyFor('عضو new'),'WelcomeMixed');
  const member={id:'100000000000000002',displayName:'عضو جديد',joinedAt:new Date(),displayAvatarURL:()=>null,user:{username:'new-user',createdTimestamp:Date.now()}};
  const guild={name:'مجتمع الاختبار',memberCount:12,iconURL:()=>null};member.guild=guild;
  const png=await renderWelcomeCard({member,guild,count:12,rulesChannelId:'100000000000000003'});
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.ok(png.length>10000);
});

test('welcome commands are unique and separated from the preview permission gate',()=>{
  const names=welcomeService.commands.map(command=>command.name);
  assert.equal(new Set(names).size,names.length);
  assert.ok(names.includes('welcome-preview'));
  assert.ok(names.includes('welcome-config'));
  assert.ok(names.includes('welcome-design'));
  assert.ok(names.length>=8);
});

test('welcome event sends configured channel and DM messages once with mentions restricted to the joining member',async()=>{
  const {createWelcomeService}=require('../src/welcome-service');
  const {ChannelType}=require('discord.js');
  const db=makeDb();welcome.ensureWelcomeSchema(db);
  const guildId='100000000000000001',userId='100000000000000002',channelId='100000000000000003';
  welcome.updateSettings(db,guildId,{enabled:true,channel_id:channelId,card_enabled:false,dm_enabled:true,message_template:'أهلًا {username} — {count}'});
  const sent=[],dms=[];
  const guild={id:guildId,name:'اختبار',memberCount:21,channels:{cache:{get:id=>id===channelId?channel:null}},roles:{cache:{get:()=>null}},members:{me:null}};
  const channel={id:channelId,type:ChannelType.GuildText,guild,isTextBased:()=>true,send:async payload=>{sent.push(payload);}};
  const member={id:userId,user:{id:userId,username:'عضو',tag:'عضو#0001',createdTimestamp:Date.now()},displayName:'عضو',guild,joinedTimestamp:1700000000000,roles:{add:async()=>{}},send:async payload=>{dms.push(payload);}};
  const service=createWelcomeService({database:db,client:{}});
  await service.handleMemberJoin(member);await service.handleMemberJoin(member);
  assert.equal(sent.length,1);assert.equal(dms.length,1);
  assert.match(sent[0].content,/أهلًا عضو — 21/);
  assert.deepEqual(sent[0].allowedMentions,{parse:[],users:[userId],roles:[],repliedUser:false});
  assert.deepEqual(dms[0].allowedMentions,{parse:[]});
  assert.equal(db.prepare('SELECT message_result FROM welcome_events').get().message_result,'تم الإرسال');
  db.close();
});
