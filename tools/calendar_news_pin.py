"""Preserve the EXISTING development original-reader dependency during GAS update.
Same private-reader modules/keys/storage. Only MYINVEST_EXPECTED_METADATA changes.
No original writes, Drive/Google key operations, scheduling or production access.
"""
import copy
import hashlib
import json
import urllib.error
import urllib.request
from email.parser import BytesParser
from email.policy import default as email_policy
import deploy_private_news_reader as package
import worker_code_only as worker
import calendar_connection_activate as connection
from pathlib import Path

NAME='myinvest-v2-private-original-preview'
ENDPOINT='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api'
ORIGINAL={'date':'2026-11-27','bytes':16526,'sha256':'688fb86de4e2d2f03c90703b69164c820d7e9c2147247cfc372dde5b35a2fff3'}
FIELDS=('freshTestEnvironment','testEnvironment','scriptHash','sheetHash','sourceDigest','revision','gatewayVersion','storeEngine','storeVersion')
class Stop(Exception):pass


def scoped_api(account,token):
    if not __import__('re').fullmatch('[a-fA-F0-9]{32}',account or ''):raise Stop('NEWS_DEPENDENCY_ACCOUNT_INVALID')
    raw=worker.api_client(token);base='/accounts/'+account+'/workers/scripts/'+NAME
    def api(method,path,body=None,mime='application/json'):
        allowed=method=='GET' and (path in {base+s for s in ('/settings','/script-settings','/secrets','/deployments','/versions','/content/v2')} or path.startswith(base+'/versions/') and worker.UUID.fullmatch(path.rsplit('/',1)[-1]))
        allowed=allowed or method=='POST' and path in (base+'/versions?bindings_inherit=strict',base+'/deployments')
        if not allowed:raise Stop('NEWS_DEPENDENCY_SCOPE_DENIED')
        return raw(method,path,body,mime)
    return api,base


def modules(content):
    kind=content.get('contentType','');raw=content.get('body')
    if not isinstance(raw,bytes) or len(raw)>2097152 or not kind.lower().startswith('multipart/') or content.get('entrypoint') not in (None,'worker.mjs'):raise Stop('NEWS_DEPENDENCY_MODULE_LAYOUT_INVALID')
    message=BytesParser(policy=email_policy).parsebytes(('Content-Type: '+kind+'\r\nMIME-Version: 1.0\r\n\r\n').encode()+raw)
    if not message.is_multipart() or message.defects:raise Stop('NEWS_DEPENDENCY_MODULE_LAYOUT_INVALID')
    result={}
    for part in message.iter_parts():
        name=part.get_filename() or part.get_param('name',header='content-disposition')
        if name=='metadata':continue
        if name not in ('worker.mjs','drive-archive.mjs') or name in result or part.is_multipart() or part.defects:raise Stop('NEWS_DEPENDENCY_MODULE_LAYOUT_INVALID')
        result[name]=part.get_payload(decode=True)
    hashes={name:hashlib.sha256(value).hexdigest() for name,value in result.items()}
    if result!=package.worker_modules() and hashes!=package.PREVIOUS_MODULE_HASHES:raise Stop('NEWS_DEPENDENCY_CODE_REVIEW_REQUIRED')
    return result


def inherited_metadata(settings,secrets,expected):
    old=copy.deepcopy(settings.get('bindings'))
    if not isinstance(old,list):raise Stop('NEWS_DEPENDENCY_BINDINGS_INVALID')
    by={r.get('name'):r for r in old if isinstance(r,dict)}
    if len(by)!=len(old) or None in by:raise Stop('NEWS_DEPENDENCY_BINDINGS_INVALID')
    for row in secrets:
        name=row.get('name');kind=row.get('type')
        if not isinstance(name,str) or kind not in ('secret_text','secret_key'):raise Stop('NEWS_DEPENDENCY_BINDINGS_INVALID')
        if name in by and by[name].get('type')!=kind:raise Stop('NEWS_DEPENDENCY_BINDINGS_INVALID')
        by.setdefault(name,{'name':name,'type':kind})
    if by.get('MYINVEST_ROLE',{}).get('text')!=package.ROLE or by.get('MYINVEST_EXPECTED_METADATA',{}).get('type')!='secret_text':raise Stop('NEWS_DEPENDENCY_ROLE_OR_PIN_INVALID')
    if set(expected)!=set(FIELDS) or expected['freshTestEnvironment'] is not True or expected['testEnvironment']!='nh-staging':raise Stop('NEWS_DEPENDENCY_PIN_INVALID')
    rows=[{'name':name,'type':'inherit','version_id':'latest'} for name in sorted(by) if name!='MYINVEST_EXPECTED_METADATA']
    rows.append({'name':'MYINVEST_EXPECTED_METADATA','type':'secret_text','text':json.dumps(expected,separators=(',',':'))})
    if not package.logging_clear(settings):raise Stop('NEWS_DEPENDENCY_LOGGING_UNCONFIRMED')
    result={'main_module':'worker.mjs','bindings':rows,'compatibility_date':settings['compatibility_date'],'compatibility_flags':settings.get('compatibility_flags',[]),'observability':copy.deepcopy(settings.get('observability') or {'enabled':False}),'logpush':False}
    for key in ('usage_model','limits','placement','tail_consumers','cache_options'):
        if key in settings:result[key]=copy.deepcopy(settings[key])
    return result


def unchanged_settings(before,after):
    def clean(value):
        value=copy.deepcopy(value)
        value['bindings']=[r for r in value.get('bindings',[]) if r.get('name')!='MYINVEST_EXPECTED_METADATA']
        for row in value['bindings']:
            if row.get('type') in ('secret_text','secret_key'):row.pop('text',None);row.pop('key_base64',None)
        # Explicit off and omitted observability both mean no recorded request data.
        for k in ('observability',):
            observer=value.get(k)
            if observer is None or isinstance(observer,dict) and observer.get('enabled') is False:value.pop(k,None)
        return value
    return package.logging_clear(after) and worker.settings_equivalent(clean(before),clean(after))


def request(action,values=None,token=None,opener=None):
    if action not in ('appVersion','login','logout','privateMorningBriefing'):raise Stop('NEWS_DEPENDENCY_ACTION_DENIED')
    values=values or {};allowed={'appVersion':set(),'login':{'user','pass'},'logout':set(),'privateMorningBriefing':{'mode','date'}}[action]
    if set(values)!=allowed:raise Stop('NEWS_DEPENDENCY_ACTION_FIELDS_DENIED')
    body={'action':action,**values}
    if action=='privateMorningBriefing' and body!={'action':action,'mode':'date','date':ORIGINAL['date']}:raise Stop('NEWS_DEPENDENCY_ORIGINAL_SCOPE_DENIED')
    headers={'Content-Type':'application/json','Origin':'https://kocoro97-corab.github.io','User-Agent':'MYInvest-Calendar-Dependency/1.0','X-MyInvest-Dev-Client':'dashboard-v2-dev'}
    if token:headers['Authorization']='Bearer '+token
    req=urllib.request.Request(ENDPOINT,data=json.dumps(body).encode(),headers=headers,method='POST')
    try:
        with (opener or urllib.request.build_opener(worker.NoRedirect())).open(req,timeout=35) as response:
            raw=response.read(1048577)
            if len(raw)>1048576:raise Stop('NEWS_DEPENDENCY_RESPONSE_UNCONFIRMED')
            data=json.loads(raw)
    except Stop:raise
    except Exception:raise Stop('NEWS_DEPENDENCY_REQUEST_UNCONFIRMED') from None
    if not isinstance(data,dict) or data.get('success') is not True:raise Stop('NEWS_DEPENDENCY_REQUEST_REJECTED')
    return data


def original_receipt(token):
    data=request('privateMorningBriefing',{'mode':'date','date':ORIGINAL['date']},token)
    report=data.get('report',{});text=report.get('content')
    if not isinstance(text,str):raise Stop('NEWS_DEPENDENCY_ORIGINAL_UNCONFIRMED')
    raw=text.encode('utf-8');digest=hashlib.sha256(raw).hexdigest()
    if report.get('date')!=ORIGINAL['date'] or len(raw)!=ORIGINAL['bytes'] or digest!=ORIGINAL['sha256'] or report.get('contentSha256')!=digest or data.get('cacheable') is not False:raise Stop('NEWS_DEPENDENCY_ORIGINAL_HASH_MISMATCH')
    return dict(ORIGINAL)


class Dependency:
    def __init__(self,account,token,before,target_revision,target_digest,*,record_path=None):
        self.api,self.base=scoped_api(account,token);self.before={k:before[k] for k in FIELDS};self.expected={**self.before,'revision':target_revision,'sourceDigest':target_digest};self.candidate=None;self.activation_attempted=False;self.upload_attempted=False
        self.active=worker.active(self.api,self.base);self.settings=self.api('GET',self.base+'/settings');self.secrets=self.api('GET',self.base+'/secrets')
        self.history=worker.recent_versions(self.api,self.base)
        self.record_path=Path(record_path) if record_path else None;record=None
        if self.record_path and self.record_path.exists():
            if self.record_path.is_symlink() or self.record_path.stat().st_size>2097152:raise Stop('NEWS_DEPENDENCY_OWNERSHIP_RECORD_INVALID')
            record=json.loads(self.record_path.read_text())
        if not package.logging_clear(self.api('GET',self.base+'/script-settings')):raise Stop('NEWS_DEPENDENCY_LOGGING_UNCONFIRMED')
        self.modules=modules(self.api('GET',self.base+'/content/v2'));self.metadata=inherited_metadata(self.settings,self.secrets,self.expected)
        self.expected_hash=hashlib.sha256(json.dumps(self.expected,sort_keys=True).encode()).hexdigest()
        self.module_hashes={k:hashlib.sha256(v).hexdigest() for k,v in self.modules.items()}
        if self.history[0]['id']!=self.active['version']:
            latest=self.history[0]['id']
            if not record or record.get('script')!=NAME or record.get('candidate')!=latest or record.get('previousVersion')!=self.active['version'] or record.get('expectedHash')!=self.expected_hash or record.get('moduleHashes')!=self.module_hashes or not unchanged_settings(record.get('settings',{}),self.settings):raise Stop('NEWS_DEPENDENCY_PENDING_VERSION_REVIEW_REQUIRED')
            self.candidate=latest
        self.guard(check_code=bool(self.candidate))
        live=request('appVersion')
        if any(live.get(k)!=v for k,v in self.before.items()):raise Stop('NEWS_DEPENDENCY_BASELINE_PIN_MISMATCH')
    def guard(self,activated=False,*,check_code=False):
        latest=self.candidate or self.active['version'];now=worker.active(self.api,self.base)
        history=worker.recent_versions(self.api,self.base)
        if now['version']!=(self.candidate if activated else self.active['version']) or (not activated and now!=self.active) or history[0]['id']!=latest or self.candidate and (len(history)<2 or history[1]['id']!=self.active['version']):raise Stop('NEWS_DEPENDENCY_CONCURRENT_CHANGE')
        settings=self.api('GET',self.base+'/settings')
        if not unchanged_settings(self.settings,settings) or not package.logging_clear(self.api('GET',self.base+'/script-settings')):raise Stop('NEWS_DEPENDENCY_SETTINGS_CHANGED')
        if check_code and modules(self.api('GET',self.base+'/content/v2'))!=self.modules:raise Stop('NEWS_DEPENDENCY_CODE_CHANGED')
    def save(self):
        if not self.record_path:return
        settings=copy.deepcopy(self.settings)
        for row in settings.get('bindings',[]):
            if row.get('type') in ('secret_text','secret_key'):row.pop('text',None);row.pop('key_base64',None)
        connection.private_json(self.record_path,{'schemaVersion':1,'script':NAME,'candidate':self.candidate,'previousVersion':self.active['version'],'settings':settings,'expectedHash':self.expected_hash,'moduleHashes':self.module_hashes})
    def stage(self):
        if self.candidate:self.guard(check_code=True);return
        self.guard();self.save();body,mime=package.upload_body(self.metadata,self.modules);self.upload_attempted=True
        candidate=self.api('POST',self.base+'/versions?bindings_inherit=strict',body,mime)
        if not isinstance(candidate,dict) or not worker.UUID.fullmatch(candidate.get('id','')):raise Stop('NEWS_DEPENDENCY_UPLOAD_UNCONFIRMED')
        self.candidate=candidate['id'];self.save();self.guard(check_code=True)
    def activate(self):
        self.guard();self.activation_attempted=True
        self.api('POST',self.base+'/deployments',{'strategy':'percentage','versions':[{'version_id':self.candidate,'percentage':100}]});self.guard(activated=True)
    def restore(self):
        now=worker.active(self.api,self.base);history=worker.recent_versions(self.api,self.base);latest=history[0]['id']
        if now['version'] not in (self.active['version'],self.candidate) or latest!=(self.candidate or self.active['version']) or self.candidate and (len(history)<2 or history[1]['id']!=self.active['version']):raise Stop('NEWS_DEPENDENCY_CONCURRENT_NO_ROLLBACK')
        if not unchanged_settings(self.settings,self.api('GET',self.base+'/settings')) or not package.logging_clear(self.api('GET',self.base+'/script-settings')):raise Stop('NEWS_DEPENDENCY_CONCURRENT_NO_ROLLBACK')
        if self.candidate:
            self.api('POST',self.base+'/deployments',{'strategy':'percentage','versions':[{'version_id':self.active['version'],'percentage':100}]})
        restored=worker.active(self.api,self.base)
        if restored['version']!=self.active['version']:raise Stop('NEWS_DEPENDENCY_RECOVERY_UNCONFIRMED')
        self.active=restored


def blocked_receipt(token=None,opener=None):
    """Read-only denial probe. Never logs or retains a response body."""
    headers={'Content-Type':'application/json','Origin':'https://kocoro97-corab.github.io','User-Agent':'MYInvest-Calendar-Denial-Probe/1.0','X-MyInvest-Dev-Client':'dashboard-v2-dev'}
    if token:headers['Authorization']='Bearer '+token
    req=urllib.request.Request(ENDPOINT,data=json.dumps({'action':'privateMorningBriefing','mode':'date','date':ORIGINAL['date']}).encode(),headers=headers,method='POST')
    try:
        with (opener or urllib.request.build_opener(worker.NoRedirect())).open(req,timeout=35) as response:status=response.status;raw=response.read(4097)
    except urllib.error.HTTPError as error:
        status=error.code;raw=error.read(4097);error.close()
    except Exception:raise Stop('NEWS_DENIAL_PROBE_UNCONFIRMED') from None
    try:data=json.loads(raw) if len(raw)<=4096 else None
    except Exception:data=None
    allowed={'AUTH_REQUIRED'} if not token else {'AUTH_REQUIRED','PRIVATE_BRIEFING_FORBIDDEN'}
    if not isinstance(data,dict) or data.get('success') is not False or data.get('code') not in allowed or status not in (200,401,403):raise Stop('NEWS_ACCESS_DENIAL_NOT_VERIFIED')
    return {'blocked':True,'http':status,'code':data['code']}
