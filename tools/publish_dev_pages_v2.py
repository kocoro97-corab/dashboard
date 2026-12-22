#!/usr/bin/env python3
"""Protected publication of an approved source commit to the isolated dev Pages branch.

Builds the new dev-pages commit from Git objects only (no checkout, no working-tree
writes): every published file that is byte-identical to the previously published
source commit is replaced by the same path at the new source commit; everything else
(calendar data, dev-only auth.js, robots, tests, workflows) keeps its exact blob and
mode. index.html gets its `&dev=<12>` cache identifiers renamed and local CSS
links receive the same source identifier, the dev metadata
only its sourceCommit, and asset-manifest.json is recomputed for the same path set.

  check   --pages P --source S --commit C --base B [--ci-run R]   plan + guards, writes nothing
          [--multi-briefing-preview]  also set multiBriefingPreview in the private relay config
  build   (same)                                                   local commit object only
  publish (same) --candidate X                                     push X to dev-pages with lease B
  verify  --pages P --candidate X                                  remote dev-pages == X

Stops on: remote dev-pages != B, CI run not success for exactly C, preserved file or
mode change, unexpected manifest set, identifier count mismatch.
"""
import argparse, difflib, hashlib, json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import route_assets  # noqa: E402

BRANCH = 'dev-pages'
META = 'development-only.json'
MANIFEST = 'asset-manifest.json'
INDEX = 'index.html'
DERIVED = {INDEX, META, MANIFEST}
# Root-level files that may be added to the published site once; afterwards they are ordinary manifest files.
EXTRA_FILES = ('asset-cache-sw.js',)
AUTHOR = {'GIT_AUTHOR_NAME': 'MY INVEST development release', 'GIT_AUTHOR_EMAIL': 'development@users.noreply.github.com',
          'GIT_COMMITTER_NAME': 'MY INVEST development release', 'GIT_COMMITTER_EMAIL': 'development@users.noreply.github.com'}
SHA = re.compile(r'^[0-9a-f]{40}$')
SESSION_MARKER = 'const SESSION_MS=300000;   // 5분. 절대 시각 기준이라 화면 꺼짐·백그라운드에서도 정확히 만료'


def dev_auth(data):
    # Same transform as tools/build_dev_pages.py (relay build): close GAS URLs, 1h dev session.
    text = re.sub(r'const (DEFAULT_GAS_URL|LEGACY_GAS_URL)="[^"]*";', r'const \1="";', data.decode('utf-8'))
    if text.count(SESSION_MARKER) != 1:
        raise Stop('DEV_SESSION_DURATION_MARKER_CHANGED')
    return text.replace(SESSION_MARKER, 'const SESSION_MS=3600000; // Development-only: one hour of user inactivity; background checks do not reset it.').encode('utf-8')


TRANSFORMS = {'js/auth.js': dev_auth}


class Stop(Exception):
    pass


PRIVATE_RELAY = ('<script>window.MYINVEST_PRIVATE_BRIEFING_RELAY=Object.freeze({"profile":"isolated-private-original",'
                 '"endpoint":"https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api"%s});</script>')
MULTI_SCRIPTS = ('<script defer src="js/briefing-browser-v2.js?v=', '<script defer src="js/briefing-host-v2.js?v=')


def multi_preview(html):
    """Opt-in only: same flag tools/build_dev_pages.py sets with enable_multi_briefing_preview.
    The Worker still checks owner binding on every V2 read; this only lets the page ask."""
    on, off = PRIVATE_RELAY % ',"multiBriefingPreview":true', PRIVATE_RELAY % ''
    if html.count(on) == 1 and off not in html:
        return html
    if html.count(off) != 1 or on in html or any(html.count(m) != 1 for m in MULTI_SCRIPTS):
        raise Stop('PRIVATE_RELAY_CONFIG_UNEXPECTED')
    return html.replace(off, on)


SCRIPT_LINE = re.compile(r'<script defer src="(js/[A-Za-z0-9._-]+\.js)\?v=[A-Za-z0-9._-]+"></script>')


def added_scripts(source, old, commit, old_index, new_index, published_paths):
    """The only accepted source index.html change: pure insertion of defer script
    lines for files that are new in the source and absent from the published site.
    Anything else still requires a separately reviewed full build."""
    try:
        a, b = old_index.decode('utf-8').split('\n'), new_index.decode('utf-8').split('\n')
    except UnicodeDecodeError:
        raise Stop('SOURCE_INDEX_CHANGED_FULL_BUILD_REQUIRED')
    inserts = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(a=a, b=b, autojunk=False).get_opcodes():
        if op == 'equal':
            continue
        if op != 'insert' or i1 == 0 or not SCRIPT_LINE.fullmatch(a[i1 - 1]):
            raise Stop('SOURCE_INDEX_CHANGED_FULL_BUILD_REQUIRED')
        for line in b[j1:j2]:
            m = SCRIPT_LINE.fullmatch(line)
            if not m:
                raise Stop('SOURCE_INDEX_CHANGED_FULL_BUILD_REQUIRED')
            path = m.group(1)
            if path in published_paths or blob(source, old, path) is not None or blob(source, commit, path) is None:
                raise Stop('ADDED_SCRIPT_NOT_NEW: ' + path)
        inserts.append((a[i1 - 1], b[j1:j2]))
    paths = [SCRIPT_LINE.fullmatch(l).group(1) for _, lines in inserts for l in lines]
    if not paths or len(set(paths)) != len(paths):
        raise Stop('SOURCE_INDEX_CHANGED_FULL_BUILD_REQUIRED')
    return inserts, paths


def with_dev(line, tag):
    return line[:-len('"></script>')] + tag + '"></script>'


def git(repo, *args, data=None, env=None):
    r = subprocess.run(['git', '-C', repo, *args], input=data, capture_output=True,
                       env={**os.environ, **(env or {})})
    if r.returncode:
        raise Stop('GIT_FAILED: ' + ' '.join(args[:2]) + ': ' + r.stderr.decode(errors='replace').strip()[:200])
    return r.stdout


def blob(repo, rev, path):
    r = subprocess.run(['git', '-C', repo, 'cat-file', 'blob', f'{rev}:{path}'], capture_output=True)
    return r.stdout if r.returncode == 0 else None


def tree(repo, rev):
    out = {}
    for line in git(repo, 'ls-tree', '-r', '-z', rev).split(b'\0'):
        if not line:
            continue
        meta, path = line.split(b'\t', 1)
        mode, kind, oid = meta.decode().split()
        out[path.decode()] = (mode, kind, oid)
    return out


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def ci_ok(run_id, commit):
    out = subprocess.run(['gh', 'api', f'repos/kocoro97-corab/dashboard/actions/runs/{run_id}',
                          '--jq', '[.status,.conclusion,.head_sha]|@tsv'], capture_output=True, text=True)
    if out.returncode:
        raise Stop('CI_UNREADABLE')
    status, conclusion, head = out.stdout.strip().split('\t')
    if (status, conclusion, head) != ('completed', 'success', commit):
        raise Stop(f'CI_NOT_SUCCESS: {status}/{conclusion}/{head[:12]}')


def version_local_styles(html, commit, manifest):
    """Add the dev revision to existing local, manifest-listed stylesheet links.
    Existing revision tags have already been advanced by the caller.
    Never alter external stylesheets, inline styles, or source index.html.
    """
    pattern = re.compile(r'(<link\s+rel="stylesheet"\s+href=")(css/[A-Za-z0-9._/-]+\.css)(\?[^"<>]*?)?(")')
    tag = '&dev=' + commit[:12]

    def update(match):
        prefix, path, query, suffix = match.groups()
        if path not in manifest:
            raise Stop('CSS_LINK_NOT_IN_MANIFEST: ' + path)
        query = query or ''
        if re.search(r'(?:\?|&)dev=', query):
            if not query.endswith(tag) or query.count('dev=') != 1:
                raise Stop('CSS_CACHE_IDENTIFIER_UNEXPECTED: ' + path)
            return match.group(0)
        # Retain the existing v parameter and other query parameters.
        return prefix + path + (query or '?v=1') + tag + suffix

    return pattern.sub(update, html)


def plan(pages, source, commit, base, remote_head, multi=False):
    for v, name in ((commit, 'commit'), (base, 'base')):
        if not SHA.match(v or ''):
            raise Stop('FULL_SHA_REQUIRED: ' + name)
    if remote_head != base:
        raise Stop(f'BASE_MOVED: remote {BRANCH} {remote_head[:12]} != {base[:12]}')
    git(source, 'cat-file', '-e', commit + '^{commit}')
    files = tree(pages, base)
    meta = json.loads(blob(pages, base, META))
    old = meta.get('sourceCommit', '')
    if not SHA.match(old):
        raise Stop('OLD_SOURCE_UNKNOWN')
    git(source, 'cat-file', '-e', old + '^{commit}')
    # This publisher intentionally preserves the deployed HTML structure and path set.
    # A changed source entrypoint needs a separately reviewed full build; otherwise
    # new scripts or removed links can silently be absent while sourceCommit advances.
    old_index, new_index = blob(source, old, INDEX), blob(source, commit, INDEX)
    if old_index is None or new_index is None:
        raise Stop('SOURCE_INDEX_CHANGED_FULL_BUILD_REQUIRED')
    inserts, added_paths = ([], []) if old_index == new_index else added_scripts(source, old, commit, old_index, new_index, files)
    manifest = json.loads(blob(pages, base, MANIFEST))
    for path, digest in manifest.items():
        b = blob(pages, base, path)
        if b is None or sha256(b) != digest:
            raise Stop('BASE_MANIFEST_MISMATCH: ' + path)
    replace, preserve = {}, []
    for path in sorted(manifest):
        if path in DERIVED:
            continue
        published = blob(pages, base, path)
        if path in TRANSFORMS:
            before, after = blob(source, old, path), blob(source, commit, path)
            try:
                derived_before = TRANSFORMS[path](before) if before is not None else None
            except Stop:
                derived_before = None  # not a build-derived file: keep the published bytes
            if derived_before is not None and after is not None and derived_before == published:
                new = TRANSFORMS[path](after)
                if new != published:
                    replace[path] = new
                continue
            preserve.append(path)
            continue
        if blob(source, old, path) == published:
            new = blob(source, commit, path)
            if new is None:
                raise Stop('SOURCE_FILE_REMOVED: ' + path)
            if new != published:
                replace[path] = new
        else:
            preserve.append(path)
    html = blob(pages, base, INDEX).decode('utf-8')
    tag_old, tag_new = '&dev=' + old[:12], '&dev=' + commit[:12]
    count = html.count(tag_old)
    if count == 0 or old[:12] in html.replace(tag_old, ''):
        raise Stop('INDEX_IDENTIFIERS_UNEXPECTED')
    html = html.replace(tag_old, tag_new)
    for anchor, lines in inserts:
        published_anchor = with_dev(anchor, tag_new)
        if html.count(published_anchor + '\n') != 1:
            raise Stop('INDEX_ANCHOR_NOT_UNIQUE: ' + anchor[:80])
        html = html.replace(published_anchor + '\n', published_anchor + '\n' + ''.join(with_dev(l, tag_new) + '\n' for l in lines))
    if multi:
        html = multi_preview(html)
    add = {path: blob(source, commit, path) for path in added_paths}
    for path in EXTRA_FILES:
        data = blob(source, commit, path)
        if data is None or path in manifest:
            continue
        if path in files or blob(source, old, path) is not None:
            raise Stop('EXTRA_FILE_STATE_UNEXPECTED: ' + path)
        add[path] = data
    versioned = version_local_styles(html, commit, {**manifest, **add})
    route_config = blob(source, commit, route_assets.CONFIG)
    if route_config is not None:
        # Development-only split of menu scripts; integrity comes from the exact bytes published here.
        def published_bytes(path):
            if path in TRANSFORMS:
                raise Stop('ROUTE_ASSET_TRANSFORMED_FILE: ' + path)
            if path not in manifest and path not in add:
                return None
            return replace.get(path) or add.get(path) or blob(pages, base, path)
        try:
            versioned, _ = route_assets.apply(versioned, route_config, published_bytes)
        except route_assets.RouteAssetsError as e:
            raise Stop(str(e))
    elif 'id="' + route_assets.BLOCK_ID + '"' in versioned:
        raise Stop('ROUTE_ASSETS_CONFIG_REMOVED_FULL_BUILD_REQUIRED')
    derived = {INDEX: versioned.encode('utf-8')}
    raw_meta = blob(pages, base, META)
    if json.dumps(meta).encode() != raw_meta:
        raise Stop('META_FORMAT_CHANGED')
    derived[META] = json.dumps({**meta, 'sourceCommit': commit}).encode()
    new_manifest = {p: sha256(replace.get(p) or derived.get(p) or blob(pages, base, p)) for p in manifest}
    new_manifest.update({p: sha256(b) for p, b in add.items()})
    if json.dumps(manifest, sort_keys=True).encode() != blob(pages, base, MANIFEST):
        raise Stop('MANIFEST_FORMAT_CHANGED')
    derived[MANIFEST] = json.dumps(new_manifest, sort_keys=True).encode()
    return {'files': files, 'old': old, 'replace': replace, 'derived': derived, 'preserve': preserve, 'add': add,
            'identifiers': count, 'manifest_entries': len(manifest), 'total_files': len(files)}


def build(pages, p, commit, base, source):
    index = os.path.join(git(pages, 'rev-parse', '--absolute-git-dir').decode().strip(), 'myinvest-publish.index')
    env = {'GIT_INDEX_FILE': index}
    try:
        git(pages, 'read-tree', base, env=env)
        for path, data in {**p['replace'], **p['derived'], **p.get('add', {})}.items():
            mode = p['files'][path][0] if path in p['files'] else '100644'
            oid = git(pages, 'hash-object', '-w', '--no-filters', '--stdin', data=data).decode().strip()
            git(pages, 'update-index', *(['--add'] if path in p.get('add', {}) else []), '--cacheinfo', f'{mode},{oid},{path}', env=env)
        new_tree = git(pages, 'write-tree', env=env).decode().strip()
    finally:
        if os.path.exists(index):
            os.remove(index)
    msg = f'Publish approved {commit[:12]} isolated development frontend\n\nSource: {commit}\n'
    stamp = git(source, 'show', '-s', '--format=%cI', commit).decode().strip()  # deterministic: rebuild == same SHA
    env = {**AUTHOR, 'GIT_AUTHOR_DATE': stamp, 'GIT_COMMITTER_DATE': stamp}
    cand = git(pages, 'commit-tree', new_tree, '-p', base, data=msg.encode(), env=env).decode().strip()
    audit(pages, p, base, cand)
    return cand


def audit(pages, p, base, cand):
    before, after = p['files'], tree(pages, cand)
    add = p.get('add', {})
    if set(after) != set(before) | set(add) or set(add) & set(before):
        raise Stop('PATH_SET_CHANGED')
    for path, data in add.items():
        if blob(pages, cand, path) != data or after[path][0] != '100644':
            raise Stop('ADDED_OBJECT_MISMATCH: ' + path)
    changed = sorted(k for k in before if before[k] != after[k])
    expected = sorted(set(p['replace']) | {k for k in p['derived'] if p['derived'][k] != blob(pages, base, k)})
    if changed != expected:
        raise Stop('UNEXPECTED_CHANGE: ' + ','.join(sorted(set(changed) ^ set(expected)))[:300])
    for path in p['preserve']:
        if before[path] != after[path]:
            raise Stop('PRESERVED_FILE_CHANGED: ' + path)
    for path, data in {**p['replace'], **p['derived']}.items():
        if blob(pages, cand, path) != data or after[path][0] != before[path][0]:
            raise Stop('WRITTEN_OBJECT_MISMATCH: ' + path)
    manifest = json.loads(blob(pages, cand, MANIFEST))
    for path, digest in manifest.items():
        if sha256(blob(pages, cand, path)) != digest:
            raise Stop('CANDIDATE_MANIFEST_MISMATCH: ' + path)


def remote_head(pages, remote):
    git(pages, 'fetch', '-q', remote, f'+refs/heads/{BRANCH}:refs/remotes/{remote}/{BRANCH}')
    return git(pages, 'rev-parse', f'refs/remotes/{remote}/{BRANCH}').decode().strip()


def main(argv=None, ci=ci_ok):
    ap = argparse.ArgumentParser()
    ap.add_argument('action', choices=['check', 'build', 'publish', 'verify'])
    ap.add_argument('--pages', required=True)
    ap.add_argument('--source')
    ap.add_argument('--commit')
    ap.add_argument('--base')
    ap.add_argument('--ci-run')
    ap.add_argument('--candidate')
    ap.add_argument('--remote', default='origin')
    ap.add_argument('--multi-briefing-preview', action='store_true', help='enable the isolated V2 multi-briefing view')
    a = ap.parse_args(argv)
    try:
        if a.action == 'verify':
            head = remote_head(a.pages, a.remote)
            if head != a.candidate:
                raise Stop(f'REMOTE_NOT_CANDIDATE: {head[:12]}')
            print('VERIFIED', head)
            return 0
        if not a.ci_run:
            raise Stop('CI_RUN_REQUIRED')
        ci(a.ci_run, a.commit)
        p = plan(a.pages, a.source, a.commit, a.base, remote_head(a.pages, a.remote), a.multi_briefing_preview)
        print(f"old source {p['old'][:12]} -> {a.commit[:12]} | replace {len(p['replace'])} | derived {len(p['derived'])} | "
              f"preserved {len(p['preserve'])} | identifiers {p['identifiers']} | manifest {p['manifest_entries']} | files {p['total_files']}")
        for path in sorted(p['replace']):
            print('  replace', path)
        if a.action == 'check':
            print('CHECK_OK: nothing written')
            return 0
        cand = build(a.pages, p, a.commit, a.base, a.source)
        if a.action == 'build':
            print('BUILT', cand, '(local object only, not pushed)')
            return 0
        if a.candidate != cand:
            raise Stop('CANDIDATE_NOT_REPRODUCED: rebuilt ' + cand[:12])
        git(a.pages, 'push', f'--force-with-lease={BRANCH}:{a.base}', a.remote, f'{cand}:refs/heads/{BRANCH}')
        print('PUSHED', cand)
        return 0
    except Stop as e:
        print('STOP', e, file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
