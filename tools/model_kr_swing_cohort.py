"""Offline model. No live tickers or data, application thresholds unchanged."""
import gzip
import json
from datetime import date, timedelta


def main():
    dates = []
    d = date(2026, 8, 1)
    while len(dates) < 61:
        if d.weekday() < 5:
            dates.append(d.isoformat())
        d += timedelta(days=1)
    reference = [100 + i * 0.1 for i in range(61)]
    histories, sample = {}, []
    for group in range(12):
        codes = [f'{(group * 4 + k + 1):06}' for k in range(5)]
        # Synthetic, overlap purposely exercises dedup. Groups 6..11 trend
        # more strongly but are negative on the final observation.
        for ix, code in enumerate(codes):
            if code in histories:
                continue
            slope = 0.15 + group * 0.115 + ix * 0.001
            values = [100 + i * slope for i in range(61)]
            values[-1] *= 1.009 if group < 6 else 0.98
            histories[code] = dict(zip(dates, values))
        sample.append({'id':f'G{group+1:02}','todayRate':0.9 if group<6 else -2.0,'members':codes})

    def analyze(groups):
        seen = set()
        out = []
        for p in groups:
            pick = p['members']
            seen.update(pick)
            data = {'id':p['id'],'todayRate':p['todayRate'],'members':len(pick),'coverage':{}}
            for n in (5,20,60):
                b = (reference[-1]/reference[-1-n]-1)*100
                stock_returns = [
                    (histories[s][dates[-1]]/histories[s][dates[-1-n]]-1)*100
                    for s in pick if dates[-1] in histories[s] and dates[-1-n] in histories[s]
                ]
                data['coverage'][str(n)] = len(stock_returns)
                data[f'relative{n}'] = round(sum(stock_returns)/len(stock_returns)-b,4)
            out.append(data)
        return {'groups':len(groups),'uniqueStockCharts':len(seen),'benchmarkChart':1,
                'modeledColdRequests':1+len(groups)+len(seen)+1,
                'topBy20':sorted(out,key=lambda r:r['relative20'],reverse=True)[:3],
                'downTodayPositiveEverySwingWindow':sum(r['todayRate']<0 and
                  all(r[f'relative{i}']>0 for i in (5,20,60)) for r in out),'all':out}
    # Pure illustrative market-batch payload, not a KRX schema or actual size.
    estate = [{"day":dates[-1],"id":f'{i+1:06}',"market":'KOSPI' if i<1000 else 'KOSDAQ',
        "open":10000+i,"high":10030+i,"low":9990+i,"close":10005+i,"volume":1000+i} for i in range(2700)]
    batch = json.dumps(estate,separators=(',',':')).encode()
    result = {'mode':'offline synthetic identical input, no live or production scope change',
        'identicalInputRows':len(histories)*len(dates),'sessions':len(dates),
        'existingSix':analyze(sample[:6]),'proposedTwelve':analyze(sample),
        'illustrativeResponseOnly':{'rows':len(estate),'jsonBytes':len(batch),'gzipBytes':len(gzip.compress(batch,mtime=0)),
           'notMeasuredFromKRX':True}}
    print(json.dumps(result,indent=2))


if __name__ == '__main__':
    main()
