import {ZxcvbnFactory} from '@zxcvbn-ts/core';
import {adjacencyGraphs, dictionary} from '@zxcvbn-ts/language-common';
import {passwordStrength} from '../../src/contracts/password-strength.mts';

const estimator = new ZxcvbnFactory({dictionary, graphs: adjacencyGraphs});

export function estimate(password: string, username: string, email: string) {
  return passwordStrength(estimator, password, username.trim(), email.trim().toLowerCase().split('@', 1)[0] ?? '');
}
