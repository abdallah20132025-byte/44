'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ChannelType, PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const { KeyedQueue } = require('./security-core');

const backupRoot = path.join(__dirname, '..', 'backups');
fs.mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
try { fs.chmodSync(backupRoot, 0o700); } catch (error) { console.warn('Could not restrict backup directory permissions:', error.message); }
const restoreQueue = new KeyedQueue({ minIntervalMs: 1000, max429: 2 });
const DEFAULT_SECURITY = {
  enabled: 0, anti_nuke_enabled: 1, anti_raid_enabled: 1, anti_spam_enabled: 1,
  anti_webhook_enabled: 1, log_channel_id: null, quarantine_role_id: null,
  emergency_channel_id: null, join_limit: 8, join_window_seconds: 20,
  spam_limit: 6, spam_window_seconds: 8, mention_limit: 5, nuke_limit: 4,
  punishment: 'quarantine', lockdown_active: 0, updated_at: Date.now()
};
const VALID_POLICIES = new Set(['warn', 'remove_roles', 'quarantine', 'timeout', 'kick', 'ban', 'panic', 'recovery']);

function ensureSecuritySchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS security_settings (
    guild_id TEXT PRIMARY KEY, enabled INTEGER DEFAULT 0, anti_nuke_enabled INTEGER DEFAULT 1,
    anti_raid_enabled INTEGER DEFAULT 1, anti_spam_enabled INTEGER DEFAULT 1, anti_webhook_enabled INTEGER DEFAULT 1,
    log_channel_id TEXT, quarantine_role_id TEXT, emergency_channel_id TEXT,
    join_limit INTEGER DEFAULT 8, join_window_seconds INTEGER DEFAULT 20,
    spam_limit INTEGER DEFAULT 6, spam_window_seconds INTEGER DEFAULT 8, mention_limit INTEGER DEFAULT 5,
    nuke_limit INTEGER DEFAULT 4, punishment TEXT DEFAULT 'quarantine', lockdown_active INTEGER DEFAULT 0, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS security_whitelist (
    guild_id TEXT NOT NULL, target_id TEXT NOT NULL, target_type TEXT NOT NULL, reason TEXT, created_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, target_id, target_type)
  );
  CREATE TABLE IF NOT EXISTS security_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, event_type TEXT NOT NULL, actor_id TEXT,
    target_id TEXT, details TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS lockdown_snapshots (
    guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, allow TEXT NOT NULL, deny TEXT NOT NULL,
    existed INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, PRIMARY KEY(guild_id, channel_id)
  );
  CREATE TABLE IF NOT EXISTS server_backups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, file_name TEXT NOT NULL, sha256 TEXT,
    created_at INTEGER NOT NULL, created_by TEXT NOT NULL, channel_count INTEGER DEFAULT 0, role_count INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS quarantine_members (
    guild_id TEXT NOT NULL, user_id TEXT NOT NULL, role_ids TEXT NOT NULL, actor_id TEXT, reason TEXT,
    expires_at INTEGER, created_at INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(guild_id,user_id)
  );
  CREATE TABLE IF NOT EXISTS security_policy_limits (
    guild_id TEXT NOT NULL, event_type TEXT NOT NULL, minute_limit INTEGER NOT NULL DEFAULT 4,
    hour_limit INTEGER NOT NULL DEFAULT 30, policy TEXT NOT NULL DEFAULT 'quarantine',
    PRIMARY KEY(guild_id,event_type)
  );
  CREATE INDEX IF NOT EXISTS idx_security_events_guild_time ON security_events(guild_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_security_events_actor ON security_events(guild_id, actor_id, event_type, created_at);
  CREATE INDEX IF NOT EXISTS idx_backups_guild_time ON server_backups(guild_id, created_at);`);
  const cols = table => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
  let c = cols('security_settings');
  if (!c.has('emergency_channel_id')) db.exec('ALTER TABLE security_settings ADD COLUMN emergency_channel_id TEXT');
  c = cols('server_backups');
  if (!c.has('sha256')) db.exec('ALTER TABLE server_backups ADD COLUMN sha256 TEXT');
  c = cols('lockdown_snapshots');
  if (!c.has('existed')) db.exec('ALTER TABLE lockdown_snapshots ADD COLUMN existed INTEGER NOT NULL DEFAULT 1');
}
function getSecurity(db, guildId) {
  let row = db.prepare('SELECT * FROM security_settings WHERE guild_id=?').get(guildId);
  if (!row) { db.prepare('INSERT INTO security_settings (guild_id, updated_at) VALUES (?,?)').run(guildId, Date.now()); row = db.prepare('SELECT * FROM security_settings WHERE guild_id=?').get(guildId); }
  return { ...DEFAULT_SECURITY, ...row };
}
function updateSecurity(db, guildId, values) {
  getSecurity(db, guildId);
  const allowed = Object.keys(DEFAULT_SECURITY).filter(k => k !== 'updated_at');
  const entries = Object.entries(values).filter(([k]) => allowed.includes(k));
  if (entries.some(([k, v]) => k === 'punishment' && !VALID_POLICIES.has(v))) throw new Error('سياسة عقوبة غير معروفة.');
  if (!entries.length) return getSecurity(db, guildId);
  db.prepare(`UPDATE security_settings SET ${entries.map(([k]) => `${k}=@${k}`).join(',')}, updated_at=@updated_at WHERE guild_id=@guild_id`).run({ guild_id:guildId, updated_at:Date.now(), ...Object.fromEntries(entries) });
  return getSecurity(db, guildId);
}
function isWhitelisted(db, guildId, id, type='user') {
  return !!db.prepare('SELECT 1 FROM security_whitelist WHERE guild_id=? AND target_id=? AND target_type=?').get(guildId,id,type);
}
function addWhitelist(db, guildId, id, type, reason='') {
  if (!['user','role','channel','bot'].includes(type) || !/^\d{17,20}$/.test(String(id))) throw new Error('نوع أو معرّف قائمة بيضاء غير صالح.');
  db.prepare('INSERT OR REPLACE INTO security_whitelist (guild_id,target_id,target_type,reason,created_at) VALUES (?,?,?,?,?)').run(guildId,id,type,String(reason).slice(0,500),Date.now());
}
function whitelistRows(db,guildId) { return db.prepare('SELECT * FROM security_whitelist WHERE guild_id=? ORDER BY created_at DESC').all(guildId); }
function recordEvent(db, e) {
  const result = db.prepare('INSERT INTO security_events (guild_id,event_type,actor_id,target_id,details,created_at) VALUES (?,?,?,?,?,?)').run(e.guild_id,e.event_type,e.actor_id||null,e.target_id||null,JSON.stringify(e.details||{}),e.created_at||Date.now());
  return Number(result.lastInsertRowid);
}
function recentEvents(db, guildId, type, since, actorId=null) {
  if (actorId) return db.prepare('SELECT * FROM security_events WHERE guild_id=? AND event_type=? AND actor_id=? AND created_at>=? ORDER BY created_at DESC').all(guildId,type,actorId,since);
  return db.prepare('SELECT * FROM security_events WHERE guild_id=? AND event_type=? AND created_at>=? ORDER BY created_at DESC').all(guildId,type,since);
}
function setPolicyLimit(db,guildId,eventType,minuteLimit,hourLimit,policy='quarantine') {
  if (!VALID_POLICIES.has(policy) || !Number.isInteger(minuteLimit) || minuteLimit < 1 || minuteLimit > 100 || !Number.isInteger(hourLimit) || hourLimit < minuteLimit || hourLimit > 10000) throw new Error('حد أو سياسة غير صالحة.');
  db.prepare('INSERT INTO security_policy_limits(guild_id,event_type,minute_limit,hour_limit,policy) VALUES(?,?,?,?,?) ON CONFLICT(guild_id,event_type) DO UPDATE SET minute_limit=excluded.minute_limit,hour_limit=excluded.hour_limit,policy=excluded.policy').run(guildId,eventType,minuteLimit,hourLimit,policy);
}
function getPolicyLimit(db,guildId,eventType) { return db.prepare('SELECT * FROM security_policy_limits WHERE guild_id=? AND event_type=?').get(guildId,eventType) || {minute_limit:4,hour_limit:30,policy:'quarantine'}; }
function saveLockdown(db,guildId,channelId,allow,deny,existed=true) {
  db.prepare('INSERT OR IGNORE INTO lockdown_snapshots (guild_id,channel_id,allow,deny,existed,created_at) VALUES (?,?,?,?,?,?)').run(guildId,channelId,String(allow),String(deny),existed?1:0,Date.now());
}
function getLockdowns(db,guildId) { return db.prepare('SELECT * FROM lockdown_snapshots WHERE guild_id=?').all(guildId); }
function clearLockdowns(db,guildId) { db.prepare('DELETE FROM lockdown_snapshots WHERE guild_id=?').run(guildId); }
function serializeOverwrite(o) { return { id:o.id, type:o.type, allow:o.allow.bitfield.toString(), deny:o.deny.bitfield.toString() }; }
function snapshotGuild(guild) {
  const roles = [...guild.roles.cache.values()].filter(r => !r.managed && r.id !== guild.id).sort((a,b) => a.position-b.position).map(r => ({ old_id:r.id, name:r.name, permissions:r.permissions.bitfield.toString(), color:r.hexColor, hoist:r.hoist, mentionable:r.mentionable, position:r.position }));
  const channels = [...guild.channels.cache.values()].filter(c => !c.isThread()).sort((a,b) => (a.rawPosition||0)-(b.rawPosition||0)).map(c => ({ old_id:c.id, name:c.name, type:c.type, parent_old_id:c.parentId||null, position:c.rawPosition||0, topic:c.topic||null, nsfw:!!c.nsfw, rate_limit_per_user:c.rateLimitPerUser||0, bitrate:c.bitrate||null, user_limit:c.userLimit||null, permission_overwrites:c.permissionOverwrites?c.permissionOverwrites.cache.map(serializeOverwrite):[] }));
  return { version:2, created_at:new Date().toISOString(), guild:{id:guild.id,name:guild.name,verification_level:guild.verificationLevel}, roles, channels, limitations:['IDs may change on restore','Messages, members, role assignments, webhooks, and secrets are not included','Only resources visible/manageable by the bot are included','Administrator permission is never granted to newly restored roles'] };
}
function createBackup(db, guild, createdBy, { retention=48 }={}) {
  const data=snapshotGuild(guild), stamp=Date.now(), dir=path.join(backupRoot,guild.id);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  try { fs.chmodSync(dir,0o700); } catch (error) { throw new Error(`تعذر تقييد صلاحيات مجلد النسخ: ${error.message}`); }
  const fileName=`backup-${stamp}-${crypto.randomBytes(4).toString('hex')}.json`, full=path.join(dir,fileName), bytes=Buffer.from(JSON.stringify(data,null,2));
  fs.writeFileSync(full,bytes,{mode:0o600,flag:'wx'});
  const digest=crypto.createHash('sha256').update(bytes).digest('hex');
  db.prepare('INSERT INTO server_backups (guild_id,file_name,sha256,created_at,created_by,channel_count,role_count) VALUES (?,?,?,?,?,?,?)').run(guild.id,fileName,digest,stamp,createdBy,data.channels.length,data.roles.length);
  const keep=Math.max(1,Math.min(500,Number(retention)||48));
  const stale=db.prepare('SELECT id,file_name FROM server_backups WHERE guild_id=? ORDER BY created_at DESC LIMIT -1 OFFSET ?').all(guild.id,keep);
  for(const row of stale){ if(path.basename(row.file_name)===row.file_name) fs.rmSync(path.join(dir,row.file_name),{force:true}); db.prepare('DELETE FROM server_backups WHERE id=? AND guild_id=?').run(row.id,guild.id); }
  return {file:full,fileName,channels:data.channels.length,roles:data.roles.length,createdAt:stamp,sha256:digest};
}
function listBackups(db,guildId) { return db.prepare('SELECT * FROM server_backups WHERE guild_id=? ORDER BY created_at DESC LIMIT 50').all(guildId).map(x=>({...x,file:path.join(backupRoot,guildId,path.basename(x.file_name))})); }
function validateBackup(data) {
  if (!data || ![1,2].includes(data.version) || !Array.isArray(data.roles) || !Array.isArray(data.channels) || data.roles.length>500 || data.channels.length>5000) throw new Error('بنية النسخة غير صالحة أو تتجاوز الحد الآمن.');
  for (const r of data.roles) if (!/^\d{17,20}$/.test(String(r.old_id)) || typeof r.name!=='string' || !r.name.length || r.name.length>100 || !/^\d{1,30}$/.test(String(r.permissions))) throw new Error('بيانات رتبة غير صالحة في النسخة.');
  const allowedTypes=new Set([ChannelType.GuildText,ChannelType.GuildVoice,ChannelType.GuildCategory,ChannelType.GuildAnnouncement,ChannelType.GuildStageVoice,ChannelType.GuildForum]);
  for (const c of data.channels) {
    if (!/^\d{17,20}$/.test(String(c.old_id)) || typeof c.name!=='string' || !c.name.length || c.name.length>100 || !Number.isInteger(c.type) || !allowedTypes.has(c.type) || !Array.isArray(c.permission_overwrites||[]) || (c.permission_overwrites||[]).length>100) throw new Error('بيانات قناة غير صالحة في النسخة.');
    if(c.parent_old_id!==null&&c.parent_old_id!==undefined&&!/^\d{17,20}$/.test(String(c.parent_old_id))) throw new Error('مرجع تصنيف غير صالح في النسخة.');
    if(c.topic!==null&&c.topic!==undefined&&(typeof c.topic!=='string'||c.topic.length>1024)) throw new Error('وصف قناة يتجاوز حدود Discord.');
    for(const o of c.permission_overwrites||[]) if(!/^\d{17,20}$/.test(String(o.id))||![0,1].includes(Number(o.type))||!/^\d{1,30}$/.test(String(o.allow))||!/^\d{1,30}$/.test(String(o.deny))) throw new Error('Permission Overwrite غير صالح في النسخة.');
  }
  return data;
}
function loadBackup(db,guildId,id) {
  const row=db.prepare('SELECT * FROM server_backups WHERE guild_id=? AND id=?').get(guildId,id);
  if (!row || path.basename(row.file_name)!==row.file_name) throw new Error('لم يتم العثور على النسخة الاحتياطية.');
  const file=path.join(backupRoot,guildId,row.file_name);
  if (!fs.existsSync(file)) throw new Error('ملف النسخة غير موجود.');
  const bytes=fs.readFileSync(file), digest=crypto.createHash('sha256').update(bytes).digest('hex');
  if (row.sha256 && (!/^[a-f0-9]{64}$/i.test(row.sha256) || !crypto.timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(row.sha256,'hex')))) throw new Error('فشل التحقق من سلامة النسخة؛ أُوقفت الاستعادة.');
  let data; try { data=JSON.parse(bytes.toString('utf8')); } catch { throw new Error('ملف النسخة ليس JSON صالحًا.'); }
  return {row,data:validateBackup(data)};
}
function planRestore(guild,backup) {
  validateBackup(backup);
  const roles=[],channels=[];
  for(const old of backup.roles){
    let current=guild.roles.cache.get(old.old_id);
    if(current?.managed || current?.id===guild.id) current=null;
    const perms=new PermissionsBitField(BigInt(old.permissions));
    roles.push({oldId:old.old_id,name:old.name,action:current?'update':'create',currentId:current?.id||null,permissionBits:perms.bitfield.toString(),adminStripped:perms.has(PermissionFlagsBits.Administrator)});
  }
  for(const old of backup.channels){
    const current=guild.channels.cache.get(old.old_id);
    channels.push({oldId:old.old_id,name:old.name,type:old.type,action:current?'update':'create',currentId:current?.id||null});
  }
  const operations=roles.length+channels.length;
  const estimatedApiCalls=roles.length*2+channels.length*2;
  return {roles,channels,operations,estimatedApiCalls,adminRoles:roles.filter(r=>r.adminStripped).map(r=>r.name),willDelete:0,maximumBatch:20};
}
async function restoreBackup(db,guild,backup,{dryRun=false,maxOperations=100,actorId='system'}={}) {
  const plan=planRestore(guild,backup);
  if(dryRun) return {dryRun:true,plan,roles:0,channels:0,failures:[]};
  if(plan.estimatedApiCalls>Math.max(1,Math.min(500,Number(maxOperations)||100))) throw new Error(`الاستعادة تتطلب نحو ${plan.estimatedApiCalls} طلب API، وتتجاوز حد هذه الدفعة (${maxOperations}). نفّذ الاستعادة على دفعات عبر نسخة أصغر/مراجعة الإعدادات.`);
  const me=guild.members.me;
  if(!me || !me.permissions.has([PermissionFlagsBits.ManageRoles,PermissionFlagsBits.ManageChannels])) throw new Error('يحتاج البوت Manage Roles وManage Channels للاستعادة.');
  const queued=await restoreQueue.run(guild.id,`restore:${backup.created_at||JSON.stringify(backup).length}`,async()=>{
    const roleMap=new Map([[guild.id,guild.id]]),channelMap=new Map(),failures=[]; let halted=false;
    for(const old of backup.roles){
      if(halted) break;
      try{
        let role=guild.roles.cache.get(old.old_id);
        if(role?.managed || role?.id===guild.id) role=null;
        let permissionBits=BigInt(old.permissions);
        permissionBits &= ~BigInt(PermissionFlagsBits.Administrator);
        if(role){
          if(role.position>=me.roles.highest.position) throw new Error('رتبة الهدف أعلى من البوت.');
          await role.edit({name:old.name,permissions:new PermissionsBitField(permissionBits),color:old.color||'#000000',hoist:Boolean(old.hoist),mentionable:Boolean(old.mentionable),reason:`Security recovery requested by ${actorId}`});
        } else role=await guild.roles.create({name:old.name,permissions:new PermissionsBitField(permissionBits),color:old.color||'#000000',hoist:Boolean(old.hoist),mentionable:Boolean(old.mentionable),reason:`Security recovery requested by ${actorId}`});
        await role.setPosition(old.position,{reason:`Restore role position requested by ${actorId}`});
        roleMap.set(old.old_id,role.id);
      }catch(error){failures.push({kind:'role',id:old.old_id,message:String(error.message||error).slice(0,300)}); if(Number(error.status||error.code)===429){halted=true;break;}}
    }
    const ordered=[...backup.channels].sort((a,b)=>(a.type===ChannelType.GuildCategory?-1:0)-(b.type===ChannelType.GuildCategory?-1:0));
    for(const old of ordered){
      if(halted) break;
      try{
        const parent=old.parent_old_id?channelMap.get(old.parent_old_id):undefined;
        let channel=guild.channels.cache.get(old.old_id);
        if(channel && channel.type!==old.type) channel=null;
        const options={name:old.name,type:old.type,position:old.position,topic:old.topic||undefined,nsfw:Boolean(old.nsfw),rateLimitPerUser:old.rate_limit_per_user||0,bitrate:old.bitrate||undefined,userLimit:old.user_limit||undefined,reason:`Security recovery requested by ${actorId}`};
        if(parent) options.parent=parent;
        if(channel) await channel.edit(options); else channel=await guild.channels.create({...options,parent});
        channelMap.set(old.old_id,channel.id);
      }catch(error){failures.push({kind:'channel',id:old.old_id,message:String(error.message||error).slice(0,300)}); if(Number(error.status||error.code)===429){halted=true;break;}}
    }
    for(const old of ordered){
      if(halted) break;
      const channel=guild.channels.cache.get(channelMap.get(old.old_id));
      if(!channel?.permissionOverwrites) continue;
      try{
        const overwrites=[];
        for(const o of old.permission_overwrites||[]){
          let id;
          if(Number(o.type)===0) id=roleMap.get(o.id)|| (o.id===guild.id?guild.id:null);
          else id=(await guild.members.fetch(o.id).catch(()=>null))?.id;
          if(id) overwrites.push({id,type:o.type,allow:new PermissionsBitField(BigInt(o.allow)),deny:new PermissionsBitField(BigInt(o.deny))});
        }
        await channel.permissionOverwrites.set(overwrites,`Security recovery requested by ${actorId}`);
      }catch(error){failures.push({kind:'overwrites',id:old.old_id,message:String(error.message||error).slice(0,300)}); if(Number(error.status||error.code)===429){halted=true;break;}}
    }
    const result={dryRun:false,roles:roleMap.size-1,channels:channelMap.size,failures,plan};
    recordEvent(db,{guild_id:guild.id,event_type:'RECOVERY',actor_id:actorId,target_id:guild.id,details:{roles:result.roles,channels:result.channels,failures:failures.length,willDelete:0}});
    if(failures.length) throw Object.assign(new Error(`اكتملت الاستعادة جزئيًا؛ نجح ${result.roles} دور و${result.channels} قناة، وفشلت ${failures.length} عملية.`),{result});
    return result;
  });
  if(queued.duplicate) throw new Error('توجد عملية استعادة مماثلة قيد التنفيذ لهذا السيرفر.');
  return queued.result;
}
function saveQuarantine(db,{guildId,userId,roleIds,actorId,reason,expiresAt=null}) {
  db.prepare(`INSERT INTO quarantine_members(guild_id,user_id,role_ids,actor_id,reason,expires_at,created_at,active) VALUES(?,?,?,?,?,?,?,1)
  ON CONFLICT(guild_id,user_id) DO UPDATE SET role_ids=excluded.role_ids,actor_id=excluded.actor_id,reason=excluded.reason,expires_at=excluded.expires_at,created_at=excluded.created_at,active=1`).run(guildId,userId,JSON.stringify(roleIds),actorId||null,String(reason||'').slice(0,500),expiresAt,Date.now());
}
function getQuarantine(db,guildId,userId) { const row=db.prepare('SELECT * FROM quarantine_members WHERE guild_id=? AND user_id=? AND active=1').get(guildId,userId); if(!row)return null; try{return {...row,role_ids:JSON.parse(row.role_ids)};}catch{return null;} }
function releaseQuarantine(db,guildId,userId) { return db.prepare('UPDATE quarantine_members SET active=0 WHERE guild_id=? AND user_id=? AND active=1').run(guildId,userId).changes; }
module.exports={ensureSecuritySchema,getSecurity,updateSecurity,isWhitelisted,addWhitelist,whitelistRows,recordEvent,recentEvents,setPolicyLimit,getPolicyLimit,saveLockdown,getLockdowns,clearLockdowns,snapshotGuild,createBackup,listBackups,loadBackup,validateBackup,planRestore,restoreBackup,saveQuarantine,getQuarantine,releaseQuarantine};
