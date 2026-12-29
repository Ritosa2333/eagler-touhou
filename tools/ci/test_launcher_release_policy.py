"""Automatic publication must stop at the normal test site."""

from pathlib import Path
import json
import os
import shlex
import tempfile
import re
import shutil
import subprocess
import unittest

import yaml


ROOT = Path(__file__).resolve().parents[2]


class LauncherReleasePolicy(unittest.TestCase):
    def workflow(self):
        return yaml.load((ROOT / ".github/workflows/launcher-deploy.yml").read_text(encoding="utf-8"), Loader=yaml.BaseLoader)

    def test_release_and_ci_build_the_frontend_with_the_developer_selection(self):
        ci = yaml.load((ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8"), Loader=yaml.BaseLoader)
        expected = subprocess.check_output(["node", "tools/workspace.mjs", "paths", "frontend"], cwd=ROOT,
                                           text=True, env={k: v for k, v in os.environ.items() if k != "GITHUB_OUTPUT"})
        for workflow, job in ((ci, "scope"), (self.workflow(), "plan")):
            jobs = workflow["jobs"]
            checkout = next(step for step in jobs["frontend"]["steps"] if step.get("uses", "").startswith("actions/checkout@"))
            source = next(step for step in jobs[job]["steps"] if step.get("id") == "frontend_paths")
            with self.subTest(job=job), tempfile.TemporaryDirectory() as work:
                self.assertEqual(checkout["with"]["sparse-checkout"], "${{ needs." + job + ".outputs.frontend_paths }}")
                self.assertEqual(jobs[job]["outputs"]["frontend_paths"], "${{ steps.frontend_paths.outputs.paths }}")
                output = Path(work) / "outputs"
                subprocess.run(shlex.split(source["run"]), check=True, cwd=ROOT, capture_output=True,
                               env={**os.environ, "GITHUB_OUTPUT": str(output)})
                lines = output.read_text(encoding="utf-8").splitlines()
                values = {}
                while lines:
                    name, end = lines[0].split("<<")
                    stop = lines.index(end)
                    values[name] = lines[1:stop]
                    lines = lines[stop + 1:]
                self.assertEqual(values["paths"], expected.splitlines())
                if job == "plan":
                    plan = next(step for step in jobs[job]["steps"] if step.get("id") == "plan")
                    self.assertEqual(plan["env"]["PUBLISHED_DOCS"], "${{ steps.frontend_paths.outputs.published_docs }}")
                    published = tuple(values["published_docs"])
                    self.assertTrue("docs/play/multiplayer.md".startswith(published))
                    self.assertTrue("docs/dev/self-host/SELF-HOSTING.md".startswith(published))
                    self.assertFalse("docs/design/runtime.md".startswith(published))

    def test_first_publication_requires_import_identity_or_selected_hosted_metadata(self):
        jq = shutil.which("jq")
        if not jq:
            self.skipTest("jq is required to execute the publication scope filter")
        step = next(step for step in self.workflow()["jobs"]["plan"]["steps"] if step.get("id") == "plan")
        expression = re.search(r'''if ! jq -e --arg hosted "[^"]+" '([^']+)' ''', step["run"])[1]
        def accepted(hosted='', **overrides):
            update = dict(game="th143", rebuild=True, resources=False, newGame=True, managedImport=True, testOnly=True)
            update.update(overrides)
            return subprocess.run([jq, "-e", "--arg", "hosted", hosted, expression], input=json.dumps(dict(removedGames=[], updates=[update])),
                                  text=True, capture_output=True).returncode == 0
        self.assertTrue(accepted())
        self.assertTrue(accepted(game="th03", newGame=False, managedImport=False))
        self.assertTrue(accepted(game="th02", newGame=False, managedImport=False, resources=True))
        self.assertFalse(accepted(game="th03", newGame=False, managedImport=False, resources=True))
        for invalid in [dict(resources=True), dict(managedImport=False), dict(testOnly=False), dict(rebuild=False)]:
            with self.subTest(invalid=invalid):
                self.assertFalse(accepted(**invalid))
        hosted = dict(game='thsss', resources=True, managedImport=False)
        self.assertTrue(accepted(hosted='thsss', **hosted))
        self.assertFalse(accepted(**hosted))
        self.assertFalse(accepted(hosted='th03', **hosted))
        self.assertFalse(accepted(hosted='thsss', testOnly=False, **hosted))

    def test_runtime_checkout_contains_native_test_dependencies(self):
        checkout = next(step for step in self.workflow()["jobs"]["runtime"]["steps"]
                        if step.get("uses", "").startswith("actions/checkout@"))
        paths = [ROOT / path.strip().replace("${{ matrix.game }}", "th03")
                 for path in checkout["with"]["sparse-checkout"].splitlines() if path.strip()]
        for source in (ROOT / "tools/ports/th03-native-probe").glob("*.cjs"):
            for name in re.findall(r'''(?:import|require)\(["'](\.{1,2}/[^"']+)["']\)''', source.read_text(encoding="utf-8")):
                dependency = (source.parent / name).resolve()
                with self.subTest(source=source.name, dependency=name):
                    self.assertTrue(any(dependency.is_relative_to(path) for path in paths),
                                    f"Runtime checkout omits native test dependency: {dependency.relative_to(ROOT)}")

    def test_every_bash_step_parses_before_a_cloud_build_is_started(self):
        bash = shutil.which("bash")
        if not bash:
            self.skipTest("Bash is required for workflow syntax validation")
        for name, job in self.workflow()["jobs"].items():
            for step in job["steps"]:
                if "run" in step and step.get("shell", "bash").startswith("bash"):
                    with self.subTest(job=name, step=step.get("name", step.get("id"))):
                        parsed = subprocess.run([bash, "-n"], input=step["run"], text=True, capture_output=True)
                        self.assertEqual(parsed.returncode, 0, parsed.stderr)

    def test_benchmarks_cannot_publish_and_deployment_is_not_cancelled_by_builds(self):
        workflow = self.workflow()
        self.assertIn("single", workflow["on"]["workflow_dispatch"]["inputs"]["benchmark"]["options"])
        jobs = workflow["jobs"]
        self.assertIn("inputs.benchmark == 'none'", jobs["frontend"]["if"])
        self.assertIn("needs.frontend.result == 'success'", jobs["candidate"]["if"])
        self.assertIn("needs.candidate.result == 'success'", jobs["test-site"]["if"])
        self.assertNotIn("concurrency", workflow)
        self.assertEqual(jobs["test-site"]["concurrency"]["cancel-in-progress"], "false")
        self.assertEqual(jobs["runtime"]["concurrency"]["cancel-in-progress"], "true")
        for step in jobs["runtime"]["steps"]:
            if step.get("uses") == "actions/cache@v4":
                self.assertIn("inputs.benchmark == 'none'", step["if"])
        for step in jobs["test-site"]["steps"][1:]:
            self.assertIn("steps.fresh.outputs.current == 'true'", step["if"])

    def test_no_op_requires_the_verified_revision_and_actual_production_base(self):
        plan = self.workflow()["jobs"]["plan"]
        self.assertEqual(plan["environment"], {"name": "launcher-test", "deployment": "false"})
        probe = next(step for step in plan["steps"] if step.get("id") == "current")
        self.assertIn("inputs.hosted_game == ''", probe['if'])
        self.assertIn("inputs.import_game == ''", probe['if'])
        for required in ('.revision == $revision', '.mode == "combined-stage"', '.productionBase == .production.releaseId'):
            self.assertIn(required, probe["run"])
        for step in plan["steps"]:
            if step.get("uses") in ("actions/checkout@v4", "actions/setup-node@v4") or step.get("id") == "plan":
                self.assertIn("steps.current.outputs.unchanged != 'true'", step["if"])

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
