const fs = require('node:fs');
const path = require('node:path');
const { joinVoiceChannel, getVoiceConnection, VoiceConnectionStatus, EndBehaviorType } = require('@discordjs/voice');
const db = require('./db');

const active = new Map();
const safeName = value => String(value || 'user').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'user';
const recordingsDir = () => process.env.RECORDINGS_DIR || path.join(process.cwd(), 'data', 'recordings');

function connect(guild, channel) {
  const connection = joinVoiceChannel({ channelId: channel.id, guildId: guild.id, adapterCreator: guild.voiceAdapterCreator, selfDeaf: false, selfMute: true });
  active.set(guild.id, { connection, recordings: new Map(), recordingStarted: false, startedAt: null, notice: null, textChannel: null, timer: null });
  connection.on('error', error => console.error('[voice]', guild.id, error.message));
  return connection;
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
function disconnect(guild) { stopRecording(guild).catch(() => {}); getVoiceConnection(guild.id)?.destroy(); active.delete(guild.id); }
module.exports = { connect, status, startRecording, stopRecording, stopIfEmpty, disconnect, subscribeMember, active };
