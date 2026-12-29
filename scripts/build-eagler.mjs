import {resolve} from 'node:path';
import {buildTh05Runtime} from '../../../tools/build/th05-runtime.mjs';

export const multiplayer = {
  units: ['NetplayCore.cpp', 'NetplayProtocol.cpp', 'RollbackJournal.cpp'].map(name => 'core/netplay/' + name),
  checks: ['scripts/generate-player-art.py'],
  resources: ['resources/player-art/source.json'],
  exports: [
    'th05_spectator_serial', 'th05_spectator_state', 'th05_spectator_size', 'th05_spectator_load',
    'th05_net_reset', 'th05_net_input', 'th05_net_advance', 'th05_net_confirmed', 'th05_net_stat', 'th05_net_hash', 'th05_net_close',
  ],
  coop: [
    'th05_coop_start_stock', 'th05_coop_start_rules', 'th05_coop_display', 'th05_coop_room', 'th05_coop_checksum',
    'th05_coop_draw', 'th05_coop_start', 'th05_coop_input', 'th05_coop_value', 'th05_coop_finished', 'th05_sample_buttons',
  ],
};

if (import.meta.main) await buildTh05Runtime(resolve(import.meta.dirname, '..'), multiplayer);
