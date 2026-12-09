"""Existing private development Worker only: reuse keys, opt in Sheets, verify/restore.
Never creates keys/projects/namespaces, changes GAS, writes archives or runs NH.
"""
import argparse,copy,getpass,hashlib,json,re,subprocess,time,urllib.error,urllib.request
from pathlib import Path
from email.parser import BytesParser
from email.policy import default
import deploy_private_news_reader as package
import worker_code_only as worker
from nh_v2_fresh import private_path

ROOT=Path(__file__).resolve().parents[1]
NAME='myinvest-v2-private-original-preview'
BRANCH='fix/private-briefing-sheets-20261202'
SHEET_PIN='db7d3026f91773405b4d475e3f3fcc4bbf4fca2fb3e95656fb308b4805b25be7'
EXTRA=('configured-archive-reader.mjs','sheets-archive-reader.mjs','sheets-archive-contract.mjs','sheets-multi-reader.mjs','worker-multi-binding.mjs')
OVERRIDES={'MYINVEST_NEWS_SHEETS_ENABLED','MYINVEST_NEWS_ARCHIVE_SHEET_ID'}
OLD_DRIVE={'81e8b418263532600614c6be61084a83dea3db6a3190acc3f1ca2429716972bd','d3c4526c9bb78170a35831ef6db0f2bc8116078c1bb6f454ca31c1e5b742b54f'}
ORIGINAL={'date':'2026-11-27','bytes':16526,'sha256':'688fb86de4e2d2f03c90703b69164c820d7e9c2147247cfc372dde5b35a2fff3'}
SAFE_CODES={'RELAY_BAD_REQUEST','RELAY_CONFIG_INVALID','RELAY_TARGET_MISMATCH','RELAY_SCOPE_BLOCKED','AUTH_REQUIRED','PRIVATE_BRIEFING_FORBIDDEN','PRIVATE_BRIEFING_NOT_FOUND','PRIVATE_BRIEFING_DUPLICATE_DATE','PRIVATE_BRIEFING_ARCHIVE_LIMIT','PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE','PRIVATE_BRIEFING_READ_FAILED','PRIVATE_BRIEFING_TOO_LARGE','RELAY_BUSY','RELAY_RATE_LIMIT'}
class Stop(Exception):
    def __init__(self,code,**safe):super().__init__(code);self.safe=safe

def sha(raw):return hashlib.sha256(raw).hexdigest()
def modules():
    return {**package.worker_modules(),**{name:(ROOT/'relay/private-original'/name).read_bytes() for name in EXTRA}}

def parse_modules(content):
    if not isinstance(content.get('body'),bytes) or len(content['body'])>2097152 or not content.get('contentType','').startswith('multipart/') or content.get('entrypoint') not in (None,'worker.mjs'):raise Stop('PRIVATE_MODULE_LAYOUT_INVALID')
    message=BytesParser(policy=default).parsebytes(('Content-Type: '+content['contentType']+'\r\nMIME-Version: 1.0\r\n\r\n').encode()+content['body'])
    result={}
    if not message.is_multipart() or message.defects:raise Stop('PRIVATE_MODULE_LAYOUT_INVALID')
    for part in message.iter_parts():
        name=part.get_filename() or part.get_param('name',header='content-disposition')
        if name=='metadata':continue
        if name not in {'worker.mjs','drive-archive.mjs',*EXTRA} or name in result or part.is_multipart() or part.defects:raise Stop('PRIVATE_MODULE_LAYOUT_INVALID')
        result[name]=part.get_payload(decode=True)
    return result

def reviewed_current(actual):
    if actual==modules():return 'SHEETS_CANDIDATE'
    if set(actual)=={'worker.mjs','drive-archive.mjs'} and sha(actual['worker.mjs'])=='d79e226b0cb752ba40614880cfada347eb8e732bf1550092bd52faceed775a13' and sha(actual['drive-archive.mjs']) in OLD_DRIVE:return 'EXISTING_TXT'
    raise Stop('EXISTING_PRIVATE_CODE_REVIEW_REQUIRED')

def scoped_api(account,token):
    if not re.fullmatch('[a-fA-F0-9]{32}',account or ''):raise Stop('ACCOUNT_ID_INVALID')
    raw=worker.api_client(token);base='/accounts/'+account+'/workers/scripts/'+NAME
    def api(method,path,body=None,mime='application/json'):
        allowed=method=='GET' and (path in {base+s for s in ('/settings','/script-settings','/secrets','/versions','/deployments','/content/v2')} or path.startswith(base+'/versions/') and worker.UUID.fullmatch(path.rsplit('/',1)[-1]))
        if not allowed and not(method=='POST' and path in (base+'/versions?bindings_inherit=strict',base+'/deployments')):raise Stop('PRIVATE_UPGRADE_SCOPE_DENIED')
        return raw(method,path,body,mime)
    return api,base

def bindings(settings,secrets):
    values=copy.deepcopy(settings.get('bindings'))
    if not isinstance(values,list) or any(not isinstance(b,dict) or not isinstance(b.get('name'),str) for b in values):raise Stop('PRIVATE_BINDINGS_INVALID')
    by={b['name']:b for b in values}
    if len(by)!=len(values) or not isinstance(secrets,list):raise Stop('PRIVATE_BINDINGS_INVALID')
    for b in secrets:
        if not isinstance(b,dict) or not isinstance(b.get('name'),str) or b.get('type') not in ('secret_text','secret_key'):raise Stop('PRIVATE_SECRET_NAMES_INVALID')
        if b['name'] in by and by[b['name']]['type']!=b['type']:raise Stop('PRIVATE_BINDING_VIEWS_CONFLICT')
        by.setdefault(b['name'],{'name':b['name'],'type':b['type']})
    for name,value in {'MYINVEST_ROLE':package.ROLE,'MYINVEST_PRIVATE_BRIEFINGS':'true','MYINVEST_PRIVATE_BRIEFING_PROVIDER':'dedicated-drive','MYINVEST_NEWS_AUTHORITY':'gas-login-owner-v1','MYINVEST_PUBLIC_MARKET':'false','MYINVEST_ACCOUNT_READS':'false','MYINVEST_EXTERNAL_STORE':'false'}.items():
        if by.get(name,{}).get('text')!=value:raise Stop('EXISTING_PRIVATE_ROLE_OR_ISOLATION_INVALID')
    gate=by.get('GATE',{})
    if gate.get('type')!='durable_object_namespace' or gate.get('class_name')!='RelayGate' or not gate.get('namespace_id'):raise Stop('EXISTING_PRIVATE_GATE_REQUIRED')
    for name in ('MYINVEST_GAS_URL','MYINVEST_EXPECTED_METADATA','MYINVEST_NEWS_OWNER_USER','MYINVEST_NEWS_READER_EMAIL','MYINVEST_NEWS_READER_PEM','MYINVEST_NEWS_FOLDER_ID'):
        if by.get(name,{}).get('type')!='secret_text':raise Stop('EXISTING_PRIVATE_SECRET_REQUIRED')
    return by

def metadata(settings,rows,sheet_id,enabled):
    if enabled and (not isinstance(sheet_id,str) or sha(sheet_id.encode())!=SHEET_PIN):raise Stop('APPROVED_ARCHIVE_SHEET_REQUIRED')
    if rows.get('MYINVEST_NEWS_SHEETS_ENABLED',{}).get('text') not in (None,'false','true'):raise Stop('EXISTING_SHEETS_FLAG_INVALID')
    skip={'MYINVEST_NEWS_SHEETS_ENABLED'}|({'MYINVEST_NEWS_ARCHIVE_SHEET_ID'} if enabled else set())
    result={'main_module':'worker.mjs','compatibility_date':settings['compatibility_date'],'compatibility_flags':settings.get('compatibility_flags',[]),'bindings':[{'name':name,'type':'inherit','version_id':'latest'} for name in sorted(rows) if name not in skip]}
    result['bindings'].append({'name':'MYINVEST_NEWS_SHEETS_ENABLED','type':'plain_text','text':'true' if enabled else 'false'})
    if enabled:result['bindings'].append({'name':'MYINVEST_NEWS_ARCHIVE_SHEET_ID','type':'secret_text','text':sheet_id})
    for key in ('observability','logpush','usage_model','limits','placement','tail_consumers','cache_options'):
        if key in settings:result[key]=copy.deepcopy(settings[key])
    return result

def unchanged(before,after):
    def clean(s):
        s=copy.deepcopy(s);s['bindings']=[b for b in s.get('bindings',[]) if b.get('name') not in OVERRIDES];return s
    return package.logging_clear(after) and worker.settings_equivalent(clean(before),clean(after))

def api_ready(run=subprocess.run):
    """Only enable the explicitly approved Sheets API in the existing project."""
    from news_reader_owner_preflight import PROJECT
    def command(args):
        try:r=run(['gcloud',*args,'--project',PROJECT,'--quiet'],capture_output=True,text=True,timeout=90)
        except Exception:raise Stop('EXISTING_GOOGLE_PROJECT_ACCESS_REQUIRED') from None
        if r.returncode:raise Stop('EXISTING_GOOGLE_PROJECT_ACCESS_REQUIRED')
        return r.stdout
    result=command(['services','list','--enabled','--filter=config.name=sheets.googleapis.com','--format=value(config.name)'])
    if result.strip()=='sheets.googleapis.com':return {'sheetsApiEnabled':True,'sheetsApiEnableAttempted':False}
    if result.strip():raise Stop('SHEETS_API_STATE_UNCONFIRMED')
    command(['services','enable','sheets.googleapis.com'])
    result=command(['services','list','--enabled','--filter=config.name=sheets.googleapis.com','--format=value(config.name)'])
    if result.strip()!='sheets.googleapis.com':raise Stop('SHEETS_API_STATE_UNCONFIRMED')
    return {'sheetsApiEnabled':True,'sheetsApiEnableAttempted':True}

class Reader:
    def __init__(self):self.token=None
    def request(self,action,*,require=True,**values):
        allowed={'appVersion':set(),'login':{'user','pass'},'logout':set(),'privateMorningBriefing':{'mode','date'}}
        if action not in allowed or set(values)-allowed[action]:raise Stop('PRIVATE_READ_ACTION_DENIED')
        if action=='privateMorningBriefing' and (values.get('mode') not in ('list','date','latest') or (values.get('mode')=='date' and not re.fullmatch(r'20[2-9][0-9]-\d\d-\d\d',values.get('date','')))):raise Stop('PRIVATE_READ_ACTION_DENIED')
        headers={'Origin':'https://kocoro97-corab.github.io','Content-Type':'application/json','Accept':'application/json','X-MyInvest-Dev-Client':'dashboard-v2-dev','User-Agent':'MYInvest-Private-Sheets-Owner/1.0'}
        if self.token and action not in ('appVersion','login'):headers['Authorization']='Bearer '+self.token
        req=urllib.request.Request(package.ENDPOINT,data=json.dumps({'action':action,**values}).encode(),headers=headers)
        status=None
        try:
            try:
                response=urllib.request.build_opener(worker.NoRedirect()).open(req,timeout=90)
            except urllib.error.HTTPError as error:response=error
            with response:
                status=response.code;raw=response.read(2097153)
                if len(raw)>2097152:raise Stop('PRIVATE_RESPONSE_TOO_LARGE')
                data=json.loads(raw)
        except Stop:raise
        except Exception:raise Stop('PRIVATE_READ_TRANSPORT_UNCONFIRMED',requestStage=action,http=status) from None
        if not isinstance(data,dict):raise Stop('PRIVATE_RESPONSE_INVALID')
        if require and data.get('success') is not True:
            d=data.get('archiveDiagnostic') or {};safe={'requestStage':action,'http':status}
            if data.get('code') in SAFE_CODES:safe['responseCode']=data['code']
            if d.get('stage') in ('TOKEN','KEY_IMPORT','TOKEN_SIGN','TOKEN_REQUEST','TOKEN_RESPONSE','SHEET_DRIVE_METADATA','SHEETS_INDEX','SHEETS_BODY','LIST','MEDIA') and (d.get('http') is None or type(d.get('http')) is int):safe['archiveStage']=d['stage'];safe['archiveHttp']=d.get('http')
            raise Stop('PRIVATE_ARCHIVE_READ_REJECTED',**safe)
        return data
    def original(self):
        d=self.request('privateMorningBriefing',mode='date',date=ORIGINAL['date']);r=d.get('report') or {};body=r.get('content')
        if not isinstance(body,str) or len(body.encode())!=ORIGINAL['bytes'] or sha(body.encode())!=ORIGINAL['sha256'] or r.get('contentSha256')!=ORIGINAL['sha256']:raise Stop('EXISTING_TXT_ORIGINAL_HASH_UNCONFIRMED')
        return True
    def denied(self):
        d=self.request('privateMorningBriefing',mode='date',date=ORIGINAL['date'],require=False)
        if d.get('success') is True or d.get('code') not in ('AUTH_REQUIRED','PRIVATE_BRIEFING_FORBIDDEN'):raise Stop('ANONYMOUS_OR_LOGOUT_DENIAL_UNCONFIRMED')
        return True

def save_private(path,value):
    raw=json.dumps(value,indent=2)+'\n';tmp=path.with_suffix('.tmp');tmp.write_text(raw);tmp.chmod(0o600);tmp.replace(path)

def safe_failure(error):
    codes={'CONCURRENT_PRIVATE_CHANGE_STOP','EXISTING_OWNER_LOGIN_REQUIRED','PRIVATE_ACTIVATION_UNCONFIRMED','PRIVATE_LEGACY_CAPABILITY_CHANGED','PRIVATE_SHEETS_CAPABILITY_UNCONFIRMED','PRIVATE_BINDING_READBACK_UNCONFIRMED','PRIVATE_LIST_CONTRACT_UNCONFIRMED','PRIVATE_SELECTED_HASH_UNCONFIRMED','EXISTING_TXT_ORIGINAL_HASH_UNCONFIRMED','PRIVATE_ARCHIVE_READ_REJECTED','PRIVATE_READ_TRANSPORT_UNCONFIRMED','PRIVATE_RESPONSE_INVALID','PRIVATE_RESPONSE_TOO_LARGE','ANONYMOUS_OR_LOGOUT_DENIAL_UNCONFIRMED','CONCURRENT_PRIVATE_POSTCHECK_STOP','CONCURRENT_PRIVATE_NO_ROLLBACK','PRIVATE_RECOVERY_UNCONFIRMED','CLOUDFLARE_REQUEST_REJECTED','CLOUDFLARE_RESULT_UNCONFIRMED','BINDINGS_INVALID'}
    code=str(error) if isinstance(error,Stop) else getattr(error,'code',None)
    result={'code':code if code in codes else 'PRIVATE_CHECK_UNCONFIRMED'}
    status=getattr(error,'http',None)
    if type(status) is int and 100<=status<=599:result['http']=status
    if isinstance(error,Stop):
        for field in ('http','archiveHttp'):
            value=error.safe.get(field)
            if value is None and field in error.safe:result[field]=None
            elif type(value) is int and 100<=value<=599:result[field]=value
        if error.safe.get('requestStage') in ('appVersion','login','logout','privateMorningBriefing'):result['requestStage']=error.safe['requestStage']
        if error.safe.get('responseCode') in SAFE_CODES:result['responseCode']=error.safe['responseCode']
        if error.safe.get('archiveStage') in ('TOKEN','KEY_IMPORT','TOKEN_SIGN','TOKEN_REQUEST','TOKEN_RESPONSE','SHEET_DRIVE_METADATA','SHEETS_INDEX','SHEETS_BODY','LIST','MEDIA'):result['archiveStage']=error.safe['archiveStage']
    return result

def update(api,base,before,settings,body,mime,expected_modules,verify,save):
    def guard(latest):
        current=api('GET',base+'/settings')
        preserved=worker.settings_equivalent(settings,current) if latest==before['version'] else unchanged(settings,current)
        if worker.active(api,base)!=before or worker.recent_versions(api,base)[0]['id']!=latest or not preserved:raise Stop('CONCURRENT_PRIVATE_CHANGE_STOP')
    guard(before['version']);save({'phase':'UPLOAD_ATTEMPTED','before':before,'settings':settings})
    candidate=api('POST',base+'/versions?bindings_inherit=strict',body,mime).get('id')
    if not isinstance(candidate,str) or not worker.UUID.fullmatch(candidate):raise Stop('PRIVATE_CANDIDATE_UNCONFIRMED')
    save({'phase':'CANDIDATE_UPLOADED','before':before,'settings':settings,'candidate':candidate})
    guard(candidate)
    history=worker.recent_versions(api,base)
    if len(history)<2 or history[1]['id']!=before['version'] or parse_modules(api('GET',base+'/content/v2'))!=expected_modules:raise Stop('PRIVATE_CANDIDATE_LINEAGE_OR_BYTES_UNCONFIRMED')
    guard(candidate)
    activate=lambda version:api('POST',base+'/deployments',{'strategy':'percentage','versions':[{'version_id':version,'percentage':100}]})
    try:
        activate(candidate)
        if worker.active(api,base)['version']!=candidate or not unchanged(settings,api('GET',base+'/settings')):raise Stop('PRIVATE_ACTIVATION_UNCONFIRMED')
        result=verify()
        if worker.active(api,base)['version']!=candidate or worker.recent_versions(api,base)[0]['id']!=candidate or not unchanged(settings,api('GET',base+'/settings')):raise Stop('CONCURRENT_PRIVATE_POSTCHECK_STOP')
        return {'status':'PASS','workerDeployment':'PASS','version':candidate,'previousVersion':before['version'],'recovery':'NOT_NEEDED',**result}
    except Exception as error:
        try:
            current=worker.active(api,base)['version']
            if current not in (before['version'],candidate) or worker.recent_versions(api,base)[0]['id']!=candidate or not unchanged(settings,api('GET',base+'/settings')):raise Stop('CONCURRENT_PRIVATE_NO_ROLLBACK')
            if current==candidate:activate(before['version'])
            if worker.active(api,base)['version']!=before['version'] or not worker.settings_equivalent(settings,api('GET',base+'/settings')):raise Stop('PRIVATE_RECOVERY_UNCONFIRMED')
        except Exception as recovery_error:raise Stop('PRIVATE_MANUAL_RECOVERY_REQUIRED',failure=safe_failure(error),recoveryFailure=safe_failure(recovery_error)) from None
        return {'status':'FAIL','workerDeployment':'ROLLED_BACK','recovery':'PASS_PREVIOUS_VERSION_RESTORED','code':str(error) if isinstance(error,Stop) else 'PRIVATE_POSTCHECK_UNCONFIRMED',**(error.safe if isinstance(error,Stop) else {})}

def run(environment,account,token,user,password,sheet_id,*,enabled=True):
    root=private_path(environment,False);api,base=scoped_api(account,token)
    before=worker.active(api,base);settings=api('GET',base+'/settings');secret_rows=api('GET',base+'/secrets');rows=bindings(settings,secret_rows)
    if not package.logging_clear(settings) or not package.logging_clear(api('GET',base+'/script-settings')):raise Stop('PRIVATE_LOGGING_NOT_DISABLED')
    if worker.recent_versions(api,base)[0]['id']!=before['version']:raise Stop('PENDING_PRIVATE_VERSION_REVIEW_REQUIRED')
    reviewed_current(parse_modules(api('GET',base+'/content/v2')))
    desired=modules();package.validate_package(desired)
    meta=metadata(settings,rows,sheet_id,enabled);api_state=api_ready() if enabled else {}
    stamp=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip();journal=root/('sheets-reader-'+stamp[:12]+('-off' if not enabled else '')+'.json')
    if journal.exists():raise Stop('EXISTING_UPGRADE_JOURNAL_REVIEW_REQUIRED')
    reader=Reader();reader.denied();prior=reader.request('appVersion');result=None
    try:
        login=reader.request('login',user=user,**{'pass':password});candidate_token=login.get('token')
        if isinstance(candidate_token,str) and re.fullmatch('[a-fA-F0-9]{64}',candidate_token):reader.token=candidate_token
        if not reader.token or login.get('isAdmin') is not True or login.get('mustChangePassword') is True:raise Stop('EXISTING_OWNER_LOGIN_REQUIRED')
        reader.original()
        def verify():
            after=reader.request('appVersion')
            for key in ('revision','sourceDigest','freshTestEnvironment','testEnvironment','scriptHash','sheetHash','developmentPrivateBriefings','developmentPrivateBriefingAuthority','developmentPublicMarket','developmentAccountReads','developmentExternalStore'):
                if prior.get(key)!=after.get(key):raise Stop('PRIVATE_LEGACY_CAPABILITY_CHANGED')
            if (after.get('developmentPrivateSheetsBriefings') is True)!=enabled:raise Stop('PRIVATE_SHEETS_CAPABILITY_UNCONFIRMED')
            current=api('GET',base+'/settings');current_rows=bindings(current,api('GET',base+'/secrets'))
            if current_rows.get('MYINVEST_NEWS_SHEETS_ENABLED',{}).get('text')!=('true' if enabled else 'false') or (enabled and current_rows.get('MYINVEST_NEWS_ARCHIVE_SHEET_ID',{}).get('type')!='secret_text') or set(current_rows)-set(rows)-OVERRIDES:raise Stop('PRIVATE_BINDING_READBACK_UNCONFIRMED')
            start=time.monotonic();listing=reader.request('privateMorningBriefing',mode='list');latest=reader.request('privateMorningBriefing',mode='latest');elapsed=round(time.monotonic()-start,3)
            if listing.get('schemaVersion')!=1 or listing.get('private') is not True or listing.get('cacheable') is not False or not isinstance(listing.get('dates'),list):raise Stop('PRIVATE_LIST_CONTRACT_UNCONFIRMED')
            r=latest.get('report') or {};content=r.get('content')
            if not isinstance(content,str) or sha(content.encode())!=r.get('contentSha256') or r.get('date') not in listing['dates']:raise Stop('PRIVATE_SELECTED_HASH_UNCONFIRMED')
            reader.original()
            sheets_report=latest.get('archiveStorage')=='google-sheets'
            return {'sheetsApiRead':'PASS' if enabled else 'DISABLED','serviceAccountRead':'PASS','txtOriginalHash':'PASS','selectedReport':{'date':r['date'],'bytes':len(content.encode()),'sha256':r['contentSha256'],'storage':'google-sheets' if sheets_report else 'private-txt'},'storedSheetsOriginalHash':'PASS' if sheets_report else 'NOT_RUN_NO_SELECTED_VERIFIED_SHEETS_REPORT','latestReadPairSeconds':elapsed,'generalMemberLiveTest':'NOT_RUN','scheduledAutomaticSave':'NOT_RUN'}
        body,mime=package.upload_body(meta,desired)
        result=update(api,base,before,settings,body,mime,desired,verify,lambda doc:save_private(journal,doc))
    except Exception as error:
        result={'status':'PARTIAL' if journal.exists() else 'NOT_RUN','workerDeployment':'REVIEW_REQUIRED' if journal.exists() else 'NOT_RUN','code':str(error) if isinstance(error,Stop) else 'PRIVATE_OWNER_STEP_UNCONFIRMED',**(error.safe if isinstance(error,Stop) else {})}
    finally:
        if reader.token:
            try:reader.request('logout');reader.denied();logout='PASS'
            except Exception:logout='UNCONFIRMED'
        else:logout='NOT_RUN'
    result.update(temporarySessionLogout=logout,sourceSha=stamp,**api_state)
    if logout=='UNCONFIRMED':result['status']='PARTIAL'
    if journal.exists():save_private(journal,{**json.loads(journal.read_text()),'result':result})
    result.update(productionChanged=False,primaryWorkerWrites=0,gasWrites=0,keyCreateCalls=0,secretApiWriteCalls=0,bindingOverrides=2 if enabled else 1,originalWrites=0,aclWrites=0,reservationChanges=0,nhCalls=0,accountCalls=0,orderCalls=0,credentialsIncluded=False)
    return result

def wait_ci(sha_value):
    # This exact workflow is synthetic and contains no NH/Google credentials.
    if sha((ROOT/'.github/workflows/pr-tests.yml').read_bytes())!='3882c523c1e6da1dec5e2bf4cedb3a93a40aa8952fbf1e72d3a88833b0af334b':raise Stop('SYNTHETIC_CI_POLICY_CHANGED')
    url='https://api.github.com/repos/kocoro97-corab/dashboard/actions/workflows/414523828/runs?head_sha='+sha_value+'&event=push&per_page=20'
    for attempt in range(20):
        req=urllib.request.Request(url,headers={'User-Agent':'MYInvest-Private-Sheets-CI/1.0','Accept':'application/vnd.github+json'})
        try:
            with urllib.request.build_opener(worker.NoRedirect()).open(req,timeout=25) as response:doc=json.loads(response.read(1048576))
        except Exception:raise Stop('SOURCE_CI_READ_UNCONFIRMED') from None
        runs=[r for r in doc.get('workflow_runs',[]) if r.get('head_sha')==sha_value and r.get('head_branch')==BRANCH and r.get('event')=='push']
        if runs:
            run=max(runs,key=lambda r:r.get('id',0))
            if run.get('status')=='completed':
                if run.get('conclusion')!='success':raise Stop('SOURCE_CI_NOT_SUCCESSFUL')
                return
        if attempt==19:raise Stop('SOURCE_CI_WAIT_TIMEOUT')
        print('[news] WAITING_FOR_EXACT_SOURCE_CI',flush=True);time.sleep(60)

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--environment',type=Path,required=True);parser.add_argument('--disable-sheets',action='store_true');args=parser.parse_args()
    try:
        if not __import__('sys').stdin.isatty():raise Stop('HIDDEN_OWNER_TERMINAL_REQUIRED')
        if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():raise Stop('CLEAN_REVIEWED_SOURCE_REQUIRED')
        source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip();wait_ci(source)
        account=getpass.getpass('Existing Cloudflare Account ID (hidden): ');token=getpass.getpass('Existing Cloudflare API token (hidden): ')
        user=getpass.getpass('Existing MY INVEST owner ID (hidden): ');password=getpass.getpass('Existing MY INVEST password (hidden): ')
        sheet_id=None if args.disable_sheets else getpass.getpass('Approved archive Spreadsheet ID (hidden): ')
        result=run(args.environment,account,token,user,password,sheet_id,enabled=not args.disable_sheets)
    except Exception as error:result={'status':'NOT_RUN','code':str(error) if isinstance(error,Stop) else error.code if isinstance(error,worker.Stop) else 'PRIVATE_OWNER_STEP_UNCONFIRMED',**(error.safe if isinstance(error,Stop) else {}),'credentialsIncluded':False,'nhCalls':0,'accountCalls':0,'orderCalls':0}
    print(json.dumps(result));return 0 if result.get('workerDeployment')=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
