import assert from 'node:assert/strict';
import {runWithReport} from '../testing/cli-report.mjs';
import {resultCoverage} from './runtime-targets.mjs';

// Register the selection before reading private inputs or launching a browser.
// A failure in either step still needs to identify every outstanding case.
export function runBrowserReport({output, schema, rows = 'targets', identify}, operation) {
  return runWithReport({output, schema}, async (report, save) => {
    report[rows] = [];
    const measure = () => {
      const ids = report.requiredCases ?? report.requiredTargets;
      if (ids) report.coverage = resultCoverage(ids, report[rows], identify);
    };
    try {
      await operation(report, () => {measure(); return save();});
    } finally {
      measure();
    }
    assert.ok(report.coverage, 'Missing required browser cases');
    report.passed = report.coverage.complete;
    if (!report.passed) report.failure = 'Incomplete browser checks: ' + JSON.stringify(report.coverage);
  });
}
