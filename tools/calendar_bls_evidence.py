"""Existing isolated calendar: code-only BLS reader update and bounded live proof.
No GAS, settings, secret, Drive, calendar-event or public-data writes.
"""
import argparse
import copy
import getpass
import json
from pathlib import Path
import re
import tempfile
import urllib.request
import urllib.error
import calendar_connection_activate as connection
import calendar_connection_resume as previous
import calendar_pending_review as review
import calendar_news_pin as news
import worker_code_only as worker

ACTIVE=previous.CANDIDATE
CALENDAR='fim7c9qc56q875in52o5ha04sg1re175@import.calendar.google.com'


SAFE_RESPONSE_CODES=set(connection.check.RELAY_CODES)|{'AUTH_REQUIRED','CALENDAR_ACCESS_DENIED','CALENDAR_RANGE_INVALID','GOOGLE_NOT_CONNECTED','GOOGLE_CONNECTION_CHANGED','CALENDAR_RUNTIME_UNAVAILABLE','CALENDAR_REQUEST_REJECTED','GOOGLE_CALENDAR_LIMIT','GOOGLE_EVENT_LIMIT','GOOGLE_PAGINATION_INCOMPLETE'}


class RequestStop(connection.Stop):
    def __init__(self,code,action,http=None,response_code=None,content_type=None):
        super().__init__(code)
        self.diagnostic={'requestStage':action}
        if type(http) is int and 100<=http<=599:self.diagnostic['http']=http
        if isinstance(response_code,str) and response_code in SAFE_RESPONSE_CODES:self.diagnostic['responseCode']=response_code
        if content_type:self.diagnostic['responseFormat']='JSON' if 'application/json' in content_type.lower() else 'HTML' if 'text/html' in content_type.lower() else 'OTHER'


def request_diagnostic(error):
    return dict(error.diagnostic) if isinstance(error,RequestStop) else {}


def calendar_request(action,token,calendar_ids=None,*,opener=None):
    if action not in ('googleCalendarStatus','googleCalendarBlsEvidence'):raise connection.Stop('BLS_ACTION_DENIED')
    body={'action':action}
    if calendar_ids is not None:body['calendarIds']=calendar_ids
    request=urllib.request.Request(connection.check.ENDPOINT,data=json.dumps(body).encode(),headers={'Content-Type':'application/json','Accept':'application/json','User-Agent':connection.check.USER_AGENT,'Origin':connection.check.ORIGIN,'X-MyInvest-Dev-Client':'dashboard-v2-dev','Authorization':'Bearer '+token})
    http=None;kind=None
    try:
        with (opener or urllib.request.build_opener(worker.NoRedirect())).open(request,timeout=120) as response:
            http=response.status;kind=response.headers.get('Content-Type','')
            raw=response.read(1048577)
            if len(raw)>1048576:raise RequestStop('BLS_RESPONSE_TOO_LARGE',action,http,content_type=kind)
            result=json.loads(raw)
    except urllib.error.HTTPError as error:
        try:
            detail=json.loads(error.read(16385));response_code=detail.get('code') if isinstance(detail,dict) else None
        except Exception:response_code=None
        finally:error.close()
        raise RequestStop('BLS_PRIVATE_HTTP_REJECTED',action,error.code,response_code,(error.headers or {}).get('Content-Type','')) from None
    except RequestStop:raise
    except (TimeoutError,urllib.error.URLError):raise RequestStop('BLS_PRIVATE_NETWORK_UNCONFIRMED',action) from None
    except (ValueError,UnicodeError):raise RequestStop('BLS_PRIVATE_RESPONSE_INVALID',action,http,content_type=kind) from None
    except Exception:raise RequestStop('BLS_PRIVATE_REQUEST_UNCONFIRMED',action,http,content_type=kind) from None
    if not isinstance(result,dict) or result.get('success') is not True:raise RequestStop('BLS_PRIVATE_REQUEST_REJECTED',action,http,result.get('code') if isinstance(result,dict) else None,kind)
    return result


def code_update(api,base,before,settings,bindings,code,verify,save):
    """Strict inheritance, exclusive lineage and owned rollback. Injectable tests."""
    def guard(latest):
        if worker.active(api,base)!=before or worker.recent_versions(api,base)[0]['id']!=latest or not worker.settings_equivalent(settings,api('GET',base+'/settings')):raise connection.Stop('CONCURRENT_CALENDAR_CHANGE_STOP')
    guard(before['version'])
    metadata={'main_module':'worker.mjs','compatibility_date':settings['compatibility_date'],'compatibility_flags':settings.get('compatibility_flags',[]),'bindings':[{'name':b['name'],'type':'inherit','version_id':'latest'} for b in bindings]}
    for key in ('usage_model','limits','placement','observability','logpush','tail_consumers','cache_options'):
        if key in settings:metadata[key]=copy.deepcopy(settings[key])
    save({'phase':'CODE_UPLOAD_PREPARED','before':before,'settings':settings})
    body,mime=worker.multipart(metadata,code)
    candidate=api('POST',base+'/versions?bindings_inherit=strict',body,mime).get('id')
    if not isinstance(candidate,str) or not worker.UUID.fullmatch(candidate):raise connection.Stop('CALENDAR_UPLOAD_UNCONFIRMED')
    save({'phase':'CODE_UPLOADED','candidate':candidate,'before':before,'settings':settings})
    guard(candidate)
    history=worker.recent_versions(api,base)
    if len(history)<2 or history[1]['id']!=before['version']:raise connection.Stop('CONCURRENT_CALENDAR_UPLOAD_STOP')
    # Provider returns actual uploaded bytes; never activate on an upload receipt alone.
    if review.code_bytes(api('GET',base+'/content/v2'))!=code:raise connection.Stop('CALENDAR_CANDIDATE_BYTES_UNCONFIRMED')
    guard(candidate)
    def activate(version):api('POST',base+'/deployments',{'strategy':'percentage','versions':[{'version_id':version,'percentage':100}]})
    try:
        activate(candidate)
        if worker.active(api,base)['version']!=candidate or not worker.settings_equivalent(settings,api('GET',base+'/settings')):raise connection.Stop('CALENDAR_ACTIVATION_UNCONFIRMED')
        evidence=verify()
        if worker.active(api,base)['version']!=candidate or worker.recent_versions(api,base)[0]['id']!=candidate or not worker.settings_equivalent(settings,api('GET',base+'/settings')):raise connection.Stop('CONCURRENT_CALENDAR_POSTCHECK_STOP')
        return {'status':'PASS','phase':'BLS_SERVER_EVIDENCE_VERIFIED','version':candidate,'previousVersion':before['version'],'evidence':evidence,'recovery':'NOT_NEEDED','deploymentAttempted':True}
    except Exception as error:
        try:
            current=worker.active(api,base)['version']
            if current not in (candidate,before['version']) or worker.recent_versions(api,base)[0]['id']!=candidate or not worker.settings_equivalent(settings,api('GET',base+'/settings')):raise connection.Stop('CONCURRENT_CALENDAR_NO_ROLLBACK')
            if current==candidate:activate(before['version'])
            if worker.active(api,base)['version']!=before['version'] or not worker.settings_equivalent(settings,api('GET',base+'/settings')):raise connection.Stop('CALENDAR_RECOVERY_UNCONFIRMED')
            return {'status':'FAIL','phase':'BLS_SERVER_EVIDENCE','code':previous.safe_error(error),'recovery':'PASS_PREVIOUS_VERSION_RESTORED','deploymentAttempted':True,**request_diagnostic(error)}
        except Exception:raise connection.Stop('CALENDAR_MANUAL_RECOVERY_REQUIRED') from None


def run(environment,account,token,user,password):
    root,folder,cp=previous.checkpoint(environment)
    # The successful prior transaction changed the private plan. Do not replay it.
    api=connection.scoped_api(account,token);base='/accounts/'+account+'/workers/scripts/'+worker.NAME
    before=worker.active(api,base)
    if before['version']!=ACTIVE or worker.recent_versions(api,base)[0]['id']!=ACTIVE:raise connection.Stop('CURRENT_CALENDAR_VERSION_REVIEW_REQUIRED')
    if review.code_bytes(api('GET',base+'/content/v2'))!=review.private_file(folder/'calendar-worker.mjs'):raise connection.Stop('CURRENT_CALENDAR_BYTES_REVIEW_REQUIRED')
    settings=api('GET',base+'/settings');bindings=connection.union_bindings(settings,api('GET',base+'/secrets'))
    prior=connection.public()
    if prior.get('developmentGoogleCalendarReadOnly') is not True or prior.get('sessionIdleMs')!=3600000:raise connection.Stop('EXISTING_CALENDAR_CAPABILITY_REQUIRED')
    journal=root/('bls-evidence-'+connection.revision()[:12]+'.json')
    if journal.exists():raise connection.Stop('BLS_EVIDENCE_JOURNAL_REVIEW_REQUIRED')
    login=news.request('login',{'user':user,'pass':password});session=login.get('token')
    if not isinstance(session,str) or not re.fullmatch('[a-fA-F0-9]{64}',session):raise connection.Stop('OWNER_SESSION_REQUIRED')
    result=None
    try:
        if login.get('isAdmin') is not True or login.get('mustChangePassword') is True:raise connection.Stop('EXISTING_OWNER_LOGIN_REQUIRED')
        news.original_receipt(session)
        status=calendar_request('googleCalendarStatus',session)
        if status.get('connected') is not True or status.get('readOnly') is not True:raise connection.Stop('GOOGLE_READ_ONLY_CONSENT_REQUIRED')
        with tempfile.TemporaryDirectory(prefix='bls-calendar-',dir=root) as temporary:
            build=Path(temporary);candidate_file=build/'worker.mjs'
            connection.compile_worker(folder/'legacy-worker.mjs',candidate_file,build)
            code=candidate_file.read_bytes()
            def verify():
                after=connection.public()
                if any(after.get(k)!=prior.get(k) for k in (*worker.CAPABILITIES,'revision','sessionIdleMs')):raise connection.Stop('CALENDAR_LEGACY_CAPABILITY_CHANGED')
                status=calendar_request('googleCalendarStatus',session)
                if status.get('connected') is not True or status.get('readOnly') is not True:raise connection.Stop('GOOGLE_LINKAGE_CHANGED')
                data=calendar_request('googleCalendarBlsEvidence',session,[CALENDAR])
                if data.get('mode')!='BLS_SUBSCRIPTION_READ_ONLY_EVIDENCE' or not data.get('events') or data.get('incrementalReadVerified') is not True or data.get('persistentEventWrites')!=0 or data.get('googleWrites')!=0 or data.get('upstreamRefreshedAt') is not None:raise connection.Stop('BLS_EVIDENCE_CONTRACT_UNCONFIRMED')
                news.original_receipt(session);news.blocked_receipt()
                return {'fullReadCount':data.get('fullReadCount'),'incrementalReadVerified':True,'incrementalChanges':data.get('incrementalChanges'),'readAt':data.get('readAt'),'upstreamRefresh':'UNVERIFIED','automaticPublicationEnabled':False}
            result=code_update(api,base,before,settings,bindings,code,verify,lambda doc:connection.private_json(journal,doc))
    except Exception as error:
        attempted=journal.exists()
        result={'status':'PARTIAL' if attempted else 'NOT_RUN','phase':'BLS_CODE_UPDATE_STOPPED' if attempted else 'BLS_PREFLIGHT','code':previous.safe_error(error),'deploymentAttempted':attempted,'recovery':'REVIEW_REQUIRED' if attempted else 'NOT_NEEDED',**request_diagnostic(error)}
    finally:
        try:
            news.request('logout',token=session);news.blocked_receipt(session)
        except Exception:
            if result is not None:result.update(status='PARTIAL',temporarySessionLogout='UNCONFIRMED')
            else:raise connection.Stop('TEMPORARY_SESSION_LOGOUT_UNCONFIRMED') from None
    if journal.exists():
        connection.private_json(journal,{**json.loads(review.private_file(journal).decode('utf-8')),'result':result})
    result.setdefault('temporarySessionLogout','PASS')
    result.update(credentialsIncluded=False,productionChanged=False,gasWrites=0,settingsWriteCalls=0,secretWriteCalls=0,nhCalls=0,accountCalls=0,orderCalls=0)
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--environment',type=Path,required=True);args=parser.parse_args()
    try:
        if not __import__('sys').stdin.isatty():raise connection.Stop('HIDDEN_OWNER_TERMINAL_REQUIRED')
        previous.wait_source_ci(connection.revision())
        account=getpass.getpass('Existing Cloudflare Account ID (hidden): ');token=getpass.getpass('Existing Cloudflare token (hidden): ')
        user=getpass.getpass('MY INVEST owner ID (hidden): ');password=getpass.getpass('MY INVEST password (hidden): ')
        result=run(args.environment,account,token,user,password)
    except Exception as error:result={'status':'NOT_RUN','code':previous.safe_error(error),'credentialsIncluded':False,'nhCalls':0,'accountCalls':0,'orderCalls':0,**request_diagnostic(error)}
    print(json.dumps(result));return 0 if result.get('status')=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
