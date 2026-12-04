"""Automatic publication must stop at the normal test site."""

from pathlib import Path
import unittest

import yaml


ROOT = Path(__file__).resolve().parents[2]


class LauncherReleasePolicy(unittest.TestCase):
    def test_automatic_release_has_no_production_operation_or_credentials(self):
        path = ROOT / ".github/workflows/launcher-deploy.yml"
        text = path.read_text(encoding="utf-8")
        workflow = yaml.load(text, Loader=yaml.BaseLoader)
        self.assertIn("workflow_run", workflow["on"])
        self.assertNotIn("production", workflow["jobs"])
        for job in workflow["jobs"].values():
            self.assertNotEqual((job.get("environment") or {}).get("name"), "launcher-production")
        self.assertNotRegex(text, r"\bpromote\s+\$")
        stage = workflow["jobs"]["test-site"]
        self.assertEqual(stage["environment"]["name"], "launcher-test")
        scripts = "\n".join(step.get("run", "") for step in stage["steps"])
        self.assertIn('[[ "$TEST_ORIGIN" == https://test.touhouonline.com ]]', scripts)
        self.assertIn('"stage-combined $REVISION $CI_RUN"', scripts)
        self.assertIn('verify-published-runtime.mjs', scripts)
        self.assertNotIn("production", workflow["jobs"]["report"]["needs"])


if __name__ == "__main__":
    unittest.main()
