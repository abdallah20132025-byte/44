'use strict';

const setupUnit = require('./setupUnit');
const unitGrant = require('./unitGrant');

function loadCommands() {
  return [setupUnit, unitGrant];
}

module.exports = { loadCommands };
