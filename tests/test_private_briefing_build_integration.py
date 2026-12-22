"""Private-reader frontend build boundaries; local artifacts and no API calls."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from build_dev_pages import build
import dev_ci_gate
import offline_browser_review

PRIMARY = 'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'
READER = 'https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api'
BRANCH = 'feat/private-original-briefing-read-20261126'
SHA = 'e' * 40


class PrivateBriefingBuildIntegrationTests(unittest.TestCase):
    def test_default_build_keeps_reader_disabled_and_exports_only_public_code(self):
        with tempfile.TemporaryDirectory() as root:
            out = Path(root) / 'artifact'
            manifest = build(out, use_public_config=False, source_revision=SHA)
            text = (out / 'index.html').read_text()
            self.assertNotIn('window.MYINVEST_PRIVATE_BRIEFING_RELAY=', text)
            self.assertNotIn('https://myinvest-v2-private-original-preview.kocoro97.workers.dev', text)
            names = ['js/private-briefing-viewer.js', 'js/private-original-briefing.js', 'js/page-news.js']
            positions = [text.index('src="' + name) for name in names]
            self.assertEqual(positions, sorted(positions))
            self.assertTrue(set(names).issubset(manifest))
            self.assertFalse({'js/briefing-browser-v2.js','js/briefing-host-v2.js'} & set(manifest))
            self.assertFalse(any(p.startswith(('gas/', 'relay/', 'tools/', 'tests/', 'server/')) for p in manifest))
            self.assertFalse(any(p.endswith(('.sqlite', '.db', '.pem')) for p in manifest))
            self.assertIn('asset-cache-sw.js', manifest)
            self.assertIn('src="js/asset-cache-v1.js?v=1&dev=' + SHA[:12] + '"', text)
            licenses = {'robots.txt', 'vendor/ocr/tesseract.min.js.LICENSE.txt', 'vendor/ocr/worker.min.js.LICENSE.txt',
                        'vendor/ocr/CORE-LICENSE.txt', 'vendor/ocr/TESSERACT-LICENSE.txt'}
            self.assertTrue({p for p in manifest if p.endswith('.txt')}.issubset(licenses))
            self.assertEqual((out / 'robots.txt').read_text(), 'User-agent: *\nDisallow: /\n')

    def test_explicit_pinned_reader_adds_only_its_origin_and_preserves_source_revision(self):
        with tempfile.TemporaryDirectory() as root:
            out = Path(root) / 'artifact'
            manifest = build(out, relay_endpoint=PRIMARY, source_branch=BRANCH,
                  private_briefing_endpoint=READER, source_revision=SHA)
            text = (out / 'index.html').read_text()
            self.assertIn('window.MYINVEST_PRIVATE_BRIEFING_RELAY=Object.freeze(', text)
            self.assertIn('https://myinvest-v2-private-original-preview.kocoro97.workers.dev', text)
            self.assertNotIn('privateBriefings:true', text)
            added = ['js/briefing-browser-v2.js','js/briefing-host-v2.js']
            self.assertTrue(set(added).issubset(manifest))
            pos = [text.index('src="'+name) for name in ['js/private-original-briefing.js',*added,'js/page-news.js']]
            self.assertEqual(pos, sorted(pos))
            marker = json.loads((out / 'development-only.json').read_text())
            self.assertEqual(marker['sourceCommit'], SHA)
            self.assertEqual(marker['sourceBranch'], BRANCH)

    def test_full_build_includes_trade_modules_and_preserves_isolated_profile(self):
        # Local fixture only. This uses the existing published profile; it is
        # not an authorization to publish a new integration branch.
        from dev_public_asset_gate import EntryLinks, receipt_plan
        from dev_artifact_recovery_rehearsal import verify
        with tempfile.TemporaryDirectory() as root:
            out = Path(root) / 'artifact'
            profile = 'fix/private-briefing-sheets-20261202'
            manifest = build(out, relay_endpoint=PRIMARY, source_branch=profile,
                             private_briefing_endpoint=READER, source_revision=SHA)
            text = (out / 'index.html').read_text()
            marker = json.loads((out / 'development-only.json').read_text())
            self.assertEqual(marker['sourceBranch'], profile)
            self.assertIs(marker['myinvestDevelopmentOnly'], True)
            self.assertIs(marker['nhAccountQueries'], False)
            self.assertIs(marker['storageWrites'], False)
            self.assertNotIn('multiBriefingPreview', text)
            self.assertNotIn('MYINVEST_MARKET_SAVED_CONFIG', text)
            links = EntryLinks()
            links.feed(text)
            paths = [name for _, name in links.links]
            names = ['js/official-trade-file-v1.js', 'js/account-trade-history-v1.js',
                     'js/page-accounts.js']
            for name in names:
                self.assertEqual(paths.count(name), 1)
                self.assertEqual((out / name).read_bytes(), (ROOT / name).read_bytes())
            self.assertLess(paths.index(names[0]), paths.index(names[2]))
            self.assertLess(paths.index(names[1]), paths.index(names[2]))
            self.assertNotIn('js/investment-review-panel-v1.js', paths)
            self.assertIn('js/investment-review-panel-v1.js', manifest)
            self.assertIn('data-review-integrity="sha256-', text)
            self.assertTrue({'js/dev_connect.js', 'js/transport.js',
                             'js/briefing-browser-v2.js', 'js/briefing-host-v2.js'}.issubset(paths))
            css = [(url, name) for url, name in links.links if name.startswith('css/')]
            self.assertEqual(len(css), 6)
            for url, name in css:
                self.assertTrue(url.endswith('&dev=' + SHA[:12]), url)
                self.assertIn(name, manifest)
            plan = receipt_plan(out, manifest)
            self.assertTrue(all(url in plan for url, _ in links.links))
            result = verify(out, SHA, hashlib.sha256((out / 'asset-manifest.json').read_bytes()).hexdigest())
            self.assertEqual(result['verifiedFiles'], len(manifest) + 1)

    def test_wrong_branch_primary_or_reader_is_rejected_before_artifact_creation(self):
        cases = [
            {'source_branch': 'feat/nh-integration-v2', 'relay_endpoint': PRIMARY, 'private_briefing_endpoint': READER},
            {'source_branch': BRANCH, 'relay_endpoint': 'https://unapproved.synthetic.workers.dev/api', 'private_briefing_endpoint': READER},
            {'source_branch': BRANCH, 'relay_endpoint': PRIMARY, 'private_briefing_endpoint': 'https://unapproved.synthetic.workers.dev/api'},
            {'source_branch': 'main', 'relay_endpoint': PRIMARY, 'private_briefing_endpoint': READER},
        ]
        with tempfile.TemporaryDirectory() as root:
            for index, options in enumerate(cases):
                out = Path(root) / str(index)
                with self.subTest(index=index), self.assertRaises(ValueError):
                    build(out, use_public_config=False, source_revision=SHA, **options)
                self.assertFalse(out.exists())

    def test_ci_approval_pin_is_unchanged_and_offline_suite_includes_private_regressions(self):
        workflow = (ROOT / dev_ci_gate.WORKFLOW_PATH).read_bytes()
        self.assertEqual(hashlib.sha256(workflow).hexdigest(), dev_ci_gate.WORKFLOW_SHA256)
        self.assertTrue({'browser_private_original', 'browser_private_owner_verifier'}.issubset(offline_browser_review.CANDIDATE))


if __name__ == '__main__':
    unittest.main()
