const fs = require('node:fs');
const path = require('node:path');
const { joinVoiceChannel, getVoiceConnection, VoiceConnectionStatus, EndBehaviorType } = require('@discordjs/voice');
const db = require('./db');

const active = new Map();
const safeName = value => String(value || 'user').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'user';
const recordingsDir = () => process.env.RECORDINGS_DIR || path.join(process.cwd(), 'data', 'recordings');

function connect(guild, channel) {
  const previousItem = active.get(guild.id);
  if (previousItem?.reconnectTimer) clearTimeout(previousItem.reconnectTimer);
  if (previousItem) previousItem.persistent = false;
  const previous = getVoiceConnection(guild.id);
  if (previous) previous.destroy();
  const connection = joinVoiceChannel({ channelId: channel.id, guildId: guild.id, adapterCreator: guild.voiceAdapterCreator, selfDeaf: false, selfMute: true });
  const persistent = Boolean(db.getVoiceStay(guild.id)?.channel_id === channel.id);
  const item = { connection, channelId: channel.id, persistent, recordings: new Map(), recordingStarted: false, startedAt: null, notice: null, textChannel: null, timer: null, reconnectTimer: null };
  active.set(guild.id, item);
  connection.on('error', error => console.error('[voice]', guild.id, error.message));
  connection.on('stateChange', (_oldState, newState) => {
    if (item.persistent && newState.status === VoiceConnectionStatus.Disconnected) scheduleReconnect(guild);
  });
  return connection;
}
function scheduleReconnect(guild) {
  const item = active.get(guild.id);
  if (!item?.persistent || item.reconnectTimer) return;
  item.reconnectTimer = setTimeout(() => {
    item.reconnectTimer = null;
    const channel = guild.channels.cache.get(item.channelId);
    if (channel?.isVoiceBased() && db.getVoiceStay(guild.id)?.channel_id === channel.id) connect(guild, channel);
  }, 5000);
  item.reconnectTimer.unref?.();
}
function reconnectPersistent(guild) {
  const stay = db.getVoiceStay(guild.id);
  const channel = stay && guild.channels.cache.get(stay.channel_id);
  if (!channel?.isVoiceBased()) return false;
  const current = guild.members.me?.voice?.channelId;
  if (current === channel.id && getVoiceConnection(guild.id)) return true;
  connect(guild, channel);
  return true;
}
function status(guild) {
  const connection = getVoiceConnection(guild.id);
  const member = guild.members.me;
  return { connected: Boolean(connection), channel: member?.voice?.channel?.name || null, ready: connection?.state.status === VoiceConnectionStatus.Ready, selfDeaf: Boolean(member?.voice?.selfDeaf), selfMute: Boolean(member?.voice?.selfMute), recording: Boolean(active.get(guild.id)?.recordingStarted) };
}
async function subscribeMember(guild, member) {
  const item = active.get(guild.id), channel = guild.members.me?.voice?.channel;
  if (!item?.recordingStarted || !member || member.user.bot || !db.hasVoiceConsent(guild.id, member.id) || !channel || member.voice?.channelId !== channel.id || item.recordings.has(member.id)) return false;
  fs.mkdirSync(recordingsDir(), { recursive: true, mode: 0o700 });
  const stream = item.connection.receiver.subscribe(member.id, { end: { behavior: EndBehaviorType.AfterSilence, duration: 1000 } });
  const file = path.join(recordingsDir(), `${guild.id}-${safeName(member.user.username)}-${item.startedAt}.opus`);
  const output = fs.createWriteStream(file, { mode: 0o600 });
  stream.on('error', () => output.destroy());
  stream.pipe(output);
  item.recordings.set(member.id, { stream, output, file });
  return true;
}
async function startRecording(guild, textChannel) {
  const item = active.get(guild.id), voiceChannel = guild.members.me?.voice?.channel;
  if (!item?.connection || !voiceChannel) throw new Error('البوت غير متصل بروم صوتي.');
  if (item.recordingStarted) throw new Error('التسجيل يعمل بالفعل.');
  const missing = voiceChannel.members.filter(m => !m.user.bot && !db.hasVoiceConsent(guild.id, m.id));
  if (missing.size) throw new Error(`لا توجد موافقة من: ${missing.map(m => m.user.username).join(', ')}`);
  fs.mkdirSync(recordingsDir(), { recursive: true, mode: 0o700 });
  item.recordingStarted = true; item.startedAt = Date.now(); item.textChannel = textChannel;
  item.notice = await textChannel.send(`🔴 **التسجيل الصوتي بدأ** في <#${voiceChannel.id}>. البوت مكتوم في الإرسال (self-mute=true) وغير مكتوم في الاستقبال (self-deaf=false). يتم تسجيل الأعضاء الذين وافقوا فقط.`);
  db.startVoiceSession(guild.id, textChannel.id, item.notice.id);
  for (const member of voiceChannel.members.values()) await subscribeMember(guild, member);
  return item.notice;
}
async function stopRecording(guild) {
  const item = active.get(guild.id); if (!item) return false;
  if (item.timer) clearTimeout(item.timer);
  item.recordingStarted = false;
  for (const rec of item.recordings.values()) rec.stream.destroy();
  item.recordings.clear();
  const notice = item.notice;
  item.notice = null;
  db.stopVoiceSession(guild.id);
  if (notice) await notice.delete().catch(() => {});
  return true;
}
async function stopIfEmpty(guild) {
  const channel = guild.members.me?.voice?.channel;
  if (channel && channel.members.filter(m => !m.user.bot).size === 0) await stopRecording(guild);
}
function disconnect(guild) { const item=active.get(guild.id); if(item?.reconnectTimer) clearTimeout(item.reconnectTimer); stopRecording(guild).catch(() => {}); getVoiceConnection(guild.id)?.destroy(); active.delete(guild.id); }
function cleanupRecordings(retentionDays = Number(process.env.RECORDINGS_RETENTION_DAYS || 30)) {
  const days = Math.max(1, Math.min(3650, Number(retentionDays) || 30));
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const dir = recordingsDir();
  if (!fs.existsSync(dir)) return { scanned: 0, deleted: 0 };
  let scanned = 0, deleted = 0;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    let stat; try { stat = fs.statSync(file); } catch { continue; }
    if (!stat.isFile()) continue;
    scanned++;
    if (stat.mtimeMs < cutoff) { try { fs.unlinkSync(file); deleted++; } catch (e) { console.warn('[voice] cleanup failed', file, e.message); } }
  }
  return { scanned, deleted, retentionDays: days };
}
module.exports = { connect, reconnectPersistent, status, startRecording, stopRecording, stopIfEmpty, disconnect, subscribeMember, cleanupRecordings, active };
