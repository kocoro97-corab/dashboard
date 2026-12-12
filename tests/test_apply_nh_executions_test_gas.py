import subprocess, sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import apply_nh_executions_test_gas as t

ROOT = Path(__file__).resolve().parents[1]
WANTED = {n: (ROOT / p).read_text(encoding="utf-8") for n, p in t.SOURCES.items()}
DEPS = "function nhCall_(){}function nhAssertResponse_(){}function nhSafeDiagnostic_(){}function sessionUser_(){}" \
       "function verifyAdmin(){}function jsonResponse(){}function externalStoreSheet_(){}function securityWithLock_(){}"


def live(security_drop_ledger=False, gateway=None, extra=None):
    sec = WANTED["Security"].replace(t.ADDED_LINES["Security"][0], "", 1)
    if security_drop_ledger:
        sec = sec.replace(t.ADDED_LINES["Security"][1], "", 1)
    gw = gateway
    if gw is None:
        gw = WANTED["NhGatewayV2"]
        for line in t.ADDED_LINES["NhGatewayV2"]:
            gw = gw.replace(line, "", 1)
    files = [{"name": "StagingBridge", "type": "SERVER_JS", "source": DEPS},
             {"name": "Security", "type": "SERVER_JS", "source": sec},
             {"name": "NhGatewayV2", "type": "SERVER_JS", "source": gw}]
    return {"files": files + (extra or [])}


class ApplyNhExecutionsTestGas(unittest.TestCase):
    def test_accepts_state_before_ledger_and_executions(self):
        _, _, actions = t.plan(live(security_drop_ledger=True), WANTED)
        self.assertEqual(actions["NhTradeExecutionsV2"], "add")
        self.assertEqual(actions["TradeLedger"], "add")
        self.assertIn("ledger", actions["Security"])

    def test_accepts_ledger_already_applied(self):
        ledger = {"name": "TradeLedger", "type": "SERVER_JS", "source": WANTED["TradeLedger"]}
        _, _, actions = t.plan(live(extra=[ledger]), WANTED)
        self.assertEqual(actions["TradeLedger"], "already-identical")
        self.assertEqual(actions["Security"], "update(without-new-lines)")

    def test_refuses_gateway_with_only_domestic_line(self):
        gw = WANTED["NhGatewayV2"].replace(t.ADDED_LINES["NhGatewayV2"][1], "", 1)
        with self.assertRaisesRegex(t.Stop, "LIVE_NOT_EXPECTED_NhGatewayV2"):
            t.plan(live(gateway=gw), WANTED)

    def test_inserts_route_lines_into_pinned_live_gateway(self):
        old = "function createNhGatewayV2_(io){\n" + t.GATEWAY_ANCHOR + "}\n"
        saved = dict(t.GATEWAY_LIVE_PATCH)
        patched = old.replace(t.GATEWAY_ANCHOR, t.GATEWAY_ANCHOR + "".join(t.ADDED_LINES["NhGatewayV2"]))
        t.GATEWAY_LIVE_PATCH.clear(); t.GATEWAY_LIVE_PATCH[t.sha(old)] = t.sha(patched)
        try:
            wanted = dict(WANTED)
            _, _, actions = t.plan(live(gateway=old), wanted)
            self.assertEqual(actions["NhGatewayV2"], "insert-route-lines(live-base)")
            self.assertEqual(wanted["NhGatewayV2"], patched)
        finally:
            t.GATEWAY_LIVE_PATCH.clear(); t.GATEWAY_LIVE_PATCH.update(saved)

    def test_refuses_unknown_live_file(self):
        with self.assertRaises(t.Stop):
            t.plan(live(gateway="function createNhGatewayV2_(){}"), WANTED)

    def test_refuses_different_existing_new_file(self):
        other = {"name": "TradeLedger", "type": "SERVER_JS", "source": "// other"}
        with self.assertRaises(t.Stop):
            t.plan(live(extra=[other]), WANTED)

    def test_refuses_missing_dependency(self):
        content = live()
        content["files"][0]["source"] = "function jsonResponse(){}"
        with self.assertRaisesRegex(t.Stop, "MISSING_DEPENDENCY"):
            t.plan(content, WANTED)

    def test_refuses_non_staging_and_production(self):
        content = live()
        content["files"] = content["files"][1:]
        with self.assertRaisesRegex(t.Stop, "NOT_A_STAGING"):
            t.plan(content, WANTED)
        out = subprocess.run([sys.executable, str(ROOT / "tools/apply_nh_executions_test_gas.py"), "--script-id", t.PRODUCTION_SCRIPT_ID,
                              "--deployment-id", "x", "--commit", "HEAD", "--backup", "/tmp/x", "--description", "x"],
                             capture_output=True, text=True)
        self.assertIn("PRODUCTION_REFUSED", out.stdout)


if __name__ == "__main__":
    unittest.main()
