"""Apply GPT-approved GAS files (exact bytes from one git commit) to the isolated TEST GAS.

Approved 2026-12-11 (PR #65, c4f3196): gas/DevNewsRss.gs and gas/Nhplug.gs only. Never the
production script. Default is a dry run; --apply writes. The OAuth bearer is injected by the
network proxy; only names, hashes, versions and shortened deployment ids are printed.
The full original content and deployment are written to --backup (mode 600) before any write.
"""
import argparse
import hashlib
import json
import os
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
ALLOWED = {"DevNewsRss": "gas/DevNewsRss.gs", "Nhplug": "gas/Nhplug.gs"}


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--script-id", required=True)
    ap.add_argument("--deployment-id", required=True)
    ap.add_argument("--commit", required=True)
    ap.add_argument("--files", required=True, help="comma list of GAS file names: DevNewsRss,Nhplug")
    ap.add_argument("--backup", type=Path, required=True)
    ap.add_argument("--description", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    try:
        if a.script_id == PRODUCTION_SCRIPT_ID or a.deployment_id == PRODUCTION_DEPLOYMENT_ID:
            raise Stop("PRODUCTION_REFUSED")
        names = [n for n in a.files.split(",") if n]
        if not names or any(n not in ALLOWED for n in names):
            raise Stop("FILE_NOT_APPROVED")
        wanted = {n: subprocess.run(["git", "show", f"{a.commit}:{ALLOWED[n]}"], cwd=ROOT, check=True,
                                    capture_output=True, text=True).stdout for n in names}
        content = call("GET", a.script_id + "/content")
        files = content.get("files", [])
        by = {f["name"]: f for f in files}
        if "StagingBridge" not in by:
            raise Stop("NOT_A_STAGING_PROJECT")
        for n in names:
            if n not in by or by[n].get("type") != "SERVER_JS":
                raise Stop("TARGET_FILE_MISSING_" + n)
        dep = call("GET", a.script_id + "/deployments/" + a.deployment_id)
        if not any(e.get("entryPointType") == "WEB_APP" for e in dep.get("entryPoints", [])):
            raise Stop("NOT_A_WEB_APP_DEPLOYMENT")
        before = {f["name"]: sha(f.get("source", "")) for f in files}
        summary = {"commit": a.commit, "files": {n: {"before": before[n][:12], "approved": sha(wanted[n])[:12]} for n in names},
                   "deployment": a.deployment_id[:12] + "…", "currentVersion": dep.get("deploymentConfig", {}).get("versionNumber"),
                   "webApp": [e.get("webApp", {}).get("entryPointConfig") for e in dep.get("entryPoints", [])]}
        if not a.apply:
            print(json.dumps({"dryRun": True, **summary}, ensure_ascii=False))
            return 0
        a.backup.parent.mkdir(parents=True, exist_ok=True)
        a.backup.write_text(json.dumps({"content": content, "deployment": dep}))
        os.chmod(a.backup, 0o600)
        new = [{"name": f["name"], "type": f["type"], "source": wanted.get(f["name"], f["source"])} for f in files]
        call("PUT", a.script_id + "/content", {"files": new})
        after = {f["name"]: f.get("source", "") for f in call("GET", a.script_id + "/content").get("files", [])}
        if sorted(after) != sorted(by):
            raise Stop("FILE_SET_CHANGED")
        for f in files:
            expect = wanted.get(f["name"], f["source"])
            if after.get(f["name"]) != expect:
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
        same_entry = now.get("entryPoints") == dep.get("entryPoints")
        print(json.dumps({"applied": True, **summary, "newVersion": version, "entryPointsUnchanged": same_entry,
                          "applied_sha256": {n: sha(after[n]) for n in names},
                          "untouched": all(sha(after[n]) == before[n] for n in by if n not in names)}, ensure_ascii=False))
        return 0
    except Stop as error:
        print("STOP " + str(error))
        return 1


if __name__ == "__main__":
    sys.exit(main())
