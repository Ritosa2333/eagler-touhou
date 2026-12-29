import {appendFileSync} from 'node:fs';

export function verifyResults(results) {
  const {mode, required} = results.scope.outputs;
  const planned = new Set(['scope', 'source-history', 'source-publication', ...JSON.parse(required)]);
  for (const job of planned) {
    if (results[job]?.result !== 'success') throw new Error('Missing or unsuccessful check: ' + job);
  }
  for (const [job, {result}] of Object.entries(results)) {
    if (!['success', 'skipped'].includes(result)) throw new Error(job + ': ' + result);
  }
  if (mode === 'provisional') throw new Error('No passing baseline. Run CI manually on this branch to verify all checks.');
}

if (import.meta.main) {
  const results = JSON.parse(process.env.RESULTS);
  const report = Object.entries(results).map(([job, data]) => '| ' + job + ' | ' + data.result + ' |');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['| Job | Result |', '| --- | --- |', ...report].join('\n') + '\n');
  verifyResults(results);
}
