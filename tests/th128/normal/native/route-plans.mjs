import assert from 'node:assert/strict';

const intMin = -2147483648;
const intMax = 2147483647;
const basis = {
  startZero: '4273ac;4273df;4273ee;4273ff;427403;42740f',
  startNonzero: '4273ac;4273ee;4273f4;4273da;427403;42740f',
  // Negative progress is a C++ edge case. The original route probe covers 0, 1 and 2.
  signedGate: 'C++ negative odd progress has remainder -1',
  gateParity: '4273c2;4273d5;4273da;4273ff;427403;42740f',
  second: '4273ff;427403;42740f',
  terminal: '424695/4245d4 settlement owner; 4273a0 terminal excluded',
  invalid: 'scope guard; unsupported id',
};
const cases = [
  {input: [1, 0, 0, 0], expected: 'plan 2 0 0 0x4b1a80', basis: basis.startZero},
  {input: [2, 0, 0, 0], expected: 'plan 3 0 0 0x4b1aa8', basis: basis.second},
  {input: [1, 0, 0, 1], expected: 'plan 4 1 1 0x4b1ad0', basis: basis.startNonzero},
  {input: [4, 1, 0, 0], expected: 'plan 5 1 0 0x4b1af8', basis: basis.second},
  {input: [6, 0, 0, 0], expected: 'plan 7 0 0 0x4b1b48', basis: basis.startZero},
  {input: [7, 0, 0, 0], expected: 'plan 8 0 0 0x4b1b70', basis: basis.second},
  {input: [6, 0, 0, -1], expected: 'plan 9 1 1 0x4b1b98', basis: basis.startNonzero},
  {input: [9, 1, 0, 0], expected: 'plan 10 1 0 0x4b1bc0', basis: basis.second},
  {input: [11, 0, 0, 0], expected: 'plan 12 0 0 0x4b1c10', basis: basis.startZero},
  {input: [12, 0, 0, 0], expected: 'plan 13 0 0 0x4b1c38', basis: basis.second},
  {input: [11, 0, 0, 1], expected: 'plan 14 1 1 0x4b1c60', basis: basis.startNonzero},
  {input: [14, 1, 0, 0], expected: 'plan 15 1 0 0x4b1c88', basis: basis.second},
  {input: [1, 0, 1, 0], expected: 'plan 2 0 0 0x4b1a80', basis: basis.gateParity},
  {input: [1, 1, 1, 0], expected: 'plan 4 1 0 0x4b1ad0', basis: basis.gateParity},
  {input: [6, 2, 7, 0], expected: 'plan 7 2 0 0x4b1b48', basis: basis.gateParity},
  {input: [6, -1, 1, 0], expected: 'plan 7 -1 0 0x4b1b48', basis: basis.signedGate},
  {input: [11, -3, 1, 0], expected: 'plan 12 -3 0 0x4b1c10', basis: basis.signedGate},
  {input: [11, intMax, 1, 0], expected: 'plan 14 2147483647 0 0x4b1c60', basis: basis.gateParity},
  {input: [1, intMin, 1, 0], expected: 'plan 2 -2147483648 0 0x4b1a80', basis: basis.gateParity},
  {input: [1, 0, 0, -7], expected: 'plan 4 1 1 0x4b1ad0', basis: basis.startNonzero},
  {input: [1, -1, 0, -1], expected: 'plan 4 0 1 0x4b1ad0', basis: basis.startNonzero},
  {input: [1, intMax, 0, 1], expected: 'plan 4 -2147483648 1 0x4b1ad0', basis: basis.startNonzero},
  {input: [6, intMax, 0, 0], expected: 'plan 7 2147483647 0 0x4b1b48', basis: basis.startZero},
  {input: [11, intMin, 0, 1], expected: 'plan 14 -2147483647 1 0x4b1c60', basis: basis.startNonzero},
  {input: [2, intMax, 5, 9], expected: 'plan 3 2147483647 0 0x4b1aa8', basis: basis.second},
  {input: [14, intMin, -1, -1], expected: 'plan 15 -2147483648 0 0x4b1c88', basis: basis.second},
  {input: [3, 0, 0, 0], expected: 'none', basis: basis.terminal},
  {input: [5, 0, 0, 0], expected: 'none', basis: basis.terminal},
  {input: [8, 0, 0, 0], expected: 'none', basis: basis.terminal},
  {input: [10, 0, 0, 0], expected: 'none', basis: basis.terminal},
  {input: [13, 0, 0, 0], expected: 'none', basis: basis.terminal},
  {input: [15, 0, 0, 0], expected: 'none', basis: basis.terminal},
  {input: [16, 0, 0, 0], expected: 'none', basis: basis.terminal},
  {input: [0, 0, 0, 0], expected: 'none', basis: basis.invalid},
  {input: [-1, 0, 0, 0], expected: 'none', basis: basis.invalid},
  {input: [17, 0, 0, 0], expected: 'none', basis: basis.invalid},
  {input: [99, 0, 0, 0], expected: 'none', basis: basis.invalid},
];

export function checkPlans(run) {
  const input = cases.map(item => `PLAN ${item.input.join(' ')}`);
  const expected = cases.map(item => item.expected);
  const actual = run(input.join('\n') + '\n').trim().split(/\r?\n/);
  assert.equal(actual.length, expected.length, actual.join('\n'));
  expected.forEach((want, index) => {
    assert.equal(actual[index], want,
      `${cases[index].basis} input ${cases[index].input.join(' ')}`);
  });
}
