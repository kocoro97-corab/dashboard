"""Static regression for the repository's synthetic-only PR CI wiring."""

import re
import unittest
from pathlib import Path


WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"


class PullRequestCIIsolationTest(unittest.TestCase):
    def test_workflow_keeps_required_regression_check(self):
        workflow = (WORKFLOWS / "pr-tests.yml").read_text(encoding="utf-8")
        self.assertRegex(workflow, r"(?m)^name: PR regression tests$")
        self.assertRegex(workflow, r"(?m)^  pull_request:$")
        self.assertRegex(workflow, r"(?m)^  regression:$")
        for entry_point in ("tests/*.test.cjs", "unittest discover", "tests/browser_relay.py"):
            self.assertIn(entry_point, workflow)

    def test_pr_workflows_do_not_wire_live_credentials_or_runner(self):
        # This is a guard against direct workflow wiring regressions, not a
        # proof about repository settings, remote workflows or test internals.
        pr_event = re.compile(r"\bpull_request(?:_target)?\b")
        sensitive_wiring = re.compile(
            r"\bNH_STAGING_[A-Z_]+\b|\bnh-staging(?:-live)?\b|"
            r"nh_staging_test\.py|--allow-staging-write|\bsecrets\s*[.\[]|"
            r"(?m:^\s*secrets\s*:)|\bsecrets\s*:\s*inherit\b",
            re.IGNORECASE,
        )
        inspected = []
        for path in sorted([*WORKFLOWS.glob("*.yml"), *WORKFLOWS.glob("*.yaml")]):
            source = "\n".join(
                line for line in path.read_text(encoding="utf-8").splitlines()
                if not line.lstrip().startswith("#")
            )
            if not pr_event.search(source):
                continue
            with self.subTest(workflow=path.name):
                self.assertIsNone(sensitive_wiring.search(source))
                self.assertNotRegex(source, r"\bpull_request_target\b")
            inspected.append(path.name)
        self.assertIn("pr-tests.yml", inspected)
