"""Local C/E smoke + regression runner; never publishes or runs a provider probe."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
FOCUS = [
    "auth-bootstrap-reload", "dashboard-shell-session-lifecycle",
    "presentation-idle-names", "strategy-page-startup", "analysis-integration-panel-v1",
    "integrated-event-adapter", "data-freshness-policy-v1", "market-transport",
    "transport-shared-public", "security",
]
PYTHON_FOCUS = [
    "test_account_inquiry_only", "test_account_scope",
]


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--source-sha", required=True, help="exact local verification commit")
    args.add_argument("--evidence", type=Path, required=True, help="new evidence directory outside the checkout")
    args.add_argument("--full", action="store_true", help="all offline Node and Python automated tests")
    args.add_argument("--packaged", action="store_true", help="build and inspect a temporary static artifact")
    opts = args.parse_args()
    env = {**os.environ, "GIT_ALLOW_PROTOCOL": "file", "PYTHONUNBUFFERED": "1"}
    def git(*cmd):
        return subprocess.check_output(["git", *cmd], cwd=ROOT, env=env, text=True).strip()
    head = git("rev-parse", "HEAD")
    if not re.fullmatch("[a-f0-9]{40}", opts.source_sha) or opts.source_sha != head:
        args.error("source SHA must exactly match the local HEAD")
    if git("status", "--porcelain"):
        args.error("use a clean isolated local checkout")
    evidence = opts.evidence.resolve()
    if evidence == ROOT or ROOT in evidence.parents:
        args.error("evidence directory must be outside the checkout")
    evidence.mkdir(parents=True, exist_ok=False)
    versions = {"node": subprocess.check_output(["node", "--version"], text=True).strip(),
                "python": sys.version.split()[0], "platform": sys.platform}
    result = {"source_sha": head, "tree": git("rev-parse", "HEAD^{tree}"), "versions": versions,
              "scope": "local automated only; no browser, deployment or live-provider verdict", "steps": {}}

    def run(name, cmd, timeout=240):
        start = time.perf_counter()
        with (evidence / (name + ".log")).open("w", encoding="utf-8") as log:
            log.write(shlex.join(cmd) + "\n")
            log.flush()
            try:
                code = subprocess.run(cmd, cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT,
                                      timeout=timeout, check=False).returncode
            except subprocess.TimeoutExpired:
                code = 124
        result["steps"][name] = {"command": cmd, "exit_code": code, "seconds": round(time.perf_counter() - start, 3)}

    if opts.full:
        tests = sorted(str(p.relative_to(ROOT)) for pattern in ("*.test.cjs", "*.test.js")
                       for p in (ROOT / "tests").glob(pattern))
        run("node", ["node", "--test", "--test-concurrency=2", *tests])
        run("python", [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"])
    else:
        run("node", ["node", "--test", *[f"tests/{x}.test.cjs" for x in FOCUS]])
        run("python", [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*publish*.py"])
        # Also give the two inquiry boundaries their own test log and exit code.
        for test in PYTHON_FOCUS:
            run(test, [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", test + ".py"])

    if opts.packaged:
        with tempfile.TemporaryDirectory(prefix="ce-local-package-") as work:
            target = Path(work) / "dev"
            run("static-build", [sys.executable, "tools/build_dev_pages.py", "--output", str(target)])
            if result["steps"]["static-build"]["exit_code"] == 0:
                manifest = target / "asset-manifest.json"
                if manifest.is_file():
                    digest = hashlib.sha256(manifest.read_bytes()).hexdigest()
                    run("static-smoke", [sys.executable, "tools/dev_published_smoke_gate.py", str(target),
                                         "--approved-source-sha", head, "--approved-manifest-sha256", digest])
    (evidence / "result.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))
    return int(any(step["exit_code"] != 0 for step in result["steps"].values()) or
               (opts.packaged and "static-smoke" not in result["steps"]))


if __name__ == "__main__":
    raise SystemExit(main())
