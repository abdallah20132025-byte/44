'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const net=require('node:net');
const Database=require('better-sqlite3');
const {Collection}=require('discord.js');
const admin=require('../src/admin-suite');
const adhkar=require('../src/adhkar');
const welcome=require('../src/welcome');
const assistant=require('../src/ticket-assistant');

async function freePort(){const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));return port;}
test('dashboard authenticates reads and restricts interactive feature toggles to known guilds',async()=>{
 const db=new Database(':memory:');
 db.exec(`CREATE TABLE feature_settings(guild_id TEXT PRIMARY KEY); CREATE TABLE audit_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,guild_id TEXT NOT NULL,actor_id TEXT,action TEXT NOT NULL,target_id TEXT,details TEXT,created_at INTEGER NOT NULL); CREATE TABLE member_levels(guild_id TEXT,user_id TEXT,xp INTEGER DEFAULT 0); CREATE TABLE suggestions(id INTEGER PRIMARY KEY,guild_id TEXT); CREATE TABLE tickets(channel_id TEXT PRIMARY KEY,guild_id TEXT,status TEXT);`);
 admin.ensureSchema(db);adhkar.ensureSchema(db);welcome.ensureWelcomeSchema(db);assistant.ensureSchema(db);
 const guild={id:'g1',name:'<script>alert(1)</script>',memberCount:12,channels:{cache:new Collection([['c1',{}]])}};
 const client={db,guilds:{cache:new Collection([['g1',guild]])}};
 const oldPort=process.env.DASHBOARD_PORT,oldHost=process.env.DASHBOARD_HOST,oldToken=process.env.DASHBOARD_TOKEN;
 const port=await freePort();process.env.DASHBOARD_PORT=String(port);process.env.DASHBOARD_HOST='127.0.0.1';process.env.DASHBOARD_TOKEN='test-secret';
 const server=admin.startDashboard(client);
 try{
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
  let r=await fetch(`http://127.0.0.1:${port}/api/dashboard`);assert.equal(r.status,401);
  r=await fetch(`http://127.0.0.1:${port}/api/dashboard`,{headers:{'x-dashboard-token':'test-secret'}});assert.equal(r.status,200);const data=await r.json();assert.equal(data.guilds[0].id,'g1');
  const post=body=>fetch(`http://127.0.0.1:${port}/api/action`,{method:'POST',headers:{'x-dashboard-token':'test-secret','content-type':'application/json'},body:JSON.stringify(body)});
  r=await post({guildId:'g1',feature:'ticket_assistant',enabled:true});assert.equal(r.status,200);assert.equal(db.prepare('SELECT enabled FROM ticket_assistant_settings WHERE guild_id=?').get('g1').enabled,1);
  r=await post({guildId:'g1',feature:'welcome',enabled:true});assert.equal(r.status,200);assert.equal(db.prepare('SELECT enabled FROM welcome_settings WHERE guild_id=?').get('g1').enabled,1);
  r=await post({guildId:'unknown',feature:'welcome',enabled:true});assert.equal(r.status,400);
  r=await post({guildId:'g1',feature:'dangerous',enabled:true});assert.equal(r.status,400);
  r=await fetch(`http://127.0.0.1:${port}/api/action`,{method:'POST',headers:{'x-dashboard-token':'test-secret','content-type':'application/json','origin':'http://evil.invalid'},body:JSON.stringify({guildId:'g1',feature:'welcome',enabled:false})});assert.equal(r.status,403);
 }finally{await new Promise(r=>server.close(r));db.close();for(const [k,v] of [['DASHBOARD_PORT',oldPort],['DASHBOARD_HOST',oldHost],['DASHBOARD_TOKEN',oldToken]])if(v===undefined)delete process.env[k];else process.env[k]=v;}
});
