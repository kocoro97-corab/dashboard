"""Bounded verification for named public-only assets used by development Pages."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from dev_artifact_recovery_rehearsal import DATA, OPTIONAL_ROOT_FILES, PATTERNS, ROOT_FILES

CALENDARS = frozenset({'data/economic-events.json', 'data/bea-events.json',
                       'data/bok-stats-events.json', 'data/earnings-events.json',
                       'data/policy-events.json', 'calendar-data-status.json'})
REFERENCES = ('data/us-instruments.json', 'data/us-theme-instruments.json')
PUBLIC_DATA = CALENDARS | set(REFERENCES)
PATH = re.compile(r'(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+')
HASH = re.compile(r'[a-f0-9]{64}')
QUERY = re.compile(r'[A-Za-z0-9_=.&-]{1,160}')
MAX_PUBLIC_ASSET = 10 * 1024 * 1024
MAX_PUBLIC_SET = 250


def file_name(name):
    return (isinstance(name,str) and bool(PATH.fullmatch(name)) and
            not {'.','..','.git'}.intersection(part.casefold() for part in name.split('/')))


def managed_name(name):
    return (file_name(name) and (name in ROOT_FILES|OPTIONAL_ROOT_FILES or name in {'data/'+asset for asset in DATA}
            or any(re.fullmatch(pattern,name) for pattern in PATTERNS)))


def receipt_url(value):
    if value=='':
        return True
    if not isinstance(value,str):
        return False
    try:
        p=urlsplit(value)
    except ValueError:
        return False
    return (not p.scheme and not p.netloc and not p.fragment and file_name(p.path)
            and (not p.query or QUERY.fullmatch(p.query)) and
            value==p.path+('?' + p.query if p.query else ''))


def safe_path(root, name):
    if not file_name(name):
        raise ValueError('INVALID_PUBLIC_PATH')
    path = root
    for component in name.split('/'):
        path = path / component
        if path.is_symlink():
            raise ValueError('PUBLIC_PATH_SYMLINK')
    return path


def read_asset(root, name):
    f = safe_path(root, name)
    if not f.is_file():
        raise ValueError('PUBLIC_ASSET_MISSING')
    with f.open('rb') as stream:
        data = stream.read(MAX_PUBLIC_ASSET + 1)
    if len(data) > MAX_PUBLIC_ASSET:
        raise ValueError('PUBLIC_ASSET_TOO_LARGE')
    return data


def unique_json(raw):
    def pairs(items):
        result = dict(items)
        if len(result) != len(items):
            raise ValueError('PUBLIC_JSON_DUPLICATE_KEY')
        return result
    return json.loads(raw,object_pairs_hook=pairs)


def checked_manifest(root):
    raw = read_asset(root,'asset-manifest.json')
    manifest = unique_json(raw)
    if (not isinstance(manifest,dict) or not 1<=len(manifest)<=MAX_PUBLIC_SET or
            'asset-manifest.json' in manifest or
            any(not managed_name(k) or not isinstance(v,str) or not HASH.fullmatch(v)
                for k,v in manifest.items())):
        raise ValueError('INVALID_PUBLIC_MANIFEST')
    return raw,manifest


def bound_asset(root, manifest, name):
    data = read_asset(root,name)
    if sha256(data).hexdigest() != manifest.get(name):
        raise ValueError('PUBLIC_ASSET_DIGEST_MISMATCH')
    return data


def snapshot_public_data(prior, destination):
    """Carry forward only digest-bound assets from the pinned checkout."""
    _,manifest = checked_manifest(prior)
    for name in sorted(PUBLIC_DATA):
        if name not in manifest and not safe_path(prior,name).exists():
            if name in REFERENCES:
                raise ValueError('PUBLIC_REFERENCE_PAIR_MISSING')
            continue
        data = bound_asset(prior,manifest,name)
        file = destination / name
        file.parent.mkdir(parents=True,exist_ok=True)
        file.write_bytes(data)


def require_calendar_non_regression(artifact, prior, manifest):
    # The exporter's strict parser decides what may be published. If it rejects
    # an active older collection, stop rather than silently replacing it with
    # unavailable or older data on a frontend publish or approved recovery.
    statuses = safe_path(prior,'calendar-data-status.json')
    old_rows = unique_json(read_asset(prior,'calendar-data-status.json')) if statuses.exists() else []
    new_rows = unique_json(bound_asset(artifact,manifest,'calendar-data-status.json'))
    if (not isinstance(old_rows,list) or not isinstance(new_rows,list) or
        any(not isinstance(row,dict) for row in [*old_rows,*new_rows])):
        raise ValueError('INVALID_CALENDAR_STATUS')
    for name in CALENDARS - {'calendar-data-status.json'}:
        if not safe_path(prior,name).exists():
            continue
        old = read_asset(prior,name)
        previous = unique_json(old)
        if not isinstance(previous,dict):
            raise ValueError('INVALID_CALENDAR_STATUS')
        previous_at = previous.get('retrievedAt')
        if previous_at is None:
            continue
        now = bound_asset(artifact,manifest,name)
        current = unique_json(now)
        if not isinstance(current,dict) or not current.get('retrievedAt'):
            raise ValueError('ACTIVE_CALENDAR_WOULD_BE_DROPPED')
        current_at,old_at = checked_timestamp(current['retrievedAt']),checked_timestamp(previous_at)
        if current_at<old_at or current_at==old_at and old!=now:
            raise ValueError('ACTIVE_CALENDAR_WOULD_REGRESS')
        if current_at==old_at and any(r.get('file')==Path(name).name and
                                     r.get('retrievedAt')==previous_at and
                                     r.get('status')=='FAILED' for r in old_rows):
            if not any(r.get('file')==Path(name).name and
                       r.get('retrievedAt')==previous_at and
                       r.get('status')=='FAILED' for r in new_rows):
                raise ValueError('ACTIVE_CALENDAR_FAILURE_STATUS_WOULD_BE_DROPPED')


def checked_timestamp(raw):
    if not isinstance(raw,str) or len(raw)>40:
        raise ValueError('INVALID_REFERENCE_TIMESTAMP')
    value = datetime.fromisoformat(raw.replace('Z','+00:00'))
    if value.tzinfo is None:
        raise ValueError('INVALID_REFERENCE_TIMESTAMP')
    return value


def fields(row, required, optional=()):
    return (isinstance(row,dict) and set(required)<=set(row) and
            set(row)<=set(required)|set(optional))


def text(value, maximum=400):
    return isinstance(value,str) and 0<len(value)<=maximum and all(ord(c)>=32 for c in value)


def official_url(url,host,prefix,*,missing_suffix=False):
    if not text(url,1000):
        return False
    u=urlsplit(url)
    return (u.scheme=='https' and u.netloc==host and u.path.startswith(prefix) and
            not u.fragment and not u.query and (missing_suffix or u.path!=prefix))


def reference_date(pair):
    directory,themes=(unique_json(raw) for raw in pair)
    if (not fields(directory,('schemaVersion','retrievedAt','sources','instruments')) or
        not fields(themes,('schemaVersion','retrievedAt','publisher','scope','themes')) or
        type(directory['schemaVersion']) is not int or directory['schemaVersion']!=1 or
        type(themes['schemaVersion']) is not int or themes['schemaVersion']!=1 or
        themes['publisher']!='ARK Invest' or themes['scope']!='ISSUER_THEMATIC_EQUITY_SAMPLES'):
        raise ValueError('PUBLIC_REFERENCE_SCHEMA_INVALID')
    times={checked_timestamp(directory['retrievedAt']),checked_timestamp(themes['retrievedAt'])}
    if len(times)!=1:
        raise ValueError('PUBLIC_REFERENCE_PAIR_INCONSISTENT')
    if max(times) > datetime.now(timezone.utc)+timedelta(minutes=5):
        raise ValueError('PUBLIC_REFERENCE_FUTURE_TIMESTAMP')
    listings, groups, sources = directory['instruments'],themes['themes'],directory['sources']
    if (not isinstance(listings,list) or not 1000<=len(listings)<=100000 or
        not isinstance(groups,list) or len(groups)!=6 or
        not isinstance(sources,list) or len(sources)!=2 or
        any(not fields(row,('url','sha256')) or not isinstance(row['sha256'],str) or
            not HASH.fullmatch(row['sha256']) for row in sources) or
        {row['url'] for row in sources}!={f'https://www.nasdaqtrader.com/dynamic/SymDir/{name}'
                                        for name in ('nasdaqlisted.txt','otherlisted.txt')}):
        raise ValueError('PUBLIC_REFERENCE_COUNTS_INVALID')
    symbols=set()
    for row in listings:
        if (not fields(row,('symbol','nameEn','type','exchange'),('nameKo','koSource')) or
            not text(row['symbol'],15) or not re.fullmatch(r'[A-Z][A-Z0-9.-]{0,14}',row['symbol']) or
            row['symbol'] in symbols or not text(row['nameEn']) or
            row['type'] not in ('ETF','LISTED_SECURITY','EQUITY') or
            row['exchange'] not in ('NASDAQ','NYSE','AMEX','ARCA','BATS','IEX') or
            ('nameKo' in row)!=('koSource' in row) or
            'nameKo' in row and (not text(row['nameKo']) or not official_url(
                row['koSource'],'api.stock.naver.com','/stock/'))):
            raise ValueError('PUBLIC_REFERENCE_LISTING_INVALID')
        symbols.add(row['symbol'])
    ids=set()
    for group in groups:
        if (not fields(group,('id','name','asOf','source','sourcePage','sourceSha256','selection','instruments')) or
            not text(group['id'],12) or group['id'] not in ('ARKQ','ARKG','ARKW','ARKF','ARKX','ARKK') or
            group['id'] in ids or not text(group['name']) or not text(group['selection']) or
            not text(group['asOf'],10) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}',group['asOf']) or
            not official_url(group['source'],'assets.ark-funds.com','/fund-documents/') or
            not official_url(group['sourcePage'],'www.ark-funds.com','/funds/') or
            not text(group['sourceSha256'],64) or not HASH.fullmatch(group['sourceSha256']) or
            not isinstance(group['instruments'],list) or not 3<=len(group['instruments'])<=10):
            raise ValueError('PUBLIC_REFERENCE_THEME_INVALID')
        ids.add(group['id'])
        members=set()
        for row in group['instruments']:
            if (not fields(row,('symbol','name','currency','exchange','instrumentType')) or
                not text(row['symbol'],15) or not re.fullmatch(r'[A-Z][A-Z0-9.-]{0,14}',row['symbol']) or
                row['symbol'] in members or not text(row['name']) or row['currency']!='USD' or
                row['exchange'] not in ('NMS','NGM','NCM','NYQ','ASE','PCX','BTS') or row['instrumentType']!='EQUITY'):
                raise ValueError('PUBLIC_REFERENCE_MEMBER_INVALID')
            members.add(row['symbol'])
    return times.pop()


def preserve_reference_pair(artifact, prior, manifest):
    old = [read_asset(prior,name) for name in REFERENCES]
    new = [bound_asset(artifact,manifest,name) for name in REFERENCES]
    old_at,new_at = reference_date(old),reference_date(new)
    if old_at==new_at and old!=new:
        raise ValueError('PUBLIC_REFERENCE_EQUAL_TIME_CONFLICT')
    if old_at>new_at:
        for name,data in zip(REFERENCES,old):
            (artifact/name).write_bytes(data)
            manifest[name]=sha256(data).hexdigest()
        (artifact/'asset-manifest.json').write_text(json.dumps(manifest,sort_keys=True),encoding='utf-8')
    return manifest


class EntryLinks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links=[]

    def handle_starttag(self,tag,attrs):
        values = dict(attrs)
        url = values.get('src') if tag=='script' else (
            values.get('href') if tag=='link' and values.get('rel')=='stylesheet' else None)
        if not url:
            return
        if not receipt_url(url):
            raise ValueError('INVALID_PUBLIC_ENTRY_URL')
        self.links.append((url,urlsplit(url).path))


def receipt_plan(root, approved_manifest):
    raw,manifest = checked_manifest(root)
    if manifest!=approved_manifest:
        raise ValueError('PUBLIC_MANIFEST_NOT_APPROVED')
    entries={}
    for name,digest in manifest.items():
        body=bound_asset(root,manifest,name)
        entries[name]=(len(body),digest)
    entries['asset-manifest.json']=(len(raw),sha256(raw).hexdigest())
    if not {'index.html','development-only.json','js/auth.js','js/app-shell.js'}.issubset(entries):
        raise ValueError('PUBLIC_REQUIRED_ASSET_MISSING')
    links=EntryLinks()
    links.feed(read_asset(root,'index.html').decode('utf-8'))
    for required in ('js/auth.js','js/app-shell.js'):
        if sum(name==required and '?' in url for url,name in links.links)!=1:
            raise ValueError('PUBLIC_REQUIRED_ENTRY_UNVERSIONED')
    # Verify marker and manifest early, then every file and each actual versioned alias.
    routes={'':'index.html','development-only.json':'development-only.json',
            'asset-manifest.json':'asset-manifest.json'}
    routes.update({name:name for name in entries})
    for url,name in links.links:
        if name not in entries:
            raise ValueError('PUBLIC_ENTRY_ASSET_NOT_MANIFESTED')
        routes[url]=name
    return {url:entries[name] for url,name in routes.items()}
