'use strict';

function safeMilliseconds(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function totalSeconds(ms) {
  return Math.max(0, Math.floor(safeMilliseconds(ms) / 1000));
}

function formatDuration(ms) {
  const seconds = totalSeconds(ms);
  if (seconds < 60) return 'أقل من دقيقة';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours} ساعة و ${minutes} دقيقة`;
  return `${minutes} دقيقة`;
}

function formatExactDuration(ms) {
  const seconds = totalSeconds(ms);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return `${hours} ساعة، ${minutes} دقيقة، ${remainder} ثانية`;
}

function discordTimestamp(ms, style = 'F') {
  const seconds = Math.floor(safeMilliseconds(ms) / 1000);
  return `<t:${seconds}:${style}>`;
}

function isoSeconds(ms) {
  return new Date(safeMilliseconds(ms)).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

module.exports = { formatDuration, formatExactDuration, discordTimestamp, isoSeconds, totalSeconds };
