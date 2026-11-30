import copy
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import calendar_bls_evidence as m

OLD='5687c074-e99d-4083-8473-29d1edea9915'
NEW='11111111-1111-4111-8111-111111111111'
FOREIGN='22222222-2222-4222-8222-222222222222'

class Updates(unittest.TestCase):
    def fixture(self,verify=None):
        before={'version':OLD,'id':'original'}
        settings={'compatibility_date':'2026-11-20','compatibility_flags':['nodejs_compat'],'bindings':[]}
        state={'version':OLD,'latest':OLD,'settings':copy.deepcopy(settings),'calls':[],'history':[{'id':OLD,'number':1}]}
        def api(method,path,body=None,mime=None):
            state['calls'].append((method,path))
            if path.endswith('/deployments'):
                if method=='GET':return {'deployments':[{'id':state.get('deployment','original'),'versions':[{'version_id':state['version'],'percentage':100}]}]}
                state['version']=body['versions'][0]['version_id'];state['deployment']='new-deployment';return {}
            if path.endswith('/settings'):return copy.deepcopy(state['settings'])
            if path.endswith('/versions'):return {'items':state['history']}
            if path.endswith('/versions?bindings_inherit=strict'):
                state['latest']=NEW;state['history']=[{'id':NEW,'number':2},{'id':OLD,'number':1}];return {'id':NEW}
            if path.endswith('/content/v2'):return {'body':state.get('code',b'code'),'contentType':'application/javascript'}
            raise AssertionError(path)
        saved=[]
        def call():return m.code_update(api,'/test',before,settings,[],b'code',verify or (lambda:{'safe':True}),saved.append)
        return state,call,saved

    def test_verified_activation_preserves_settings(self):
        state,call,saved=self.fixture();r=call();self.assertEqual(r['status'],'PASS');self.assertEqual(state['version'],NEW);self.assertEqual(len(saved),2)
        self.assertFalse(any(method in ('PUT','PATCH','DELETE') for method,_ in state['calls']))

    def test_failed_live_check_restores_previous(self):
        def fail():raise m.RequestStop('BLS_PRIVATE_HTTP_REJECTED','googleCalendarBlsEvidence',401,'AUTH_REQUIRED')
        state,call,_=self.fixture(fail);r=call();self.assertEqual(r['recovery'],'PASS_PREVIOUS_VERSION_RESTORED');self.assertEqual(state['version'],OLD);self.assertEqual(r['http'],401);self.assertEqual(r['responseCode'],'AUTH_REQUIRED')

    def test_concurrent_before_upload_stops_without_write(self):
        state,call,_=self.fixture();state['latest']=FOREIGN;state['history']=[{'id':FOREIGN,'number':2},{'id':OLD,'number':1}]
        with self.assertRaisesRegex(Exception,'CONCURRENT'):call()
        self.assertFalse(any(method=='POST' for method,_ in state['calls']))

    def test_candidate_bytes_must_match_before_activation(self):
        state,call,_=self.fixture();state['code']=b'foreign'
        with self.assertRaisesRegex(Exception,'BYTES_UNCONFIRMED'):call()
        self.assertEqual(state['version'],OLD)

    def test_third_party_activation_never_blind_rollback(self):
        def fail():state['version']=FOREIGN;raise m.connection.Stop('LIVE_TEST_FAILED')
        state,call,_=self.fixture(fail)
        with self.assertRaisesRegex(Exception,'MANUAL_RECOVERY'):call()
        self.assertEqual(state['version'],FOREIGN)

    def test_changed_settings_never_blind_rollback(self):
        def fail():state['settings']['limits']={'cpu_ms':42};raise m.connection.Stop('LIVE_TEST_FAILED')
        state,call,_=self.fixture(fail)
        with self.assertRaisesRegex(Exception,'MANUAL_RECOVERY'):call()
        self.assertEqual(state['settings']['limits'],{'cpu_ms':42})

class Transport(unittest.TestCase):
    def response(self,raw=b'{"success":true}',status=200,kind='application/json'):
        import io
        from email.message import Message
        response=io.BytesIO(raw);response.status=status;response.headers=Message();response.headers['Content-Type']=kind
        return response

    def opener(self,value):
        from unittest.mock import Mock
        self.request=None
        def open(request,timeout):
            self.request=request
            if isinstance(value,Exception):raise value
            return value
        return Mock(open=open)

    def test_existing_identified_agent_and_authorization_headers(self):
        opener=self.opener(self.response());r=m.calendar_request('googleCalendarStatus','PRIVATE_CANARY',opener=opener)
        self.assertTrue(r['success']);self.assertEqual(self.request.get_header('User-agent'),m.connection.check.USER_AGENT)
        self.assertEqual(self.request.get_header('Authorization'),'Bearer PRIVATE_CANARY')
        self.assertEqual(self.request.full_url,m.connection.check.ENDPOINT)

    def test_http_auth_failure_has_safe_code_not_private_body(self):
        import io
        from email.message import Message
        headers=Message();headers['Content-Type']='application/json'
        error=m.urllib.error.HTTPError('https://example.invalid/private',401,'PRIVATE_CANARY',headers,io.BytesIO(b'{"code":"AUTH_REQUIRED","token":"PRIVATE_CANARY"}'))
        with self.assertRaises(m.RequestStop) as caught:m.calendar_request('googleCalendarStatus','PRIVATE_CANARY',opener=self.opener(error))
        diagnostic=m.request_diagnostic(caught.exception)
        self.assertEqual(diagnostic,{'requestStage':'googleCalendarStatus','http':401,'responseCode':'AUTH_REQUIRED','responseFormat':'JSON'})
        self.assertNotIn('PRIVATE_CANARY',str(diagnostic));self.assertNotIn('PRIVATE_CANARY',str(caught.exception))

    def test_html_edge_rejection_and_redirect_do_not_expose_body_or_follow(self):
        import io
        from email.message import Message
        for status in (403,302):
            headers=Message();headers['Content-Type']='text/html'
            error=m.urllib.error.HTTPError('https://example.invalid',status,'PRIVATE_CANARY',headers,io.BytesIO(b'<html>PRIVATE_CANARY</html>'))
            with self.assertRaises(m.RequestStop) as caught:m.calendar_request('googleCalendarStatus','token',opener=self.opener(error))
            d=m.request_diagnostic(caught.exception);self.assertEqual(d['http'],status);self.assertEqual(d['responseFormat'],'HTML');self.assertNotIn('PRIVATE_CANARY',str(d))

    def test_non_json_network_and_oversize_have_distinct_outcomes(self):
        cases=[(self.response(b'PRIVATE_CANARY'),'BLS_PRIVATE_RESPONSE_INVALID'),(m.urllib.error.URLError('PRIVATE_CANARY'),'BLS_PRIVATE_NETWORK_UNCONFIRMED'),(self.response(b'x'*1048577),'BLS_RESPONSE_TOO_LARGE')]
        for response,code in cases:
            with self.assertRaises(m.RequestStop) as caught:m.calendar_request('googleCalendarStatus','token',opener=self.opener(response))
            self.assertEqual(str(caught.exception),code)

    def test_untrusted_provider_error_fields_are_never_returned(self):
        for body in (b'{"code":"PRIVATE_CANARY"}',b'{"code":{"token":"PRIVATE_CANARY"}}',b'[]'):
            with self.assertRaises(m.RequestStop) as caught:m.calendar_request('googleCalendarStatus','token',opener=self.opener(self.response(body)))
            self.assertNotIn('PRIVATE_CANARY',str(m.request_diagnostic(caught.exception)))
            self.assertNotIn('responseCode',m.request_diagnostic(caught.exception))

    def test_http_json_denial_preserves_only_known_backend_error(self):
        with self.assertRaises(m.RequestStop) as caught:m.calendar_request('googleCalendarStatus','token',opener=self.opener(self.response(b'{"success":false,"code":"GOOGLE_NOT_CONNECTED","message":"PRIVATE_CANARY"}')))
        self.assertEqual(m.request_diagnostic(caught.exception)['responseCode'],'GOOGLE_NOT_CONNECTED')

if __name__=='__main__':unittest.main()
