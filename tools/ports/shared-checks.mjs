import {readFileSync} from 'node:fs';
import {targets} from './inputs.mjs';

const {gates} = JSON.parse(readFileSync(new URL('./shared-checks.json', import.meta.url), 'utf8'));

function applies(gate, {game, variant}) {
  return !gate.excludeGames?.includes(game) && (!gate.games || gate.games.includes(game)) &&
    (!gate.variants || gate.variants.includes(variant));
}

export function checkRuns(selected) {
  const runs = [];
  for (const gate of gates) {
    const matches = selected.filter(target => applies(gate, target));
    const groups = Map.groupBy(matches, target => {
      switch (gate.scope) {
        case 'launcher': return 'launcher';
        case 'directory': return target.directory;
        case 'target': return target;
        default: throw new Error('Unknown check scope for ' + gate.id);
      }
    });
    for (const group of groups.values()) {
      const {game, variant} = group[0];
      const mode = group.length === 1 ? variant : 'both';
      const label = gate.scope === 'launcher' ? gate.id : [gate.id, game, mode].join('-');
      const env = {
        EAGLER_PORT_CHECK_GAMES: JSON.stringify([...new Set(group.map(target => target.game))]),
        EAGLER_PORT_CHECK_VARIANT: mode,
      };
      runs.push({gate, targets: group, label, env});
    }
  }
  return runs;
}

export function workspaceRuns() {
  return checkRuns(targets()).filter(({gate}) => gate.project === 'workspace');
}

export function selectedSources(id, env = process.env) {
  const gate = gates.find(item => item.id === id);
  if (!gate) throw new Error('Unknown source check ' + id);
  const games = JSON.parse(env.EAGLER_PORT_CHECK_GAMES ?? 'null');
  if (env.EAGLER_PORT_CHECK_GAMES !== undefined && !Array.isArray(games))
    throw new Error('Expected a list of games for ' + id);
  const sources = targets({variant: env.EAGLER_PORT_CHECK_VARIANT})
    .filter(target => applies(gate, target) && (!games || games.includes(target.game)));
  if (!sources.length) throw new Error('No applicable source for ' + id);
  return sources;
}

export function selectedDirectories(id, env) {
  const groups = Map.groupBy(selectedSources(id, env), target => target.directory);
  return Array.from(groups, ([directory, [target]]) => ({directory, game: target.game}));
}
