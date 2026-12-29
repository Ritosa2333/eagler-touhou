const test = require('node:test');
const checkChallenge = require('../netplay/callback-challenge.cjs');

test('th07 challenge loadout normalization', () => checkChallenge('th07'));
