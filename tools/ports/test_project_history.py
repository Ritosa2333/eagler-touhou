import importlib.util
import json
import os
import pathlib
import subprocess
import tempfile
import unittest

if __package__:
    from .git_fixture import GitFixtureTestCase
else:
    from git_fixture import GitFixtureTestCase

spec = importlib.util.spec_from_file_location("project_history", pathlib.Path(__file__).with_name("project-history.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ProjectionTests(GitFixtureTestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="eagler-projection-test-")
        self.repository = pathlib.Path(self.temporary.name)
        self.run_git("init", "-q", "-b", "main")
        self.run_git("config", "user.name", "Test")
        self.run_git("config", "user.email", "test@example.invalid")
        self.reader = module.Git(self.repository)
        self.addCleanup(self.temporary.cleanup)
        self.addCleanup(self.reader.close)
        self.base_files = {"value.txt": "start\nmid\nend\n"}
        self.base = self.commit(self.base_files, [], "base")
        normal_files = {**self.base_files, "normal.txt": "normal feature\n"}
        mp_files = {**self.base_files, "mp.txt": "MP session\n", "名称.txt": "多人专属文件\n"}
        self.normal = self.commit(normal_files, [self.base], "normal")
        self.mp = self.commit(mp_files, [self.base], "multiplayer")
        self.launcher = self.commit({"launcher.txt": "launcher\n"}, [], "launcher")
        files = {"launcher.txt": "launcher\n", **{"runtimes/th10/" + path: value for path, value in normal_files.items()}}
        normal_import = self.commit(files, [self.launcher, self.normal], "import normal")
        files.update({"runtimes/th10-mp/" + path: value for path, value in mp_files.items()})
        mp_import = self.commit(files, [normal_import, self.mp], "import multiplayer")
        imports = {"imports": [
            {"target": "runtimes/th10", "head": self.normal, "importCommit": normal_import},
            {"target": "runtimes/th10-mp", "head": self.mp, "importCommit": mp_import},
        ]}
        moves = {"sources": [{"target": "ports/th10", "head": self.normal}, {"target": "ports/th10-mp", "head": self.mp}]}
        self.files = {path.replace("runtimes/", "ports/"): value for path, value in files.items()}
        self.files.update({
            "docs/migration/import-sources.json": json.dumps(imports),
            "docs/migration/move-sources-20261018.json": json.dumps(moves),
            "tools/ports/workspace.json": json.dumps({"repositories": {"th10": "ports/th10", "th10mp": "ports/th10-mp"}}),
        })
        self.migration = self.commit(self.files, [mp_import], "move directories")
        self.files["ports/th10/value.txt"] = "start\nbig\nend\n"
        self.files["ports/th10-mp/value.txt"] = "start\nbig\nend\n"
        self.files["launcher.txt"] = "global launcher change\n"
        self.files["common/shared.txt"] = "shared runtime change\n"
        self.global_change = self.commit(self.files, [self.migration], "change every directory")
        self.run_git("update-ref", "refs/heads/main", self.global_change)

    def run_git(self, *args, data=None, env=None):
        return subprocess.check_output(["git", "-C", str(self.repository), *args], input=data, env=env)

    def tree(self, files):
        children = {}
        for path, value in files.items():
            first, separator, rest = path.partition("/")
            if separator:
                children.setdefault(first, {})[rest] = value
            else:
                children[first] = value
        entries = []
        for name, value in children.items():
            if isinstance(value, dict):
                mode, kind, identity = "040000", "tree", self.tree(value)
            else:
                identity = self.run_git("hash-object", "-w", "--stdin", data=value.encode() if isinstance(value, str) else value).decode().strip()
                mode, kind = "100644", "blob"
            entries.append(f"{mode} {kind} {identity}\t{name}\n")
        return self.run_git("mktree", data="".join(entries).encode()).decode().strip()

    def commit(self, files, parents, message, env=None):
        tree = self.tree(files)
        return self.run_git("commit-tree", tree, *[arg for parent in parents for arg in ("-p", parent)],
                            data=(message + "\n").encode(), env=env).decode().strip()

    def project(self, head="HEAD", write=False):
        return module.project(self.reader, head, "th10", write)

    def test_projection_rejects_misdirected_multiplayer_prefix_before_creating_refs(self):
        for prefix in ("", "ports/th10", "ports/th11-mp", "ports/th10/child"):
            with self.subTest(prefix=prefix):
                self.files["tools/ports/workspace.json"] = json.dumps({
                    "repositories": {"th10": "ports/th10", "th10mp": prefix}})
                head = self.commit(self.files, [self.global_change], "change pairing")
                with self.assertRaisesRegex(RuntimeError, "separate normal"):
                    self.project(head, write=True)
                self.assertEqual(self.run_git("for-each-ref", "refs/heads/port-history"), b"")

    def test_original_ancestry_and_global_changes_remain_separate(self):
        first = self.project()
        a, b = (first["results"][title] for title in ("th10", "th10mp"))
        self.assertEqual(first["mergeBases"], [self.base])
        self.assertTrue(self.reader.ancestor(self.normal, a["head"]))
        self.assertTrue(self.reader.ancestor(self.mp, b["head"]))
        self.assertFalse(self.reader.ancestor(self.mp, a["head"]))
        self.assertFalse(self.reader.ancestor(self.launcher, a["head"]))
        for result in (a, b):
            self.assertTrue(result["treeMatches"])
            self.assertIn(self.global_change, [entry["source"] for entry in result["mapping"]])
        self.assertNotEqual(a["head"], b["head"])
        self.assertEqual(self.project()["results"], first["results"])

    def test_projection_does_not_copy_monorepo_subtree_control_records(self):
        self.files["ports/th10/value.txt"] = "a later source change\n"
        message = ("同步th12子树\n\ngit-subtree-dir: ports/th12\n"
                   "git-subtree-mainline: " + self.migration + "\n"
                   "git-subtree-split: " + self.normal + "\n\n"
                   "Monorepo-Source: " + self.base + "\nSource-Prefix: ports/old\n")
        tagged = self.commit(self.files, [self.global_change], message)
        report = self.project(tagged)
        projected = report["results"]["th10"]["head"]
        body = self.run_git("show", "-s", "--format=%B", projected).decode()
        self.assertNotIn("git-subtree-", body)
        self.assertNotIn(self.base, body)
        self.assertEqual(body.count("Monorepo-Source:"), 1)
        self.assertIn("Monorepo-Source: " + tagged, body)
        self.assertIn("Source-Prefix: ports/th10", body)
        self.assertTrue(self.reader.ancestor(self.normal, projected))
        self.assertEqual(self.run_git("rev-parse", projected + "^{tree}"),
                         self.run_git("rev-parse", tagged + ":ports/th10"))

    def test_rewritten_foreign_writeback_requires_matching_parent_tree(self):
        nested = {"runtimes/th10/value.txt": "foreign source\n"}
        obsolete = "0" * 40  # The original split is missing in a fresh clone.
        actual = self.commit(nested, [], "rewritten split")
        message = ("sync foreign port\n\ngit-subtree-dir: ports/th14-mp\n"
                   "git-subtree-split: " + obsolete + "\nPort-History-Writeback: 1")
        files = {**self.files, **{"ports/th14-mp/" + k: v for k, v in nested.items()}}
        merged = self.commit(files, [self.global_change, actual], message)
        self.assertEqual(self.project(merged)["results"], self.project(self.global_change)["results"])
        files["ports/th14-mp/other.txt"] = "unexpected\n"
        mismatch = self.commit(files, [self.global_change, actual], message)
        with self.assertRaisesRegex(RuntimeError, "Unanchored directory history"):
            self.project(mismatch)

    def test_rewritten_subtree_join_without_writeback_marker(self):
        nested = {"runtimes/th10/value.txt": "other port\n"}
        actual = self.commit(nested, [], "rewritten foreign source")
        message = ("join foreign port\n\ngit-subtree-dir: ports/th13-mp\n"
                   "git-subtree-split: " + "0" * 40)
        files = {**self.files, **{"ports/th13-mp/" + k: v for k, v in nested.items()}}
        merged = self.commit(files, [self.global_change, actual], message)
        self.assertEqual(self.project(merged)["results"], self.project(self.global_change)["results"])
        files["ports/th13-mp/extra"] = "different tree"
        mismatch = self.commit(files, [self.global_change, actual], message)
        with self.assertRaisesRegex(RuntimeError, "Unanchored directory history"):
            self.project(mismatch)

    def test_native_merge_writeback_and_next_update(self):
        report = self.project(write=True)
        a, b = (report["results"][title]["head"] for title in ("th10", "th10mp"))
        merged_tree = self.run_git("merge-tree", "--write-tree", b, a).decode().splitlines()[0]
        merged = self.run_git("commit-tree", merged_tree, "-p", b, "-p", a, data=b"sync upstream\n").decode().strip()
        self.assertTrue(self.reader.ancestor(a, merged))
        self.assertTrue(self.reader.ancestor(b, merged))
        for path in list(self.files):
            if path.startswith("ports/th10-mp/"):
                del self.files[path]
        names = self.run_git("ls-tree", "-r", "--name-only", "-z", merged_tree).decode().strip("\0").split("\0")
        for name in names:
            self.files["ports/th10-mp/" + name] = self.run_git("show", merged_tree + ":" + name)
        prepared = module.prepare_writeback(self.reader, report, merged)
        self.assertNotIn("candidateCommit", prepared)
        self.assertEqual(self.run_git("rev-parse", "HEAD").decode().strip(), self.global_change)
        self.assertEqual(self.reader.subtree(prepared["tree"], "ports/th10-mp"), merged_tree)
        self.assertTrue(all(path.startswith("ports/th10-mp/") for path in prepared["changed"]))
        prepared = module.prepare_writeback(self.reader, report, merged, create_commit=True)
        written = prepared["candidateCommit"]
        # Standard git subtree also checks the on-disk prefix. Materialize the
        # fixture's HEAD before testing an export of the candidate revision.
        self.run_git("read-tree", "HEAD")
        self.run_git("checkout-index", "--all")
        self.run_git("update-index", "--refresh")
        split = self.run_git("subtree", "split", "--prefix=ports/th10-mp", "--quiet", written).decode().strip()
        self.assertTrue(self.reader.ancestor(merged, split))
        self.assertEqual(self.reader.commit(split)[0], merged_tree)
        self.run_git("merge", "--ff-only", written)
        after = self.project(write=True)
        self.assertEqual(after["results"]["th10"]["head"], a)
        self.assertEqual(after["results"]["th10mp"]["head"], merged)
        self.assertEqual(int(after["aheadBehind"].split()[0]), 0)
        self.files["ports/th10/new.txt"] = "next upstream change\n"
        newer = self.commit(self.files, [written], "new upstream commit")
        self.run_git("update-ref", "refs/heads/main", newer)
        next_report = self.project(write=True)
        self.assertEqual(int(next_report["aheadBehind"].split()[0]), 1)
        self.assertEqual(next_report["results"]["th10mp"]["head"], merged)

    def test_incomplete_merge_cannot_advance_the_fork(self):
        report = self.project()
        with self.assertRaisesRegex(RuntimeError, "does not include current projection"):
            module.prepare_writeback(self.reader, report, report["results"]["th10mp"]["head"])

    def test_native_tracking_and_upstream_conflict(self):
        report = module.project(self.reader, "HEAD", "th10", True, True)
        upstream = self.run_git("rev-parse", "port-history/th10mp@{upstream}").decode().strip()
        self.assertEqual(upstream, report["results"]["th10"]["head"])
        status = self.run_git("for-each-ref", "--format=%(upstream:track)", "refs/heads/port-history/th10mp").decode().strip()
        self.assertIn("ahead", status)
        self.assertIn("behind", status)
        self.run_git("config", "branch.port-history/th10mp.merge", "refs/heads/main")
        with self.assertRaisesRegex(RuntimeError, "Existing upstream differs"):
            module.project(self.reader, "HEAD", "th10", True, True)

    def test_existing_projection_refs_cannot_rewind(self):
        before = self.project(write=True)
        with self.assertRaisesRegex(RuntimeError, "rewrite existing history"):
            self.project(self.migration, write=True)
        for result in before["results"].values():
            self.assertEqual(self.run_git("rev-parse", result["ref"]).decode().strip(), result["head"])

    def test_retired_subtree_on_parallel_branch_retains_its_real_split(self):
        # An older port staged two commits, attached its export, then retired.
        # The other parent of the merge supplies today's implementation.
        prefix = "ports/th10"
        old = {"old.txt": "preview"}
        later = {"old.txt": "updated"}
        dates = dict(os.environ, GIT_AUTHOR_DATE="1600000000 +0000", GIT_COMMITTER_DATE="1600000000 +0000")
        staged = self.commit({prefix + "/old.txt": "preview"}, [self.launcher], "stage", dates)
        updated = self.commit({prefix + "/old.txt": "updated"}, [staged], "update", dates)
        first = self.commit(old, [], "stage", dates)
        split = self.commit(later, [first], "update", dates)
        original = self.commit({"original.txt": "upstream"}, [], "original")
        attached = self.commit(later, [split, original], "attach upstream")

        def merge_old(mainline=updated, declared=attached, directory=prefix, files=later):
            joined = self.commit({directory + "/" + key: value for key, value in files.items()},
                [mainline, attached], f"join\n\ngit-subtree-dir: {directory}\n"
                f"git-subtree-mainline: {mainline}\ngit-subtree-split: {declared}")
            retired = self.commit({"launcher.txt": "retired"}, [joined], "retire old port")
            return self.commit(self.files, [retired, self.global_change], "merge current implementation")

        head = merge_old()
        report = self.project(head, write=True)
        tip = report["results"]["th10"]["head"]
        for parent in (self.normal, original, attached):
            self.assertTrue(self.reader.ancestor(parent, tip))
        self.assertFalse(self.reader.ancestor(original, report["results"]["th10mp"]["head"]))
        self.assertEqual(self.reader.commit(tip)[0], self.run_git("rev-parse", head + ":" + prefix).decode().strip())
        retired = self.run_git("rev-parse", tip + "^1").decode().strip()
        self.assertEqual(self.reader.commit(retired)[0], self.tree({}))
        self.assertEqual(self.run_git("rev-list", "--parents", "-1", retired).decode().split(), [retired, attached])

        sibling = self.commit(self.files, [updated, merge_old(mainline=self.launcher)], "unattached sibling")
        unrelated = self.commit({prefix + "/old.txt": "preview"}, [self.launcher], "other source", dates)
        for malformed in (merge_old(directory="ports/th11"), merge_old(files=old),
                          merge_old(declared=split), sibling, merge_old(mainline=unrelated)):
            with self.subTest(head=malformed), self.assertRaisesRegex(RuntimeError, "Unanchored directory history"):
                self.project(malformed, write=True)
        for result in report["results"].values():
            self.assertEqual(self.run_git("rev-parse", result["ref"]).decode().strip(), result["head"])

        self.files["ports/th10/next.txt"] = "new"
        newer = self.commit(self.files, [head], "next")
        next_report = self.project(newer, write=True)
        self.assertTrue(self.reader.ancestor(tip, next_report["results"]["th10"]["head"]))
        self.assertEqual(next_report["results"]["th10mp"]["head"], report["results"]["th10mp"]["head"])

    def test_prejoin_branch_reuses_only_matching_title_specific_projection(self):
        normal = {**self.base_files, "normal.txt": "normal feature\n"}
        files = {"ports/th12/" + path: value for path, value in normal.items()}
        normal_join = self.commit(files, [self.launcher, self.normal],
            "join normal\n\ngit-subtree-dir: ports/th12\ngit-subtree-split: " + self.normal)
        files.update({"ports/th12-mp/" + path: value for path, value in normal.items()})
        staged = self.commit(files, [normal_join], "stage MP")
        files["ports/th12-mp/mp.txt"] = "multiplayer\n"
        env = {**os.environ, "GIT_AUTHOR_DATE": "2026-10-24T10:00:00Z", "GIT_COMMITTER_DATE": "2026-10-24T10:00:00Z"}
        source = self.commit(files, [staged], "change the launcher and both games", env=env)
        parallel = self.commit({**files, "guide.md": "upstream\n"}, [source], "upstream moves on")
        other = self.commit(self.base_files, [self.normal], "a different parent")
        cases = {
            "title only": (self.normal, source, "ports/th12-mp", env),
            "different parent": (other, source, "ports/th12-mp", env),
            "unrelated source": (self.normal, staged, "ports/th12-mp", env),
            "other directory": (self.normal, source, "ports/th12", env),
            "different author": (self.normal, source, "ports/th12-mp", {**env, "GIT_AUTHOR_NAME": "Another"}),
        }
        for name, (parent, origin, prefix, export_env) in cases.items():
            with self.subTest(name):
                fork = self.commit({**normal, "mp.txt": "multiplayer\n"}, [parent],
                    f"only MP\n\nMonorepo-Source: {origin}\nSource-Prefix: {prefix}", env=export_env)
                join = self.commit(files, [source, fork],
                    "join MP\n\ngit-subtree-dir: ports/th12-mp\ngit-subtree-split: " + fork)
                merged = {**files, "guide.md": "upstream\n",
                    "docs/migration/import-sources.json": '{"imports":[]}',
                    "docs/migration/move-sources-20261018.json": '{"sources":[]}',
                    "tools/ports/workspace.json": '{"repositories":{"th12":"ports/th12","th12mp":"ports/th12-mp"}}'}
                for game, path, split, anchor in (("th12", "ports/th12", self.normal, normal_join),
                                                  ("th12mp", "ports/th12-mp", fork, join)):
                    merged["docs/migration/" + game + "-eagler-20261024.json"] = json.dumps({
                        "destination": path, "currentMode": "git-subtree", "subtree": {
                            "upstreamCommit": self.base, "initialSplit": split, "currentSplit": split,
                            "initialJoin": anchor, "latestJoin": anchor}})
                head = self.commit(merged, [join, parallel], "merge upstream")
                projected = module.project(self.reader, head, "th12")["results"]["th12mp"]["head"]
                self.assertTrue(self.reader.ancestor(fork, projected))
                self.assertEqual(projected == fork, name == "title only")

    def test_new_subtree_fork_retains_source_and_merge_roundtrip(self):
        normal_files = {**self.base_files, "normal.txt": "normal feature\n"}
        mp_files = {**normal_files, "mp.txt": "multiplayer\n"}
        fork = self.commit(mp_files, [self.normal], "independent MP source")
        files = {"ports/th12/" + path: value for path, value in normal_files.items()}
        normal_join = self.commit(files, [self.launcher, self.normal],
            "join normal\n\ngit-subtree-dir: ports/th12\ngit-subtree-split: " + self.normal)
        files.update({"ports/th12-mp/" + path: value for path, value in normal_files.items()})
        copied = self.commit(files, [normal_join], "stage independent source directory")
        files.update({"ports/th12-mp/" + path: value for path, value in mp_files.items()})
        implemented = self.commit(files, [copied], "implement multiplayer before source join")
        mp_join = self.commit(files, [implemented, fork],
            "join MP\n\ngit-subtree-dir: ports/th12-mp\ngit-subtree-split: " + fork)
        files["docs/migration/import-sources.json"] = json.dumps({"imports": []})
        files["docs/migration/move-sources-20261018.json"] = json.dumps({"sources": []})
        files["launcher/config/workspace.json"] = json.dumps({"repositories": {"th12": "ports/th12", "th12mp": "ports/th12-mp"}})
        for title, prefix, split, join in (("th12", "ports/th12", self.normal, normal_join), ("th12mp", "ports/th12-mp", fork, mp_join)):
            files["docs/migration/" + title + "-eagler-20261024.json"] = json.dumps({
                "destination": prefix, "currentMode": "git-subtree", "subtree": {
                    "upstreamCommit": self.base, "initialSplit": split, "currentSplit": split,
                    "initialJoin": join, "latestJoin": join}})
        head = self.commit(files, [mp_join], "record sources")
        report = module.project(self.reader, head, "th12")
        self.assertEqual(report["results"]["th12"]["head"], self.normal)
        self.assertEqual(report["results"]["th12mp"]["head"], fork)
        self.assertEqual(report["mergeBases"], [self.normal])
        merged_tree = self.run_git("merge-tree", "--write-tree", fork, self.normal).decode().splitlines()[0]
        self.assertEqual(merged_tree, self.tree(mp_files))
        prepared = module.prepare_writeback(self.reader, report, fork, create_commit=True)
        # A writeback with the same content still has to carry the upstream
        # ancestors through a standard export, not just through our projector.
        self.run_git("read-tree", prepared["candidateCommit"])
        self.run_git("checkout-index", "--all")
        split = self.run_git("subtree", "split", "--prefix=ports/th12-mp", "--quiet", prepared["candidateCommit"]).decode().strip()
        self.assertTrue(self.reader.ancestor(fork, split))
        self.assertEqual(self.reader.commit(split)[0], self.tree(mp_files))
        after = module.project(self.reader, prepared["candidateCommit"], "th12")
        self.assertEqual(after["results"]["th12mp"]["head"], fork)


if __name__ == "__main__":
    unittest.main()
