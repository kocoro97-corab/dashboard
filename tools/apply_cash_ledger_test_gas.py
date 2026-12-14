"""Apply cash ledger + import pattern storage (CashLedger + two Security branches) to the isolated TEST GAS only.

CashLedger comes byte-exact from --commit and must match --expect-cash. Security is not
replaced: two dispatch lines are inserted right before the live tradeLedger branch, and only
when the live Security equals --expect-security-before (read it in a dry run first). The result
must equal --expect-security-after. Every other file stays byte-identical. Never production.
Default is a dry run; --apply writes, creates a version and moves only the given web-app deployment.
"""
import argparse, json, os, re, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from apply_nh_executions_test_gas import call, sha, Stop, defined, PRODUCTION_SCRIPT_ID, PRODUCTION_DEPLOYMENT_ID

ROOT = Path(__file__).resolve().parents[1]
ANCHOR = "    if(['tradeLedgerState','tradeLedgerRead','tradeLedgerAll','tradeLedgerSave','tradeLedgerUndo'].includes(action))"
LINE = ("    if(['importPatternsRead','importPatternsSave'].includes(action))return typeof handleImportPatterns_==='function'?"
        "handleImportPatterns_(action,body):jsonResponse({success:false,code:'PATTERN_DISABLED'});\n"
        "    if(['cashLedgerState','cashLedgerAll','cashLedgerSave','cashLedgerUndo'].includes(action))return typeof handleCashLedger_==='function'?"
        "handleCashLedger_(action,body):jsonResponse({success:false,code:'CASH_DISABLED'});\n")
REQUIRED = ["externalStoreSheet_", "securityWithLock_", "sessionUser_", "jsonResponse"]


def patched_security(src):
    if src.count(ANCHOR) != 1:
        raise Stop("SECURITY_ANCHOR_NOT_UNIQUE")
    return src.replace(ANCHOR, LINE + ANCHOR, 1)


def plan(content, layout, security_before, security_after):
    files = content.get("files", [])
    by = {f["name"]: f for f in files}
    if "StagingBridge" not in by:
        raise Stop("NOT_A_STAGING_PROJECT")
    actions, wanted = {}, {}
    live_layout = by.get("CashLedger")
    if live_layout is None:
        actions["CashLedger"] = "add"; wanted["CashLedger"] = layout
    elif live_layout.get("source") == layout:
        actions["CashLedger"] = "already-identical"
    else:
        raise Stop("LIVE_DIFFERS_CashLedger")
    sec = by.get("Security", {}).get("source")
    if sec is None:
        raise Stop("TARGET_FILE_MISSING_Security")
    if sha(sec) == security_after:
        actions["Security"] = "already-identical"
    elif sha(sec) == security_before:
        new = patched_security(sec)
        if sha(new) != security_after:
            raise Stop("SECURITY_PATCH_HASH_MISMATCH")
        actions["Security"] = "insert-line"; wanted["Security"] = new
    else:
        raise Stop("LIVE_NOT_EXPECTED_Security:" + sha(sec))
    missing = [f for f in REQUIRED if f not in defined([wanted.get(f["name"], f.get("source", "")) for f in files] + [layout])]
    if missing:
        raise Stop("MISSING_DEPENDENCY_" + ",".join(missing))
    return files, by, actions, wanted


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--script-id", required=True)
    ap.add_argument("--deployment-id", required=True)
    ap.add_argument("--commit", required=True)
    ap.add_argument("--expect-cash", required=True)
    ap.add_argument("--expect-security-before", required=True)
    ap.add_argument("--expect-security-after", required=True)
    ap.add_argument("--backup", type=Path, required=True)
    ap.add_argument("--description", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    try:
        if a.script_id == PRODUCTION_SCRIPT_ID or a.deployment_id == PRODUCTION_DEPLOYMENT_ID:
            raise Stop("PRODUCTION_REFUSED")
        layout = subprocess.run(["git", "show", a.commit + ":gas/CashLedger.gs"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
        if sha(layout) != a.expect_cash:
            raise Stop("APPROVED_HASH_MISMATCH_CashLedger")
        content = call("GET", a.script_id + "/content")
        files, by, actions, wanted = plan(content, layout, a.expect_security_before, a.expect_security_after)
        dep = call("GET", a.script_id + "/deployments/" + a.deployment_id)
        if not any(e.get("entryPointType") == "WEB_APP" for e in dep.get("entryPoints", [])):
            raise Stop("NOT_A_WEB_APP_DEPLOYMENT")
        summary = {"actions": actions, "deployment": a.deployment_id[:12] + "…", "currentVersion": dep.get("deploymentConfig", {}).get("versionNumber")}
        if not a.apply or not wanted:
            print(json.dumps({"dryRun": not a.apply, "nothingToDo": not wanted, **summary}, ensure_ascii=False))
            return 0
        a.backup.parent.mkdir(parents=True, exist_ok=True)
        a.backup.write_text(json.dumps({"content": content, "deployment": dep}))
        os.chmod(a.backup, 0o600)
        new = [{"name": f["name"], "type": f["type"], "source": wanted.get(f["name"], f["source"])} for f in files]
        new += [{"name": n, "type": "SERVER_JS", "source": wanted[n]} for n in wanted if n not in by]
        call("PUT", a.script_id + "/content", {"files": new})
        after = {f["name"]: f.get("source", "") for f in call("GET", a.script_id + "/content").get("files", [])}
        if sorted(after) != sorted(set(by) | set(wanted)) or any(after[f["name"]] != f["source"] for f in new):
            raise Stop("CONTENT_NOT_CONFIRMED")
        version = call("POST", a.script_id + "/versions", {"description": a.description})["versionNumber"]
        config = {"scriptId": a.script_id, "versionNumber": version, "manifestFileName": "appsscript", "description": a.description}
        for _ in range(3):
            reply = call("PUT", a.script_id + "/deployments/" + a.deployment_id, {"deploymentConfig": config})
            now = call("GET", a.script_id + "/deployments/" + a.deployment_id)
            if reply.get("deploymentConfig", {}).get("versionNumber") == version and now.get("deploymentConfig", {}).get("versionNumber") == version:
                break
            time.sleep(3)
        else:
            raise Stop("DEPLOYMENT_NOT_CONFIRMED")
        print(json.dumps({"applied": True, **summary, "newVersion": version, "entryPointsUnchanged": now.get("entryPoints") == dep.get("entryPoints"),
                          "applied_sha256": {n: sha(after[n]) for n in wanted}}, ensure_ascii=False))
        return 0
    except Stop as error:
        print("STOP " + str(error))
        return 1


if __name__ == "__main__":
    sys.exit(main())
