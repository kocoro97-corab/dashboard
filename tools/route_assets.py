"""Development build only: move menu-only scripts out of index.html into a verified list.

config/route-assets-v1.json names which scripts belong to one menu. This transform
removes those `<script defer>` lines from a built/published development index.html and
writes, right before js/route-assets-v1.js, a non-executed JSON block

  <script type="application/json" id="myinvestRouteAssets">{"v":1,"groups":...,"routes":...}</script>

where every file carries its SHA-256 subresource integrity computed from the exact bytes
that will be published. js/route-assets-v1.js fetches a menu's files (same origin, SRI,
original order) when that menu first opens. Source/production index.html is never changed.

The transform is idempotent: a page that already holds the block keeps its entries and
gets fresh integrity values. Any change that cannot be expressed that way (a file moved
back to the shared list, a new menu file while a block already exists) stops and asks for
a separately reviewed full build.
"""
import base64
import hashlib
import json
import re

CONFIG = 'config/route-assets-v1.json'
LOADER = 'js/route-assets-v1.js'
BLOCK_ID = 'myinvestRouteAssets'
_NAME = re.compile(r'[a-z][a-z0-9-]{0,31}')
_FILE = re.compile(r'[A-Za-z0-9._-]+\.js')
_SRI = re.compile(r'sha256-[A-Za-z0-9+/]{43}=')
# A loader attribute that pins another published file; refreshed from that file's bytes.
ATTR_SOURCES = {'data-review-integrity': 'js/investment-review-panel-v1.js'}
_LINE = re.compile(r'<script defer (?:data-review-integrity="(sha256-[A-Za-z0-9+/]{43}=)" )?'
                   r'src="(js/[A-Za-z0-9._-]+\.js)(\?v=[A-Za-z0-9._-]+)(?:&dev=[0-9a-f]{12})?"></script>')
_LOADER_LINE = re.compile(r'<script defer src="js/route-assets-v1\.js\?v=[A-Za-z0-9._-]+(?:&dev=[0-9a-f]{12})?"></script>')
_BLOCK = re.compile(r'<script type="application/json" id="myinvestRouteAssets">([^<]*)</script>\n')


class RouteAssetsError(ValueError):
    pass


def load_config(raw):
    """Validate the source configuration; returns (groups: {name: [file]}, routes: {page: [group]})."""
    try:
        doc = json.loads(raw)
    except (TypeError, ValueError):
        raise RouteAssetsError('ROUTE_ASSETS_CONFIG_INVALID')
    if not isinstance(doc, dict) or doc.get('v') != 1 or set(doc) - {'v', 'note', 'groups', 'routes'}:
        raise RouteAssetsError('ROUTE_ASSETS_CONFIG_INVALID')
    groups, routes, seen = {}, {}, set()
    for name, files in (doc.get('groups') or {}).items():
        if not _NAME.fullmatch(name) or not isinstance(files, list) or not files:
            raise RouteAssetsError('ROUTE_ASSETS_CONFIG_INVALID')
        for f in files:
            if not isinstance(f, str) or not _FILE.fullmatch(f) or f in seen or f == 'route-assets-v1.js':
                raise RouteAssetsError('ROUTE_ASSETS_CONFIG_INVALID')
            seen.add(f)
        groups[name] = list(files)
    for page, names in (doc.get('routes') or {}).items():
        if (not _NAME.fullmatch(page) or not isinstance(names, list) or len(set(names)) != len(names)
                or any(n not in groups for n in names)):
            raise RouteAssetsError('ROUTE_ASSETS_CONFIG_INVALID')
        routes[page] = list(names)
    if not groups or not routes:
        raise RouteAssetsError('ROUTE_ASSETS_CONFIG_INVALID')
    return groups, routes


def sri(data):
    return 'sha256-' + base64.b64encode(hashlib.sha256(data).digest()).decode('ascii')


def apply(html, config_raw, read):
    """Return (html, lazy_paths). `read(path)` gives the exact published bytes of js/<file> or None."""
    groups, routes = load_config(config_raw)
    group_of = {f: g for g, files in groups.items() for f in files}
    if len(_LOADER_LINE.findall(html)) != 1:
        raise RouteAssetsError('ROUTE_ASSETS_LOADER_LINE_REQUIRED')
    entries = {}  # file -> {'src', 'attrs', 'order'}
    blocks = _BLOCK.findall(html)
    if len(blocks) > 1 or html.count('id="' + BLOCK_ID + '"') != len(blocks):
        raise RouteAssetsError('ROUTE_ASSETS_BLOCK_UNEXPECTED')
    if blocks:
        try:
            old = json.loads(blocks[0])
        except ValueError:
            raise RouteAssetsError('ROUTE_ASSETS_BLOCK_UNEXPECTED')
        for files in (old.get('groups') or {}).values():
            for f in files:
                name = f['src'][3:f['src'].index('?')]
                if name not in group_of:
                    # Moving a file back to the shared list needs its original position: full build.
                    raise RouteAssetsError('ROUTE_ASSETS_CONFIG_SHRANK_FULL_BUILD_REQUIRED: ' + name)
                entries[name] = {'src': f['src'], 'attrs': dict(f.get('attrs') or {}), 'order': f['i']}
        html = _BLOCK.sub('', html, count=1)
    kept, moved = [], []
    for line in html.split('\n'):
        m = _LINE.fullmatch(line)
        if m and m.group(2)[3:] in group_of:
            name = m.group(2)[3:]
            if name in entries:
                raise RouteAssetsError('ROUTE_ASSETS_DUPLICATE: ' + name)
            attrs = {'data-review-integrity': m.group(1)} if m.group(1) else {}
            moved.append(name)
            entries[name] = {'src': m.group(2) + m.group(3), 'attrs': attrs, 'order': len(moved) - 1}
            continue
        if 'src="js/' in line and any(('src="js/' + f + '?') in line for f in group_of):
            raise RouteAssetsError('ROUTE_ASSETS_SCRIPT_LINE_FORMAT: ' + line[:80])
        kept.append(line)
    if blocks and moved:
        # The relative order of a new menu file and the existing list is unknown here.
        raise RouteAssetsError('ROUTE_ASSETS_NEW_FILE_FULL_BUILD_REQUIRED: ' + moved[0])
    if not entries:
        raise RouteAssetsError('ROUTE_ASSETS_NOTHING_TO_MOVE')
    html = '\n'.join(kept)
    out_groups = {}
    for g, files in groups.items():
        listed = []
        for f in files:
            e = entries.get(f)
            if e is None:
                continue  # not part of this build (e.g. a dev-only option that is off)
            data = read('js/' + f)
            if data is None:
                raise RouteAssetsError('ROUTE_ASSETS_FILE_MISSING: ' + f)
            item = {'src': e['src'], 'integrity': sri(data), 'i': e['order']}
            if e['attrs']:
                if set(e['attrs']) != {'data-review-integrity'} or not _SRI.fullmatch(e['attrs']['data-review-integrity']):
                    raise RouteAssetsError('ROUTE_ASSETS_ATTRS_UNEXPECTED: ' + f)
                pinned = read(ATTR_SOURCES['data-review-integrity'])
                if pinned is None:
                    raise RouteAssetsError('ROUTE_ASSETS_FILE_MISSING: ' + ATTR_SOURCES['data-review-integrity'])
                # Older incremental publishes kept a stale value here, so the panel failed its check.
                item['attrs'] = {'data-review-integrity': sri(pinned)}
            listed.append(item)
        if listed:
            out_groups[g] = listed
    out_routes = {p: [n for n in names if n in out_groups] for p, names in routes.items()}
    out_routes = {p: names for p, names in out_routes.items() if names}
    block = json.dumps({'v': 1, 'groups': out_groups, 'routes': out_routes}, separators=(',', ':'), sort_keys=True)
    block = block.replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026')
    loader = _LOADER_LINE.search(html).group(0)
    html = html.replace(loader, '<script type="application/json" id="' + BLOCK_ID + '">' + block + '</script>\n' + loader, 1)
    return html, sorted('js/' + f for f in entries)
