"""Cross-run matched, local-only Chromium measurements (AB then BA)."""
import argparse
from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from browser_performance_phase1 import collect_summary

DEFAULTS = ['KR:industry:5','KR:industry:20','US:theme:20','US:theme:60']
cli=argparse.ArgumentParser(description=__doc__)
cli.add_argument('--baseline',type=Path,required=True)
cli.add_argument('--candidate',type=Path,required=True)
cli.add_argument('--output',type=Path,required=True)
cli.add_argument('--chromium',required=True)
cli.add_argument('--runs',type=int,default=12)
cli.add_argument('--case',action='append')
if __name__=='__main__':
 args=cli.parse_args()
 args.output.mkdir(parents=True,exist_ok=True)
 runs=[]
 cases=args.case or DEFAULTS
 for i in range(1,args.runs+1):
  order=['baseline','candidate'] if i%2 else ['candidate','baseline']
  for variant in order:
   root=getattr(args,variant).resolve()
   dest=args.output.resolve()/f'{i:02d}-{variant}.json'
   with dest.with_suffix('.log').open('w') as log:
    ps=subprocess.run([sys.executable,'tests/browser_performance_phase1.py','--widths','344',
      '--variant',variant,'--run-start',str(i),'--output',str(dest),'--chromium',args.chromium,
      *[part for case in cases for part in ('--case',case)]],cwd=root,stdout=log,stderr=subprocess.STDOUT)
   print(f'{i} {variant} {ps.returncode}',flush=True)
   if ps.returncode or not dest.is_file():raise SystemExit(f'failed run: {dest.name}')
   raw=json.loads(dest.read_text())
   runs.append({'round':i,'variant':variant,'sequence':order.index(variant)+1,'raw':raw})
 if not runs:raise SystemExit('no samples')
 refs={v:{r['raw']['sourceCommit'] for r in runs if r['variant']==v} for v in ('baseline','candidate')}
 data={v:[row for r in runs if r['variant']==v for row in r['raw']['rows']] for v in refs}
 identities={v:Counter((r['run'],r['scenarioId']) for r in d) for v,d in data.items()}
 if identities['baseline']!=identities['candidate'] or any(max(d.values())!=1 for d in identities.values()):
  raise SystemExit('missing or duplicate measurement identities')
 if any(len(s)!=1 for s in refs.values()) or len({r['raw']['browser'] for r in runs})!=1:
  raise SystemExit('source or browser changed between runs')
 report={v:{'sourceCommit':next(iter(refs[v])),'rows':len(data[v]),'summary':collect_summary(data[v])} for v in refs}
 report['order']=[{k:r[k] for k in ('round','variant','sequence')} for r in runs]
 (args.output/'summary.json').write_text(json.dumps(report,indent=2)+'\n')
