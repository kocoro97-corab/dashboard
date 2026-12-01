"""Offline readiness only: no real preflight, credentials, NH or deployments."""
import contextlib
import copy
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import nh_v2_live_check as live
from nh_staging_test import ApiFailure, WebApp
from test_account_inquiry_only import Web

CANARY='SYNTHETIC_PRIVATE_READINESS_CANARY'


class GuardedWeb(Web):
    def __init__(self):
        super().__init__()
        self.fail_action=None
        self.password_change=False

    def call(self,action,**fields):
        if action not in ('login','nhAccounts','logout'):
            raise AssertionError('FORBIDDEN_ACTION')
        if action==self.fail_action:
            self.calls.append(action)
            raise ApiFailure('NETWORK_OR_JSON_FAILURE',action=action)
        response=super().call(action,**fields)
        if action=='login':response['mustChangePassword']=self.password_change
        return response


class InquiryReadinessTests(unittest.TestCase):
    def test_network_timeout_is_bounded_sanitized_and_not_retried(self):
        web=WebApp('https://script.google.com/macros/s/SYNTHETIC_ONLY/exec')
        with patch.object(web.opener,'open',side_effect=TimeoutError(CANARY)) as opened:
            with self.assertRaises(ApiFailure) as raised:
                web.call('login',user='synthetic',**{'pass':CANARY})
        self.assertEqual(opened.call_count,1)
        self.assertEqual(opened.call_args.kwargs['timeout'],120)
        self.assertEqual(raised.exception.code,'NETWORK_OR_JSON_FAILURE')
        self.assertNotIn(CANARY,str(raised.exception))

    def assert_private(self,report,web):
        text=json.dumps(report)
        for value in (CANARY,'SYNTHETIC_PRIVATE_CANARY','a'*64,'b'*64):
            self.assertNotIn(value,text)
        self.assertFalse(report['accountStoreWrites'])
        self.assertFalse(report['rawFinancialDataIncluded'])
        self.assertFalse(report['publicRelayUsed'])
        self.assertEqual(report['orderCalls'],0)
        self.assertTrue(all(x in ('login','nhAccounts','logout') for x in web.calls))
        self.assertLessEqual(web.calls.count('nhAccounts'),1)
        self.assertIsNone(web.token)

    def test_transport_failure_has_no_retry_and_always_clears_local_token(self):
        for action in ('login','nhAccounts','logout'):
            with self.subTest(action=action):
                web=GuardedWeb();web.fail_action=action
                report=live.verify_account_inquiry(web,'synthetic',CANARY)
                self.assertEqual(report['status'],'FAIL')
                self.assert_private(report,web)
                self.assertEqual(web.calls,['login'] if action=='login' else ['login','nhAccounts','logout'])

    def test_password_change_blocks_inquiry_but_revokes_issued_session(self):
        web=GuardedWeb();web.password_change=True
        report=live.verify_account_inquiry(web,'synthetic',CANARY)
        self.assertEqual(report['status'],'FAIL')
        self.assertEqual(web.calls,['login','logout'])
        self.assertFalse(report['nhRequested']);self.assert_private(report,web)

    def test_malformed_account_payloads_fail_without_retries_or_sensitive_output(self):
        for value in (None,{},[],[None]):
            with self.subTest(kind=type(value).__name__):
                web=GuardedWeb();web.result['accounts']=value
                report=live.verify_account_inquiry(web,'synthetic',CANARY)
                self.assertEqual(report['status'],'FAIL');self.assert_private(report,web)
                self.assertEqual(web.calls,['login','nhAccounts','logout'])

    def test_nonfinite_negative_boolean_and_absent_quantities_are_rejected(self):
        for value in (float('nan'),float('inf'),float('-inf'),-1,True,None,'2'):
            with self.subTest(kind=type(value).__name__,value=str(value)):
                web=GuardedWeb();web.result['accounts'][0]['domestic']['holdings'][0]['quantity']=value
                report=live.verify_account_inquiry(web,'synthetic',CANARY)
                self.assertEqual(report['status'],'FAIL');self.assert_private(report,web)

    def test_empty_verified_holdings_are_valid_but_not_missing_market_responses(self):
        web=GuardedWeb();web.result['accounts'][0]['domestic']['holdings']=[]
        report=live.verify_account_inquiry(web,'synthetic',CANARY)
        self.assertEqual(report['status'],'PASS');self.assert_private(report,web)
        for market in ('domestic','overseas'):
            web=GuardedWeb();web.result['accounts'][0].pop(market)
            report=live.verify_account_inquiry(web,'synthetic',CANARY)
            self.assertEqual(report['status'],'FAIL');self.assert_private(report,web)

    def test_display_reuses_single_in_memory_response_and_failure_still_logs_out(self):
        for fail in (False,True):
            with self.subTest(fail=fail):
                web=GuardedWeb();before=copy.deepcopy(web.result)
                with patch.object(live,'browser_readback',side_effect=RuntimeError(CANARY) if fail else None) as display:
                    report=live.verify_account_inquiry(web,'synthetic',CANARY,display=True)
                self.assertEqual(report['status'],'FAIL' if fail else 'PASS')
                display.assert_called_once_with(None,before['accounts'])
                self.assertEqual(web.calls,['login','nhAccounts','logout'])
                self.assertEqual(web.result,before);self.assert_private(report,web)


class InquiryDispatchReadinessTests(unittest.TestCase):
    def run_cli(self,extra,*,terminal=True):
        web=GuardedWeb()
        with patch.object(sys,'argv',['nh_v2_live_check.py','--environment','synthetic','--account-inquiry-only',*extra]), \
             patch.object(live,'preflight',return_value=web) as preflight, \
             patch.object(sys.stdin,'isatty',return_value=terminal), \
             patch('builtins.input',return_value='synthetic') as prompt, \
             patch.object(live.getpass,'getpass',return_value=CANARY), \
             patch.object(live,'checks') as full_flow, \
             patch.object(live,'representative_quotes') as quotes, \
             contextlib.redirect_stdout(io.StringIO()) as output:
            status=live.main()
        full_flow.assert_not_called();quotes.assert_not_called()
        self.assertNotIn(CANARY,output.getvalue())
        return status,web,preflight,prompt,json.loads(output.getvalue())

    def test_write_and_extra_inquiry_flags_block_before_preflight_or_credentials(self):
        for flag in ('--approve-nh-read-and-private-snapshot','--repeat-empty-baseline','--real-browser','--representative-quotes'):
            with self.subTest(flag=flag):
                status,web,preflight,prompt,report=self.run_cli([flag])
                self.assertEqual(status,2);self.assertEqual(report['status'],'NOT_RUN')
                preflight.assert_not_called();prompt.assert_not_called();self.assertEqual(web.calls,[])

    def test_noninteractive_terminal_never_prompts_or_requests_accounts(self):
        status,web,preflight,prompt,report=self.run_cli([],terminal=False)
        self.assertEqual(status,2);self.assertEqual(report['status'],'NOT_RUN')
        prompt.assert_not_called();self.assertEqual(web.calls,[])

    def test_approved_cli_mode_dispatches_only_one_inquiry_and_logout(self):
        status,web,preflight,prompt,report=self.run_cli([])
        self.assertEqual(status,0);self.assertEqual(report['status'],'PASS')
        preflight.assert_called_once_with(Path('synthetic'),allow_same_source_tools=True)
        self.assertEqual(web.calls,['login','nhAccounts','logout'])
        self.assertIsNone(web.token)

    def test_cli_failed_display_returns_failure_without_another_inquiry(self):
        with patch.object(live,'browser_readback',side_effect=RuntimeError(CANARY)):
            status,web,preflight,prompt,report=self.run_cli(['--browser'])
        self.assertEqual(status,2);self.assertEqual(report['status'],'FAIL')
        self.assertEqual(web.calls,['login','nhAccounts','logout'])
        self.assertIsNone(web.token)


if __name__=='__main__':unittest.main()
