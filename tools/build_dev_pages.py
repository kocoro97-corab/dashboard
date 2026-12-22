"""Export only public frontend assets to a NEW development Pages artifact.
Never copy GAS, credentials, private configurations, source backups or CI files.
"""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
from datetime import datetime

ROOT = Path(__file__).resolve().parents[1]
PAGE = 'https://kocoro97-corab.github.io/dashboard-v2-dev/'


def fixed_relay(value):
    from urllib.parse import urlsplit
    if not isinstance(value,str):raise ValueError('PERSISTENT_RELAY_ENDPOINT_INVALID')
    u=urlsplit(value)
    if not re.fullmatch(r'https://[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.workers\.dev/api',value) or u.port or u.username or u.password or u.query or u.fragment:
        raise ValueError('PERSISTENT_RELAY_ENDPOINT_INVALID')
    return value


def build(output, root=ROOT, relay_endpoint=None, *, use_public_config=True, public_data=None,
          source_branch='feat/nh-integration-v2', source_revision=None, private_briefing_endpoint=None, include_investment_read_adapter=False, preserve_verified_bls_history=False, saved_index_providers=None, enable_multi_briefing_preview=False, split_route_assets=False):
    # Only the original V2 branch and this specific isolated performance review
    # may identify the source of a development Pages artifact.
    if source_branch not in ('feat/nh-integration-v2','fix/visible-first-market-20261125','fix/visible-first-data-20261125','fix/relay-timing-diagnostics-20261125','fix/relay-retry-isolation-preview-20261126','feat/mobile-sector-news-calendar-ui-20261126','fix/verified-query-performance-20261126','feat/private-original-briefing-read-20261126','fix/validated-candidate-20261129','fix/private-briefing-sheets-20261202'):
        raise ValueError('DEV_SOURCE_BRANCH_NOT_APPROVED')
    if preserve_verified_bls_history and (source_branch!='fix/private-briefing-sheets-20261202' or public_data is None):
        raise ValueError('DEV_HISTORICAL_OVERLAY_NOT_APPROVED')
    public_config=root/'config/development-relay.json'
    if use_public_config and relay_endpoint is None and public_config.is_file():
        doc=json.loads(public_config.read_text())
        if set(doc)!={'profile','endpoint'} or doc['profile']!='isolated-persistent':raise ValueError('PERSISTENT_RELAY_CONFIG_INVALID')
        relay_endpoint=doc['endpoint']
    if relay_endpoint is not None:relay_endpoint=fixed_relay(relay_endpoint)
    private_endpoint='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api'
    if enable_multi_briefing_preview is not False and (enable_multi_briefing_preview is not True or not private_briefing_endpoint):
        raise ValueError('DEV_MULTI_BRIEFING_REQUIRES_ISOLATED_READER')
    if private_briefing_endpoint is not None and (private_briefing_endpoint!=private_endpoint or relay_endpoint!='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api' or source_branch not in ('feat/private-original-briefing-read-20261126','fix/validated-candidate-20261129','fix/private-briefing-sheets-20261202')):
        raise ValueError('DEV_PRIVATE_READER_ENDPOINT_INVALID')
    output = Path(output)
    if output.exists() and any(output.iterdir()):
        raise ValueError('DEV_OUTPUT_NOT_EMPTY')
    output.mkdir(parents=True, exist_ok=True)
    revision = source_revision
    if revision is None:
        revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
    if not isinstance(revision, str) or not re.fullmatch(r'[0-9a-f]{40}', revision):
        raise ValueError('DEV_SOURCE_SHA_INVALID')
    text = (root / 'index.html').read_text()
    text = '\n'.join(line for line in text.splitlines() if 'https://cdn.jsdelivr.net/npm/tesseract' not in line)
    text = text.replace('<head>', '<head>\n<meta name="referrer" content="strict-origin-when-cross-origin">\n'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; '
        'script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\'; style-src \'self\' \'unsafe-inline\'; '
        'img-src \'self\' data:; connect-src \'self\' data: https://*.trycloudflare.com; '
        'frame-src https://s.tradingview.com; worker-src \'self\'; form-action \'none\'; base-uri \'none\'">')
    if relay_endpoint:
        from urllib.parse import urlsplit
        text=text.replace("https://*.trycloudflare.com;","https://*.trycloudflare.com "+urlsplit(relay_endpoint).scheme+'://'+urlsplit(relay_endpoint).netloc+';')
    if relay_endpoint == 'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api':
        # Exact development consent routes only; no wildcard form destinations.
        text=text.replace("form-action 'none'", "form-action https://myinvest-v2-dev-relay.kocoro97.workers.dev/oauth/google/start https://accounts.google.com/o/oauth2/v2/auth")
    if private_briefing_endpoint:
        text=text.replace("https://*.trycloudflare.com ","https://*.trycloudflare.com https://myinvest-v2-private-original-preview.kocoro97.workers.dev ")
    debug_anchor = '<script defer src="js/debug.js?v=3-safe"></script>'
    if text.count(debug_anchor) != 1:raise ValueError('DEV_DIAGNOSTIC_ANCHOR_CHANGED')
    text = text.replace(debug_anchor, '<script>window.MYINVEST_DEV_DIAGNOSTICS=true;</script>\n<script defer src="js/development-diagnostics.js?v=1"></script>\n'+debug_anchor)
    marker = '<script defer src="js/transport.js?v=5-saved-navigation"></script>'
    if text.count(marker) != 1:
        raise ValueError('DEV_TRANSPORT_MARKER_CHANGED')
    if relay_endpoint:
        text=text.replace(marker, '<script>window.MYINVEST_PERSISTENT_RELAY=Object.freeze('+json.dumps({'profile':'isolated','endpoint':relay_endpoint},separators=(',',':'))+');</script>\n'+marker)
    if private_briefing_endpoint:
        text=text.replace(marker,'<script>window.MYINVEST_PRIVATE_BRIEFING_RELAY=Object.freeze('+json.dumps({'profile':'isolated-private-original','endpoint':private_briefing_endpoint,**({'multiBriefingPreview': True} if enable_multi_briefing_preview else {})},separators=(',',':'))+');</script>\n'+marker)
    text = text.replace(marker, '<script>window.MYINVEST_TRANSPORT_CONFIG={mode:"relay",endpoint:"",devSession:true};</script>\n<script defer src="js/dev_market.js?v=1"></script>\n<script defer src="js/dev_inspection.js?v=1"></script>\n<script defer src="js/dev_connect.js?v=2"></script>\n' + marker)
    # Multi-briefing scripts are limited to the existing isolated development reader.
    if private_briefing_endpoint:
        briefing_anchor = '<script defer src="js/private-original-briefing.js?v=9-display-freshness"></script>'
        if text.count(briefing_anchor) != 1: raise ValueError('DEV_BRIEFING_ANCHOR_CHANGED')
        text = text.replace(briefing_anchor, briefing_anchor + '\n<script defer src="js/briefing-browser-v2.js?v=2-display-freshness"></script>\n<script defer src="js/briefing-host-v2.js?v=2-session-limit"></script>', 1)
    # Development OCR remains available from pinned local assets, but is requested
    # by dev_ocr.js only after explicit user-granted development access.
    text = text.replace(marker, '<script defer src="js/dev_ocr.js?v=2-lazy"></script>\n'+marker)
    # Only the isolated development artifact receives the optional manual strategy
    # comparator. Production index.html, NEWS/PR#8 and live endpoints stay untouched.
    strategy_anchor = '<script defer src="js/page-strategy.js?v=12-verified-close-context"></script>'
    if text.count(strategy_anchor) != 1:
        raise ValueError('DEV_STRATEGY_ANCHOR_CHANGED')
    strategy_optional_modules = (
        'market-evidence-gate-v1.js',
        'market-session-context-v1.js',
        'strategy-risk-capacity-v1.js',
        'strategy-scenario-compare-v1.js',
        'strategy-market-link-v1.js',
        'five-minute-read-candidate-v1.js',
        'five-minute-reference-panel-v1.js',
        'strategy-scenario-compare-panel-v1.js',
    )
    if type(include_investment_read_adapter) is not bool:
        raise ValueError('DEV_INVESTMENT_ADAPTER_FLAG_INVALID')
    if include_investment_read_adapter:
        if source_branch != 'fix/validated-candidate-20261129' or relay_endpoint != 'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api':
            raise ValueError('DEV_INVESTMENT_ADAPTER_PROFILE_INVALID')
        # Package code only: endpoint and authority are not set by this builder.
        local_assets = ('investment-read-source-v1.js','investment-read-dev-binding-v1.js','dev-investment-read-v1.js')
        text = text.replace(strategy_anchor, ''.join(
            '<script defer src="js/' + name + '?v=1"></script>\n' for name in local_assets
        ) + strategy_anchor)
    compare_scripts = ''.join('<script defer src="js/' + name + '?v=1"></script>\n'
                              for name in strategy_optional_modules)
    text = text.replace(strategy_anchor, compare_scripts + strategy_anchor)
    shell_anchor='<script defer src="js/app-shell.js?v=13-background-continuation"></script>'
    if text.count(shell_anchor)!=1:raise ValueError('DEV_SHELL_ANCHOR_CHANGED')
    text=text.replace(shell_anchor, '<script defer src="js/market-saved-panel-v1.js?v=3-saved-navigation"></script>\n<script defer src="js/resource-monitor-view-v1.js?v=1"></script>\n<script defer src="js/resource-monitor-panel-v1.js?v=2-collection-evidence"></script>\n<script defer src="js/page-diagnostics.js?v=12-comparison-evidence"></script>\n<script defer src="js/view-idle-preload.js?v=3-unified-rotation"></script>\n'+shell_anchor)
    # Explicit build-time opt-in to the existing Worker pilot; default public
    # builds do not probe an unverified route or broaden the supported scopes.
    if saved_index_providers is not None:
        if (relay_endpoint != 'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'
                or not isinstance(saved_index_providers,dict) or not 1 <= len(saved_index_providers) <= 2
                or any(not isinstance(k,str) or not re.fullmatch(r'[a-z][a-z0-9-]{0,31}',k)
                       or re.match(r'^nh(?:$|-)',k,re.I) or v not in ('N','Y')
                       for k,v in saved_index_providers.items())
                or len(set(saved_index_providers.values())) != len(saved_index_providers)):
            raise ValueError('DEV_SAVED_INDEX_PROFILE_INVALID')
        binding={'enabled':True,'profile':'krx-saved-index-only',
                 'endpoint':relay_endpoint+'/market-saved-v1','nativeHeadStart':True,
                 'nativeIndexReuse':{'enabled':True,'targets':{
                      '^KS11':{'venue':'KRX','listing':'KRX:KOSPI','basis':'INDEX:price'},
                      '^KQ11':{'venue':'KRX','listing':'KRX:KOSDAQ','basis':'INDEX:price'}},
                    'providers':saved_index_providers}}
        text=text.replace(shell_anchor,'<script>window.MYINVEST_MARKET_SAVED_CONFIG=Object.freeze('+
                          json.dumps(binding,separators=(',',':'))+');</script>\n'+shell_anchor)
    auth_anchor = '<script defer src="js/auth.js?v=16-account-lifecycle"></script>'
    if text.count(auth_anchor) != 1:
        raise ValueError('DEV_AUTH_ANCHOR_CHANGED')
    text = text.replace(auth_anchor, auth_anchor + '\n<script defer src="js/dev_session.js?v=1"></script>')
    # The optional private view remains a public JS asset, but is fetched only
    # after an eligible coach route opens. The production HTML is untouched.
    review_file = 'investment-review-panel-v1.js'
    eager_review = '<script defer src="js/' + review_file + '?v=2-holding"></script>'
    coach_tag = re.compile(r'<script defer src="js/page-invest-coach-v1\.js\?[^" ]+"></script>')
    if text.count(eager_review) != 1 or len(coach_tag.findall(text)) != 1:
        raise ValueError('DEV_COACH_ASSET_MARKER_CHANGED')
    review_path = root / 'js' / review_file
    if review_path.is_symlink():
        raise ValueError('DEV_ASSET_SYMLINK')
    review_sri = base64.b64encode(hashlib.sha256(review_path.read_bytes()).digest()).decode('ascii')
    text = coach_tag.sub(lambda m: m[0].replace('<script defer ', '<script defer data-review-integrity="sha256-'+review_sri+'" ', 1),
                         text.replace(eager_review+'\n', ''))
    text = re.sub(r'(src="js/[^"?]+\?[^" ]+)(")', lambda m: m[1] + '&dev=' + revision[:12] + m[2], text)
    assets = {'js': set(re.findall(r'src="js/([A-Za-z0-9_-]+\.js)', text)),
              'css': set(re.findall(r'href="css/([A-Za-z0-9_-]+\.css)', text))}
    # Full builds must keep the same cache revision policy as partial publishes.
    from publish_dev_pages_v2 import version_local_styles
    text = version_local_styles(text, revision, {'css/'+name for name in assets['css']})
    (output / 'index.html').write_text(text)
    assets['js'].add(review_file)
    for folder, names in assets.items():
        target = output / folder
        target.mkdir()
        for name in sorted(names):
            source = root / folder / name
            if source.is_symlink():
                raise ValueError('DEV_ASSET_SYMLINK')
            if source.name == 'auth.js':
                closed = re.sub(r'const (DEFAULT_GAS_URL|LEGACY_GAS_URL)="[^"]*";', r'const \1="";', source.read_text())
                session_marker = 'const SESSION_MS=300000;   // 5분. 절대 시각 기준이라 화면 꺼짐·백그라운드에서도 정확히 만료'
                if closed.count(session_marker) != 1:
                    raise ValueError('DEV_SESSION_DURATION_MARKER_CHANGED')
                if relay_endpoint:
                    closed = closed.replace(session_marker, 'const SESSION_MS=3600000; // Development-only: one hour of user inactivity; background checks do not reset it.')
                (target / source.name).write_text(closed)
            else:
                shutil.copyfile(source, target / source.name)
    if type(split_route_assets) is not bool:
        raise ValueError('DEV_ROUTE_ASSETS_FLAG_INVALID')
    if split_route_assets:
        # Opt-in: menu-only scripts leave index.html and are fetched (with SRI) when the menu opens.
        import route_assets
        def built(path):
            file = output / path
            return file.read_bytes() if file.is_file() and not file.is_symlink() else None
        index_text, _ = route_assets.apply((output / 'index.html').read_text(), (root / route_assets.CONFIG).read_text(), built)
        (output / 'index.html').write_text(index_text)
    (output / 'data').mkdir()
    shutil.copyfile(root / 'data/krx-instruments.json', output / 'data/krx-instruments.json')
    shutil.copyfile(root / 'data/us-theme-instruments.json', output / 'data/us-theme-instruments.json')
    shutil.copyfile(root / 'data/us-instruments.json', output / 'data/us-instruments.json')
    shutil.copyfile(root / 'data/account-test-holdings.json', output / 'data/account-test-holdings.json')
    # Explicit calendar files only; server/OAuth/private files are never exported.
    calendar_validation=[]
    prior_status=[]
    if public_data is not None:
        public_data=Path(public_data)
        status=public_data.parent/'calendar-data-status.json'
        if status.is_symlink():raise ValueError('DEV_CALENDAR_ASSET_SYMLINK')
        if status.is_file() and status.stat().st_size<=16384:
            try:
                parsed=json.loads(status.read_text())
                if isinstance(parsed,list) and len(parsed)<=5:prior_status=parsed
            except (ValueError,OSError):pass
    def checked_calendar(file, allow_history=False):
        if file.is_symlink():raise ValueError('DEV_CALENDAR_ASSET_SYMLINK')
        if not file.is_file():return None
        raw=file.read_bytes()
        if len(raw)>1500000:return None
        program="const fs=require('fs');const {validate}=require(process.argv[1]);const d=JSON.parse(fs.readFileSync(0,'utf8'));let m;try{m=validate(d)}catch(e){const age=Date.now()-Date.parse(d.retrievedAt);if(process.argv[2]!=='history'||d.source!=='BLS'||!Number.isFinite(age)||age<=48*3600000)throw e;m={...validate(d,Date.parse(d.retrievedAt)),expired:true}}console.log(JSON.stringify(m))"
        check=subprocess.run(['node','-e',program,str(root/'scripts/validate-calendar-snapshots.cjs'),'history' if allow_history else 'current'],input=raw,cwd=root,capture_output=True)
        if check.returncode:return None
        return raw,json.loads(check.stdout)
    def calendar_time(value):return datetime.fromisoformat(value.replace('Z','+00:00')).timestamp()
    def preserve_collection_failure(row, retrieved_at, source):
        for old in prior_status:
            if not (isinstance(old,dict) and old.get('file')==row['file'] and
                    old.get('status')=='FAILED' and old.get('retrievedAt')==retrieved_at):continue
            row.update(status='FAILED',source=source,retrievedAt=retrieved_at)
            attempted=old.get('attemptedAt')
            if isinstance(attempted,str) and len(attempted)<=64 and not any(ord(c)<32 or ord(c)==127 for c in attempted):
                try:
                    if datetime.fromisoformat(attempted.replace('Z','+00:00')).utcoffset() is not None:
                        row['attemptedAt']=attempted
                except ValueError:pass
            break
        return row
    for name in ['economic-events.json','bea-events.json','bok-stats-events.json','earnings-events.json','policy-events.json']:
        selected=checked_calendar(root/'data'/name)
        if public_data is not None:
            candidate=checked_calendar(public_data/name,allow_history=preserve_verified_bls_history and name=='economic-events.json')
            if candidate and (not selected or calendar_time(candidate[1]['retrievedAt'])>=calendar_time(selected[1]['retrievedAt'])):selected=candidate
        if not selected:
            # Explicit unavailable resource, never an empty successful schedule.
            expected={'economic-events.json':'BLS','bea-events.json':'BEA','bok-stats-events.json':'BOK','earnings-events.json':'VERIFIED_EARNINGS','policy-events.json':'OFFICIAL_POLICY'}[name]
            (output/'data'/name).write_text(json.dumps({'schemaVersion':1,'source':expected,'status':'unavailable','reason':'NO_FRESH_VERIFIED_SNAPSHOT','retrievedAt':None,'events':[]}))
            calendar_validation.append(preserve_collection_failure({'file':name,'status':'UNAVAILABLE'},None,expected));continue
        raw,metadata=selected
        (output/'data'/name).write_bytes(raw)
        row={'file':name,'status':'EXPIRED' if metadata.get('expired') else 'VERIFIED',**metadata}
        preserve_collection_failure(row,metadata['retrievedAt'],metadata['source'])
        calendar_validation.append(row)
    (output/'calendar-data-status.json').write_text(json.dumps(calendar_validation))
    ocr = root / 'vendor/ocr'
    pinned = json.loads((ocr / 'manifest.json').read_text())
    for name, digest in pinned['sha256'].items():
        source = ocr / name
        if source.is_symlink() or source.parent != ocr or hashlib.sha256(source.read_bytes()).hexdigest() != digest:
            raise ValueError('DEV_OCR_ASSET_INVALID')
        target = output / 'vendor/ocr' / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    shutil.copyfile(ocr / 'manifest.json', output / 'vendor/ocr/manifest.json')
    asset_cache = root / 'asset-cache-sw.js'
    if asset_cache.is_symlink():
        raise ValueError('DEV_ASSET_SYMLINK')
    if asset_cache.is_file():
        shutil.copyfile(asset_cache, output / asset_cache.name)
    (output / '.nojekyll').write_text('')
    (output / 'robots.txt').write_text('User-agent: *\nDisallow: /\n')
    (output / 'development-only.json').write_text(json.dumps({'myinvestDevelopmentOnly': True, 'authOnly': False, 'publicMarketCapable': True, 'nhAccountQueries': False, 'storageWrites': False, 'screenInspection': True, 'sourceBranch': source_branch, 'sourceCommit': revision}))
    manifest = {p.relative_to(output).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                for p in sorted(output.rglob('*')) if p.is_file()}
    (output / 'asset-manifest.json').write_text(json.dumps(manifest, sort_keys=True))
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--relay-endpoint',help='Verified fixed development Worker URL; never a GAS URL or credential')
    parser.add_argument('--preserve-public-data',type=Path,help='Existing development Pages data directory; carry forward only fresher validated public schedules')
    parser.add_argument('--split-route-assets',action='store_true',help='Fetch menu-only scripts when the menu opens (config/route-assets-v1.json)')
    args = parser.parse_args()
    build(args.output,relay_endpoint=args.relay_endpoint,public_data=args.preserve_public_data,split_route_assets=args.split_route_assets)
    print(json.dumps({'status': 'PASS', 'artifact': 'DEV_FRONTEND_ONLY', 'secretsIncluded': False}))
