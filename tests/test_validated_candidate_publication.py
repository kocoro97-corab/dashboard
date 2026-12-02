"""Exact approved integration branch, synthetic PR base and reader preservation."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import publish_dev_pages as pub


class ValidatedPublicationTests(unittest.TestCase):
    def test_existing_private_marker_does_not_authorize_legacy_or_operating_publication(self):
        prior='feat/private-original-briefing-read-20261126'
        self.assertIn(prior,pub.PRIOR_SOURCE_BRANCHES)
        self.assertNotIn(prior,pub.APPROVED_SOURCE_BRANCHES)
        for branch in (prior,'main','release/pages','unapproved'):
            self.assertNotIn(branch,pub.APPROVED_SOURCE_BRANCHES)
            with patch.object(pub,'git',return_value=branch),self.assertRaises(pub.Stop):
                pub.verified_source_commit('a'*40,branch)

    def pr(self, **changes):
        value={'number':99,'state':'open','draft':True,'merged_at':None,
               'head':{'ref':pub.VALIDATED_BRANCH,'sha':'a'*40,'repo':{'full_name':'kocoro97-corab/dashboard'}},
               'base':{'ref':pub.VALIDATED_BASE_BRANCH}}
        value.update(changes)
        return value

    def test_exact_unmerged_draft_on_synthetic_base_is_required(self):
        with patch.object(pub,'api',return_value=[self.pr()]) as api:
            self.assertEqual(pub.require_reviewed_preview('a'*40,pub.VALIDATED_BRANCH),99)
            self.assertIn('base=verify%2Fsynthetic-ci-base-20261129',api.call_args.args[0])
        bad=[[],[self.pr(),self.pr()],[self.pr(draft=False)],
             [self.pr(base={'ref':'main'})],[self.pr(head={'ref':pub.VALIDATED_BRANCH,'sha':'b'*40})]]
        for response in bad:
            with self.subTest(response=response),patch.object(pub,'api',return_value=response):
                with self.assertRaises(pub.Stop):pub.require_reviewed_preview('a'*40,pub.VALIDATED_BRANCH)

    def test_build_preserves_reader_without_exporting_private_backend(self):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary);out=root/'artifact';checkout=root/'prior';(checkout/'data').mkdir(parents=True)
            manifest=pub.build_with_preserved_calendar(out,checkout,pub.VALIDATED_BRANCH,source_revision='a'*40)
            marker=json.loads((out/'development-only.json').read_text())
            self.assertEqual(marker['sourceBranch'],pub.VALIDATED_BRANCH)
            self.assertEqual(marker['sourceCommit'],'a'*40)
            self.assertIn('window.MYINVEST_PRIVATE_BRIEFING_RELAY=',(out/'index.html').read_text())
            self.assertFalse(any(p.startswith(('gas/','relay/','server/')) for p in manifest))
            with self.assertRaises(pub.Stop):pub.build_with_preserved_calendar(root/'bad',checkout,pub.VALIDATED_BASE_BRANCH)

    def test_sheets_preview_requires_exact_draft_and_existing_integration_base(self):
        pr=self.pr(head={'ref':pub.SHEETS_BRANCH,'sha':'a'*40,'repo':{'full_name':'kocoro97-corab/dashboard'}},base={'ref':pub.VALIDATED_BRANCH})
        with patch.object(pub,'api',return_value=[pr]) as api:
            self.assertEqual(pub.require_reviewed_preview('a'*40,pub.SHEETS_BRANCH),99)
            self.assertIn('base=fix%2Fvalidated-candidate-20261129',api.call_args.args[0])
        pr['base']={'ref':'main'}
        with patch.object(pub,'api',return_value=[pr]),self.assertRaises(pub.Stop):pub.require_reviewed_preview('a'*40,pub.SHEETS_BRANCH)

    def test_sheets_build_exports_no_archive_or_server_identifiers(self):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary);out=root/'public';prior=root/'prior';(prior/'data').mkdir(parents=True)
            manifest=pub.build_with_preserved_calendar(out,prior,pub.SHEETS_BRANCH,source_revision='a'*40)
            self.assertEqual(json.loads((out/'development-only.json').read_text())['sourceBranch'],pub.SHEETS_BRANCH)
            self.assertFalse(any(name.startswith(('relay/','server/','tools/')) for name in manifest))
            self.assertFalse(any(b'MYINVEST_NEWS_ARCHIVE_SHEET_ID' in (out/name).read_bytes() for name in manifest))


if __name__=='__main__':unittest.main()
