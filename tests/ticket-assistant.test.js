'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const Database=require('better-sqlite3');
const {PermissionFlagsBits}=require('discord.js');
const assistant=require('../src/ticket-assistant');

function setup(){
  const db=new Database(':memory:');
  db.exec("CREATE TABLE tickets(channel_id TEXT PRIMARY KEY,guild_id TEXT NOT NULL,user_id TEXT NOT NULL,category_key TEXT NOT NULL,status TEXT DEFAULT 'open',claimed_by TEXT,created_at INTEGER,closed_at INTEGER); CREATE TABLE guild_settings(guild_id TEXT PRIMARY KEY,support_role_id TEXT);");
  assistant.ensureSchema(db);return db;
}
function interaction(db,{name='ticket-assistant',options={},permissions=[],channelId='chan',guildId='guild',memberRoles=[]}={}){
  const replies=[];
  const i={commandName:name,guildId,channelId,client:{db},user:{id:'admin'},member:{roles:{cache:{has:id=>memberRoles.includes(id)}}},memberPermissions:{has:p=>permissions.includes(p)},options:{getBoolean:k=>options[k]??null,getString:k=>options[k]??null,getInteger:k=>options[k]??null},reply:async value=>{replies.push(value);return value;}};
  return {i,replies};
}

test('command registry exposes the isolated commands with unique names',()=>{
  const names=assistant.commands.map(c=>c.name);
  assert.equal(new Set(names).size,names.length);
  assert.deepEqual([...assistant.commandNames].sort(),['ticket-ai-suggest','ticket-assistant','ticket-faq'].sort());
});

test('guild toggle requires ManageGuild and persists independently per guild',async()=>{
  const db=setup();
  let x=interaction(db,{options:{enabled:true}});await assistant.handleCommand(x.i);
  assert.match(x.replies[0].content,/ManageGuild/);
  x=interaction(db,{options:{enabled:true},permissions:[PermissionFlagsBits.ManageGuild]});await assistant.handleCommand(x.i);
  assert.equal(db.prepare('SELECT enabled FROM ticket_assistant_settings WHERE guild_id=?').get('guild').enabled,1);
  x=interaction(db,{options:{enabled:false},permissions:[PermissionFlagsBits.ManageGuild]});await assistant.handleCommand(x.i);
  assert.equal(db.prepare('SELECT enabled FROM ticket_assistant_settings WHERE guild_id=?').get('guild').enabled,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ticket_assistant_settings').get().n,1);db.close();
});

test('FAQ insert is approved-only, bounded, capped, and prevents mass mentions',async()=>{
  const db=setup(),permissions=[PermissionFlagsBits.ManageGuild];
  let x=interaction(db,{name:'ticket-faq',permissions,options:{action:'add',question:'كيف أستعيد الحساب؟',answer:'استخدم صفحة الاستعادة.',source:'دليل'}});await assistant.handleCommand(x.i);
  const row=db.prepare('SELECT * FROM ticket_faq').get();assert.equal(row.approved,1);assert.equal(row.question,'كيف أستعيد الحساب؟');
  x=interaction(db,{name:'ticket-faq',permissions,options:{action:'add',question:'@everyone',answer:'x',source:'y'}});await assistant.handleCommand(x.i);assert.match(x.replies[0].content,/لا يسمح/);
  db.prepare('UPDATE ticket_faq SET approved=0').run();assert.deepEqual(assistant.rankFaqs('استعادة الحساب',db.prepare('SELECT * FROM ticket_faq').all()),[]);
  db.close();
});

test('FAQ retrieval ranks relevant approved content above unrelated entries',()=>{
  const ranked=assistant.rankFaqs('استعادة الحساب',[
    {id:1,question:'سياسة الإجازة',answer:'طلب الإجازة من المدير',source:'policy',approved:1},
    {id:2,question:'استعادة الحساب',answer:'افتح صفحة استعادة الحساب',source:'help',approved:1},
    {id:3,question:'استعادة الحساب',answer:'غير معتمد',source:'draft',approved:0}
  ]);
  assert.equal(ranked.length,1);assert.equal(ranked[0].id,2);
});

test('grounded prompt strips mentions and numeric IDs while carrying only FAQ references',()=>{
  const messages=assistant.buildGroundedPrompt('راجع <@123456789012345678> @everyone رقم 987654321012345678',[
    {id:7,question:'سؤال <@&123456789012345678>',answer:'قناة <#123456789012345678>',source:'داخلي'}
  ]);
  const prompt=messages.map(m=>m.content).join('\n');
  assert.doesNotMatch(prompt,/@everyone|<@|<#/);assert.doesNotMatch(prompt,/123456789012345678|987654321012345678/);
  assert.match(prompt,/"id":7/);assert.match(prompt,/approved_faq_references/);
});

test('suggestions require enabled assistant, open ticket and support authorization; remain ephemeral with no sends',async()=>{
  const db=setup();db.prepare('INSERT INTO tickets(channel_id,guild_id,user_id,category_key,status,created_at) VALUES(?,?,?,?,?,?)').run('chan','guild','user','support','open',Date.now());
  db.prepare('INSERT INTO guild_settings(guild_id,support_role_id) VALUES(?,?)').run('guild','support-role');
  db.prepare('INSERT INTO ticket_assistant_settings(guild_id,enabled,updated_at) VALUES(?,?,?)').run('guild',1,Date.now());
  db.prepare('INSERT INTO ticket_faq(guild_id,question,answer,source,approved,created_at) VALUES(?,?,?,?,1,?)').run('guild','استعادة الحساب','اذهب إلى صفحة الاستعادة.','دليل',Date.now());
  let x=interaction(db,{name:'ticket-ai-suggest',options:{question:'استعادة الحساب'}});x.i.channel={send:()=>{throw Error('must never auto reply');}};await assistant.handleCommand(x.i);assert.match(x.replies[0].content,/فريق الدعم أو من لديه ManageChannels/);
  x=interaction(db,{name:'ticket-ai-suggest',options:{question:'استعادة الحساب'},memberRoles:['support-role']});x.i.channel={send:()=>{throw Error('must never auto reply');}};await assistant.handleCommand(x.i);
  assert.equal(x.replies.length,1);assert.equal(x.replies[0].ephemeral,true);assert.match(x.replies[0].content,/اذهب إلى صفحة الاستعادة/);assert.match(x.replies[0].content,/#1/);assert.equal(x.replies[0].allowedMentions.parse.length,0);
  db.close();
});

test('closed or unrelated channel is rejected; insufficient FAQ asks for human escalation',async()=>{
  const db=setup();db.prepare('INSERT INTO ticket_assistant_settings VALUES(?,?,?)').run('guild',1,Date.now());
  db.prepare('INSERT INTO tickets(channel_id,guild_id,user_id,category_key,status,created_at) VALUES(?,?,?,?,?,?)').run('chan','guild','user','support','closed',Date.now());
  let x=interaction(db,{name:'ticket-ai-suggest',options:{question:'سؤال'},permissions:['ManageChannels']});await assistant.handleCommand(x.i);assert.match(x.replies[0].content,/تذكرة مفتوحة/);
  db.prepare("UPDATE tickets SET status='open'").run();x=interaction(db,{name:'ticket-ai-suggest',options:{question:'سؤال'},permissions:[PermissionFlagsBits.ManageChannels]});await assistant.handleCommand(x.i);assert.match(x.replies[0].content,/تصعيد الحالة إلى موظف بشري/);
  db.close();
});

test('generated output requires adequate confidence and FAQ-only citation IDs',async()=>{
  const db=setup();
  db.prepare('INSERT INTO ticket_assistant_settings VALUES(?,?,?)').run('guild',1,Date.now());
  db.prepare('INSERT INTO tickets(channel_id,guild_id,user_id,category_key,status,created_at) VALUES(?,?,?,?,?,?)').run('chan','guild','user','support','open',Date.now());
  db.prepare('INSERT INTO ticket_faq(guild_id,question,answer,source,approved,created_at) VALUES(?,?,?,?,1,?)').run('guild','دفع فاتورة','افتح صفحة الدفع.','مركز المساعدة',Date.now());
  const before=process.env.TICKET_AI_API_KEY;process.env.TICKET_AI_API_KEY='test-key';
  const run=async(payload)=>{
    const x=interaction(db,{name:'ticket-ai-suggest',options:{question:'دفع فاتورة'},permissions:[PermissionFlagsBits.ManageChannels]});
    x.i.channel={send:()=>{throw Error('must never auto reply');}};
    await assistant.handleCommand(x.i,{fetch:async(_url,opts)=>{
      assert.equal(opts.headers.authorization,'Bearer test-key');
      const prompt=JSON.parse(opts.body).messages[1].content;assert.doesNotMatch(prompt,/user-secret/);
      return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(payload)}}]})};
    }});
    return x.replies[0];
  };
  const badCitation=await run({answer:'إجابة مختلقة',citations:[999],confidence:.99});
  assert.doesNotMatch(badCitation.content,/إجابة مختلقة/);
  const lowConfidence=await run({answer:'إجابة غير واثقة',citations:[1],confidence:.5});
  assert.doesNotMatch(lowConfidence.content,/إجابة غير واثقة/);
  const valid=await run({answer:'افتح صفحة الدفع',citations:[1],confidence:.9});
  assert.match(valid.content,/مسودة اقتراح/);assert.match(valid.content,/#1/);assert.equal(valid.ephemeral,true);
  if(before===undefined) delete process.env.TICKET_AI_API_KEY; else process.env.TICKET_AI_API_KEY=before;
  db.close();
});
