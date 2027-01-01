'use strict';

function log(level, message, error) {
  const prefix = `[cid-duty] ${message}`;
  if (level === 'error') console.error(prefix, error ?? '');
  else if (level === 'warn') console.warn(prefix, error ?? '');
  else console.log(prefix);
}

const logger = {
  info: (message) => log('info', message),
  warn: (message, error) => log('warn', message, error),
  error: (message, error) => log('error', message, error),
};

module.exports = { logger };
