"""Runner outcome tests; native Chromium is covered by each actual preflight."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import offline_browser_review as review


class OfflinePreflightTests(unittest.TestCase):
    def invoke(self, code, suite='retention-trend', *extra):
        with tempfile.TemporaryDirectory() as root:
            dest = Path(root) / 'evidence'
            argv = ['offline_browser_review', '--chromium', '/fixture/chromium',
                    '--source-revision', 'a'*40, '--suite', suite, '--output', str(dest), *extra]
            def fake_case(name, args, directory, lane, *, timeout=None):
                directory.mkdir(parents=True)
                log = directory / 'stdout.log'
                log.write_text('{"browserVersion":"fixture"}\n' if code == 0 else 'fixture: launch refused\n')
                return {'test':name,'exitCode':code,'timeout':code == 124,
                        'log':str(log.relative_to(dest))}
            with patch.object(sys,'argv',argv), patch.object(review,'run_case',side_effect=fake_case) as run, patch('builtins.print'):
                result = review.main()
            return result, json.loads((dest/'summary.json').read_text()), run.call_args_list

    def test_launch_failure_does_not_run_soak_or_claim_pass(self):
        code, report, calls = self.invoke(1)
        self.assertEqual((code, report['status'], report['passed']), (2,'environment-blocked',0))
        self.assertEqual(report['notRun'], ['browser_e_retention_trend'])
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0].kwargs['timeout'], 25)

    def test_launch_timeout_remains_distinguishable_from_suite_failure(self):
        code, report, calls = self.invoke(124)
        self.assertEqual((code, report['status'], len(calls)), (2,'environment-blocked',1))
        self.assertTrue(report['preflight']['timeout'])

    def test_preflight_only_never_runs_suite(self):
        code, report, calls = self.invoke(0, 'retention-trend', '--preflight-only')
        self.assertEqual((code, report['status'], len(calls)), (0,'preflight-only',1))
        self.assertEqual(report['environment']['chromium'], 'fixture')
        self.assertEqual(report['notRun'], ['browser_e_retention_trend'])

    def test_successful_preflight_hands_off_to_two_origin_retry_fixture(self):
        code, report, calls = self.invoke(0, 'relay-retry')
        self.assertEqual((code, report['status'], report['passed']), (0,'completed',1))
        self.assertEqual([x.args[0] for x in calls], ['_preflight','browser_relay_retry_cors'])
        self.assertEqual(report['notRun'], [])

    def test_missing_executable_produces_real_blocked_run_manifest(self):
        with tempfile.TemporaryDirectory() as root:
            dest = Path(root) / 'out'
            proc = subprocess.run([sys.executable, review.__file__, '--chromium', str(Path(root)/'missing'),
                                  '--source-revision','a'*40,'--suite','retention-trend','--output',str(dest)],
                                  capture_output=True, text=True, timeout=35)
            self.assertEqual(proc.returncode, 2, proc.stderr)
            report = json.loads((dest/'summary.json').read_text())
            self.assertEqual(report['status'], 'environment-blocked')
            self.assertNotEqual(report['preflight']['exitCode'], 0)
            self.assertEqual(report['cases'], [])
