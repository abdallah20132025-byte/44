'use strict';

function truncate(value, max) {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}

function memberMention(user) {
  return user?.id ? `<@${user.id}>` : '—';
}

function userName(user) {
  return truncate(user?.username ?? user?.tag ?? '—', 100);
}

function unitCode(unit) {
  return unit ? `\`${truncate(unit, 100)}\`` : '—';
}

module.exports = { truncate, memberMention, userName, unitCode };
