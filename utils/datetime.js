'use strict';

function formatDateTime(input = new Date(), { timeZone, locale = 'en-GB' } = {}) {
  const date = input instanceof Date && !Number.isNaN(input.getTime()) ? input : new Date();
  const base = timeZone ? { timeZone } : {};
  try {
    const dateText = new Intl.DateTimeFormat(locale, {
      ...base,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
    const timeText = new Intl.DateTimeFormat(locale, {
      ...base,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
    return { date: dateText, time: timeText };
  } catch (error) {
    return { date: date.toISOString().slice(0, 10), time: date.toISOString().slice(11, 19) };
  }
}

module.exports = { formatDateTime };
