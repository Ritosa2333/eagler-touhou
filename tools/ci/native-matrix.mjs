import {appendFileSync, readFileSync} from 'node:fs';

const matrices = JSON.parse(readFileSync(new URL('./native-matrix.json', import.meta.url)));
const game = port => port.replace(/-mp$/, '');

export function nativeMatrix(games) {
  if (games === null) return matrices;
  const selected = {};
  for (const [key, rows] of Object.entries(matrices)) {
    // Prefer one runnable architecture per port. Some MP ports and th09
    // currently have a Linux install test only under emulation.
    const x64 = new Set(rows.filter(row => row.preset.endsWith('-x64')).map(row => row.port ?? row.group));
    selected[key] = [];
    for (const row of rows) {
      if (!row.preset.endsWith('-x64') && x64.has(row.port ?? row.group)) continue;
      if (row.port) {
        if (games.includes(game(row.port))) selected[key].push(row);
      } else {
        const ports = row.ports.split(' ').filter(port => games.includes(game(port)));
        if (ports.length) selected[key].push({...row, ports: ports.join(' ')});
      }
    }
  }
  return selected;
}

if (import.meta.main) {
  const games = process.env.GAMES ? JSON.parse(process.env.GAMES) : null;
  const rows = nativeMatrix(games);
  const selected = new Set();
  for (const [key, include] of Object.entries(rows)) {
    appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + JSON.stringify(include) + '\n');
    for (const row of include) for (const port of (row.port ?? row.ports).split(' ')) selected.add(game(port));
  }
  const missing = JSON.parse(process.env.REQUESTED || '[]').filter(id => !selected.has(id));
  if (missing.length) {
    const notice = 'No registered Linux/Windows matrix entry for: ' + missing.join(', ');
    console.log('::notice::' + notice);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, notice + '\n');
  }
}
