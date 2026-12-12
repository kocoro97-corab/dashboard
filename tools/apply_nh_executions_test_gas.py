"""Apply NH trade executions (+ trade ledger) to the isolated TEST GAS (nh-staging) only.

Files come byte-exact from one git commit and every target hash is pinned below:
  - NhTradeExecutionsV2 (new), TradeLedger (new unless already identical)
  - NhGatewayV2: live must equal the target without the dailyOrderExecution/dailyTransaction lines
  - Security: live must equal the staging target without the nhTradeExecutions line
    (and optionally without the tradeLedger line, if that was never applied)
Functions the new files call must already be defined in the live project. Every other
file must stay byte-identical. Never the production script. Default is a dry run; --apply
writes, creates a version and moves only the given web-app deployment to it. A full backup
(content + deployment, mode 600) is written before any write. Only names, hashes, versions
and shortened ids are printed. The OAuth bearer is injected by the network proxy.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = "https://script.googleapis.com/v1/projects/"
PRODUCTION_SCRIPT_ID = "1WwqTZuH36L3sYdwmz8POXLmW-1Xw4oC4AGkFPSeueaEVBMB31ua_CkYL"
PRODUCTION_DEPLOYMENT_ID = "AKfycbxySfUKUai418Ar7C8RI6gwBJpjSZXH4y8EX2JhJZG9nGz7RVB0WCZGl3H1wHxOWGVd"
SOURCES = {"NhTradeExecutionsV2": "gas/NhTradeExecutionsV2.gs", "TradeLedger": "gas/TradeLedger.gs",
           "NhGatewayV2": "gas/NhGatewayV2.gs", "Security": "tests/staging/Security.test-gas-v14-phase2.gs"}
NEW_FILES = ("NhTradeExecutionsV2", "TradeLedger")
# Lines whose absence defines the accepted live "before" state of modified files.
ADDED_LINES = {
    "NhGatewayV2": ["    [api,'/krstock/inquiry/v1/dailyOrderExecution','post','inquiry'],\n",
                    "    [api,'/gbstock/inquiry/v1/dailyTransaction','post','inquiry'],\n"],
    "Security": ["    if(action==='nhTradeExecutions')return typeof handleNhTradeExecutionsV2_==='function'?"
                 "handleNhTradeExecutionsV2_(body.token,body.from,body.to):jsonResponse({success:false,code:'NH_EXEC_DISABLED'});\n",
                 "    if(['tradeLedgerState','tradeLedgerRead','tradeLedgerAll','tradeLedgerSave','tradeLedgerUndo'].includes(action))"
                 "return typeof handleTradeLedger_==='function'?handleTradeLedger_(action,body):jsonResponse({success:false,code:'LEDGER_DISABLED'});\n"],
}
# Lines that must all be missing on live (REQUIRED) or may already be present (OPTIONAL).
REQUIRED_REMOVED = {"NhGatewayV2": [0, 1], "Security": [0]}
OPTIONAL_REMOVED = {"Security": [1]}
APPROVED = {}  # filled from --expect name=sha256 (pinned in the deploy record)
# TEST GAS (12/12) still runs an older NhGatewayV2 (without the rejected-bearer token
# refresh change). Only the two inquiry route lines are inserted into that exact file,
# so no other gateway behaviour changes. Both hashes are pinned.
GATEWAY_ANCHOR = "    [api,'/gbstock/inquiry/v1/balance','post','inquiry'],\n"
GATEWAY_LIVE_PATCH = {"789fc684fc9f8c9a395da3d139ad1e0e6c48e5ae8ececf97c904064f57d0ef1a":
                      "c481bda37cb9860304bd598f1b81476e5bc67502b773e3956b5b65119134412d"}
REQUIRED_FUNCTIONS = ["nhCall_", "nhAssertResponse_", "nhSafeDiagnostic_", "sessionUser_", "verifyAdmin",
                      "jsonResponse", "externalStoreSheet_", "securityWithLock_"]


class Stop(Exception):
    pass


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def call(method, path, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        "Authorization": "Bearer proxy-injected", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return json.load(r)
    except urllib.error.HTTPError as error:
        try:
            reason = json.load(error).get("error", {}).get("status", "")
        except Exception:
            reason = ""
        raise Stop(f"API_{method}_{error.code}_{reason}")


def accepted_before(name, target):
    """Hashes of the live file states this tool accepts for a modified file."""
    lines = ADDED_LINES[name]
    for line in lines:
        if target.count(line) != 1:
            raise Stop("TARGET_LINE_NOT_UNIQUE_" + name)
    base = target
    for i in REQUIRED_REMOVED[name]:
        base = base.replace(lines[i], "", 1)
    out = {sha(base): "without-new-lines"}
    for i in OPTIONAL_REMOVED.get(name, []):
        out[sha(base.replace(lines[i], "", 1))] = "without-new-and-ledger-lines"
    return out


def defined(sources):
    names = set()
    for text in sources:
        names.update(re.findall(r"\bfunction\s+([A-Za-z_$][\w$]*)\s*\(", text))
        names.update(re.findall(r"\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=", text))
    return names


def plan(content, wanted):
    files = content.get("files", [])
    by = {f["name"]: f for f in files}
    if "StagingBridge" not in by:
        raise Stop("NOT_A_STAGING_PROJECT")
    actions = {}
    for n, target in wanted.items():
        live = by.get(n)
        if n in NEW_FILES:
            if live is None:
                actions[n] = "add"
            elif live.get("type") == "SERVER_JS" and live.get("source", "") == target:
                actions[n] = "already-identical"
            else:
                raise Stop("LIVE_DIFFERS_" + n)
            continue
        if live is None or live.get("type") != "SERVER_JS":
            raise Stop("TARGET_FILE_MISSING_" + n)
        if live.get("source", "") == target:
            actions[n] = "already-identical"
            continue
        live_hash = sha(live.get("source", ""))
        if n == "NhGatewayV2" and live_hash in GATEWAY_LIVE_PATCH:
            src = live["source"]
            if src.count(GATEWAY_ANCHOR) != 1:
                raise Stop("GATEWAY_ANCHOR_NOT_UNIQUE")
            patched = src.replace(GATEWAY_ANCHOR, GATEWAY_ANCHOR + "".join(ADDED_LINES[n]), 1)
            if sha(patched) != GATEWAY_LIVE_PATCH[live_hash]:
                raise Stop("GATEWAY_PATCH_HASH_MISMATCH")
            wanted[n] = patched
            actions[n] = "insert-route-lines(live-base)"
            continue
        state = accepted_before(n, target).get(sha(live.get("source", "")))
        if not state:
            raise Stop("LIVE_NOT_EXPECTED_" + n)
        actions[n] = "update(" + state + ")"
    after_sources = [wanted.get(f["name"], f.get("source", "")) for f in files] + \
                    [wanted[n] for n in wanted if n not in by]
    missing = [f for f in REQUIRED_FUNCTIONS if f not in defined(after_sources)]
    if missing:
        raise Stop("MISSING_DEPENDENCY_" + ",".join(missing))
    return files, by, actions


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--script-id", required=True)
    ap.add_argument("--deployment-id", required=True)
    ap.add_argument("--commit", required=True)
    ap.add_argument("--expect", action="append", default=[], help="name=sha256 of the file at --commit (all 4 required)")
    ap.add_argument("--backup", type=Path, required=True)
    ap.add_argument("--description", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    try:
        if a.script_id == PRODUCTION_SCRIPT_ID or a.deployment_id == PRODUCTION_DEPLOYMENT_ID:
            raise Stop("PRODUCTION_REFUSED")
        expect = dict(x.split("=", 1) for x in a.expect)
        if sorted(expect) != sorted(SOURCES):
            raise Stop("EXPECT_ALL_FILES")
        wanted = {n: subprocess.run(["git", "show", f"{a.commit}:{p}"], cwd=ROOT, check=True,
                                    capture_output=True, text=True).stdout for n, p in SOURCES.items()}
        for n in wanted:
            if sha(wanted[n]) != expect[n]:
                raise Stop("APPROVED_HASH_MISMATCH_" + n)
        content = call("GET", a.script_id + "/content")
        files, by, actions = plan(content, wanted)
        dep = call("GET", a.script_id + "/deployments/" + a.deployment_id)
        if not any(e.get("entryPointType") == "WEB_APP" for e in dep.get("entryPoints", [])):
            raise Stop("NOT_A_WEB_APP_DEPLOYMENT")
        before = {f["name"]: sha(f.get("source", "")) for f in files}
        summary = {"commit": a.commit, "actions": actions,
                   "before": {n: before.get(n, "")[:12] for n in wanted},
                   "deployment": a.deployment_id[:12] + "…",
                   "currentVersion": dep.get("deploymentConfig", {}).get("versionNumber"),
                   "webApp": [e.get("webApp", {}).get("entryPointConfig") for e in dep.get("entryPoints", [])]}
        if not a.apply:
            print(json.dumps({"dryRun": True, **summary}, ensure_ascii=False))
            return 0
        if all(v == "already-identical" for v in actions.values()):
            print(json.dumps({"applied": False, "reason": "NOTHING_TO_DO", **summary}, ensure_ascii=False))
            return 0
        a.backup.parent.mkdir(parents=True, exist_ok=True)
        a.backup.write_text(json.dumps({"content": content, "deployment": dep}))
        os.chmod(a.backup, 0o600)
        new = [{"name": f["name"], "type": f["type"], "source": wanted.get(f["name"], f["source"])} for f in files]
        new += [{"name": n, "type": "SERVER_JS", "source": wanted[n]} for n in wanted if n not in by]
        call("PUT", a.script_id + "/content", {"files": new})
        after = {f["name"]: f.get("source", "") for f in call("GET", a.script_id + "/content").get("files", [])}
        if sorted(after) != sorted(set(by) | set(wanted)):
            raise Stop("FILE_SET_CHANGED")
        for f in new:
            if after.get(f["name"]) != f["source"]:
                raise Stop("CONTENT_NOT_CONFIRMED_" + f["name"])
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
        print(json.dumps({"applied": True, **summary, "newVersion": version,
                          "entryPointsUnchanged": now.get("entryPoints") == dep.get("entryPoints"),
                          "applied_sha256": {n: sha(after[n]) for n in wanted},
                          "untouched": all(sha(after[n]) == before[n] for n in by if n not in wanted)}, ensure_ascii=False))
        return 0
    except Stop as error:
        print("STOP " + str(error))
        return 1


if __name__ == "__main__":
    sys.exit(main())
