'use strict';

const { config } = require('../config');
const { formatDateTime } = require('./datetime');

function resolvePath(object, path) {
  return path
    .split('.')
    .reduce((current, part) => (current && typeof current === 'object' ? current[part] : undefined), object);
}

function applyPlaceholders(template, context = {}) {
  if (typeof template !== 'string' || !template) return '';
  return template.replace(/\{([a-zA-Z0-9_.]+)\}/g, (match, key) => {
    const value = resolvePath(context, key);
    if (value === undefined || value === null) return match;
    if (typeof value === 'object') {
      if (key === 'answers' && typeof context.answers?.text === 'string') return context.answers.text;
      return match;
    }
    return String(value);
  });
}

function buildPlaceholderContext({
  guild,
  user,
  admin,
  unit,
  reason,
  request,
  guildConfig,
  date = new Date(),
} = {}) {
  const { date: dateText, time } = formatDateTime(date, {
    timeZone: guildConfig?.timezone,
    locale: config.dateLocale,
  });

  const answerMap = {};
  const lines = [];
  const questions = Array.isArray(request?.questions) ? request.questions : [];
  for (const question of questions) {
    if (!question || typeof question !== 'object' || !question.key) continue;
    const answer = request?.answers?.[question.key] ?? '';
    answerMap[question.key] = answer;
    lines.push(`**${question.label ?? ''}:** ${answer}`);
  }
  const answersText = lines.join('\n');

  return {
    user: user ? `<@${user.id}>` : '',
    userName: user?.username ?? '',
    userId: user?.id ?? '',
    userTag: user?.tag ?? '',
    unit: unit ?? '',
    admin: admin ? `<@${admin.id}>` : '',
    adminName: admin?.username ?? '',
    adminId: admin?.id ?? '',
    date: dateText,
    time,
    server: guild?.name ?? '',
    reason: reason ?? '',
    requestId: request?.id ?? '',
    status: request?.status ?? '',
    answers: { text: answersText, ...answerMap },
  };
}

module.exports = { applyPlaceholders, buildPlaceholderContext };
