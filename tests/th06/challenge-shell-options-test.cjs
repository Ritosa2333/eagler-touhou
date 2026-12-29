const test = require('node:test');
const checkChallenge = require('../netplay/callback-challenge.cjs');

test('th06 challenge loadout normalization', () => checkChallenge('th06'));
