import json, os, subprocess, sys, tempfile, unittest
from datetime import datetime, timezone

ROOT = os.path.join(os.path.dirname(__file__), '..')
sys.path.insert(0, os.path.join(ROOT, 'tools', 'claude-briefing'))
import collect_market as cm  # noqa: E402

NY = 'America/New_York'


def yahoo(price, t, end, closes, tz=NY):
    # closes: list of (epoch, close)
    return json.dumps({'chart': {'result': [{
        'meta': {'regularMarketPrice': price, 'regularMarketTime': t, 'exchangeTimezoneName': tz,
                 'currentTradingPeriod': {'regular': {'start': end - 23400, 'end': end}}},
        'timestamp': [a for a, _ in closes], 'indicators': {'quote': [{'close': [c for _, c in closes]}]}}]}}).encode()


# 2026-12-10 16:00 ET close = 21:00Z; 2026-12-09 close = 1796850000 - 86400
END = int(datetime(2026, 12, 10, 21, 0, tzinfo=timezone.utc).timestamp())
DAYS = [END - 86400 * k - 23400 for k in (4, 3, 2, 1, 0)]


class CollectMarketTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, name, data):
        with open(os.path.join(self.dir, name), 'wb') as f:
            f.write(data)

    def full(self):
        for sym, *_ in cm.SYMBOLS:
            self.put('yahoo-' + sym + '.json', yahoo(105.0, END + 60, END, list(zip(DAYS, [100, 101, 102, 100, 105]))))
        for sym in cm.BREADTH_PAIR + cm.SECTORS:
            self.put('yahoo-' + sym + '.json', yahoo(105.0, END + 60, END, list(zip(DAYS, [100, 101, 102, 100, 105]))))
        self.put('treasury.csv', b'\xef\xbb\xbfDate,1 Mo,2 Yr,10 Yr\n12/10/2026,4.1,4.78,4.93\n12/09/2026,4.1,4.80,4.94\n')

    def test_complete_collection_has_sources_times_and_valid_charts(self):
        self.full()
        r = cm.collect(self.dir, now=datetime(2026, 12, 10, 22, 0, tzinfo=timezone.utc))
        ids = {i['id'] for i in r['items']}
        self.assertTrue({'^GSPC', '^KS11', 'KRW=X', 'UST2Y', 'UST10Y'} <= ids)
        for i in r['items']:
            self.assertTrue(i['source'] and i['url'].startswith('https://') and i['asOf'] and i['tradingDay'], i['id'])
        g = next(i for i in r['items'] if i['id'] == '^GSPC')
        self.assertEqual((g['state'], g['tradingDay'], g['prev'], g['changePct']), ('close', '2026-12-10', {'tradingDay': '2026-12-09', 'value': 100}, 5.0))
        u = next(i for i in r['items'] if i['id'] == 'UST2Y')
        self.assertEqual((u['value'], u['tradingDay'], u['changeBp']), (4.78, '2026-12-10', -2))
        self.assertEqual([m['id'] for m in r['missing']], ['NYSE_TICK'])
        self.assertEqual(len(r['charts']), 5)
        js = ("const v=require(process.argv[1]);const cs=JSON.parse(require('fs').readFileSync(0,'utf8'));"
              "process.stdout.write(JSON.stringify(cs.map(c=>!!v.parseChart(c))))")
        out = subprocess.run(['node', '-e', js, os.path.join(ROOT, 'js/private-briefing-viewer.js')],
                             input=json.dumps(r['charts']).encode(), capture_output=True, check=True).stdout
        self.assertEqual(json.loads(out), [True] * 5)

    def test_after_close_with_next_session_period_is_close(self):
        self.full()
        nxt = END + 86400  # Yahoo already reports the next day's regular window
        self.put('yahoo-^GSPC.json', yahoo(105.0, END + 60, nxt, list(zip(DAYS, [100, 101, 102, 100, 105]))))
        r = cm.collect(self.dir)
        self.assertEqual(next(i for i in r['items'] if i['id'] == '^GSPC')['state'], 'close')
        for i in r['items']:
            self.assertTrue(i.get('asOfKst'), i['id'])

    def test_intraday_is_not_labelled_close(self):
        self.full()
        self.put('yahoo-^KS11.json', yahoo(5072.18, END - 3600, END, list(zip(DAYS, [1, 2, 3, 4, 5]))))
        r = cm.collect(self.dir)
        self.assertEqual(next(i for i in r['items'] if i['id'] == '^KS11')['state'], 'intraday_or_delayed')

    def test_failures_are_missing_never_filled(self):
        self.full()
        os.remove(os.path.join(self.dir, 'yahoo-^VIX.json'))
        self.put('yahoo-^SOX.json', b'{"chart":{"result":null,"error":{"code":"Not Found"}}}')
        self.put('yahoo-CL=F.json', json.dumps({'chart': {'result': [{'meta': {'exchangeTimezoneName': NY}}]}}).encode())
        os.remove(os.path.join(self.dir, 'treasury.csv'))
        r = cm.collect(self.dir, now=datetime(2026, 12, 20, 0, 0, tzinfo=timezone.utc))
        miss = {m['id']: m['reason'] for m in r['missing']}
        self.assertEqual(miss['^VIX'], 'HTTP_404')
        self.assertEqual(miss['^SOX'], 'BAD_RESPONSE')
        self.assertEqual(miss['CL=F'], 'NO_PRICE')
        self.assertEqual(miss['UST'], 'HTTP_404')
        ids = {i['id'] for i in r['items']}
        self.assertFalse({'^VIX', '^SOX', 'CL=F', 'UST2Y'} & ids)
        self.assertFalse(any('SOX' in c for c in r['charts']))

    def test_early_month_falls_back_to_previous_month(self):
        self.full()
        os.rename(os.path.join(self.dir, 'treasury.csv'), os.path.join(self.dir, 'treasury-prev.csv'))
        self.put('treasury.csv', b'Date,2 Yr,10 Yr\n')
        r = cm.collect(self.dir, now=datetime(2027, 1, 2, 0, 0, tzinfo=timezone.utc))
        self.assertIn('UST10Y', {i['id'] for i in r['items']})
        self.assertNotIn('UST', {m['id'] for m in r['missing']})

    def etf(self, sym, closes):
        self.put('yahoo-' + sym + '.json', yahoo(closes[-1], END + 60, END, list(zip(DAYS, closes))))

    def test_breadth_proxies_from_yahoo_closes(self):
        self.full()
        self.etf('RSP', [100, 101, 102, 100, 102])  # +2.0%
        self.etf('SPY', [100, 100, 100, 100, 101])  # +1.0%
        for s in ('XLE', 'XLU', 'XLP'):
            self.etf(s, [100, 101, 102, 100, 99])  # down
        r = cm.collect(self.dir, now=datetime(2026, 12, 10, 22, 0, tzinfo=timezone.utc))
        by = {i['id']: i for i in r['items']}
        g = by['BREADTH_RSP_SPY']
        self.assertEqual((g['value'], g['unit'], g['state'], g['tradingDay'], g['proxyFor']),
                         (1.0, '%p', 'close', '2026-12-10', 'NYSE_TICK'))
        self.assertEqual(g['series'][-1], ('2026-12-10', 1.0))
        s = by['BREADTH_SECTORS']
        self.assertEqual((s['value'], s['total'], s['down']), (8, 11, 3))
        self.assertEqual(s['series'][-1], ('2026-12-10', 8))
        self.assertIn('NYSE TICK이 아닌', s['note'])
        self.assertFalse({'RSP', 'SPY', 'XLK'} & set(by))  # inputs are not briefing items
        self.assertEqual([m['id'] for m in r['missing']], ['NYSE_TICK'])

    def test_breadth_missing_inputs_are_reported_not_filled(self):
        self.full()
        os.remove(os.path.join(self.dir, 'yahoo-SPY.json'))
        for s in ('XLK', 'XLF', 'XLV'):
            os.remove(os.path.join(self.dir, 'yahoo-' + s + '.json'))
        r = cm.collect(self.dir)
        miss = {m['id']: m['reason'] for m in r['missing']}
        self.assertEqual(miss['BREADTH_RSP_SPY'], 'NO_INPUT')
        self.assertEqual(miss['BREADTH_SECTORS'], 'INSUFFICIENT_INPUT_8_OF_11')
        self.assertFalse({'BREADTH_RSP_SPY', 'BREADTH_SECTORS'} & {i['id'] for i in r['items']})

    def test_breadth_day_mismatch_is_missing(self):
        self.full()
        self.put('yahoo-RSP.json', yahoo(105.0, END - 86400 + 60, END - 86400, list(zip(DAYS[:-1], [100, 101, 102, 100]))))
        r = cm.collect(self.dir)
        self.assertEqual({m['id']: m['reason'] for m in r['missing']}['BREADTH_RSP_SPY'], 'MISMATCHED_INPUT')

    def test_chart_needs_two_points(self):
        self.assertIsNone(cm.chart('bar', [{'label': 'a', 'changePct': 1.0}], 'changePct', '%', 'x'))
        self.assertIsNone(cm.line({'series': [('2026-12-10', 1)], 'unit': 'pt', 'label': 'x'}, 'x'))


if __name__ == '__main__':
    unittest.main()
