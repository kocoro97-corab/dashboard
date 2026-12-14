import sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import apply_cash_ledger_test_gas as t

# 저장소 Security에서 새 두 줄을 뺀 모양을 '반영 전 시험 서버'로 본다(가짜 의존 함수만 둠).
REPO = (ROOT / "gas" / "Security.gs").read_text(encoding="utf-8")
SEC = REPO.replace(t.LINE, "")
BEFORE, AFTER = t.sha(SEC), t.sha(t.patched_security(SEC))
CASH = "function handleCashLedger_(){}function handleImportPatterns_(){}\n"
DEPS = "function externalStoreSheet_(){}function securityWithLock_(){}function sessionUser_(){}function jsonResponse(){}"


def content(sec=SEC, extra=()):
    return {"files": [{"name": "StagingBridge", "type": "SERVER_JS", "source": DEPS},
                      {"name": "Security", "type": "SERVER_JS", "source": sec}, *extra]}


class ApplyCashLedger(unittest.TestCase):
    def test_repo_security_is_before_plus_two_lines(self):
        self.assertNotEqual(SEC, REPO)
        self.assertEqual(t.patched_security(SEC), REPO)

    def test_inserts_lines_before_ledger_branch(self):
        _, _, actions, wanted = t.plan(content(), CASH, BEFORE, AFTER)
        self.assertEqual(actions, {"CashLedger": "add", "Security": "insert-line"})
        self.assertIn(t.LINE + t.ANCHOR, wanted["Security"])

    def test_idempotent(self):
        done = t.patched_security(SEC)
        _, _, _, wanted = t.plan(content(done, [{"name": "CashLedger", "type": "SERVER_JS", "source": CASH}]), CASH, BEFORE, AFTER)
        self.assertEqual(wanted, {})

    def test_refuses_unknown_security_and_other_file(self):
        with self.assertRaisesRegex(t.Stop, "LIVE_NOT_EXPECTED_Security"):
            t.plan(content(SEC + "\n"), CASH, BEFORE, AFTER)
        with self.assertRaisesRegex(t.Stop, "LIVE_DIFFERS"):
            t.plan(content(extra=[{"name": "CashLedger", "type": "SERVER_JS", "source": "//x"}]), CASH, BEFORE, AFTER)

    def test_refuses_production(self):
        self.assertTrue(t.PRODUCTION_SCRIPT_ID and t.PRODUCTION_DEPLOYMENT_ID)


if __name__ == "__main__":
    unittest.main()
