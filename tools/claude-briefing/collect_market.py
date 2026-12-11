#!/usr/bin/env python3
"""Collect public market figures for the Claude briefing, with source and as-of time.

Runs in the briefing environment (hosts: query1.finance.yahoo.com, home.treasury.gov).
No credentials. Never fills a value it did not receive: failures go to `missing`.
Charts are built only from received daily closes, in the dashboard Chart format.

  python3 collect_market.py [--out FILE] [--fixtures DIR]
"""
import argparse, csv, io, json, subprocess, sys
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo

KST = ZoneInfo('Asia/Seoul')
YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/{}?range=10d&interval=1d'
TREASURY = ('https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/'
            '{y}/all?type=daily_treasury_yield_curve&field_tdr_date_value_month={ym}&page&_format=csv')
# id, label, group, unit, decimals
SYMBOLS = [
    ('^GSPC', 'S&P 500', 'us', 'pt', 2), ('^IXIC', '나스닥', 'us', 'pt', 2), ('^DJI', '다우', 'us', 'pt', 2),
    ('^RUT', '러셀2000', 'us', 'pt', 2), ('^SOX', '필라델피아 반도체(SOX)', 'us', 'pt', 2), ('^VIX', 'VIX', 'risk', 'pt', 2),
    ('^KS11', 'KOSPI', 'kr', 'pt', 2), ('^KQ11', 'KOSDAQ', 'kr', 'pt', 2),
    ('ES=F', 'S&P500 선물', 'fut', 'pt', 2), ('NQ=F', '나스닥100 선물', 'fut', 'pt', 2),
    ('KRW=X', '원/달러', 'fx', '원', 2), ('DX-Y.NYB', '달러인덱스', 'fx', 'pt', 2),
    ('CL=F', 'WTI', 'cmd', '달러', 2), ('BZ=F', '브렌트', 'cmd', '달러', 2), ('GC=F', '금', 'cmd', '달러', 1),
    ('^TNX', '미 10년 금리(Yahoo)', 'rate', '%', 3),
]
UNAVAILABLE = [('NYSE_TICK', 'NYSE TICK', 'NO_FREE_SOURCE: Yahoo returns 404 for ^TICK; no approved free source')]


def fetch(url, fixtures=None, name=None):
    if fixtures:
        try:
            with open(f'{fixtures}/{name}', 'rb') as f:
                return 200, f.read()
        except FileNotFoundError:
            return 404, b''
    r = subprocess.run(['curl', '-s', '-m', '20', '-A', 'Mozilla/5.0', '-w', '\n%{http_code}', url], capture_output=True)
    body, _, code = r.stdout.rpartition(b'\n')
    return (int(code) if code.strip().isdigit() else 0), body


def iso(ts, tz):
    return datetime.fromtimestamp(ts, ZoneInfo(tz)).isoformat(timespec='minutes')


def yahoo_item(sym, label, group, unit, dec, code, body):
    if code != 200:
        return None, f'HTTP_{code}'
    try:
        res = json.loads(body)['chart']['result'][0]
        meta, ts = res['meta'], res.get('timestamp') or []
        closes = (res.get('indicators', {}).get('quote') or [{}])[0].get('close') or []
        tz = meta['exchangeTimezoneName']
        price, t = meta.get('regularMarketPrice'), meta.get('regularMarketTime')
        if not isinstance(price, (int, float)) or not isinstance(t, int):
            return None, 'NO_PRICE'
        days = [(datetime.fromtimestamp(a, ZoneInfo(tz)).date().isoformat(), round(c, dec))
                for a, c in zip(ts, closes) if isinstance(c, (int, float))]
    except (KeyError, IndexError, TypeError, ValueError):
        return None, 'BAD_RESPONSE'
    period = (meta.get('currentTradingPeriod') or {}).get('regular') or {}
    start, end = period.get('start'), period.get('end')
    # Yahoo moves currentTradingPeriod to the next session after the close, so the
    # last trade is final when it is outside the current regular window.
    state = ('close' if isinstance(start, int) and isinstance(end, int) and not (start <= t < end)
             else 'intraday_or_delayed')
    last_day = datetime.fromtimestamp(t, ZoneInfo(tz)).date().isoformat()
    prev = [d for d in days if d[0] < last_day]
    item = {'id': sym, 'label': label, 'group': group, 'unit': unit, 'value': round(price, dec),
            'tradingDay': last_day, 'asOf': iso(t, tz), 'asOfKst': iso(t, 'Asia/Seoul'), 'state': state,
            'source': 'Yahoo Finance chart API', 'url': f'https://finance.yahoo.com/quote/{sym}',
            'series': days[-7:]}
    if prev:
        item['prev'] = {'tradingDay': prev[-1][0], 'value': prev[-1][1]}
        if prev[-1][1]:
            item['changePct'] = round((price - prev[-1][1]) / prev[-1][1] * 100, 2)
    return item, None


def treasury(code, body):
    if code != 200:
        return [], f'HTTP_{code}'
    rows = list(csv.DictReader(io.StringIO(body.decode('utf-8-sig'))))
    if not rows or 'Date' not in rows[0]:
        return [], 'BAD_RESPONSE'
    rows.sort(key=lambda r: datetime.strptime(r['Date'], '%m/%d/%Y'), reverse=True)
    out = []
    for col, label in (('2 Yr', '미 2년 국채금리'), ('10 Yr', '미 10년 국채금리')):
        vals = [(datetime.strptime(r['Date'], '%m/%d/%Y').date().isoformat(), r.get(col, '').strip()) for r in rows]
        vals = [(d, float(v)) for d, v in vals if v]
        if not vals:
            continue
        item = {'id': 'UST' + col.split()[0] + 'Y', 'label': label, 'group': 'rate', 'unit': '%', 'value': vals[0][1],
                'tradingDay': vals[0][0], 'asOf': vals[0][0] + ' (미 재무부 일별 기준)',
                'asOfKst': vals[0][0] + ' 미국 거래일 (KST 시각 미제공)', 'state': 'close',
                'source': 'U.S. Treasury Daily Par Yield Curve',
                'url': 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve',
                'series': list(reversed(vals[:7]))}
        if len(vals) > 1:
            item['prev'] = {'tradingDay': vals[1][0], 'value': vals[1][1]}
            item['changeBp'] = round((vals[0][1] - vals[1][1]) * 100)
        out.append(item)
    return out, None if out else 'NO_ROWS'


def chart(kind, items, title_key, suffix, label):
    """Bar of day change (%) for items that have one. Returns token or None."""
    data = [{'항목': i['label'][:20], 'v': i[title_key]} for i in items if isinstance(i.get(title_key), (int, float))]
    if len(data) < 2:
        return None
    c = {'chartType': kind, 'xKey': '항목', 'valueSuffix': suffix, 'axisLabel': label,
         'series': [{'dataKey': 'v', 'label': label}], 'data': data[:12]}
    return '<Chart content={' + json.dumps(c, ensure_ascii=False, separators=(',', ':')) + '} />'


def line(item, label):
    s = item.get('series') or []
    if len(s) < 3:
        return None
    c = {'chartType': 'line', 'xKey': '날짜', 'valueSuffix': item['unit'] if item['unit'] in ('%', 'pt') else '',
         'axisLabel': label, 'series': [{'dataKey': 'v', 'label': item['label']}],
         'data': [{'날짜': d[5:], 'v': v} for d, v in s[-12:]]}
    return '<Chart content={' + json.dumps(c, ensure_ascii=False, separators=(',', ':')) + '} />'


def collect(fixtures=None, now=None):
    now = now or datetime.now(timezone.utc)
    items, missing = [], []
    for sym, label, group, unit, dec in SYMBOLS:
        code, body = fetch(YAHOO.format(sym.replace('^', '%5E').replace('=', '%3D')), fixtures, 'yahoo-' + sym + '.json')
        item, err = yahoo_item(sym, label, group, unit, dec, code, body)
        (items.append(item) if item else missing.append({'id': sym, 'label': label, 'reason': err}))
    k = now.astimezone(KST)
    code, body = fetch(TREASURY.format(y=k.year, ym=k.strftime('%Y%m')), fixtures, 'treasury.csv')
    t_items, err = treasury(code, body)
    if not t_items and k.day <= 5:  # early month: fall back to the previous month's file
        p = (k.replace(day=1) - timedelta(days=1))
        code, body = fetch(TREASURY.format(y=p.year, ym=p.strftime('%Y%m')), fixtures, 'treasury-prev.csv')
        t_items, err = treasury(code, body)
    items += t_items
    if err:
        missing.append({'id': 'UST', 'label': '미 국채금리(재무부)', 'reason': err})
    missing += [{'id': i, 'label': l, 'reason': r} for i, l, r in UNAVAILABLE]
    by = {i['id']: i for i in items}
    charts = [c for c in (
        chart('bar', [i for i in items if i['group'] == 'us'], 'changePct', '%', '미국 지수 전일 대비 등락률'),
        chart('bar', [i for i in items if i['group'] in ('kr', 'fx')], 'changePct', '%', '한국 지수·환율 등락률'),
        chart('bar', [i for i in items if i['group'] in ('cmd', 'fut')], 'changePct', '%', '원자재·선물 등락률'),
        line(by['^KS11'], 'KOSPI 최근 종가') if '^KS11' in by else None,
        line(by['^SOX'], 'SOX 최근 종가') if '^SOX' in by else None,
    ) if c]
    return {'schema': 'myinvest-claude-market-v1', 'collectedAt': now.astimezone(KST).isoformat(timespec='seconds'),
            'items': items, 'missing': missing, 'charts': charts}


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--out')
    ap.add_argument('--fixtures')
    a = ap.parse_args(argv)
    r = collect(a.fixtures)
    text = json.dumps(r, ensure_ascii=False, indent=1)
    if a.out:
        with open(a.out, 'w', encoding='utf-8') as f:
            f.write(text)
    print(json.dumps({'items': len(r['items']), 'missing': [m['id'] + ':' + m['reason'] for m in r['missing']],
                      'charts': len(r['charts'])}, ensure_ascii=False))
    return 0 if r['items'] else 1


if __name__ == '__main__':
    sys.exit(main())
