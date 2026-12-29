import {execFileSync, spawnSync} from 'node:child_process';

const sha = value => /^[a-f0-9]{40}$/.test(value) && !/^0+$/.test(value);

// A pending run may have replaced several pushes. Only successful checks of an
// ancestor with the same rules certify the changes before it.
export function integrationBase({event, branch, repo, head, before}, runs, ancestor, sameRules) {
  const previous = sha(before) && ancestor(before, head) ? before : head;
  const full = {mode: 'full', base: null, history: previous};
  if (event === 'workflow_dispatch') return full;
  let best;
  let attempted = false;
  for (const run of runs) {
    const id = run.head_sha;
    if (!sha(id) || run.head_branch !== branch || run.head_repository?.full_name !== repo ||
        !['push', 'workflow_dispatch'].includes(run.event) || run.status !== 'completed' ||
        !ancestor(id, head) || !sameRules(id)) continue;
    if (run.conclusion === 'success') {
      if (!best || ancestor(best, id)) best = id;
    } else if (id !== head && run.conclusion === 'failure') attempted = true;
  }
  if (best) return {mode: 'verified-base', base: best, history: best};
  // Still provide local feedback after a failed bootstrap. The final gate
  // remains red until a full run establishes a baseline.
  if (attempted && previous !== head) return {mode: 'provisional', base: previous, history: previous};
  return full;
}

export function branchBase(env = process.env) {
  const {GITHUB_EVENT_NAME: event, GITHUB_REF_NAME: branch, GITHUB_REPOSITORY: repo,
    GITHUB_SHA: head, EAGLER_CI_BASE: before} = env;
  const endpoint = 'repos/' + repo + '/actions/workflows/ci.yml/runs?per_page=100&branch=' + encodeURIComponent(branch);
  const runs = event === 'workflow_dispatch' ? [] :
    JSON.parse(execFileSync('gh', ['api', endpoint], {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024})).workflow_runs;
  const ancestor = (from, to) => spawnSync('git', ['merge-base', '--is-ancestor', from, to]).status === 0;
  const sameRules = from => spawnSync('git', ['diff', '--quiet', from, head, '--',
    '.github/workflows/ci.yml', '.github/workflows/native-ports.yml', 'tools/ci']).status === 0;
  return integrationBase({event, branch, repo, head, before}, runs, ancestor, sameRules);
}
