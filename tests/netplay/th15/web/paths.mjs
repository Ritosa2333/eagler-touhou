import {resolve} from 'node:path';

export const repo = resolve(import.meta.dirname, '../../../..');
export const root = resolve(repo, 'ports/th15-mp');
export const launcher = resolve(process.env.TH15_LAUNCHER_ROOT || resolve(repo, 'launcher'));
export const runtime = resolve(root, process.env.TH15_TEST_RUNTIME || 'build-eagler-multiplayer');
export const ordinaryRuntime = resolve(process.env.TH15_TEST_ORDINARY_RUNTIME || resolve(repo, 'ports/th15/build-eagler'));
export const buildRoot = resolve(root, 'web', process.env.TH15_OUTPUT || 'artifacts/sdl-multiplayer');
