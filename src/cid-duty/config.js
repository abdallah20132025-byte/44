'use strict';

const path = require('node:path');

const rootDir = path.join(__dirname, '..', '..');

require('dotenv').config({ path: path.join(rootDir, '.env') });

function readString(name) {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

const configuredDataFile = readString('CID_DUTY_DATA_FILE');

const config = {
  rootDir,
  dataFile: configuredDataFile
    ? path.resolve(rootDir, configuredDataFile)
    : path.join(rootDir, 'data', 'cid-duty.json'),
  guildId: '1587856040127369400',
  dateLocale: readString('CID_DUTY_DATE_LOCALE') || 'en-GB',
};

module.exports = { config };
