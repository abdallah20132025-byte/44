'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { PermissionFlagsBits } = require('discord.js');
const radio = require('../src/radio');

function setupDb() {
  const db = new Database(':memory:');
  radio.ensureSchema(db);
  radio.ensureSchema(db);
  return db;
}

function addStation(db, values = {}) {
  const station = {
    guild_id: 'guild', frequency: '911.1', name: 'شرطة المدينة', channel_id: 'voice-911',
    listen_role_id: null, transmit_role_id: null, created_by: 'admin', created_at: 1, ...values,
  };
  db.prepare('INSERT INTO radio_stations(guild_id,frequency,name,channel_id,listen_role_id,transmit_role_id,created_by,created_at) VALUES(@guild_id,@frequency,@name,@channel_id,@listen_role_id,@transmit_role_id,@created_by,@created_at)').run(station);
  return station;
}

test('radio frequencies normalize consistently and reject malformed values', () => {
  assert.equal(radio.normalizeFrequency('911.100'), '911.1');
  assert.equal(radio.normalizeFrequency('120'), '120');
  assert.throws(() => radio.normalizeFrequency('09.99'), /بين 10 و999/);
  assert.throws(() => radio.normalizeFrequency('police'), /اكتب ترددًا/);
});

test('radio schema is idempotent and station frequencies are unique per guild', () => {
  const db = setupDb();
  addStation(db);
  assert.equal(radio.listStations(db, 'guild').length, 1);
  assert.throws(() => addStation(db), /UNIQUE constraint failed/);
  addStation(db, { guild_id: 'other', channel_id: 'other-voice' });
  assert.equal(radio.listStations(db, 'other').length, 1);
  db.close();
});

test('radio channel overwrites separate listeners and transmitters without duplicate target roles', () => {
  const overwrites = radio.buildPermissionOverwrites({guildId:'guild',botId:'bot',listenRoleId:'listeners',transmitRoleId:'dispatch'});
  const everyone = overwrites.find(x => x.id === 'guild');
  const listener = overwrites.find(x => x.id === 'listeners');
  const transmitter = overwrites.find(x => x.id === 'dispatch');
  assert.ok(everyone.deny.includes(PermissionFlagsBits.Connect));
  assert.ok(listener.allow.includes(PermissionFlagsBits.Connect));
  assert.ok(listener.deny.includes(PermissionFlagsBits.Speak));
  assert.ok(transmitter.allow.includes(PermissionFlagsBits.Speak));
  const sameRole = radio.buildPermissionOverwrites({guildId:'guild',listenRoleId:'crew',transmitRoleId:'crew'});
  assert.equal(sameRole.filter(x => x.id === 'crew').length, 1);
  assert.ok(sameRole.find(x => x.id === 'crew').allow.includes(PermissionFlagsBits.Speak));
});

test('radio station menu hides role-restricted frequencies from unauthorized members', () => {
  const db = setupDb();
  addStation(db, {frequency:'911.1',listen_role_id:'police'});
  addStation(db, {frequency:'911.2',channel_id:'voice-912',listen_role_id:'dispatch',transmit_role_id:'dispatch'});
  assert.equal(radio.accessibleTo(radio.listStations(db,'guild')[0],{roles:{cache:{has:id=>id==='police'}}}),true);
  assert.equal(radio.accessibleTo(radio.listStations(db,'guild')[0],{roles:{cache:{has:()=>false}}}),false);
  assert.equal(radio.accessibleTo(radio.listStations(db,'guild')[1],{roles:{cache:{has:id=>id==='dispatch'}}}),true);
  db.close();
});

test('slash commands expose station management and tuning with bounded option sets', () => {
  assert.deepEqual(radio.commandNames,['radio','radio-station-add','radio-station-list','radio-station-remove','radio-panel']);
  const create = radio.commands.find(c => c.name === 'radio-station-add');
  assert.equal(create.options.length,5);
  assert.deepEqual(create.options.filter(o=>o.type===8).map(o=>o.name),['listen_role','transmit_role']);
  assert.equal(create.options.find(o=>o.name==='category').type,7);
  assert.ok(radio.commands.filter(c=>c.name!=='radio').every(c=>c.default_member_permissions));
});

test('radio panel is customizable and does not add an image unless configured', () => {
  const db = setupDb();
  const settings = db.prepare('SELECT * FROM radio_panel_settings WHERE guild_id=?').get('missing');
  assert.equal(settings, undefined);
  const embed = radio.panelEmbed({title:'لوحتي',description:'وصف مخصص',color:'#123456',image_url:null},{name:'سيرفر'});
  assert.equal(embed.data.title, 'لوحتي');
  assert.equal(embed.data.image, undefined);
  const withImage = radio.panelEmbed({title:'لوحتي',description:'وصف',color:'#123456',image_url:'https://example.com/radio.png'},{name:'سيرفر'});
  assert.equal(withImage.data.image.url, 'https://example.com/radio.png');
  assert.equal(radio.panelButtons().flatMap(row => row.components).length, 7);
  db.close();
});

test('creating a radio station provisions its voice channel, access overwrites and database record', async () => {
  const db = setupDb();
  let createOptions;
  const interaction = {
    commandName:'radio-station-add',
    guild:{id:'guild',members:{me:{id:'bot'}},channels:{create:async options=>{createOptions=options;return {id:'voice-created'};}}},
    client:{user:{id:'bot'}}, user:{id:'admin'},
    memberPermissions:{has:permission=>permission===PermissionFlagsBits.ManageGuild},
    options:{
      getString:name=>({frequency:'911.1',name:'شرطة المدينة'}[name]),
      getRole:name=>({listen_role:{id:'listeners'},transmit_role:{id:'dispatch'}}[name]||null),
      getChannel:()=>null,
    },
    deferReply:async options=>{interaction.deferred=options;},
    editReply:async content=>{interaction.result=content;},
  };
  await radio.handleCommand(interaction,db);
  assert.equal(interaction.deferred.ephemeral,true);
  assert.equal(createOptions.type,2);
  assert.match(createOptions.name,/911\.1/);
  assert.equal(createOptions.permissionOverwrites.some(x=>x.id==='listeners'),true);
  assert.equal(createOptions.permissionOverwrites.some(x=>x.id==='dispatch'),true);
  assert.equal(radio.listStations(db,'guild')[0].channel_id,'voice-created');
  assert.match(interaction.result,/<#voice-created>/);
  db.close();
});

test('radio selector confirms a tuned frequency and gives a direct channel link when not in voice', async () => {
  const db = setupDb();
  addStation(db);
  const interaction = {
    guild:{id:'guild',channels:{cache:new Map([['voice-911',{id:'voice-911',type:2}]])}},
    member:{roles:{cache:{has:()=>true}}},
    customId:'radio_station_select', values:['911.100'],
    reply:async payload=>{interaction.payload=payload;},
  };
  await radio.handleSelect(interaction,db);
  assert.match(interaction.payload.content,/911\.1/);
  assert.match(interaction.payload.content,/<#voice-911>/);
  db.close();
});
