"""Latest CI run approvals, using read-only synthetic API metadata."""
import sys
from pathlib import Path
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import dev_ci_gate as ci
from dev_ci_fixture import BASE, MERGE, Evidence, WORKFLOW, WORKFLOW_ID
import publish_dev_pages as pub

HEAD = 'a'*40


class TestDevCIGate(unittest.TestCase):
    def setUp(self):
        self.e = Evidence(HEAD, pub.SOURCE_BRANCH)

    def check(self, good=False):
        with patch.object(pub, 'api', side_effect=self.e.api):
            if good:
                return pub.require_green_ci(HEAD, approved_id=WORKFLOW_ID)
            with self.assertRaisesRegex(pub.Stop, 'DEV_CI_NOT_GREEN'):
                pub.require_green_ci(HEAD, approved_id=WORKFLOW_ID)

    def test_exact_push_pr_and_latest_attempt_qualify(self):
        self.e.runs['push'] = [self.e.run('push',10,run_attempt=8,conclusion='failure'),
                               self.e.run('push',11,run_attempt=2)]
        ident, proof, linked_pr = self.check(True)
        self.assertEqual(ident, WORKFLOW_ID)
        self.assertEqual(linked_pr, (42, BASE, MERGE))
        self.assertEqual(proof['push'][:3], (1011,11,2))
        self.assertTrue(any('/attempts/2/jobs?' in p for p in self.e.calls))

    def test_original_failure_is_blocked_regardless_of_result_order(self):
        old = self.e.run('push',10,run_attempt=5)
        latest = self.e.run('push',11,conclusion='failure')
        for rows in ([latest,old], [old,latest]):
            with self.subTest(rows=rows):
                self.e.runs['push'] = rows
                self.check()

    def test_latest_bad_or_incomplete_never_uses_previous_success(self):
        for status, result in [('queued',None),('in_progress',None),('completed','cancelled'),
                               ('completed','neutral'),('completed','skipped'),('completed',None),
                               ('waiting',None),('requested',None),('completed','timed_out')]:
            with self.subTest(status=status,result=result):
                self.e.runs['push'] = [self.e.run('push',10),
                    self.e.run('push',11,status=status,conclusion=result)]
                self.check()

    def test_list_detail_rerun_mismatch_and_cancelled_attempt(self):
        for changes in ({'run_attempt':2}, {'run_attempt':2,'conclusion':'cancelled'},
                        {'run_attempt':2,'status':'in_progress','conclusion':None}):
            with self.subTest(changes=changes):
                self.e.details[1011] = self.e.run('push',11,**changes)
                self.check()

    def test_same_name_does_not_approve_other_workflow_path_id_sha_or_head(self):
        for change in ({'workflow_id':999},{'name':'not-approved'},
                       {'path':'.github/workflows/other.yml@refs/heads/main'},
                       {'event':'pull_request_target'}, {'head_sha':'b'*40},
                       {'head_branch':'main'}, {'head_repository':{'full_name':'f/r','id':45}},
                       {'repository':{'full_name':ci.SOURCE_REPO,'id':45}},
                       {'id':True}, {'run_attempt':None}):
            with self.subTest(change=change):
                self.e.runs['pull_request'] = [self.e.run('pull_request',12,**change)]
                self.check()

    def test_unknown_or_incomplete_both_event_history_never_authorizes(self):
        self.e.runs['pull_request'] = []
        self.check()
        self.e.runs['pull_request'] = [self.e.run('pull_request',12)]
        self.e.totals['push'] = 101
        self.check()
        self.e.totals.clear()
        self.e.runs['push'].append(self.e.run('push',11,id=7777))
        self.check()

    def test_separately_approved_numeric_identity_must_match_both_endpoints(self):
        for value in (None, True, '888', 999):
            with self.subTest(value=value), patch.object(pub,'api',side_effect=self.e.api):
                with self.assertRaisesRegex(pub.Stop,'DEV_CI_NOT_GREEN'):
                    pub.require_green_ci(HEAD,approved_id=value)
        def other_id(path):
            response=self.e.api(path)
            if path.endswith(f'/actions/workflows/{WORKFLOW_ID}'):
                return dict(response,id=999)
            return response
        with patch.object(pub,'api',side_effect=other_id):
            with self.assertRaisesRegex(pub.Stop,'DEV_CI_NOT_GREEN'):
                pub.require_green_ci(HEAD,approved_id=WORKFLOW_ID)

    def test_wrong_workflow_registry_path_and_inactive_state(self):
        for patch_ in ({'state':'disabled_manually'},
                       {'path':'.github/workflows/not-approved.yml'}, {'id':'888'}):
            self.e.workflow.update(patch_)
            self.check()

    def test_unapproved_workflow_content_in_head_base_or_pr_merge_denied(self):
        for revision in (HEAD,BASE,MERGE):
            with self.subTest(revision=revision):
                self.e.contents={revision: WORKFLOW+b'\n  unreviewed-extra-job: {}\n'}
                self.check()

    def test_reviewed_predecessor_is_allowed_only_as_pr_base(self):
        # Reconstruct the exact previous reviewed workflow bytes; never
        # substitute arbitrary bytes or patch the approved hashes in this test.
        from hashlib import sha256
        old = WORKFLOW.replace(
            b'tests/*.test.js tests/sector-market-movers-*.test.mjs tests/briefing-integrated/briefing-browser-v2.test.cjs;',
            b'tests/*.test.js;')
        for name in ('browser_account_trade_history', 'browser_official_trade_file',
                     'browser_trade_menu_integration', 'browser_news_feed_controls',
                     'browser_sector_heatmap', 'browser_sector_market_movers',
                     'browser_three_menu_shell'):
            line = ('          run_browser tests/' + name + '.py\n').encode()
            self.assertEqual(old.count(line), 1)
            old = old.replace(line, b'')
        self.assertEqual(sha256(old).hexdigest(), ci.PREVIOUS_WORKFLOW_SHA256)
        self.assertEqual(sha256(WORKFLOW).hexdigest(), ci.WORKFLOW_SHA256)
        self.e.contents = {BASE: old}
        self.check(True)
        for revision in (HEAD, MERGE):
            with self.subTest(revision=revision):
                self.e.contents = {BASE: old, revision: old}
                self.check()
        self.e.contents = {BASE: old + b'\n'}
        self.check()

    def test_unrelated_preview_pr_is_not_authorized(self):
        with patch.object(pub,'api',side_effect=self.e.api):
            with self.assertRaisesRegex(pub.Stop,'DEV_CI_NOT_GREEN'):
                pub.require_green_ci(HEAD,pub.SOURCE_BRANCH,approved_id=WORKFLOW_ID,expected_pr=99)

    def test_moving_pr_base_and_unknown_merge_or_fork_denied(self):
        self.e.pr = dict(self.e.pr, base=dict(self.e.pr['base'],sha='b'*40))
        self.check()
        self.e.pr = dict(self.e.pr, base=self.e.prs['base'])
        self.e.merge['parents'].reverse()
        self.check()
        self.e.merge['parents'].reverse()
        self.e.details[1012]=self.e.run('pull_request',12,pull_requests=[])
        self.check()

    def test_missing_regression_steps_or_extra_job_denied_in_latest_attempt(self):
        steps = [dict(name=x,status='completed',conclusion='success') for x in ci.STEPS]
        job = dict(id=100,run_id=1011,head_sha=HEAD,
                   name='regression',status='completed',conclusion='success',steps=steps)
        for jobs in ([dict(job,steps=steps[:-1])],
                     [job,dict(job,id=101,name='unapproved-extra-job')],
                     [dict(job,run_attempt=3)],
                     [dict(job,head_sha='b'*40)],
                     [dict(job,steps=[dict(steps[0],conclusion='skipped'),*steps[1:]])]):
            with self.subTest(jobs=jobs):
                self.e.job_attempts[1011]=jobs
                self.check()

    def test_change_while_collecting_evidence_blocks_stale_success(self):
        def racing(path):
            if '/attempts/1/jobs?' in path and '/1012/' in path:
                self.e.runs['push'].append(self.e.run('push',13,status='queued',conclusion=None))
            return self.e.api(path)
        with patch.object(pub,'api',side_effect=racing):
            with self.assertRaisesRegex(pub.Stop,'DEV_CI_NOT_GREEN'):
                pub.require_green_ci(HEAD, approved_id=WORKFLOW_ID)

    def test_prewrite_recheck_blocks_new_execution_and_run_attempt(self):
        ident, proofs, _ = self.check(True)
        self.e.runs['pull_request']=[self.e.run('pull_request',12,run_attempt=2)]
        with self.assertRaises(ci.CIRejected):
            ci.confirm_latest(self.e.api, HEAD, pub.SOURCE_BRANCH, ident, proofs)
