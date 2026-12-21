import sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import apply_asset_daily_test_gas as t

# 저장소 Security에서 새 한 줄을 뺀 모양을 '반영 전 시험 서버'로 본다(가짜 의존 함수만 둠).
REPO = (ROOT / "gas" / "Security.gs").read_text(encoding="utf-8")
SEC = REPO.replace(t.LINE, "")
BEFORE, AFTER = t.sha(SEC), t.sha(t.patched_security(SEC))
ASSET = "function handleAssetDaily_(){}\n"
DEPS = "function externalStoreSheet_(){}function securityWithLock_(){}function sessionUser_(){}function jsonResponse(){}"


def content(sec=SEC, extra=()):
    return {"files": [{"name": "StagingBridge", "type": "SERVER_JS", "source": DEPS},
                      {"name": "Security", "type": "SERVER_JS", "source": sec}, *extra]}


class ApplyAssetDaily(unittest.TestCase):
    def test_repo_security_is_before_plus_one_line(self):
        self.assertNotEqual(SEC, REPO)
        self.assertEqual(t.patched_security(SEC), REPO)

    def test_inserts_lines_before_external_holdings_branch(self):
        _, _, actions, wanted = t.plan(content(), ASSET, BEFORE, AFTER)
        self.assertEqual(actions, {"AssetDaily": "add", "Security": "insert-line"})
        self.assertIn(t.LINE + t.ANCHOR, wanted["Security"])

    def test_idempotent(self):
        done = t.patched_security(SEC)
        _, _, _, wanted = t.plan(content(done, [{"name": "AssetDaily", "type": "SERVER_JS", "source": ASSET}]), ASSET, BEFORE, AFTER)
        self.assertEqual(wanted, {})

    def test_refuses_unknown_security_and_other_file(self):
        with self.assertRaisesRegex(t.Stop, "LIVE_NOT_EXPECTED_Security"):
            t.plan(content(SEC + "\n"), ASSET, BEFORE, AFTER)
        with self.assertRaisesRegex(t.Stop, "LIVE_DIFFERS"):
            t.plan(content(extra=[{"name": "AssetDaily", "type": "SERVER_JS", "source": "//x"}]), ASSET, BEFORE, AFTER)

    def test_refuses_double_insert(self):
        with self.assertRaisesRegex(t.Stop, "SECURITY_ALREADY_HAS_ASSET"):
            t.patched_security(REPO)

    def test_refuses_production(self):
        self.assertTrue(t.PRODUCTION_SCRIPT_ID and t.PRODUCTION_DEPLOYMENT_ID)


if __name__ == "__main__":
    unittest.main()
