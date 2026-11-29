"""Run candidate-only synthetic browser reviews with bounded, isolated workers."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import re
import runpy
import signal
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
HISTORICAL = {
    'browser_unit_d_news_lanes', 'browser_unit_d_chart_lifecycle',
    'browser_unit_d_refresh_intent', 'browser_unit_c_news_strategy_reuse',
    'browser_unit_a_index_chart_reuse',
}
CANDIDATE = (
    'browser_e_loopback_smoke','browser_unit_d_news_lanes','browser_unit_d_chart_lifecycle',
    'browser_unit_d_refresh_intent','browser_unit_d_route_soak','browser_unit_d_account_lifecycle',
    'browser_unit_c_news_strategy_reuse','browser_unit_a_index_chart_reuse',
    'browser_phase3_durable_indicators',
    'browser_private_original','browser_private_owner_verifier',
)
# These cases contain a clock boundary, a synthetic inactivity/expiry flow or
# an explicit completed-first-visit assertion; run alone, not as a retry.
EXTRA_SUITES = {'fold-soak': ('browser_e_fold_viewport_soak',),
                'preserved-calendar': ('browser_preserved_calendar',),
                'private-reader-soak': ('browser_private_original_soak',),
                'private-reader-faults': ('browser_private_original_faults',),
                'freeze-resume': ('browser_e_freeze_resume',),
                'retention-trend': ('browser_e_retention_trend',),
                'route-readiness': ('browser_e_route_readiness',),
                'account-table-layout': ('browser_e_account_table_layout',),
                'market-route-release': ('browser_e_market_route_release',),
                'relay-retry': ('browser_relay_retry_cors',)}
SERIAL = ('browser_native_snapshot','browser_app_shell','browser_integration_958','browser_final_integration')
CI = (
    'browser_external','browser_diagnostics','browser_native_snapshot','browser_relay',
    'browser_persistent_relay','browser_https_dev','browser_dev_connection_errors','browser_public_market',
    'browser_relay_busy','browser_futures_display','browser_manual_preview','browser_account_inquiry',
    'browser_app_shell','browser_market_sector_recheck','browser_integration_958','browser_sector_followup',
    'browser_names_review','browser_invest_workflow','browser_public_briefing','browser_final_integration',
    'browser_dense_review','browser_work_handoff','browser_commit_review','browser_external_catalog',
    'browser_calendar_final','browser_calendar_oauth_bootstrap','browser_accounts_profile',
)
EXTRA = {'browser_dense_review':['--widths','1440','344','--scales','1','1.5'],
         'browser_commit_review':['--extended']}
OUTPUT_CASES = {'browser_native_snapshot':None,'browser_dense_review':'--output',
                'browser_commit_review':'--output','browser_final_integration':'--output',
                'browser_integration_958':'--output'}


OFFLINE_ARGS = (
    '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=localhost;127.0.0.1;[::1]',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE [::1]',
    '--disable-background-networking',
)


def browser_preflight(executable):
    # Verify the pinned executable actually launches, not just that a launcher
    # file exists. Exercise the same Playwright/CDP lane the test uses.
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=executable, args=list(OFFLINE_ARGS))
        try:
            page = browser.new_page()
            page.goto('data:text/html,<title>MYINVEST offline preflight</title>')
            if page.title() != 'MYINVEST offline preflight':
                raise RuntimeError('Offline test page did not load')
            cdp = page.context.new_cdp_session(page)
            try:
                for method in ('Runtime.getHeapUsage', 'Memory.getDOMCounters'):
                    cdp.send(method)
            finally:
                cdp.detach()
            print(json.dumps({'browserVersion': browser.version}))
        finally:
            browser.close()


def worker(name, executable, revision, fixture_dir):
    if name == '_preflight':
        return browser_preflight(executable)
    from playwright import async_api, sync_api
    import build_dev_pages

    def launch(original):
        def guarded(self, **kwargs):
            kwargs['executable_path'] = executable
            kwargs['args'] = [*kwargs.get('args', ()), *OFFLINE_ARGS]
            return original(self, **kwargs)
        return guarded
    for api in (sync_api, async_api):
        api.BrowserType.launch = launch(api.BrowserType.launch)

    original_build = build_dev_pages.build
    def pinned_build(*a, **kw):
        kw['source_revision'] = revision
        return original_build(*a, **kw)
    build_dev_pages.build = pinned_build
    if name == 'browser_https_dev':
        import nh_v2_https_browser
        https_verify = nh_v2_https_browser.verify
        def pinned_verify(*a, **kw):
            return https_verify(*a, **kw, synthetic_revision=revision)
        nh_v2_https_browser.verify = pinned_verify

    script = ROOT/'tests'/f'{name}.py'
    sys.path.insert(0, str(script.parent))
    args = EXTRA.get(name, [])
    if name == 'browser_relay_retry_cors':
        args = ['--chromium', executable]
    if name in HISTORICAL:
        args = [*args,'--candidate-only']
    output = OUTPUT_CASES.get(name)
    if output:
        args = [*args,output,fixture_dir]
    sys.argv = [str(script),*args]
    runpy.run_path(str(script),run_name='__main__')


def run_case(name, args, directory, lane, *, timeout=None):
    start = time.monotonic()
    (directory/'tmp').mkdir(parents=True)
    log = directory/'stdout.log'
    command = [sys.executable, str(Path(__file__).resolve()), '--worker',name,args.chromium,
               args.source_revision,str(directory/'results')]
    timed_out = False
    with log.open('w') as out:
        process = subprocess.Popen(command,cwd=ROOT,stdout=out,stderr=subprocess.STDOUT,
                                   start_new_session=True,
                                   env=dict(os.environ,TMPDIR=str(directory/'tmp'),GIT_ALLOW_PROTOCOL='file',
                                            CHROMIUM_EXECUTABLE=args.chromium))
        try:
            code = process.wait(timeout=args.timeout if timeout is None else timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
            os.killpg(process.pid,signal.SIGKILL)
            process.wait()
            code = 124
    return {'test':name,'lane':lane,'command':command,'exitCode':code,
            'timeout':timed_out,'elapsedSeconds':round(time.monotonic()-start,2),
            'log':str(log.relative_to(args.output))}


def main():
    if len(sys.argv)>1 and sys.argv[1]=='--worker':
        _,_,name,executable,revision,folder=sys.argv
        if name not in {'_preflight',*CI,*CANDIDATE,*(n for group in EXTRA_SUITES.values() for n in group)} or not re.fullmatch(r'[a-f0-9]{40}',revision):
            raise SystemExit('Offline worker requires known test and SHA-40')
        return worker(name,executable,revision,folder)

    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--chromium',required=True)
    p.add_argument('--source-revision',required=True,help='Full validated source SHA; no Git history is accessed')
    p.add_argument('--output',type=Path,required=True)
    p.add_argument('--suite',choices=('candidate','all',*EXTRA_SUITES),default='candidate')
    p.add_argument('--preflight-only',action='store_true')
    p.add_argument('--jobs',type=int,choices=range(1,5),default=2)
    p.add_argument('--timeout',type=int,default=180)
    a = p.parse_args()
    if not re.fullmatch(r'[a-f0-9]{40}',a.source_revision) or a.timeout<1:
        p.error('Provide full source SHA, local Chromium binary and positive timeout')
    a.chromium = str(Path(a.chromium).resolve())
    a.output = a.output.resolve()
    a.output.mkdir(parents=True)
    names = {'all':CANDIDATE+CI,'candidate':CANDIDATE,**EXTRA_SUITES}[a.suite]
    parallel = [name for name in names if name not in SERIAL]
    started = time.time()
    preflight = run_case('_preflight', a, a.output/'preflight', 'preflight', timeout=25)
    passed_preflight = preflight['exitCode'] == 0
    version = json.loads((a.output/preflight['log']).read_text().splitlines()[-1])['browserVersion'] if passed_preflight else None
    rows = []
    if passed_preflight and not a.preflight_only:
        with ThreadPoolExecutor(a.jobs) as pool:
            rows = list(pool.map(lambda n:run_case(n,a,a.output/n,'parallel'),parallel))
        rows.extend(run_case(n,a,a.output/n,'serial') for n in SERIAL if n in names)
    summary = {'sourceRevision':a.source_revision,'mode':'offline-synthetic','suite':a.suite,
               'environment':{'platform':platform.platform(),'python':platform.python_version(),
                              'playwright':next((d.version for d in importlib.metadata.distributions(name='playwright')), None),
                              'chromium':version,
                              'parallelWorkerLimit':a.jobs},
               'preflight':preflight,
               'status':('environment-blocked' if not passed_preflight else 'preflight-only' if a.preflight_only
                         else 'completed' if all(r['exitCode']==0 for r in rows) else 'test-failed'),
               'notRun':list(names) if not passed_preflight or a.preflight_only else [],
               'wallSeconds':round(time.time()-started,2),'cases':rows,
               'passed':sum(r['exitCode']==0 for r in rows),'total':len(rows)}
    (a.output/'summary.json').write_text(json.dumps(summary,indent=2))
    print(json.dumps({k:v for k,v in summary.items() if k!='cases'},indent=2))
    return 2 if not passed_preflight else int(summary['passed']!=summary['total'])


if __name__ == '__main__':
    raise SystemExit(main())
