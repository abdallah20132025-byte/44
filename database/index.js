'use strict';

const { config } = require('../config');
const { JsonStore } = require('./store');

const store = new JsonStore(config.dataFile);

module.exports = { store };
