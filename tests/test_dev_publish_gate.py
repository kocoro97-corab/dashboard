"""Development Pages source/head guards. Never make network requests."""
import base64
import json
import subprocess
import sys
from pathlib import Path
import unittest
import tempfile
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import publish_dev_pages as pub

SOURCE='a'*40
DEV_HEAD='b'*40


class DevelopmentPublishGateTests(unittest.TestCase):
    def test_approved_source_branch_and_expected_commit(self):
        def local_git(args,root):
            if args==['branch','--show-current']:return pub.SOURCE_BRANCH
            if args==['rev-parse','HEAD']:return SOURCE
            self.fail(f'unexpected synthetic git command: {args}')
        with patch.object(pub,'git',side_effect=local_git):
            self.assertEqual(pub.verified_source_commit(SOURCE),SOURCE)

    def test_never_publish_from_main_or_detached_head(self):
        for branch in ('main','release/pages',''):
            with self.subTest(branch=branch):
                with patch.object(pub,'git',return_value=branch):
                    with self.assertRaisesRegex(pub.Stop,'DEV_SOURCE_BRANCH_MISMATCH'):
                        pub.verified_source_commit(SOURCE)

    def test_changed_source_revision_is_rejected(self):
        with patch.object(pub,'git',side_effect=[pub.SOURCE_BRANCH,'c'*40]):
            with self.assertRaisesRegex(pub.Stop,'DEV_SOURCE_SHA_MISMATCH'):
                pub.verified_source_commit(SOURCE)

    def test_published_development_head_can_be_pinned(self):
        pub.checked_dev_head(DEV_HEAD,DEV_HEAD)
        with self.assertRaisesRegex(pub.Stop,'DEV_PAGES_HEAD_CHANGED'):
            pub.checked_dev_head('c'*40,DEV_HEAD)

    def test_obsolete_assets_are_staged_for_removal(self):
        with tempfile.TemporaryDirectory() as tmp:
            checkout=Path(tmp)
            (checkout/'js').mkdir()
            (checkout/'js/obsolete.js').write_text('old development-only data')
            (checkout/'js/kept.js').write_text('new file')
            before={'js/obsolete.js':'x','js/kept.js':'y'}
            after={'js/kept.js':'z'}
            with patch.object(pub,'git') as git:
                pub.remove_obsolete_assets(checkout,before,after)
                git.assert_called_once_with(['rm','--','js/obsolete.js'],checkout)

    def test_manifest_cleanup_rejects_traversal_and_git_control_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            for bad in ('../private.txt','/absolute.txt','.git/config','a\\b','a?b'):
                with self.subTest(bad=bad):
                    with patch.object(pub,'git') as git:
                        with self.assertRaisesRegex(pub.Stop,'DEV_MANIFEST_PATH_INVALID'):
                            pub.remove_obsolete_assets(Path(tmp),{bad:'hash'}, {})
                        git.assert_not_called()
            with self.assertRaisesRegex(pub.Stop,'DEV_MANIFEST_INVALID'):
                pub.remove_obsolete_assets(Path(tmp),['bad list'],{})

    def test_missing_pinned_shas_fail_before_github_or_git_writes(self):
        with patch.object(pub,'shutil') as shutil:
            with self.assertRaisesRegex(pub.Stop,'DEV_APPROVED_SHA_REQUIRED'):
                pub.publish()
            shutil.which.assert_not_called()

    def test_development_publish_builder_preserves_existing_public_calendar(self):
        # The publish entrypoint must never silently reset independently
        # refreshed dev-pages calendar snapshots to older source snapshots.
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            checkout=folder/'checkout'
            checkout.mkdir()
            with patch.object(pub,'build',return_value={'index.html':'synthetic'}) as build:
                result=pub.build_with_preserved_calendar(folder/'artifact',checkout)
                self.assertEqual(result,{'index.html':'synthetic'})
                build.assert_called_once_with(folder/'artifact',public_data=checkout/'data')

    def test_preview_branch_requires_exact_draft_pr_identity_and_sha(self):
        valid={'state':'open','draft':True,'merged_at':None,
               'head':{'ref':pub.PREVIEW_BRANCH,'sha':SOURCE,
                       'repo':{'full_name':'kocoro97-corab/dashboard'}},
               'base':{'ref':pub.SOURCE_BRANCH}}
        with patch.object(pub,'api',return_value=valid) as api:
            pub.require_reviewed_preview(SOURCE,pub.PREVIEW_BRANCH)
            api.assert_called_once_with('repos/kocoro97-corab/dashboard/pulls/10')
        for wrong in (
            {'draft':False},
            {'state':'closed'},
            {'head':{'ref':pub.PREVIEW_BRANCH,'sha':'c'*40,
                     'repo':{'full_name':'kocoro97-corab/dashboard'}}},
            {'head':{'ref':pub.PREVIEW_BRANCH,'sha':SOURCE,
                     'repo':{'full_name':'another/other'}}},
            {'base':{'ref':'main'}},
            {'merged_at':'2026-11-25T00:00:00Z'}
        ):
            row=dict(valid,**wrong)
            with self.subTest(wrong=wrong),patch.object(pub,'api',return_value=row):
                with self.assertRaisesRegex(pub.Stop,'DEV_PREVIEW_PR_MISMATCH'):
                    pub.require_reviewed_preview(SOURCE,pub.PREVIEW_BRANCH)
        with patch.object(pub,'api') as api:
            with self.assertRaisesRegex(pub.Stop,'DEV_SOURCE_BRANCH_NOT_APPROVED'):
                pub.require_reviewed_preview(SOURCE,'main')
            api.assert_not_called()

    def test_pr11_preview_requires_exact_draft_sha_base_and_owner(self):
        valid={'state':'open','draft':True,'merged_at':None,
               'head':{'ref':pub.NEXT_PREVIEW_BRANCH,'sha':SOURCE,
                       'repo':{'full_name':'kocoro97-corab/dashboard'}},
               'base':{'ref':pub.PREVIEW_BRANCH}}
        with patch.object(pub,'api',return_value=valid) as api:
            pub.require_reviewed_preview(SOURCE,pub.NEXT_PREVIEW_BRANCH)
            api.assert_called_once_with('repos/kocoro97-corab/dashboard/pulls/11')
        for wrong in (
            {'draft':False},
            {'state':'closed'},
            {'base':{'ref':pub.SOURCE_BRANCH}},
            {'head':{'ref':pub.NEXT_PREVIEW_BRANCH,'sha':'f'*40,
                     'repo':{'full_name':'kocoro97-corab/dashboard'}}},
            {'head':{'ref':pub.NEXT_PREVIEW_BRANCH,'sha':SOURCE,
                     'repo':{'full_name':'another/other'}}},
        ):
            with self.subTest(wrong=wrong),patch.object(pub,'api',return_value=dict(valid,**wrong)):
                with self.assertRaisesRegex(pub.Stop,'DEV_PREVIEW_PR_MISMATCH'):
                    pub.require_reviewed_preview(SOURCE,pub.NEXT_PREVIEW_BRANCH)

    def test_pr11_build_retains_public_calendar_and_identifies_source(self):
        with patch.object(pub,'git',side_effect=[pub.NEXT_PREVIEW_BRANCH,SOURCE]):
            self.assertEqual(pub.verified_source_commit(SOURCE,pub.NEXT_PREVIEW_BRANCH),SOURCE)
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            with patch.object(pub,'build',return_value={'index.html':'synthetic'}) as build:
                pub.build_with_preserved_calendar(folder/'next',folder,pub.NEXT_PREVIEW_BRANCH)
                build.assert_called_once_with(folder/'next',public_data=folder/'data',source_branch=pub.NEXT_PREVIEW_BRANCH)
        self.assertEqual(pub.REPO,'kocoro97-corab/dashboard-v2-dev')
        self.assertEqual(pub.BRANCH,'dev-pages')

    def test_pr12_preview_requires_exact_open_draft_head_and_parent(self):
        valid={'state':'open','draft':True,'merged_at':None,
               'head':{'ref':pub.TIMING_PREVIEW_BRANCH,'sha':SOURCE,
                       'repo':{'full_name':'kocoro97-corab/dashboard'}},
               'base':{'ref':pub.NEXT_PREVIEW_BRANCH}}
        with patch.object(pub,'api',return_value=valid) as api:
            pub.require_reviewed_preview(SOURCE,pub.TIMING_PREVIEW_BRANCH)
            api.assert_called_once_with('repos/kocoro97-corab/dashboard/pulls/12')
        for wrong in (
            {'draft':False}, {'state':'closed'}, {'merged_at':'2026-11-25T00:00:00Z'},
            {'base':{'ref':pub.PREVIEW_BRANCH}},
            {'head':{'ref':pub.TIMING_PREVIEW_BRANCH,'sha':'f'*40,
                     'repo':{'full_name':'kocoro97-corab/dashboard'}}},
            {'head':{'ref':pub.TIMING_PREVIEW_BRANCH,'sha':SOURCE,
                     'repo':{'full_name':'another/repo'}}},
        ):
            with self.subTest(wrong=wrong),patch.object(pub,'api',return_value=dict(valid,**wrong)):
                with self.assertRaisesRegex(pub.Stop,'DEV_PREVIEW_PR_MISMATCH'):
                    pub.require_reviewed_preview(SOURCE,pub.TIMING_PREVIEW_BRANCH)

    def test_pr12_checked_build_retains_dev_calendar_and_exact_source(self):
        with patch.object(pub,'git',side_effect=[pub.TIMING_PREVIEW_BRANCH,SOURCE]):
            self.assertEqual(pub.verified_source_commit(SOURCE,pub.TIMING_PREVIEW_BRANCH),SOURCE)
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            with patch.object(pub,'build',return_value={'index.html':'synthetic'}) as build:
                pub.build_with_preserved_calendar(folder/'pr12',folder,pub.TIMING_PREVIEW_BRANCH)
                build.assert_called_once_with(folder/'pr12',public_data=folder/'data',source_branch=pub.TIMING_PREVIEW_BRANCH)
        self.assertEqual(pub.REPO,'kocoro97-corab/dashboard-v2-dev')
        self.assertEqual(pub.BRANCH,'dev-pages')

    def test_pr14_preview_requires_exact_draft_identity_head_and_parent(self):
        valid={'state':'open','draft':True,'merged_at':None,
               'head':{'ref':pub.UI_PREVIEW_BRANCH,'sha':SOURCE,
                       'repo':{'full_name':'kocoro97-corab/dashboard'}},
               'base':{'ref':pub.RETRY_PREVIEW_BRANCH}}
        with patch.object(pub,'api',return_value=valid) as api:
            pub.require_reviewed_preview(SOURCE,pub.UI_PREVIEW_BRANCH)
            api.assert_called_once_with('repos/kocoro97-corab/dashboard/pulls/14')
        for invalid in (
            {'draft':False},{'state':'closed'},{'merged_at':'2026-11-26T00:00:00Z'},
            {'base':{'ref':pub.TIMING_PREVIEW_BRANCH}},
            {'head':{'ref':pub.UI_PREVIEW_BRANCH,'sha':'f'*40,
                     'repo':{'full_name':'kocoro97-corab/dashboard'}}},
            {'head':{'ref':pub.UI_PREVIEW_BRANCH,'sha':SOURCE,
                     'repo':{'full_name':'attacker/other'}}},
        ):
            with self.subTest(invalid=invalid),patch.object(pub,'api',return_value=dict(valid,**invalid)):
                with self.assertRaisesRegex(pub.Stop,'DEV_PREVIEW_PR_MISMATCH'):
                    pub.require_reviewed_preview(SOURCE,pub.UI_PREVIEW_BRANCH)

    def test_pr14_build_retains_existing_dev_calendar(self):
        with patch.object(pub,'git',side_effect=[pub.UI_PREVIEW_BRANCH,SOURCE]):
            self.assertEqual(pub.verified_source_commit(SOURCE,pub.UI_PREVIEW_BRANCH),SOURCE)
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            with patch.object(pub,'build',return_value={'index.html':'synthetic'}) as build:
                pub.build_with_preserved_calendar(folder/'pr14',folder,pub.UI_PREVIEW_BRANCH)
                build.assert_called_once_with(folder/'pr14',public_data=folder/'data',source_branch=pub.UI_PREVIEW_BRANCH)
        self.assertEqual(pub.REPO,'kocoro97-corab/dashboard-v2-dev')
        self.assertEqual(pub.BRANCH,'dev-pages')

    def test_preview_checkout_and_build_keep_original_publish_path(self):
        with patch.object(pub,'git',side_effect=[pub.PREVIEW_BRANCH,SOURCE]):
            self.assertEqual(pub.verified_source_commit(SOURCE,pub.PREVIEW_BRANCH),SOURCE)
        with patch.object(pub,'git',return_value='main'):
            with self.assertRaisesRegex(pub.Stop,'DEV_SOURCE_BRANCH_MISMATCH'):
                pub.verified_source_commit(SOURCE,pub.PREVIEW_BRANCH)
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            with patch.object(pub,'build',return_value={'index.html':'synthetic'}) as build:
                pub.build_with_preserved_calendar(folder/'preview',folder,pub.PREVIEW_BRANCH)
                build.assert_called_once_with(folder/'preview',public_data=folder/'data',source_branch=pub.PREVIEW_BRANCH)
            with patch.object(pub,'build',return_value={'index.html':'synthetic'}) as build:
                pub.build_with_preserved_calendar(folder/'original',folder,pub.SOURCE_BRANCH)
                build.assert_called_once_with(folder/'original',public_data=folder/'data')

    def snapshot_repo(self, repo, files):
        def git(*args):
            return subprocess.check_output(['git',*args],cwd=repo,text=True,stderr=subprocess.PIPE).strip()
        git('init','--quiet')
        git('config','user.name','Synthetic Test')
        git('config','user.email','synthetic@example.invalid')
        for name, value in files.items():
            (repo/name).write_text(value)
        git('add','--all')
        git('commit','-qm','Approved fixture')
        return git, git('rev-parse','HEAD')

    def test_snapshot_uses_approved_commit_not_moved_head_or_untracked_worktree(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);repo=root/'repo';repo.mkdir()
            git,pin=self.snapshot_repo(repo,{'index.html':'approved bytes'})
            (repo/'index.html').write_text('different commit')
            git('commit','-qam','Moved head')
            git('replace',pin,git('rev-parse','HEAD'))
            (repo/'index.html').write_text('unstaged dirty content')
            (repo/'untracked.js').write_text('unapproved input')
            out=root/'snapshot'
            pub.source_snapshot(pin,out,repo=repo)
            self.assertEqual((out/'index.html').read_text(),'approved bytes')
            self.assertEqual([p.name for p in out.iterdir()],['index.html'])

    def test_snapshot_rejects_archive_substitution_or_missing_tracked_assets(self):
        for attributes in ('index.html export-subst','index.html export-ignore'):
            with self.subTest(attributes=attributes), tempfile.TemporaryDirectory() as tmp:
                root=Path(tmp);repo=root/'repo';repo.mkdir()
                _,pin=self.snapshot_repo(repo,{'index.html':'$Format:%H$','.gitattributes':attributes+'\n'})
                with self.assertRaisesRegex(pub.Stop,'DEV_SOURCE_SNAPSHOT_MISMATCH'):
                    pub.source_snapshot(pin,root/'snapshot',repo=repo)

    def test_artifact_build_uses_snapshot_and_rejects_wrong_commit_marker(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            artifact=root/'artifact';artifact.mkdir()
            def build(out, checkout, branch, *, root, source_revision):
                self.assertEqual(source_revision,SOURCE)
                self.assertEqual((root/'index.html').read_text(),'pinned source')
                self.assertEqual(branch,pub.SOURCE_BRANCH)
                self.assertEqual(checkout.name,'prior')
                (out/'development-only.json').write_text(json.dumps(
                    {'myinvestDevelopmentOnly':True,'sourceCommit':'f'*40,'sourceBranch':branch}))
                return {'index.html':'fixture'}
            def snapshot(pin, out):
                self.assertEqual(pin,SOURCE)
                out.mkdir()
                (out/'index.html').write_text('pinned source')
            with (patch.object(pub,'source_snapshot',side_effect=snapshot),
                  patch.object(pub,'snapshot_public_data'),
                  patch.object(pub,'build_with_preserved_calendar',side_effect=build)):
                with self.assertRaisesRegex(pub.Stop,'DEV_ARTIFACT_SOURCE_MISMATCH'):
                    pub.build_approved_artifact(artifact,root/'dev',SOURCE,pub.SOURCE_BRANCH)

    def test_publication_stops_before_staging_or_remote_write_if_snapshot_is_rejected(self):
        marker=base64.b64encode(json.dumps({
            'myinvestDevelopmentOnly':True,'sourceBranch':pub.SOURCE_BRANCH}).encode()).decode()
        def read_only(path, method='GET', **kwargs):
            self.assertEqual(method,'GET')
            if path=='user':return {'login':'kocoro97-corab'}
            if path=='repos/'+pub.REPO:return {'full_name':pub.REPO,'private':False}
            if '/contents/' in path:return {'content':marker}
            if path.endswith('/pages'):
                return {'build_type':'legacy','source':{'branch':pub.BRANCH,'path':'/'},'https_enforced':True}
            self.fail('Unexpected remote operation '+path)
        def local_git(args, root):
            self.assertNotIn(args[0],('add','rm','commit','push','-c'))
            if args==['rev-parse','FETCH_HEAD']:return DEV_HEAD
            return ''
        with (patch.object(pub.shutil,'which',return_value='synthetic'),
              patch.object(pub,'git',side_effect=local_git),patch.object(pub,'api',side_effect=read_only),
              patch.object(pub,'require_green_ci') as ci,
              patch.object(pub,'verified_source_commit',return_value=SOURCE),
              patch.object(pub,'build_approved_artifact',side_effect=pub.Stop('DEV_SOURCE_SNAPSHOT_MISMATCH')),
              patch.object(pub,'remove_obsolete_assets') as remove):
            with self.assertRaisesRegex(pub.Stop,'DEV_SOURCE_SNAPSHOT_MISMATCH'):
                pub.publish(SOURCE,DEV_HEAD,approved_ci_workflow_id=888)
            ci.assert_called_once_with(SOURCE, pub.SOURCE_BRANCH, approved_id=888, expected_pr=None)
            remove.assert_not_called()

    def test_missing_independently_approved_ci_id_fails_before_io(self):
        with patch.object(pub,'shutil') as github,patch.object(pub,'api') as api:
            with self.assertRaisesRegex(pub.Stop,'DEV_APPROVED_CI_WORKFLOW_ID_REQUIRED'):
                pub.publish(SOURCE,DEV_HEAD)
            github.which.assert_not_called()
            api.assert_not_called()

    def test_malformed_pins_fail_before_github_or_git(self):
        with patch.object(pub,'shutil') as github,patch.object(pub,'git') as git:
            with self.assertRaisesRegex(pub.Stop,'DEV_EXPECTED_SHA_INVALID'):
                pub.publish('HEAD',DEV_HEAD)
            github.which.assert_not_called()
            git.assert_not_called()

    def test_fixed_development_repository_and_no_production_target(self):
        self.assertEqual(pub.REPO,'kocoro97-corab/dashboard-v2-dev')
        self.assertEqual(pub.BRANCH,'dev-pages')
        self.assertEqual(pub.SOURCE_BRANCH,'feat/nh-integration-v2')


if __name__=='__main__':
    unittest.main()
