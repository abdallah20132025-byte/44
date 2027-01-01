'use strict';

const setupDuty = require('./setupDuty');
const roster = require('./roster');

const commands = [setupDuty, roster];

module.exports = { commands, loadCommands: () => commands };
