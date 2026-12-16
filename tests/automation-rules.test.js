'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const Database=require('better-sqlite3');
const {ensureSchema,commands,commandNames,handleCommand,attach}=require('../src/automation-rules');

function dbFixture(){const db=new Database(':memory:');ensureSchema(db);return db;}
function interaction(db,commandName,options={},permitted=true){
  const vals={...options};
  return {guild:{id:'g1',members:{me:{permissions:{has:()=>true},roles:{highest:{position:10}}}}},guildId:'g1',client:{db},user:{id:'u1'},memberPermissions:{has:()=>permitted},commandName,
    options:{getString:k=>vals[k]??null,getChannel:k=>vals[k]??null,getRole:k=>vals[k]??null,getInteger:k=>vals[k]??null,getBoolean:k=>vals[k]??null},
    reply: async payload=>{interaction.lastReply=payload;return payload;}};
}

test('ensureSchema is idempotent and creates rules and execution log tables',()=>{
 const db=dbFixture();assert.doesNotThrow(()=>ensureSchema(db));assert.doesNotThrow(()=>ensureSchema(db));
 const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name);
 assert.ok(names.includes('automation_rules'));assert.ok(names.includes('automation_executions'));
 const columns=db.prepare('PRAGMA table_info(automation_rules)').all().map(c=>c.name);
 for(const name of ['guild_id','event','trigger_text','action','enabled','created_at'])assert.ok(columns.includes(name));db.close();
});

test('command declarations have the required commands and bounded option choices',()=>{
 assert.deepEqual([...commandNames].sort(),['automation-add','automation-delete','automation-list','automation-toggle']);
 const add=commands.find(c=>c.name==='automation-add');assert.ok(add);const event=add.options.find(o=>o.name==='event');assert.deepEqual(event.choices.map(c=>c.value),['member_join','keyword_message']);
 const action=add.options.find(o=>o.name==='action');assert.deepEqual(action.choices.map(c=>c.value),['welcome_message','log_message','assign_role']);
 assert.equal(commands.every(c=>Boolean(c.default_member_permissions)),true);
});

test('rejects missing trigger, public mention text, invalid options, and unauthorized members',async()=>{
 const db=dbFixture();
 let i=interaction(db,'automation-add',{event:'keyword_message',action:'welcome_message',channel:{id:'c1',guildId:'g1',isTextBased:()=>true},message:'hello'});
 await handleCommand(i);assert.match(interaction.lastReply.content,/trigger/);
 i=interaction(db,'automation-add',{event:'member_join',action:'welcome_message',channel:{id:'c1',guildId:'g1',isTextBased:()=>true},message:'@everyone hello'});
 await handleCommand(i);assert.match(interaction.lastReply.content,/غير صالح/);
 i=interaction(db,'automation-list',{},false);await handleCommand(i);assert.match(interaction.lastReply.content,/ManageGuild/);
 assert.equal(db.prepare('SELECT count(*) n FROM automation_rules').get().n,0);db.close();
});

test('enforces guild ownership and count limit when managing rules',async()=>{
 const db=dbFixture();const add=interaction(db,'automation-add',{event:'member_join',action:'welcome_message',channel:{id:'c1',guildId:'g1',isTextBased:()=>true},message:'Welcome'});
 await handleCommand(add);const row=db.prepare('SELECT * FROM automation_rules').get();assert.equal(row.guild_id,'g1');
 db.prepare('INSERT INTO automation_rules(guild_id,event,action,created_at) VALUES(?,?,?,?)').run('g2','member_join','assign_role',Date.now());
 const del=interaction(db,'automation-delete',{id:2});await handleCommand(del);assert.match(interaction.lastReply.content,/غير موجود/);
 db.prepare('DELETE FROM automation_rules').run();for(let n=0;n<25;n++)db.prepare('INSERT INTO automation_rules(guild_id,event,action,created_at) VALUES(?,?,?,?)').run('g1','member_join','assign_role',Date.now());
 await handleCommand(add);assert.match(interaction.lastReply.content,/25/);assert.equal(db.prepare('SELECT count(*) n FROM automation_rules WHERE guild_id=?').get('g1').n,25);db.close();
});

test('matches event and keyword, excludes bots, sends safely formatted action payload',async()=>{
 const db=dbFixture();db.prepare('INSERT INTO automation_rules(guild_id,event,trigger_text,action,channel_id,message,created_at) VALUES(?,?,?,?,?,?,?)').run('g1','keyword_message','hello','welcome_message','chan','Hi {user} at {server}',Date.now());
 const sent=[];const channel={isTextBased:()=>true,send:async p=>sent.push(p)};
 const guild={id:'g1',name:'Guild',channels:{cache:new Map([['chan',channel]])},roles:{cache:new Map()}};
 const client=new EventEmitter();client.db=db;attach(client);
 client.emit('messageCreate',{guild,author:{id:'member',bot:false},member:{id:'member',guild},content:'well HELLO there'});
 await new Promise(resolve=>setTimeout(resolve,30));assert.equal(sent.length,1);assert.equal(sent[0].content,'Hi <@member> at Guild');assert.deepEqual(sent[0].allowedMentions,{parse:[],users:[],roles:[],repliedUser:false});
 client.emit('messageCreate',{guild,author:{id:'bot',bot:true},member:{id:'bot',guild},content:'hello'});
 client.emit('messageCreate',{guild,author:{id:'member2',bot:false},member:{id:'member2',guild},content:'no match'});
 await new Promise(resolve=>setTimeout(resolve,30));assert.equal(sent.length,1);
 const logs=db.prepare('SELECT status FROM automation_executions').all();assert.deepEqual(logs.map(r=>r.status),['success']);db.close();
});

test('member join action assignment checks hierarchy and logs per-rule errors without halting later rules',async()=>{
 const db=dbFixture();db.prepare('INSERT INTO automation_rules(guild_id,event,action,role_id,created_at) VALUES(?,?,?,?,?)').run('g1','member_join','assign_role','bad',Date.now());
 db.prepare('INSERT INTO automation_rules(guild_id,event,action,channel_id,message,created_at) VALUES(?,?,?,?,?,?)').run('g1','member_join','welcome_message','chan','Welcome',Date.now());
 const sent=[];const channel={isTextBased:()=>true,send:async p=>sent.push(p)};
 const guild={id:'g1',channels:{cache:new Map([['chan',channel]])},roles:{cache:new Map()},members:{me:{permissions:{has:()=>true},roles:{highest:{position:5}}}}};
 const client=new EventEmitter();client.db=db;attach(client);client.emit('guildMemberAdd',{id:'m',user:{bot:false},guild,roles:{add:async()=>{throw Error('should not run')}}});
 await new Promise(resolve=>setTimeout(resolve,30));assert.equal(sent.length,1);
 const statuses=db.prepare('SELECT status FROM automation_executions ORDER BY id').all().map(r=>r.status);assert.deepEqual(statuses,['error','success']);db.close();
});
