import subprocess, sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import apply_user_layout_test_gas as t

SEC = subprocess.run(["git", "show", "737e8d1:tests/staging/Security.test-gas-v14-phase2.gs"], cwd=ROOT, capture_output=True, text=True).stdout
LAYOUT = "function handleUserLayout_(){}\n"
AFTER = t.sha(t.patched_security(SEC))
DEPS = "function externalStoreSheet_(){}function securityWithLock_(){}function sessionUser_(){}function jsonResponse(){}"


def content(sec=SEC, extra=()):
    return {"files": [{"name": "StagingBridge", "type": "SERVER_JS", "source": DEPS},
                      {"name": "Security", "type": "SERVER_JS", "source": sec}, *extra]}


class ApplyUserLayout(unittest.TestCase):
    def test_inserts_line_before_ledger_branch(self):
        _, _, actions, wanted = t.plan(content(), LAYOUT, AFTER)
        self.assertEqual(actions, {"UserLayout": "add", "Security": "insert-line"})
        self.assertIn(t.LINE + t.ANCHOR, wanted["Security"])

    def test_idempotent(self):
        done = t.patched_security(SEC)
        _, _, actions, wanted = t.plan(content(done, [{"name": "UserLayout", "type": "SERVER_JS", "source": LAYOUT}]), LAYOUT, AFTER)
        self.assertEqual(wanted, {})

    def test_refuses_unknown_security(self):
        with self.assertRaisesRegex(t.Stop, "LIVE_NOT_EXPECTED_Security"):
            t.plan(content(SEC + "\n"), LAYOUT, AFTER)

    def test_refuses_other_layout_file(self):
        with self.assertRaisesRegex(t.Stop, "LIVE_DIFFERS"):
            t.plan(content(extra=[{"name": "UserLayout", "type": "SERVER_JS", "source": "//x"}]), LAYOUT, AFTER)


if __name__ == "__main__":
    unittest.main()
