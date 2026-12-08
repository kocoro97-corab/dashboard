import base64
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from dev_published_smoke_gate import _ANALYTICS_SCRIPTS, validate_published_smoke


class DevPublishedSmokeGate(unittest.TestCase):
    sha = '0123456789ab' + '1' * 28

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / 'js').mkdir()
        self.tags = []
        for name in _ANALYTICS_SCRIPTS:
            relative = f'js/{name}.js'
            (self.root / relative).write_text('/* synthetic */')
            self.tags.append(f'<script defer src="{relative}?v=1-safe&dev={self.sha[:12]}"></script>')
        (self.root / 'development-only.json').write_text(json.dumps({
            'myinvestDevelopmentOnly': True, 'sourceCommit': self.sha,
        }))

    def fixture(self, html=None):
        (self.root / 'index.html').write_text(
            html if html is not None else '<script>let x = true;</script>' + ''.join(self.tags)
        )
        manifest = {p.relative_to(self.root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                    for p in self.root.rglob('*') if p.is_file() and p.name != 'asset-manifest.json'}
        data = json.dumps(manifest).encode()
        (self.root / 'asset-manifest.json').write_bytes(data)
        return hashlib.sha256(data).hexdigest()

    def gate(self, pin, sha=None):
        return validate_published_smoke(
            self.root, approved_source_sha=self.sha if sha is None else sha,
            approved_manifest_sha256=pin,
        )

    def test_current_format_and_bootstrap_inline_pass(self):
        pin = self.fixture()
        self.assertEqual(self.gate(pin), {
            'sourceCommit': self.sha, 'manifestSha256': pin, 'scriptCount': len(self.tags),
        })

    def coach_fixture(self):
        loader = 'js/page-invest-coach-v1.js'
        optional = 'js/investment-review-panel-v1.js'
        for path in (loader, optional):
            (self.root / path).write_text('/* different synthetic asset: ' + path + ' */')
        sri = 'sha256-' + base64.b64encode(hashlib.sha256(
            (self.root / optional).read_bytes()).digest()).decode('ascii')
        tag = (f'<script defer data-review-integrity="{sri}" '
               f'src="{loader}?v=10-asset-timeout&dev={self.sha[:12]}"></script>')
        return ''.join(self.tags), tag, sri, optional

    def test_only_pinned_optional_coach_asset_is_admitted(self):
        html, tag, sri, optional = self.coach_fixture()
        pin = self.fixture(html + tag)
        self.assertEqual(self.gate(pin)['scriptCount'], len(self.tags) + 1)
        with self.assertRaisesRegex(ValueError, 'COACH_INTEGRITY_MISMATCH'):
            self.gate(self.fixture(html + tag.replace(sri, 'sha256-' + 'A' * 43 + '=')))
        pin = self.fixture(html + tag)
        (self.root / optional).write_text('changed after pin')
        with self.assertRaisesRegex(ValueError, 'FILE_DIGEST_MISMATCH'):
            self.gate(pin)

    def test_coach_attribute_does_not_admit_other_scripts_or_unpinned_asset(self):
        html, tag, sri, optional = self.coach_fixture()
        with self.assertRaisesRegex(ValueError, 'SCRIPT_FORMAT'):
            self.gate(self.fixture(html + tag.replace('page-invest-coach-v1', 'page-stocks')))
        with self.assertRaisesRegex(ValueError, 'COACH_INTEGRITY_FORMAT'):
            self.gate(self.fixture(html + tag.replace(sri, 'sha384-invalid')))
        naked = tag.replace(f' data-review-integrity="{sri}"', '')
        with self.assertRaisesRegex(ValueError, 'SCRIPT_MANIFEST_MISMATCH'):
            self.gate(self.fixture(html + naked + '<script>/* inline remains pinned */</script>'))
        eager = f'<script defer src="{optional}?v=2-holding&dev={self.sha[:12]}"></script>'
        with self.assertRaisesRegex(ValueError, 'COACH_LAZY_EAGER_CONFLICT'):
            self.gate(self.fixture(html + tag + eager))
        (self.root / optional).unlink()
        with self.assertRaisesRegex(ValueError, 'FILE_NOT_PINNED'):
            self.gate(self.fixture(html + tag))

    def test_pins_required_and_separate_from_artifact(self):
        pin = self.fixture()
        for bad in (None, '', self.sha[:12]):
            with self.subTest(pin=bad), self.assertRaisesRegex(ValueError, 'APPROVED_MANIFEST'):
                self.gate(bad)
        for bad in ('', self.sha[:12], 'g' * 40):
            with self.subTest(sha=bad), self.assertRaisesRegex(ValueError, 'APPROVED_SOURCE'):
                self.gate(pin, bad)
        with self.assertRaisesRegex(ValueError, 'MANIFEST_PIN_MISMATCH'):
            self.gate('0' * 64)

    def test_same_prefix_different_full_sha_rejected(self):
        with self.assertRaisesRegex(ValueError, 'SOURCE_MARKER_MISMATCH'):
            self.gate(self.fixture(), self.sha[:12] + '2' * 28)

    def test_matching_pinned_manifest_requires_matching_html_marker_and_js_bytes(self):
        for relative in ('index.html', 'development-only.json', 'js/page-strategy.js'):
            with self.subTest(relative=relative):
                pin = self.fixture()
                path = self.root / relative
                original = path.read_bytes()
                path.write_bytes(original + b' ')
                with self.assertRaisesRegex(ValueError, 'FILE_DIGEST_MISMATCH'):
                    self.gate(pin)
                path.write_bytes(original)

    def test_extra_external_even_beside_correct_analytics_rejected(self):
        base = ''.join(self.tags)
        for extra in (
            '<SCRIPT src=https://invalid.example/x.js defer></SCRIPT>',
            '<script defer src="//invalid.example/x.js"></script>',
            '<script defer src="/js/extra.js?v=1&dev=0123456789ab"></script>',
            '<svg><script href="https://invalid.example/x.js"></script></svg>',
            '<base href="https://invalid.example/">',
        ):
            with self.subTest(extra=extra), self.assertRaisesRegex(ValueError, 'FORMAT|BASE'):
                self.gate(self.fixture(base + extra))

    def test_extra_unmanifested_or_duplicate_local_script_rejected(self):
        base = ''.join(self.tags)
        for extra, error in (
            (self.tags[0], 'DUPLICATE_SCRIPT'),
            ('<script defer src="js/extra.js?v=1&dev=0123456789ab"></script>', 'SCRIPT_MANIFEST'),
        ):
            with self.subTest(extra=extra), self.assertRaisesRegex(ValueError, error):
                self.gate(self.fixture(base + extra))

    def test_stale_or_ambiguous_script_versions_rejected(self):
        base = ''.join(self.tags)
        for old, new, error in (
            ('&dev=' + self.sha[:12], '&dev=analysis-20261124', 'FORMAT'),
            ('&dev=' + self.sha[:12], '&dev=0123456789ac', 'REVISION'),
            ('&dev=' + self.sha[:12], '&dev=' + self.sha[:12] + '&dev=' + self.sha[:12], 'FORMAT'),
            (' defer src=', ' defer src="x" src=', 'DUPLICATE_SCRIPT_ATTRIBUTE'),
        ):
            with self.subTest(new=new), self.assertRaisesRegex(ValueError, error):
                self.gate(self.fixture(base.replace(old, new, 1)))

    def test_required_analytics_scripts_preserve_dependency_order(self):
        tags = list(self.tags)
        tags[0], tags[1] = tags[1], tags[0]
        with self.assertRaisesRegex(ValueError, 'ANALYTICS_SCRIPT_ORDER'):
            self.gate(self.fixture(''.join(tags)))

    def test_symlink_script_cannot_be_verified_even_with_matching_bytes(self):
        pin = self.fixture()
        script = self.root / 'js/page-strategy.js'
        script.unlink()
        script.symlink_to('page-stocks.js')
        with self.assertRaisesRegex(ValueError, 'FILE_REQUIRED'):
            self.gate(pin)


if __name__ == '__main__':
    unittest.main()
