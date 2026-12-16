'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { ChannelType, PermissionFlagsBits } = require('discord.js');
const tempVoice = require('../src/temp-voice');

const setupDb = () => { const db = new Database(':memory:'); tempVoice.ensureSchema(db); return db; };
const interaction = ({name='tempvoice-room', manageGuild=true, manageChannels=false, owner='owner', actor='owner', channel='room', action='name', value='New name'}={}) => {
  const result = {
  guild:{id:'guild'}, commandName:name, user:{id:actor}, memberPermissions:{has:p=>p===PermissionFlagsBits.ManageGuild?manageGuild:p===PermissionFlagsBits.ManageChannels?manageChannels:false},
  member:{voice:{channel:{id:channel,setName:async v=>{interaction.changed=v;},setUserLimit:async()=>{},permissionOverwrites:{edit:async()=>{}},delete:async()=>{}}}},
  options:{getString:k=>k==='action'?action:value,getChannel:()=>null,getInteger:()=>null,getUser:()=>null,getMember:()=>null},
  reply:async payload=>{result.replyPayload=payload;return payload;}
  };
  return result;
};

test('schema creation is idempotent and stores settings, tracked channels and owners',()=>{
  const db=setupDb();
  tempVoice.ensureSchema(db); tempVoice.ensureSchema(db);
  const columns=db.prepare('PRAGMA table_info(tempvoice_settings)').all().map(x=>x.name);
  assert.deepEqual(columns,['guild_id','lobby_channel_id','category_id','name_template','user_limit','updated_at']);
  db.prepare('INSERT INTO tempvoice_settings(guild_id,lobby_channel_id,category_id,name_template,user_limit,updated_at) VALUES(?,?,?,?,?,?)').run('g','l','c','{username} x',4,1);
  db.prepare('INSERT INTO tempvoice_rooms(channel_id,guild_id,owner_id,created_at) VALUES(?,?,?,?)').run('r','g','u',2);
  assert.equal(db.prepare('SELECT owner_id FROM tempvoice_rooms WHERE channel_id=?').get('r').owner_id,'u');
  assert.equal(db.prepare('SELECT user_limit FROM tempvoice_settings WHERE guild_id=?').get('g').user_limit,4);
  db.close();
});

test('exports slash commands and reserves ManageGuild for setup/status only',()=>{
  assert.deepEqual(tempVoice.commandNames,['tempvoice-setup','tempvoice-room','tempvoice-status']);
  assert.equal(tempVoice.commands.length,3);
  assert.ok(tempVoice.commands.filter(c=>c.name!=='tempvoice-room').every(c=>c.default_member_permissions===PermissionFlagsBits.ManageGuild.toString()));
  assert.equal(tempVoice.commands.find(c=>c.name==='tempvoice-room').default_member_permissions,undefined);
  const room=tempVoice.commands.find(c=>c.name==='tempvoice-room');
  assert.deepEqual(room.options[0].choices.map(c=>c.value),['name','limit','lock','unlock','transfer','delete']);
});

test('room management allows owner or ManageChannels, while rejecting non-owners',async()=>{
  const db=setupDb();
  db.prepare('INSERT INTO tempvoice_rooms(channel_id,guild_id,owner_id,created_at) VALUES(?,?,?,?)').run('room','guild','owner',1);
  const owner=interaction({manageGuild:false,actor:'owner'});
  await tempVoice.handleCommand(owner,db);
  assert.equal(owner.replyPayload.content,'✅ تم تنفيذ الإجراء.');
  const noOwnership=interaction({manageGuild:false,actor:'intruder'});
  await tempVoice.handleCommand(noOwnership,db);
  assert.match(noOwnership.replyPayload.content,/مالك الغرفة/);
  const manager=interaction({actor:'intruder',manageChannels:true});
  await tempVoice.handleCommand(manager,db);
  assert.equal(manager.replyPayload.content,'✅ تم تنفيذ الإجراء.');
  db.close();
});

test('template expansion, everyone restrictions and channel creation are planned safely',async()=>{
  const db=setupDb();
  db.prepare('INSERT INTO tempvoice_settings(guild_id,lobby_channel_id,category_id,name_template,user_limit,updated_at) VALUES(?,?,?,?,?,?)').run('g','lobby','cat','Room of {username}',7,1);
  const perms=PermissionFlagsBits;
  const overrides=[];
  let createdOptions;
  const channel={id:'created',delete:async()=>{}};
  const guild={id:'g',channels:{cache:{get:id=>id==='cat'?{id:'cat',type:ChannelType.GuildCategory}:null},create:async options=>{createdOptions=options;return channel;}},members:{me:{permissions:{has:p=>p===perms.ManageChannels}}}};
  const client={on:(event,fn)=>{client.fn=fn;},off:()=>{}};
  tempVoice.attach(client,db);
  const member={id:'human',user:{username:'alice',bot:false},displayName:'Alice'};
  const state={guild,id:'human',member,channelId:'lobby',setChannel:async()=>{}};
  await client.fn({guild,channelId:null},state);
  assert.equal(createdOptions.name,'Room of Alice');
  assert.equal(createdOptions.userLimit,7);
  assert.equal(createdOptions.parent,'cat');
  const everyone=createdOptions.permissionOverwrites.find(x=>x.id==='g');
  assert.ok(everyone.deny.includes(perms.ManageChannels));
  assert.ok(everyone.deny.includes(perms.MoveMembers));
  const owner=createdOptions.permissionOverwrites.find(x=>x.id==='human');
  assert.ok(owner.allow.includes(perms.ManageChannels));
  assert.ok(owner.allow.includes(perms.MoveMembers));
  assert.equal(db.prepare('SELECT owner_id FROM tempvoice_rooms WHERE channel_id=?').get('created').owner_id,'human');
  db.close();
});
