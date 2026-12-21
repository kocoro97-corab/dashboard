import base64, hashlib, json, os, shutil, subprocess, sys, tempfile, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'tools'))
import route_assets as ra  # noqa: E402
import build_dev_pages  # noqa: E402
import dev_published_smoke_gate as gate  # noqa: E402

DEV = '0123456789ab'
CONFIG = json.dumps({'v': 1, 'groups': {'one': ['b.js', 'c.js'], 'two': ['d.js'], 'off': ['zz.js']},
                     'routes': {'market': ['one'], 'coach': ['one', 'two'], 'news': ['off']}})
FILES = {'js/a.js': b'a', 'js/b.js': b'b', 'js/c.js': b'c', 'js/d.js': b'd',
         'js/investment-review-panel-v1.js': b'review', 'js/route-assets-v1.js': b'loader'}


def line(name, v='1', extra=''):
    return '<script defer %ssrc="js/%s?v=%s&dev=%s"></script>' % (extra, name, v, DEV)


def page():
    stale = 'data-review-integrity="sha256-%s=" ' % ('Q' * 43)
    return '\n'.join(['<html><head>', line('a.js'), line('b.js', '2'), line('route-assets-v1.js'),
                      line('d.js', '3', stale), line('c.js'), '</head></html>'])


def sri(data):
    return 'sha256-' + base64.b64encode(hashlib.sha256(data).digest()).decode()


class RouteAssetsTransformTest(unittest.TestCase):
    def test_moves_menu_scripts_into_verified_list(self):
        html, lazy = ra.apply(page(), CONFIG, FILES.get)
        self.assertEqual(lazy, ['js/b.js', 'js/c.js', 'js/d.js'])
        for name in ('b.js', 'c.js', 'd.js'):
            self.assertNotIn('src="js/' + name, html)
        self.assertIn(line('a.js'), html)
        block = html.split('id="myinvestRouteAssets">', 1)[1].split('</script>', 1)[0]
        doc = json.loads(block)
        self.assertEqual(doc['routes'], {'market': ['one'], 'coach': ['one', 'two']})  # 'off' has no files here
        self.assertEqual(doc['groups']['one'], [{'src': 'js/b.js?v=2', 'integrity': sri(b'b'), 'i': 0},
                                                {'src': 'js/c.js?v=1', 'integrity': sri(b'c'), 'i': 2}])
        # The stale coach pin is refreshed from the published review panel.
        self.assertEqual(doc['groups']['two'][0]['attrs'], {'data-review-integrity': sri(b'review')})
        self.assertLess(html.index('myinvestRouteAssets'), html.index('src="js/route-assets-v1.js'))

    def test_second_run_keeps_list_and_refreshes_integrity(self):
        html, _ = ra.apply(page(), CONFIG, FILES.get)
        self.assertEqual(ra.apply(html, CONFIG, FILES.get)[0], html)
        changed = {**FILES, 'js/c.js': b'c2'}
        again, _ = ra.apply(html, CONFIG, changed.get)
        self.assertIn(sri(b'c2'), again)
        self.assertNotIn(sri(b'c'), again)
        self.assertEqual(again.count('myinvestRouteAssets'), 1)

    def test_list_is_escaped_for_html(self):
        html, _ = ra.apply(page(), CONFIG, FILES.get)
        block = html.split('id="myinvestRouteAssets">', 1)[1].split('</script>', 1)[0]
        self.assertNotIn('<', block)
        self.assertNotIn('&', block)

    def test_stops_on_changes_that_need_a_full_build(self):
        html, _ = ra.apply(page(), CONFIG, FILES.get)
        shrunk = json.dumps({'v': 1, 'groups': {'one': ['b.js', 'c.js']}, 'routes': {'market': ['one']}})
        with self.assertRaisesRegex(ra.RouteAssetsError, 'SHRANK'):
            ra.apply(html, shrunk, FILES.get)
        grown = json.dumps({'v': 1, 'groups': {'one': ['b.js', 'c.js'], 'two': ['d.js', 'a.js']},
                            'routes': {'market': ['one'], 'coach': ['two']}})
        with self.assertRaisesRegex(ra.RouteAssetsError, 'NEW_FILE'):
            ra.apply(html, grown, FILES.get)
        with self.assertRaisesRegex(ra.RouteAssetsError, 'LOADER'):
            ra.apply(page().replace(line('route-assets-v1.js'), ''), CONFIG, FILES.get)
        with self.assertRaisesRegex(ra.RouteAssetsError, 'FILE_MISSING'):
            ra.apply(page(), CONFIG, {k: v for k, v in FILES.items() if k != 'js/c.js'}.get)
        with self.assertRaisesRegex(ra.RouteAssetsError, 'LINE_FORMAT'):
            ra.apply(page().replace(line('b.js', '2'), '<script src="js/b.js?v=2"></script>'), CONFIG, FILES.get)
        for bad in ('{}', '{"v":1,"groups":{"x":["../a.js"]},"routes":{"m":["x"]}}',
                    '{"v":1,"groups":{"x":["a.js"]},"routes":{"m":["y"]}}',
                    '{"v":1,"groups":{"x":["a.js"],"y":["a.js"]},"routes":{"m":["x"]}}'):
            with self.assertRaisesRegex(ra.RouteAssetsError, 'CONFIG_INVALID'):
                ra.apply(page(), bad, FILES.get)


class RouteAssetsBuildAndGateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.out = os.path.join(self.tmp.name, 'site')
        self.rev = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=build_dev_pages.ROOT, text=True).strip()

    def tearDown(self):
        self.tmp.cleanup()

    def build(self, split):
        return build_dev_pages.build(self.out, relay_endpoint='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api',
                                     source_revision=self.rev, split_route_assets=split)

    def check(self):
        with open(os.path.join(self.out, 'asset-manifest.json'), 'rb') as f:
            pin = hashlib.sha256(f.read()).hexdigest()
        return gate.validate_published_smoke(self.out, approved_source_sha=self.rev, approved_manifest_sha256=pin)

    def test_split_build_passes_the_published_gate_and_lightens_the_page(self):
        self.build(False)
        eager = self.check()['scriptCount']
        shutil.rmtree(self.out)
        self.build(True)
        split = self.check()['scriptCount']
        self.assertLess(split, eager - 50)
        with open(os.path.join(self.out, 'index.html')) as f:
            html = f.read()
        for name in ('page-sectors.js', 'nh-us-isin-ticker-v1.js', 'page-accounts.js'):
            self.assertNotIn('src="js/' + name, html)
            self.assertTrue(os.path.isfile(os.path.join(self.out, 'js', name)))
        self.assertIn('src="js/app-shell.js', html)

    def test_gate_rejects_a_tampered_list(self):
        self.build(True)
        path = os.path.join(self.out, 'index.html')
        with open(path) as f:
            html = f.read()
        start = html.index('"integrity":"') + len('"integrity":"')
        tampered = html[:start] + 'sha256-' + 'A' * 43 + '=' + html[html.index('"', start):]
        with open(path, 'w') as f:
            f.write(tampered)
        manifest_path = os.path.join(self.out, 'asset-manifest.json')
        with open(manifest_path) as f:
            manifest = json.load(f)
        manifest['index.html'] = hashlib.sha256(tampered.encode()).hexdigest()
        with open(manifest_path, 'w') as f:
            json.dump(manifest, f, sort_keys=True)
        with self.assertRaisesRegex(ValueError, 'ROUTE_ASSET_INTEGRITY_MISMATCH'):
            self.check()


if __name__ == '__main__':
    unittest.main()


class RouteAssetsPublishTest(unittest.TestCase):
    """The incremental publisher applies the same split to the published page."""

    def test_publish_plan_splits_menu_scripts(self):
        import publish_dev_pages_v2 as tool
        sys.path.insert(0, os.path.dirname(__file__))
        from test_publish_dev_pages_v2 import commit, run
        with tempfile.TemporaryDirectory() as t:
            src, pages = os.path.join(t, 'src'), os.path.join(t, 'pages')
            run(t, 'init', '-q', src)
            src_lines = ['<script defer src="js/%s?v=1"></script>' % n for n in ('a.js', 'b.js', 'c.js')]
            old = commit(src, {'js/a.js': b'a', 'js/b.js': b'b', 'js/c.js': b'c', 'index.html': '\n'.join(src_lines).encode()})
            new_lines = src_lines[:1] + ['<script defer src="js/route-assets-v1.js?v=1"></script>'] + src_lines[1:]
            config = json.dumps({'v': 1, 'groups': {'one': ['b.js']}, 'routes': {'market': ['one']}}).encode()
            new = commit(src, {'index.html': '\n'.join(new_lines).encode(), 'js/route-assets-v1.js': b'loader',
                               'js/b.js': b'b2', ra.CONFIG: config})
            html = '\n'.join(l.replace('"></script>', '&dev=%s"></script>' % old[:12]) for l in src_lines).encode()
            files = {'js/a.js': b'a', 'js/b.js': b'b', 'js/c.js': b'c', 'index.html': html,
                     tool.META: json.dumps({'sourceCommit': old}).encode()}
            files[tool.MANIFEST] = json.dumps({p: hashlib.sha256(b).hexdigest() for p, b in files.items()}, sort_keys=True).encode()
            run(t, 'init', '-q', '-b', 'dev-pages', pages)
            base = commit(pages, files)
            p = tool.plan(pages, src, new, base, base)
            out = p['derived']['index.html'].decode()
            self.assertNotIn('src="js/b.js', out)
            self.assertIn('"integrity":"%s"' % sri(b'b2'), out)
            self.assertIn('src="js/route-assets-v1.js?v=1&dev=%s"' % new[:12], out)
            self.assertIn('js/route-assets-v1.js', p['add'])
            cand = tool.build(pages, p, new, base, src)
            self.assertEqual(tool.blob(pages, cand, 'js/b.js'), b'b2')
