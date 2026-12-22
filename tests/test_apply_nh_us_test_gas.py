import subprocess, sys, unittest
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import apply_nh_us_test_gas as t

ROOT = Path(__file__).resolve().parents[1]
MODULE = (ROOT / "gas/NhUsQuotesV2.gs").read_text(encoding="utf-8")
SEC = (ROOT / "gas/Security.gs").read_text(encoding="utf-8")
GW = (ROOT / "gas/NhGatewayV2.gs").read_text(encoding="utf-8")
OLD_SEC, OLD_GW = SEC.replace(t.SEC_LINE, "", 1), GW.replace(t.GW_LINE, "", 1)
DEPS = "function nhCall_(){}function nhForeignReferenceV2_(){}function verifyAdmin(){}function jsonResponse(){}"


def live(sec=OLD_SEC, gw=OLD_GW, deps=DEPS, bridge="StagingBridge", extra=()):
    return {"files": [{"name": n, "type": "SERVER_JS", "source": s} for n, s in
                      [(bridge, deps), ("Security", sec), ("NhGatewayV2", gw), *extra]]}


def args(**over):
    base = dict(apply=True, expect_security_before=t.sha(OLD_SEC), expect_security_after=t.sha(SEC),
                expect_gateway_before=t.sha(OLD_GW), expect_gateway_after=t.sha(GW))
    return SimpleNamespace(**{**base, **over})


class ApplyNhUsTestGas(unittest.TestCase):
    def test_inserts_lines_and_reproduces_repository_files(self):
        self.assertNotEqual(OLD_SEC, SEC)
        self.assertNotEqual(OLD_GW, GW)
        _, _, actions, wanted, _ = t.plan(live(), MODULE, args())
        self.assertEqual(actions, {"NhUsQuotesV2": "add", "Security": "insert-line", "NhGatewayV2": "insert-line"})
        self.assertEqual(wanted, {"NhUsQuotesV2": MODULE, "Security": SEC, "NhGatewayV2": GW})

    def test_dry_run_reports_hashes_without_expectations(self):
        none = dict(expect_security_before="", expect_security_after="", expect_gateway_before="", expect_gateway_after="")
        _, _, _, _, hashes = t.plan(live(), MODULE, args(apply=False, **none))
        self.assertEqual(hashes["Security"], t.sha(OLD_SEC))
        self.assertEqual(hashes["Security_after"], t.sha(SEC))
        with self.assertRaisesRegex(t.Stop, "LIVE_NOT_EXPECTED_Security"):
            t.plan(live(), MODULE, args(**none))

    def test_second_run_changes_nothing(self):
        done = live(SEC, GW, extra=[("NhUsQuotesV2", MODULE)])
        _, _, actions, wanted, _ = t.plan(done, MODULE, args())
        self.assertEqual(set(actions.values()), {"already-identical"})
        self.assertEqual(wanted, {})

    def test_refuses_unexpected_live_state(self):
        cases = [("LIVE_NOT_EXPECTED_Security", live(OLD_SEC + "\n//x"), args()),
                 ("LIVE_NOT_EXPECTED_NhGatewayV2", live(gw=OLD_GW + "\n//x"), args()),
                 ("PATCH_HASH_MISMATCH_Security", live(), args(expect_security_after="0" * 64)),
                 ("ANCHOR_NOT_UNIQUE_Security", live(sec="function verifyAdmin(){}"), args()),
                 ("ANCHOR_NOT_UNIQUE_NhGatewayV2", live(gw=OLD_GW + t.GW_ANCHOR), args()),
                 ("LIVE_DIFFERS_NhUsQuotesV2", live(extra=[("NhUsQuotesV2", "// other")]), args()),
                 ("NOT_A_STAGING_PROJECT", live(bridge="Other"), args())]
        for code, content, a in cases:
            with self.subTest(code), self.assertRaisesRegex(t.Stop, code):
                t.plan(content, MODULE, a)

    def test_refuses_missing_dependency(self):
        with self.assertRaisesRegex(t.Stop, "MISSING_DEPENDENCY.*nhForeignReferenceV2_"):
            t.plan(live(deps="function nhCall_(){}"), MODULE, args())

    def test_refuses_production(self):
        out = subprocess.run([sys.executable, str(ROOT / "tools/apply_nh_us_test_gas.py"), "--script-id", t.PRODUCTION_SCRIPT_ID,
                              "--deployment-id", "x", "--commit", "HEAD", "--expect-file", "x", "--backup", "/tmp/x", "--description", "x"],
                             capture_output=True, text=True)
        self.assertIn("PRODUCTION_REFUSED", out.stdout)


if __name__ == "__main__":
    unittest.main()
