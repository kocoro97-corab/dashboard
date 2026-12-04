"""Owner-only code repair of the existing private news Worker; no settings/key/GAS/archive writes."""
import argparse,copy,getpass,json,re,subprocess,time,urllib.error,urllib.parse,urllib.request,xml.etree.ElementTree as XML
from pathlib import Path
import review_private_sheets_upgrade as review
import upgrade_private_sheets_reader as u
import worker_code_only as w
from nh_v2_fresh import private_path
ROOT=Path(__file__).resolve().parents[1]
BASELINE_VERSION='399e2c16-3334-4bb3-9dd0-9dbd22466e65'
BASELINE_HASHES={'worker.mjs':'d26f72d33eecc20de2032a1236a1f723a4fa8321c281522eab89f8a32373e3d7','drive-archive.mjs':'08f38d356e365a3d21999fbcac9de797b766418a513f28db0995fa65aa45d40a','configured-archive-reader.mjs':'e50dfd7d8daed54d2ad9d024d28a3ce3d065516a6caf31e2022613811b5d76f1','sheets-archive-reader.mjs':'b802581561a2448690b8be6f357ed0ee58828c024b3e13c5d5618f31b05787ad','sheets-archive-contract.mjs':'ec67c3d0c2d0c2b0e693cd0a2d44b73c263eeffabd18f6d59298a929289da34e'}
RECEIPT={'date':'2026-12-04','bytes':12342,'sha256':'834a3cf9ac5c2b9a047895834ef7017eb32e7c2c5ebe4b7b85bf0e56386347a4'}
PRIMARY='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'
QUERIES=('코스피 OR 증시 OR 나스닥 when:2d','(삼성전자 OR SK하이닉스 OR 한미반도체 OR 알테오젠) when:2d')
class Stop(u.Stop):pass

def baseline(api,base):
    active=w.active(api,base);versions=w.recent_versions(api,base);settings=api('GET',base+'/settings')
    if active['version']!=BASELINE_VERSION or not versions or versions[0]['id']!=BASELINE_VERSION:raise Stop('PRIVATE_BASELINE_OR_PENDING_VERSION_REVIEW_REQUIRED')
    actual=u.parse_modules(api('GET',base+'/content/v2'))
    if {k:u.sha(v) for k,v in actual.items()}!=BASELINE_HASHES:raise Stop('PRIVATE_BASELINE_CODE_MISMATCH')
    rows=u.bindings(settings,api('GET',base+'/secrets'))
    if rows.get('MYINVEST_NEWS_SHEETS_ENABLED',{}).get('text')!='true' or rows.get('MYINVEST_NEWS_ARCHIVE_SHEET_ID',{}).get('type')!='secret_text' or not u.package.logging_clear(settings):raise Stop('EXISTING_PRIVATE_SHEETS_CONFIGURATION_REQUIRED')
    if w.active(api,base)!=active:raise Stop('CONCURRENT_PRIVATE_CHANGE_STOP')
    return active,settings,rows

def baseline_error(reader):
    result=reader.request('privateMorningBriefing',mode='list',require=False);diag=result.get('archiveDiagnostic') or {}
    if result.get('success') is not False or result.get('code')!='PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE' or diag.get('stage')!='SHEETS_INDEX' or diag.get('http')!=200:raise Stop('EXPECTED_TIMESTAMP_BASELINE_ERROR_NOT_REPRODUCED')
    return {'code':result['code'],'archiveStage':diag['stage'],'archiveHttp':diag['http']}

def stage(api,base,path,source):
    if path.exists() or path.is_symlink():
        if path.is_symlink() or path.stat().st_size>2097152:raise Stop('PRIVATE_REPAIR_JOURNAL_INVALID')
        doc=json.loads(path.read_text())
        if doc.get('phase')!='CANDIDATE_UPLOADED' or doc.get('sourceSha')!=source or doc.get('strictSettings') is not True or doc.get('before',{}).get('version')!=BASELINE_VERSION or not w.UUID.fullmatch(doc.get('candidate','')):raise Stop('PRIVATE_REPAIR_JOURNAL_REVIEW_REQUIRED')
        return doc
    active,settings,rows=baseline(api,base);modules=u.modules();u.package.validate_package(modules)
    if set(modules)!=set(BASELINE_HASHES) or any(u.sha(modules[k])!=BASELINE_HASHES[k] for k in BASELINE_HASHES if k not in ('sheets-archive-reader.mjs','sheets-archive-contract.mjs')):raise Stop('UNRELATED_PRIVATE_CODE_CHANGE_STOP')
    metadata={'main_module':'worker.mjs','compatibility_date':settings['compatibility_date'],'compatibility_flags':settings.get('compatibility_flags',[]),'bindings':[{'name':name,'type':'inherit','version_id':'latest'} for name in sorted(rows)]}
    for key in ('observability','logpush','usage_model','limits','placement','tail_consumers','cache_options'):
        if key in settings:metadata[key]=copy.deepcopy(settings[key])
    current,settings2,_=baseline(api,base)
    if current!=active or not w.settings_equivalent(settings,settings2):raise Stop('CONCURRENT_PRIVATE_CHANGE_STOP')
    doc={'phase':'UPLOAD_ATTEMPTED','sourceSha':source,'before':active,'settings':settings,'strictSettings':True};u.save_private(path,doc)
    body,mime=u.package.upload_body(metadata,modules)
    candidate=api('POST',base+'/versions?bindings_inherit=strict',body,mime).get('id')
    if not isinstance(candidate,str) or not w.UUID.fullmatch(candidate):raise Stop('PRIVATE_REPAIR_UPLOAD_UNCONFIRMED')
    doc.update(phase='CANDIDATE_UPLOADED',candidate=candidate);u.save_private(path,doc)
    if not review.observe(api,base,doc)[0]['readyForOwnedResume']:raise Stop('PRIVATE_REPAIR_READBACK_UNCONFIRMED')
    return doc

def verify(reader):
    response=reader.request('privateMorningBriefing',mode='date',date=RECEIPT['date']);r=response.get('report') or {};text=r.get('content')
    if response.get('private') is not True or response.get('cacheable') is not False or response.get('archiveStorage')!='google-sheets' or r.get('date')!=RECEIPT['date'] or not isinstance(text,str) or len(text.encode())!=RECEIPT['bytes'] or u.sha(text.encode())!=RECEIPT['sha256'] or r.get('contentSha256')!=RECEIPT['sha256']:raise Stop('LIVE_SHEETS_ORIGINAL_HASH_UNCONFIRMED')
    listing=reader.request('privateMorningBriefing',mode='list')
    if RECEIPT['date'] not in listing.get('dates',[]):raise Stop('LIVE_ARCHIVE_INDEX_UNCONFIRMED')
    reader.original()
    return {'sheetsOriginalHash':'PASS','txtOriginalHash':'PASS','selectedReport':dict(RECEIPT),'realOwnerBrowser':'NOT_RUN'}

def news_probe(token,expected,opener=None):
    opener=opener or urllib.request.build_opener(w.NoRedirect());results=[]
    safe={'AUTH_REQUIRED','RELAY_PUBLIC_URL_DENIED','RELAY_PUBLIC_FAILED','RELAY_RATE_LIMIT','RELAY_BUSY','RELAY_UPSTREAM_NETWORK','RELAY_REDIRECT_DENIED','RELAY_GAS_ACCESS_REQUIRED','RELAY_TARGET_MISMATCH','RELAY_ACCESS_CLOSED','RELAY_BAD_RESPONSE'}
    # Never send a session to primary until its public GAS authority matches.
    public_headers={'Origin':'https://kocoro97-corab.github.io','Content-Type':'application/json','Accept':'application/json','X-MyInvest-Dev-Client':'dashboard-v2-dev','User-Agent':'MYInvest-News-Owner-Diagnostic/1.0'}
    try:
        with opener.open(urllib.request.Request(PRIMARY,data=b'{"action":"appVersion"}',headers=public_headers),timeout=25) as response:
            metadata=json.loads(response.read(65537));http=response.code
        keys=('scriptHash','sheetHash','sourceDigest')
        if http!=200 or metadata.get('success') is not True or metadata.get('freshTestEnvironment') is not True or metadata.get('testEnvironment')!='nh-staging' or not all(isinstance(expected.get(k),str) and re.fullmatch('[a-f0-9]{64}',expected[k]) and metadata.get(k)==expected[k] for k in keys):raise ValueError()
    except Exception:return {'status':'PARTIAL','scope':'OWNER_SERVER_INQUIRY_NOT_PHONE_BROWSER','code':'NEWS_PRIMARY_AUTHORITY_UNCONFIRMED','requests':0,'feeds':[]}
    for query in QUERIES:
        url='https://news.google.com/rss/search?'+urllib.parse.urlencode({'q':query,'hl':'ko','gl':'KR','ceid':'KR:ko'})
        payload={'action':'publicFetch','url':url};headers={'Origin':'https://kocoro97-corab.github.io','Content-Type':'application/json','Accept':'application/json','Authorization':'Bearer '+token,'X-MyInvest-Dev-Client':'dashboard-v2-dev','User-Agent':'MYInvest-News-Owner-Diagnostic/1.0'}
        req=urllib.request.Request(PRIMARY,data=json.dumps(payload).encode(),headers=headers);status=None
        try:
            try:response=opener.open(req,timeout=40)
            except urllib.error.HTTPError as error:response=error
            with response:
                status=response.code;raw=response.read(1048577);cors=response.headers.get('Access-Control-Allow-Origin')=='https://kocoro97-corab.github.io'
            if len(raw)>1048576:raise ValueError()
            data=json.loads(raw)
            if status==200 and data.get('success') is True and isinstance(data.get('text'),str):
                xml=XML.fromstring(data['text']);count=len(xml.findall('.//item'));results.append({'status':'PASS' if xml.tag=='rss' and count>0 and cors else 'PARTIAL','http':status,'sourceItems':count,'corsOriginMatches':cors})
            else:results.append({'status':'FAIL','http':status,'code':data.get('code') if data.get('code') in safe else 'NEWS_RESPONSE_UNCONFIRMED','corsOriginMatches':cors})
        except Exception as e:results.append({'status':'PARTIAL','http':status,'code':'NEWS_TRANSPORT_UNCONFIRMED','errorType':type(e).__name__ if type(e).__name__ in {'URLError','TimeoutError','ValueError','ParseError'} else 'RESPONSE_UNCONFIRMED'})
    return {'status':'PASS' if all(r['status']=='PASS' for r in results) else 'PARTIAL','scope':'OWNER_SERVER_INQUIRY_NOT_PHONE_BROWSER','feeds':results,'requests':len(results)}

def run(environment,account,token,user,password):
    root=private_path(environment,False);source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip();path=root/('utc-reader-'+source[:12]+'.json')
    raw,base=u.scoped_api(account,token);uploads=0
    def api(method,p,body=None,mime='application/json'):
        nonlocal uploads
        if method=='POST' and p==base+'/versions?bindings_inherit=strict':uploads+=1
        return raw(method,p,body,mime)
    if not path.exists():baseline(api,base)
    else:
        doc=stage(api,base,path,source)
        if not review.observe(api,base,doc)[0]['readyForOwnedResume']:raise Stop('PRIVATE_REPAIR_REVIEW_REQUIRED')
    reader=u.Reader();result={};logout='NOT_RUN'
    try:
        reader.denied();login=reader.request('login',user=user,**{'pass':password});session=login.get('token')
        if isinstance(session,str) and re.fullmatch('[a-fA-F0-9]{64}',session):reader.token=session
        if not reader.token or login.get('isAdmin') is not True or login.get('mustChangePassword') is not False:raise Stop('EXISTING_OWNER_LOGIN_REQUIRED')
        if not path.exists():baseline_error(reader)
        else:review.attest_owner(reader,'CANDIDATE')
        doc=stage(api,base,path,source)
        result=review.complete_owned(api,base,doc,reader,lambda:verify(reader),recover_verify=lambda:baseline_error(reader),recovery_label='PREVIOUS_VERSION_RESTORED_BASELINE_ERROR_PRESERVED')
        if result.get('workerDeployment')=='PASS':
            result['newsReadOnlyProbe']=news_probe(reader.token,reader.request('appVersion'))
            if result['newsReadOnlyProbe']['status']!='PASS':result['status']='PARTIAL'
    except Exception as e:result={'status':'PARTIAL','workerDeployment':'REVIEW_REQUIRED','failure':u.safe_failure(e)}
    finally:
        if reader.token:
            try:reader.request('logout');reader.denied();logout='PASS'
            except Exception:logout='UNCONFIRMED'
    result.update(sourceSha=source,uploads=uploads,newVersions=uploads,temporarySessionLogout=logout)
    if path.exists() and json.loads(path.read_text()).get('phase')=='UPLOAD_ATTEMPTED':result['newVersions']=None
    if logout=='UNCONFIRMED':result['status']='PARTIAL'
    return result

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--environment',type=Path,required=True);args=p.parse_args()
    try:
        if not __import__('sys').stdin.isatty():raise Stop('HIDDEN_OWNER_TERMINAL_REQUIRED')
        if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():raise Stop('CLEAN_REVIEWED_SOURCE_REQUIRED')
        u.wait_ci(subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip())
        result=run(args.environment,getpass.getpass('Existing Cloudflare Account ID (hidden): '),getpass.getpass('Existing Cloudflare API token (hidden): '),getpass.getpass('Existing MY INVEST owner ID (hidden): '),getpass.getpass('Existing MY INVEST owner password (hidden): '))
    except Exception as e:result={'status':'PARTIAL','workerDeployment':'NOT_RUN','failure':u.safe_failure(e)}
    result.update(bindingWrites=0,secretWrites=0,newKeys=0,gasWrites=0,primaryWorkerWrites=0,originalWrites=0,aclWrites=0,reservationChanges=0,nhCalls=0,accountCalls=0,orderCalls=0,credentialsIncluded=False)
    print(json.dumps(result));return 0 if result.get('status')=='PASS' else 1
if __name__=='__main__':raise SystemExit(main())
