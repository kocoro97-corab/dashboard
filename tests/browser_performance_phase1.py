"""Synthetic dev browser timings only. Never contacts a real provider or account."""
import argparse
import asyncio
from collections import Counter
from datetime import datetime
from itertools import product
import json
import math
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit

from playwright.async_api import TimeoutError as BrowserTimeout, async_playwright

from public_integration_support import BASE, ENDPOINT, Harness, history, history_url, synthetic_feeds, ETF, LIST

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from build_dev_pages import build

PERIODS = (1, 5, 20, 60)
UI_KEY = 'myinvest_sectors_display_v3'
FIXED_TIME = '2026-11-17T03:00:00Z'
STATUS = r"""({market, scope, days}) => {
  if (scope === 'strategy') {
    const heading = document.querySelector('.str4-nav');
    const output = document.querySelector('.workflow-conditional');
    const mode = days === 1 ? '단타' : '스윙 ' + days + '일';
    const correct = window.InvestWorkflow?.current()?.market === market && heading?.innerText.includes(mode);
    const text = output?.innerText ?? '';
    const valid = !!correct && /관측 종가 [\d,]+/.test(text) && text.includes('현재 판단:');
    const withheld = !!correct && text.includes('전략 판단 불가');
    const match=/관측 종가 ([\d,.]+)/.exec(text);
    return {valid, withheld, settled: valid || withheld, rows: Number(valid),
      observed:valid&&match?[['strategy-close',Number(match[1].replaceAll(',','')),null]]:[]};
  }
  const panel = document.querySelector('.stv2');
  const sel = (s) => panel?.querySelector(s);
  const pressed = (s) => sel(s)?.textContent.trim();
  const label = market === 'KR' ? '한국' : '미국';
  const mode = days === 1 ? '단타' : '스윙';
  const current = pressed('.stv2-toolbar > .stv2-tabs button[aria-pressed=true]') === label &&
    pressed('.stv2-mode-line > .stv2-tabs button[aria-pressed=true]') === mode &&
    (days === 1 || pressed('.stv2-swing-periods button[aria-pressed=true]') === days + '일') &&
    sel('.stv2-toolbar > button')?.getAttribute('aria-label') ===
       '분석 범위 전환: 현재 ' + (scope === 'industry' ? '산업' : '테마');
  if (!current) return {valid: false, settled: false};
  const text = panel.innerText;
  const selectedPeriod = text.includes('기간 ' + days + '거래일');
  let rows, valid;
  if (market === 'KR' && days === 1) {
    rows = scope === 'theme' ? panel.querySelectorAll('.stv2-ranks .stv2-card') :
      panel.querySelectorAll('.stv2-industries tr:has(td)');
    valid = rows.length > 0 && [...rows].some(row => /[-+]?\d+(?:\.\d+)?%/.test(row.innerText));
  } else if (market === 'US' && scope === 'theme') {
    rows = panel.querySelectorAll('.stv2-us-themes .stv2-card');
    valid = selectedPeriod && [...rows].some(row => /표본 수익률 [-+]?\d+(?:\.\d+)?%/.test(row.innerText));
  } else {
    rows = sel('.stv2-table')?.querySelectorAll('tr:has(td)') ?? [];
    valid = selectedPeriod && [...rows].some(row => /[-+]?\d+(?:\.\d+)?%/.test(row.cells[1]?.innerText ?? ''));
  }
  const loading = [...panel.querySelectorAll('button')].some(b => b.disabled && b.textContent === '갱신 중…') ||
    /실제 일봉 데이터 분석 중|이전 요청 정리 후|검증된 일부 표본 먼저 표시|산업 자료 조회 중/.test(text);
  const withheld = !valid && /시계열 수신 또는 검증 실패|일부 자료 제외|순위를 제공하지 않습니다/.test(text);
  const number=s=>Number(s.replace('%','').replaceAll(',',''));
  const observed=[...rows].flatMap(row=>{
    if (market==='KR' && days===1) {
      const match=scope==='theme'?/등락률 ([-+]?\d+(?:\.\d+)?)%/.exec(row.innerText):null;
      return [[scope==='theme'?row.querySelector('strong')?.textContent.split(' · ').at(-1):row.cells[0].innerText,
        match?Number(match[1]):number(row.cells[1].innerText),null]];
    }
    if (market==='US' && scope==='theme') {
      const match=/표본 수익률 ([-+]?\d+(?:\.\d+)?)% · SPY 대비 ([-+]?\d+(?:\.\d+)?)%/.exec(row.innerText);
      return match?[[row.querySelector('strong').textContent.split(' · ').at(-1),Number(match[1]),Number(match[2])]]:[];
    }
    const key=/\(([^()]+)\)/.exec(row.cells[0]?.innerText??'')?.[1];
    return key?[[key,number(row.cells[1].innerText),number(row.cells[2].innerText)]]:[];
  });
  return {valid, settled: !loading && (valid || withheld), withheld, rows: rows.length, observed};
}"""

def fixed_feeds():
    dataset = synthetic_feeds()
    apple = history('AAPL')
    apple['chart']['result'][0]['meta'].update(longName='Apple Inc.', exchangeName='NMS',
                                             instrumentType='EQUITY')
    dataset[history_url('AAPL')] = json.dumps(apple)
    base = 'https://m.stock.naver.com/api/stocks/industry'
    group = {'no': 285, 'name': '합성 산업', 'changeRate': 2, 'totalCount': 2,
             'riseCount': 1, 'fallCount': 1, 'steadyCount': 0}
    dataset[base + '?page=1&pageSize=100'] = json.dumps({'groups': [group], 'totalCount': 1})
    dataset[base + '/285?page=1&pageSize=100'] = json.dumps({
        'groupInfo': group, 'totalCount': 2, 'stocks': [
            {'itemCode': symbol, 'stockName': name, 'stockExchangeType': {'nameEng': 'KOSPI'},
             'closePriceRaw': '100', 'localTradedAt': '2026-11-16T15:30:00+09:00',
             'fluctuationsRatio': 1, 'accumulatedTradingValueRaw': '12000'}
            for symbol, name in [('005930', '삼성전자'), ('000660', 'SK하이닉스')]]})
    # Same bounded delay per provider call in both revisions.
    return {url: {'text': text, 'delayMs': 25} for url, text in dataset.items()}

def oracle(dataset, market, scope, days):
    def get(url):
        return json.loads(dataset[url]['text'])
    def closes(symbol):
        c = get(history_url(symbol))['chart']['result'][0]
        return dict(zip(c['timestamp'], c['indicators']['quote'][0]['close']))
    if scope == 'strategy':
        return {'strategy-close': (list(closes('AAPL' if market == 'US' else '005930.KS').values())[-1], None)}
    if market == 'KR' and days == 1:
        groups = get(LIST)['groups'] if scope == 'theme' else get(
            'https://m.stock.naver.com/api/stocks/industry?page=1&pageSize=100')['groups']
        return {r['name']: (float(r['changeRate']), None) for r in groups}
    benchmark = closes('SPY' if market == 'US' else '^KS11')
    days_used = list(benchmark)[-days-1:]
    baseline = 100 * (benchmark[days_used[-1]] / benchmark[days_used[0]] - 1)
    if market == 'US' and scope == 'industry':
        groups = {s: [s] for s in ETF}
    elif market == 'US':
        doc = json.loads((ROOT/'data/us-theme-instruments.json').read_text())
        groups = {t['name']: [r['symbol'] for r in t['instruments']] for t in doc['themes']}
    elif scope == 'industry':
        groups = {'285': ['005930.KS', '000660.KS']}
    else:
        groups = {'12':['005930.KS','000660.KS','035720.KS'], '13':['005930.KS','344820.KS','352700.KQ']}
    output = {}
    for label, members in groups.items():
        values = []
        for stock in members:
            price = closes(stock)
            if all(d in price for d in days_used):
                values.append(100 * (price[days_used[-1]] / price[days_used[0]] - 1))
        if values:
            change = statistics.mean(values)
            output[label] = (change, change-baseline)
    return output

def validate_output(observed, expected):
    if len(observed)!=len(expected) or {r[0] for r in observed}!=set(expected):
        return False
    return all(all((shown is None and exact is None) or
                   (shown is not None and exact is not None and abs(shown-exact)<.011)
                   for shown,exact in zip(record[1:],expected[record[0]])) for record in observed)

TRACE = 'globalThis.__phase1Formula'
def add_formula_probe(artifact):
    # Exact source patterns for both runtime variants; fail rather than emit misleading zeros.
    path=artifact/'js/page-sectors.js'
    original=path.read_text()
    replacements={
      'function alignedWindow(value,benchmark,n){': f'function alignedWindow(value,benchmark,n){{{TRACE}.windowRequests++;',
      'const positions=new Map(value.times.map((_,i)=>[seriesDay(value,i),i]));':
          f'{TRACE}.pairAlignments++;const positions=new Map(value.times.map((_,i)=>[seriesDay(value,i),i]));',
    }
    if 'function alignedWindows(' in original:
        replacements['const change=(close/prior-1)*100,base=(benchmark.bars.at(-1)/benchmarkPrior-1)*100;']=(
            f'{TRACE}.comparisonWindows++;const change=(close/prior-1)*100,base=(benchmark.bars.at(-1)/benchmarkPrior-1)*100;')
    else:
        replacements['return {change,relative:change-base,asof:benchmark.times.at(-1)*1000,close:closes.at(-1),volume:value.volume?.[indices.at(-1)]};']=(
            f'{TRACE}.comparisonWindows++;return {{change,relative:change-base,asof:benchmark.times.at(-1)*1000,close:closes.at(-1),volume:value.volume?.[indices.at(-1)]}};')
    for old,new in replacements.items():
        if original.count(old)!=1:
            raise ValueError('unmatched measurement probe: '+old)
        original=original.replace(old,new)
    path.write_text(original)

def summarize_requests(requests):
    public = Counter(row['url'] for row in requests if row.get('url'))
    provider_counts = Counter()
    for url, value in public.items():
        host = urlsplit(url).hostname
        category = {'query1.finance.yahoo.com': 'chart', 'm.stock.naver.com': 'naver',
                    'news.google.com': 'news'}.get(host, 'other')
        provider_counts[category] += value
    return {'relayRequests': len(requests), 'publicReads': sum(public.values()),
            'uniquePublicInputs': len(public), 'repeatPublicInputs': sum(public.values()) - len(public),
            'httpFailures': sum(row.get('http', 0) >= 400 for row in requests),
            'simulatedProviderInvocationsObserved':sum(r.get('syntheticProviderCalls',0) for r in requests),
            'byProvider': dict(provider_counts)}

def elapsed(start):
    return round((time.perf_counter() - start) * 1000, 1)

async def measure(h, scenario, target, action, *, fresh=False, initial=None, from_days=None):
    index = len(h.requests)
    marker = [] if fresh else await h.page.evaluate('MYInvestWebPerformance.dataSnapshot()')
    initial = target['days'] if initial is None else initial
    formula_before = {} if fresh else await h.page.evaluate(TRACE)
    before = False if fresh else (await h.page.evaluate(STATUS, target))['valid']
    mode = 'day' if target['days'] == 1 else 'swing'
    view = {'industry': 'sectors', 'theme': 'themes', 'strategy': 'strategy'}[target['scope']]
    start = time.perf_counter()
    first = None
    result = 'timeout'
    try:
        await action()
        if not before:
            await h.page.wait_for_function(
                'arg=>(' + STATUS + ')(arg).valid || (' + STATUS + ')(arg).withheld', arg=target)
            if (await h.page.evaluate(STATUS, target))['valid']:
                first = elapsed(start)
        await h.page.wait_for_function('arg=>(' + STATUS + ')(arg).settled', arg=target)
        state = await h.page.evaluate(STATUS, target)
        result = 'withheld' if state['withheld'] else 'ready'
    except BrowserTimeout:
        state = await h.page.evaluate(STATUS, target)
    total = elapsed(start)
    rows = await h.page.evaluate('MYInvestWebPerformance?.dataSnapshot() ?? []')
    seen_ids = {r.get('analysisId') for r in marker}
    legacy_new = rows[len(marker):]
    analysis = [r for r in rows if (r['view'], r['market'], r['mode']) == (view, target['market'], mode)
                and (r.get('analysisId') not in seen_ids if r.get('analysisId') is not None else r in legacy_new)
                and r.get('period', target['days']) == target['days']]
    # For a tagged manual job, final DOM and first NEW value are measured by
    # its own clock, not by polling an already visible old row.
    job = analysis[-1] if analysis else None
    if scenario == 'manual-refresh' and job and job.get('analysisId') is not None:
        delay = job['analysisStartedAtMs'] - job['refreshRequestedAtMs']
        first = (None if job['firstNewValidMs'] is None else delay + job['firstNewValidMs'])
        total = (None if job['finalDomMs'] is None else delay + job['finalDomMs'])
    formula = await h.page.evaluate(TRACE)
    formula = {k:v-formula_before.get(k,0) for k,v in formula.items()} if target['scope']!='strategy' else None
    requests = h.requests[index:]
    assert not h.errors, 'unexpected browser page error'
    assert not any(r['action'] in {'nhAccounts', 'nhQuotes', 'order', 'saveExternalHoldings',
                                  'restoreExternalHoldings'} for r in requests), 'private call'
    if analysis and analysis[-1]['status'] == 'partial' and result == 'ready':
        result = 'partial'
    expected = {} if scenario=='required-history-failed' else oracle(h.feeds, target['market'], target['scope'], target['days'])
    observed = state.get('observed', [])
    oracle_match = validate_output(observed, expected) if result in {'ready','partial'} else (not observed if scenario=='required-history-failed' and result=='withheld' else None)
    return {'scenario': scenario, **target, 'initialDays':initial, 'fromDays':from_days,
            'toDays':target['days'], 'stageAnalysisStatuses':[r['status'] for r in analysis],
            'formulaCounts':formula, 'valueOracleMatch':oracle_match, 'observed':observed,
            'expected':expected, 'strategyObservationDays':target['days'] if target['scope']=='strategy' else None,
            'strategyDecisionIndicatorBars':20 if target['scope']=='strategy' else None,
            'actualExternalProviderRequests':0, 'sessionRequestsAtEnd':summarize_requests(h.requests),
            'status': result, 'existingValidBeforeAction': before,
            'firstNewValidByPollMs': first if not (scenario == 'manual-refresh' and job and job.get('analysisId') is not None) else None,
            'domSettledByPollMs': total if result!='timeout' and not (scenario=='manual-refresh' and job and job.get('analysisId') is not None) else None,
            'firstNewValidByJobMs': first if scenario=='manual-refresh' and job and job.get('analysisId') is not None else None,
            'finalDomByJobMs': total if scenario=='manual-refresh' and job and job.get('analysisId') is not None else None,
            'rows': state.get('rows', 0), 'analysisMeterRuns': len(analysis),
            'latestAnalysisMeter': analysis[-1] if analysis else None, **summarize_requests(requests)}

async def run_case(browser, artifact, temp, width, target, *, fault=False):
    dataset = fixed_feeds()
    if fault==2:
        dataset[history_url('SPY')]={'text':json.dumps({'chart':{'result':[]}}),'delayMs':25}
    if fault==1:
        dataset[history_url('XLE')] = {'text': json.dumps(history('XLE', count=45)), 'delayMs': 25}
    h = await Harness(browser, artifact, dataset, width).start_browser(temp)
    try:
        await h.page.clock.set_fixed_time(FIXED_TIME)
        await h.page.add_init_script(TRACE+'={windowRequests:0,pairAlignments:0,comparisonWindows:0}');
        strategy = target['scope'] == 'strategy'
        area = 'strategy' if strategy else 'sectors'
        pref = {'market': target['market'], 'category': target['scope'],
                'mode': 'day' if target['days'] == 1 else 'swing', 'period': f"{target['days']}d"}
        origin = urlsplit(BASE)
        origin = origin.scheme + '://' + origin.netloc
        if strategy:
            symbol = '005930' if target['market'] == 'KR' else 'AAPL'
            selection = {**pref, 'symbol': symbol, 'at': int(datetime.fromisoformat(FIXED_TIME).timestamp() * 1000)}
            storage, key, value = 'sessionStorage', 'myinvest_strategy_selection_v2', selection
        else:
            storage, key, value = 'localStorage', UI_KEY, pref
        await h.page.add_init_script(
            f"if (location.origin === {json.dumps(origin)})"
            f" if (!{storage}.getItem({json.dumps(key)})) "
            f"{storage}.setItem({json.dumps(key)},{json.dumps(json.dumps(value))});")
        async def open_cold():
            await h.page.goto(BASE + f'index.html#/{area}', wait_until='domcontentloaded')
            await h.page.locator('#authId').fill('synthetic')
            await h.page.locator('#authPw').fill('SYNTHETIC_PRIVATE_PASSWORD')
            await h.page.locator('#authSubmitBtn').click()
        results = [await measure(h, {1:'short-history',2:'required-history-failed'}.get(fault,'cold-login'), target, open_cold, fresh=True)]
        if fault or results[-1]['status'] != 'ready':
            return results
        # Separate revisit, document reload and explicit refresh. They are not
        # interchangeable; forced refresh may keep a previous valid row visible.
        await h.go('news')
        results.append(await measure(h, 'revisit', target, lambda: h.go(area)))
        results.append(await measure(h, 'reload', target,
                                     lambda: h.page.reload(wait_until='domcontentloaded'), fresh=True))
        if results[-1]['status'] != 'ready':
            return results
        if target['days'] >= 5 and not strategy:
            other = 20 if target['days'] == 5 else 5
            results.append(await measure(h, 'window-switch-uncached', {**target, 'days': other},
                lambda: h.page.get_by_role('button', name=f'{other}일', exact=True).click(),initial=target['days'],from_days=target['days']))
            results.append(await measure(h, 'window-switch-cached', target,
                lambda: h.page.get_by_role('button', name=f"{target['days']}일", exact=True).click(),initial=target['days'],from_days=other))
        name = ('현재 페이지 갱신' if strategy else '국내 섹터 갱신'
                if target['market'] == 'KR' and target['scope'] == 'industry'
                else '현재 시장 섹터·테마 새로고침')
        # Wait for the first fresh request to avoid treating old rows as the
        # completion of a forced refresh that has not started yet.
        async def refresh():
            prior = len(h.requests)
            samples = await h.page.evaluate('MYInvestWebPerformance.dataSnapshot()')
            last_id = max((r.get('analysisId') or 0 for r in samples), default=0)
            view = {'industry':'sectors','theme':'themes','strategy':'strategy'}[target['scope']]
            panel = '.workflow-conditional' if strategy else '.stv2'
            tagged = bool(await h.page.locator(panel).get_attribute('data-analysis-run'))
            await h.page.get_by_role('button', name=name, exact=True).click()
            async with asyncio.timeout(38):
                while len(h.requests) == prior:
                    await asyncio.sleep(.01)
                if tagged:
                    await h.page.wait_for_function('''({lastId,panel,view,market,days})=>{
                      const node=document.querySelector(panel);
                      const id=Number(node?.dataset.analysisRun);
                      return id>lastId && node.dataset.analysisStage==='final' &&
                       MYInvestWebPerformance.dataSnapshot().some(r=>r.analysisId===id&&r.view===view&&r.market===market&&r.period===days);
                    }''',timeout=36000,arg={'lastId':last_id,'panel':panel,'view':view,'market':target['market'],'days':target['days']})
                elif target['days'] > 1 or target['market'] == 'US' or strategy or target['scope'] == 'theme':
                    await h.page.wait_for_function(
                        'n=>MYInvestWebPerformance.dataSnapshot().length > n', arg=len(samples))
                else:
                    while not h.requests[prior].get('http'):
                        await asyncio.sleep(.01)
        try:
            measured=await measure(h, 'manual-refresh', target, refresh)
            if target['market']=='US' and target['scope']=='theme' and (measured.get('latestAnalysisMeter') or {}).get('analysisId'):
                assert measured['byProvider'].get('chart')==31, 'repeated chart reads inside one refresh'
            results.append(measured)
        except (TimeoutError, BrowserTimeout):
            results.append({'scenario':'manual-refresh',**target,'initialDays':target['days'],'fromDays':None,'toDays':target['days'],'status':'refresh-observation-timeout',
                            'probe':await h.page.evaluate('''()=>({panel:[...document.querySelectorAll('.stv2,.workflow-conditional')].map(n=>({...n.dataset})),
                             metrics:MYInvestWebPerformance.dataSnapshot().slice(-4),transport:DashboardTransport.readState()})'''),
                             'session':summarize_requests(h.requests), 'httpStatusCounts':dict(Counter(x.get('http') for x in h.requests))})
        return results
    finally:
        await h.close()

def collect_summary(rows):
    dimensions=('width','market','scope','initialDays','fromDays','toDays','scenario')
    groups = {}
    for row in rows:
        key = tuple(row[k] for k in dimensions)
        groups.setdefault(key, []).append(row)
    return [{**dict(zip(dimensions,key)),
             'samples': len(group), 'statuses': dict(Counter(r['status'] for r in group)),
             **{metric: {
                 'n': len(values), 'p50': statistics.median(values) if values else None,
                 'p95': values[math.ceil(len(values) * .95) - 1] if values else None}
                for metric in ('firstNewValidByPollMs', 'domSettledByPollMs', 'firstNewValidByJobMs', 'finalDomByJobMs',
                               'publicReads', 'repeatPublicInputs', 'analysisMeterRuns')
                for values in [sorted(r[metric] for r in group if r.get(metric) is not None)]}}
            for key, group in groups.items()]

async def main(args):
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        artifact = Path(tmp) / 'public'
        build(artifact, relay_endpoint=ENDPOINT)
        add_formula_probe(artifact)
        async with async_playwright() as pw:
            opts = {'executable_path': args.chromium} if args.chromium else {}
            browser = await pw.chromium.launch(headless=True, **opts)
            try:
                version = browser.version
                for width, run in product(args.widths, range(args.run_start, args.run_start+args.runs)):
                    for market, scope, days in product(args.markets, args.scopes, args.days):
                        if args.case and f'{market}:{scope}:{days}' not in args.case:
                            continue
                        target = {'market': market, 'scope': scope, 'days': days}
                        for fault in ([0, 1, 2] if target == {'market': 'US', 'scope': 'industry', 'days': 60} else [False]):
                            for row in await run_case(browser, artifact, tmp, width, target, fault=fault):
                                row.update(width=width,run=run,
                                  runId=f'{args.variant}:{run}:{width}:{market}:{scope}:{days}:{int(fault)}',
                                  scenarioId=f'{width}:{market}:{scope}:{days}:{int(fault)}:{row["scenario"]}:{row["fromDays"]}:{row["toDays"]}')
                                rows.append(row)
                                print(json.dumps(row), flush=True)
            finally:
                await browser.close()
    if not rows or len({(r['runId'],r['scenarioId']) for r in rows})!=len(rows):
        raise ValueError('duplicate scenario identity')
    report = {'kind': 'SYNTHETIC_BROWSER_LOOPBACK_WORKER', 'sourceCommit': subprocess.check_output(
        ['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(), 'browser': version,
        'clock': FIXED_TIME, 'rows': rows, 'summary': collect_summary(rows)}
    args.output.write_text(json.dumps(report, indent=2))
    return int(any(row.get('valueOracleMatch') is not True or row['status'] != ({'short-history':'partial','required-history-failed':'withheld'}.get(row['scenario'],'ready'))
                   for row in rows))

if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output', type=Path, required=True)
    cli.add_argument('--chromium')
    cli.add_argument('--widths', type=int, nargs='+', default=[344, 690, 1440])
    cli.add_argument('--runs', type=int, default=1)
    cli.add_argument('--variant',default='candidate')
    cli.add_argument('--case',action='append',help='Filter exact MARKET:scope:days; may repeat')
    cli.add_argument('--run-start',type=int,default=1)
    cli.add_argument('--markets', choices=['KR', 'US'], nargs='+', default=['KR', 'US'])
    cli.add_argument('--scopes', choices=['industry', 'theme', 'strategy'], nargs='+', default=['industry', 'theme', 'strategy'])
    cli.add_argument('--days', type=int, choices=PERIODS, nargs='+', default=PERIODS)
    args = cli.parse_args()
    if args.runs < 1:
        cli.error('--runs must be at least 1')
    raise SystemExit(asyncio.run(main(args)))
