import hashlib, json, os, subprocess, sys, tempfile, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'tools'))
import publish_dev_pages_v2 as tool  # noqa: E402


def run(repo, *args, data=None):
    return subprocess.run(['git', '-C', repo, *args], input=data, check=True, capture_output=True,
                          env={**os.environ, 'GIT_AUTHOR_NAME': 't', 'GIT_AUTHOR_EMAIL': 't@x', 'GIT_COMMITTER_NAME': 't',
                               'GIT_COMMITTER_EMAIL': 't@x'}).stdout.decode().strip()


def write(root, files):
    for path, data in files.items():
        full = os.path.join(root, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, 'wb') as f:
            f.write(data)


def commit(repo, files, msg='c'):
    write(repo, files)
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', msg)
    return run(repo, 'rev-parse', 'HEAD')


class PublishDevPagesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = self.tmp.name
        self.src, self.pages, self.remote = (os.path.join(t, n) for n in ('src', 'pages', 'remote.git'))
        run(t, 'init', '-q', self.src)
        self.old = commit(self.src, {'js/a.js': b'a1', 'js/b.js': b'b1', 'js/auth.js': b'auth-src', 'data/cal.json': b'[]',
                                     'index.html': b'src-html'})
        self.new = commit(self.src, {'js/a.js': b'a2\r\n', 'js/auth.js': b'auth-src-2', 'data/cal.json': b'[1]'})
        html = ('<script src="js/a.js?v=1&dev=%s"></script><script src="js/b.js?v=1&dev=%s"></script>'
                % (self.old[:12], self.old[:12])).encode()
        files = {'js/a.js': b'a1', 'js/b.js': b'b1', 'js/auth.js': b'auth-dev', 'data/cal.json': b'[{"real":1}]',
                 'index.html': html, 'robots.txt': b'no',
                 tool.META: json.dumps({'sourceBranch': 'legacy', 'sourceCommit': self.old}).encode()}
        files[tool.MANIFEST] = json.dumps({p: hashlib.sha256(b).hexdigest() for p, b in files.items()}, sort_keys=True).encode()
        run(t, 'init', '-q', '--bare', self.remote)
        run(t, 'init', '-q', '-b', 'dev-pages', self.pages)
        write(self.pages, {'tools/run.sh': b'#!/bin/sh\n'})
        os.chmod(os.path.join(self.pages, 'tools/run.sh'), 0o755)
        self.base = commit(self.pages, files)
        run(self.pages, 'remote', 'add', 'origin', self.remote)
        run(self.pages, 'push', '-q', 'origin', 'dev-pages')

    def tearDown(self):
        self.tmp.cleanup()

    def args(self, action, **extra):
        a = [action, '--pages', self.pages, '--source', self.src, '--commit', self.new, '--base', self.base, '--ci-run', '1']
        for k, v in extra.items():
            a += ['--' + k, v]
        return a

    def ok_ci(self, run_id, commit):
        self.assertEqual(commit, self.new)

    def test_build_replaces_only_unchanged_published_files(self):
        p = tool.plan(self.pages, self.src, self.new, self.base, self.base)
        self.assertEqual(set(p['replace']), {'js/a.js'})
        self.assertEqual(p['replace']['js/a.js'], b'a2\r\n')
        self.assertEqual(set(p['preserve']), {'js/auth.js', 'data/cal.json', 'robots.txt'})
        self.assertEqual(p['identifiers'], 2)
        cand = tool.build(self.pages, p, self.new, self.base, self.src)
        t = tool.tree(self.pages, cand)
        self.assertEqual(tool.blob(self.pages, cand, 'js/a.js'), b'a2\r\n')
        self.assertEqual(tool.blob(self.pages, cand, 'js/auth.js'), b'auth-dev')
        self.assertEqual(tool.blob(self.pages, cand, 'data/cal.json'), b'[{"real":1}]')
        self.assertEqual(t['tools/run.sh'][0], '100755')
        html = tool.blob(self.pages, cand, 'index.html').decode()
        self.assertEqual(html.count('&dev=' + self.new[:12]), 2)
        self.assertNotIn(self.old[:12], html)
        meta = json.loads(tool.blob(self.pages, cand, tool.META))
        self.assertEqual(meta, {'sourceBranch': 'legacy', 'sourceCommit': self.new})
        manifest = json.loads(tool.blob(self.pages, cand, tool.MANIFEST))
        self.assertEqual(manifest['js/a.js'], hashlib.sha256(b'a2\r\n').hexdigest())
        self.assertEqual(run(self.pages, 'rev-parse', 'HEAD'), self.base)
        self.assertEqual(run(self.pages, 'status', '--porcelain'), '')

    def test_publish_requires_reproduced_candidate_and_lease(self):
        self.assertEqual(tool.main(self.args('build'), ci=self.ok_ci), 0)
        p = tool.plan(self.pages, self.src, self.new, self.base, self.base)
        cand = tool.build(self.pages, p, self.new, self.base, self.src)
        import time; time.sleep(1.1)
        self.assertEqual(tool.build(self.pages, p, self.new, self.base, self.src), cand)
        self.assertEqual(tool.main(self.args('publish', candidate='0' * 40), ci=self.ok_ci), 2)
        self.assertEqual(tool.main(self.args('publish', candidate=cand), ci=self.ok_ci), 0)
        self.assertEqual(run(self.remote, 'rev-parse', 'dev-pages'), cand)
        self.assertEqual(tool.main(['verify', '--pages', self.pages, '--candidate', cand]), 0)
        self.assertEqual(tool.main(self.args('check'), ci=self.ok_ci), 2)  # base moved

    def test_stops_on_ci_failure_and_short_sha(self):
        def bad(run_id, commit):
            raise tool.Stop('CI_NOT_SUCCESS')
        self.assertEqual(tool.main(self.args('check'), ci=bad), 2)
        a = self.args('check')
        a[a.index('--commit') + 1] = self.new[:12]
        self.assertEqual(tool.main(a, ci=lambda *_: None), 2)

    def test_stops_on_tampered_base_manifest(self):
        commit(self.pages, {'js/b.js': b'tampered'})
        run(self.pages, 'push', '-q', 'origin', 'dev-pages')
        head = run(self.pages, 'rev-parse', 'HEAD')
        with self.assertRaises(tool.Stop):
            tool.plan(self.pages, self.src, self.new, head, head)

    def test_source_index_change_requires_reviewed_full_build(self):
        newer = commit(self.src, {'index.html': b'<script src="js/new.js"></script>',
                                  'js/new.js': b'new module'})
        with self.assertRaisesRegex(tool.Stop, 'SOURCE_INDEX_CHANGED_FULL_BUILD_REQUIRED'):
            tool.plan(self.pages, self.src, newer, self.base, self.base)
        self.assertEqual(run(self.remote, 'rev-parse', 'dev-pages'), self.base)
        self.assertEqual(run(self.pages, 'status', '--porcelain'), '')

    def test_removed_source_file_stops(self):
        run(self.src, 'rm', '-q', 'js/b.js')
        run(self.src, 'commit', '-q', '-m', 'rm')
        newer = run(self.src, 'rev-parse', 'HEAD')
        with self.assertRaisesRegex(tool.Stop, 'SOURCE_FILE_REMOVED'):
            tool.plan(self.pages, self.src, newer, self.base, self.base)




class DevAuthTransformTest(unittest.TestCase):
    def test_build_derived_auth_follows_source_and_custom_stays(self):
        m = tool.SESSION_MARKER
        old = ('const DEFAULT_GAS_URL="https://x";\n' + m + '\nA').encode()
        new = ('const DEFAULT_GAS_URL="https://x";\n' + m + '\nB').encode()
        self.assertEqual(tool.dev_auth(new).decode().count('const DEFAULT_GAS_URL="";'), 1)
        self.assertIn('SESSION_MS=3600000', tool.dev_auth(new).decode())
        with self.assertRaises(tool.Stop):
            tool.dev_auth(b'no marker')
        self.assertNotEqual(tool.dev_auth(old), tool.dev_auth(new))

 
class DevStylesCacheTest(unittest.TestCase):
    def test_migrate_legacy_css_and_repeat_publish(self):
        first, second = 'a' * 40, 'b' * 40
        html = ('<link rel="stylesheet" href="css/dashboard-dense.css?v=20261119">'
                '<link rel="stylesheet" href="css/strategy-performance-v1.css?v=1">'
                '<link rel="stylesheet" href="https://example.invalid/style.css?v=2">')
        manifest = {'css/dashboard-dense.css': 'x', 'css/strategy-performance-v1.css': 'y'}
        upgraded = tool.version_local_styles(html, first, manifest)
        self.assertIn('dashboard-dense.css?v=20261119&dev=' + first[:12], upgraded)
        self.assertIn('strategy-performance-v1.css?v=1&dev=' + first[:12], upgraded)
        self.assertIn('https://example.invalid/style.css?v=2"', upgraded)
        self.assertEqual(tool.version_local_styles(upgraded, first, manifest), upgraded)
        next_html = tool.version_local_styles(upgraded.replace('&dev=' + first[:12], '&dev=' + second[:12]), second, manifest)
        self.assertEqual(next_html.count('&dev=' + second[:12]), 2)
        self.assertNotIn(first[:12], next_html)

    def test_unlisted_and_unexpected_revision_stop(self):
        with self.assertRaisesRegex(tool.Stop, 'CSS_LINK_NOT_IN_MANIFEST'):
            tool.version_local_styles('<link rel="stylesheet" href="css/unknown.css?v=1">', 'a'*40, {})
        with self.assertRaisesRegex(tool.Stop, 'CSS_CACHE_IDENTIFIER_UNEXPECTED'):
            tool.version_local_styles('<link rel="stylesheet" href="css/a.css?v=1&dev=bad">', 'a'*40, {'css/a.css':'x'})


class AddedScriptPublishTest(unittest.TestCase):
    """Source index.html may only gain defer script lines for brand-new files."""
    A = '<script defer src="js/a.js?v=1"></script>'
    B = '<script defer src="js/b.js?v=1"></script>'
    N = '<script defer src="js/n.js?v=1"></script>'

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = self.tmp.name
        self.src, self.pages, self.remote = (os.path.join(t, n) for n in ('src', 'pages', 'remote.git'))
        run(t, 'init', '-q', self.src)
        self.old = commit(self.src, {'js/a.js': b'a1', 'js/b.js': b'b1', 'index.html': ('<head>\n%s\n%s\n</head>\n' % (self.A, self.B)).encode()})
        tag = '&dev=' + self.old[:12]
        html = '<head>\n%s\n%s\n</head>\n' % (tool.with_dev(self.A, tag), tool.with_dev(self.B, tag))
        files = {'js/a.js': b'a1', 'js/b.js': b'b1', 'index.html': html.encode(),
                 tool.META: json.dumps({'sourceBranch': 'x', 'sourceCommit': self.old}).encode()}
        files[tool.MANIFEST] = json.dumps({p: hashlib.sha256(b).hexdigest() for p, b in files.items()}, sort_keys=True).encode()
        run(t, 'init', '-q', '--bare', self.remote)
        run(t, 'init', '-q', '-b', 'dev-pages', self.pages)
        self.base = commit(self.pages, files)

    def tearDown(self):
        self.tmp.cleanup()

    def source(self, index, extra=None):
        return commit(self.src, {'index.html': index.encode(), **(extra or {})})

    def test_new_script_file_is_added_after_its_anchor_with_new_identifier(self):
        new = self.source('<head>\n%s\n%s\n%s\n</head>\n' % (self.A, self.N, self.B), {'js/n.js': b'n1', 'js/a.js': b'a2'})
        p = tool.plan(self.pages, self.src, new, self.base, self.base)
        self.assertEqual(p['add'], {'js/n.js': b'n1'})
        cand = tool.build(self.pages, p, new, self.base, self.src)
        html = tool.blob(self.pages, cand, 'index.html').decode()
        tag = '&dev=' + new[:12]
        self.assertEqual(html, '<head>\n%s\n%s\n%s\n</head>\n' % tuple(tool.with_dev(x, tag) for x in (self.A, self.N, self.B)))
        self.assertEqual(tool.blob(self.pages, cand, 'js/n.js'), b'n1')
        self.assertEqual(tool.blob(self.pages, cand, 'js/a.js'), b'a2')
        self.assertEqual(tool.tree(self.pages, cand)['js/n.js'][0], '100644')
        manifest = json.loads(tool.blob(self.pages, cand, tool.MANIFEST))
        self.assertEqual(manifest['js/n.js'], hashlib.sha256(b'n1').hexdigest())

    def test_asset_cache_worker_is_added_once_then_follows_source(self):
        path = tool.EXTRA_FILES[0]
        new = self.source('<head>\n%s\n%s\n%s\n</head>\n' % (self.A, self.N, self.B), {'js/n.js': b'n1', path: b'sw1'})
        p = tool.plan(self.pages, self.src, new, self.base, self.base)
        self.assertEqual(p['add'], {'js/n.js': b'n1', path: b'sw1'})
        cand = tool.build(self.pages, p, new, self.base, self.src)
        self.assertEqual(json.loads(tool.blob(self.pages, cand, tool.MANIFEST))[path], hashlib.sha256(b'sw1').hexdigest())
        later = commit(self.src, {path: b'sw2'})
        p2 = tool.plan(self.pages, self.src, later, cand, cand)
        self.assertEqual((p2['add'], p2['replace']), ({}, {path: b'sw2'}))
        # A copy that somebody else put on the site is never overwritten.
        stray = commit(self.pages, {path: b'other'})
        with self.assertRaisesRegex(tool.Stop, 'EXTRA_FILE_STATE_UNEXPECTED'):
            tool.plan(self.pages, self.src, new, stray, stray)

    def test_new_shared_scripts_follow_a_line_the_published_page_keeps(self):
        # Menu-only scripts are cut from the published index.html, so a new line placed after one cannot be published.
        root = os.path.join(os.path.dirname(__file__), '..')
        with open(os.path.join(root, 'config', 'route-assets-v1.json'), encoding='utf-8') as f:
            menu_only = {'js/' + name for group in json.load(f)['groups'].values() for name in group}
        with open(os.path.join(root, 'index.html'), encoding='utf-8') as f:
            lines = f.read().split('\n')
        paths = [m.group(1) if (m := tool.SCRIPT_LINE.fullmatch(line)) else None for line in lines]
        for path in ('js/us-quote-v1.js', 'js/busy-notice-v1.js', 'js/asset-cache-v1.js', 'js/today-watch-v1.js', 'js/my-stock-news-v1.js', 'js/dividends-v1.js'):
            before = paths[paths.index(path) - 1]
            self.assertIsNotNone(before, path)
            self.assertNotIn(before, menu_only, path)
            self.assertNotIn(path, menu_only)

    def test_other_index_changes_still_require_full_build(self):
        for index in ('<head>\n%s\n%s\n<meta x>\n</head>\n' % (self.A, self.B),        # non-script insert
                      '<head>\n%s\n</head>\n' % self.A,                               # removal
                      '<head>\n%s\n%s\n</head>\n' % (self.A, self.B.replace('v=1', 'v=2')),  # replace
                      '%s\n<head>\n%s\n%s\n</head>\n' % (self.N, self.A, self.B),        # insert at top
                      '<head>\n%s\n%s\n%s\n</head>\n' % (self.N, self.A, self.B),        # anchor not a script
                      '<head>\n%s\n%s\n%s\n%s\n</head>\n' % (self.A, self.N, self.N, self.B)):  # duplicate
            new = self.source(index, {'js/n.js': b'n1'})
            with self.assertRaises(tool.Stop) as e:
                tool.plan(self.pages, self.src, new, self.base, self.base)
            self.assertEqual(str(e.exception), 'SOURCE_INDEX_CHANGED_FULL_BUILD_REQUIRED', index)

    def test_script_must_be_new_and_present(self):
        missing = self.source('<head>\n%s\n%s\n%s\n</head>\n' % (self.A, self.N, self.B))
        with self.assertRaisesRegex(tool.Stop, 'ADDED_SCRIPT_NOT_NEW: js/n.js'):
            tool.plan(self.pages, self.src, missing, self.base, self.base)
        existing = self.source('<head>\n%s\n%s\n%s\n</head>\n' % (self.A, self.A.replace('v=1', 'v=7'), self.B))
        with self.assertRaisesRegex(tool.Stop, 'ADDED_SCRIPT_NOT_NEW: js/a.js'):
            tool.plan(self.pages, self.src, existing, self.base, self.base)

    def test_anchor_must_exist_once_in_published_html(self):
        new = self.source('<head>\n%s\n%s\n%s\n</head>\n' % (self.A, self.N, self.B), {'js/n.js': b'n1'})
        html = tool.blob(self.pages, self.base, 'index.html').decode().replace('js/a.js?v=1', 'js/a.js?v=9')
        files = {'index.html': html.encode()}
        m = json.loads(tool.blob(self.pages, self.base, tool.MANIFEST))
        m['index.html'] = hashlib.sha256(files['index.html']).hexdigest()
        files[tool.MANIFEST] = json.dumps(m, sort_keys=True).encode()
        base = commit(self.pages, files)
        with self.assertRaisesRegex(tool.Stop, 'INDEX_ANCHOR_NOT_UNIQUE'):
            tool.plan(self.pages, self.src, new, base, base)


class MultiBriefingPreviewTest(unittest.TestCase):
    """--multi-briefing-preview may only add the one flag to the pinned private relay config."""
    OFF = tool.PRIVATE_RELAY % ''
    ON = tool.PRIVATE_RELAY % ',"multiBriefingPreview":true'
    SCRIPTS = '<script defer src="js/briefing-browser-v2.js?v=2&dev=x"></script><script defer src="js/briefing-host-v2.js?v=2&dev=x"></script>'

    def test_sets_flag_once_and_is_idempotent(self):
        html = '<head>' + self.OFF + self.SCRIPTS + '</head>'
        out = tool.multi_preview(html)
        self.assertEqual(out, html.replace(self.OFF, self.ON))
        self.assertEqual(tool.multi_preview(out), out)

    def test_stops_without_exact_config_or_scripts(self):
        for html in ('<head>' + self.SCRIPTS + '</head>',                                    # no relay config
                     '<head>' + self.OFF + self.OFF + self.SCRIPTS + '</head>',              # duplicated
                     '<head>' + self.OFF.replace('preview.kocoro97', 'other.kocoro97') + self.SCRIPTS + '</head>',  # other endpoint
                     '<head>' + self.OFF + '</head>',                                        # V2 scripts absent
                     '<head>' + self.OFF + self.ON + self.SCRIPTS + '</head>'):              # mixed
            with self.assertRaises(tool.Stop):
                tool.multi_preview(html)

    def test_plan_applies_flag_only_when_asked(self):
        base = PublishDevPagesTest('test_build_replaces_only_unchanged_published_files')
        base.setUp()
        try:
            html = tool.blob(base.pages, base.base, 'index.html').decode()
            files = {'index.html': ('<head>' + self.OFF + self.SCRIPTS.replace('&dev=x', '&dev=' + base.old[:12]) + '</head>' + html).encode()}
            m = json.loads(tool.blob(base.pages, base.base, tool.MANIFEST))
            m['index.html'] = hashlib.sha256(files['index.html']).hexdigest()
            files[tool.MANIFEST] = json.dumps(m, sort_keys=True).encode()
            b2 = commit(base.pages, files)
            run(base.pages, 'push', '-q', 'origin', 'dev-pages')
            plain = tool.plan(base.pages, base.src, base.new, b2, b2)
            self.assertNotIn('multiBriefingPreview', plain['derived']['index.html'].decode())
            on = tool.plan(base.pages, base.src, base.new, b2, b2, multi=True)
            out = on['derived']['index.html'].decode()
            self.assertEqual(out.count('"multiBriefingPreview":true'), 1)
            self.assertEqual(out.replace(',"multiBriefingPreview":true', ''), plain['derived']['index.html'].decode())
            cand = tool.build(base.pages, on, base.new, b2, base.src)
            self.assertEqual(tool.blob(base.pages, cand, 'index.html').decode(), out)
        finally:
            base.tearDown()


if __name__ == '__main__':
    unittest.main()
