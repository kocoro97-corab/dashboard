"""Apply the GPT-approved A01 contract-name fix (Nhplug only) to the isolated TEST GAS (v15 -> v16 name fix, v16 -> v17 NH_NO_PRICE diagnostics).

Approved 2026-12-11 on condition (brackets must pair). Only Nhplug changes. Before any write the
live project must be exactly v15 (Security, StagingBridge, Nhplug hashes) and the new Nhplug must
match the approved hash. Never the production script. Default is a dry run; --apply writes.
The OAuth bearer is injected by the network proxy; only names, hashes, versions and shortened
deployment ids are printed. Full original content and deployment go to --backup (mode 600).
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
V15 = {"Security": "089c4899763fbd382b3c17495ebb6796c13a50a066db1e47eacde186075d2e2c",
       "StagingBridge": "f7a561e3ae80a3625f1a1bdfc91905138bcbc2a49793cc31945b066dfc9408bf",
       "Nhplug": "9a36c7a789b373568b08dd9c3d2702186ce364ef34d387da682eeab9ffff35e6"}
# Approved Nhplug steps on TEST GAS: deployed version -> (live Nhplug sha256, approved new Nhplug sha256).
STEPS = {15: ("9a36c7a789b373568b08dd9c3d2702186ce364ef34d387da682eeab9ffff35e6",
              "1f6cabc99c4a92ca57b982099230952282214a9de497148cd56cdd8b3bce21d9"),
         16: ("1f6cabc99c4a92ca57b982099230952282214a9de497148cd56cdd8b3bce21d9",
              "6efeda45f31898eff2dc369fd9bf6ff0a51679d92a6ed879249e61e273557a67")}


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
    ap.add_argument("--backup", type=Path, required=True)
    ap.add_argument("--description", required=True)
    ap.add_argument("--from-version", type=int, required=True, choices=sorted(STEPS))
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    try:
        if a.script_id == PRODUCTION_SCRIPT_ID or a.deployment_id == PRODUCTION_DEPLOYMENT_ID:
            raise Stop("PRODUCTION_REFUSED")
        wanted = subprocess.run(["git", "show", f"{a.commit}:gas/Nhplug.gs"], cwd=ROOT, check=True,
                                capture_output=True, text=True).stdout
        live_nh, APPROVED_NHPLUG = STEPS[a.from_version]
        expect = dict(V15, Nhplug=live_nh)
        if sha(wanted) != APPROVED_NHPLUG:
            raise Stop("APPROVED_HASH_MISMATCH_Nhplug")
        content = call("GET", a.script_id + "/content")
        files = content.get("files", [])
        by = {f["name"]: f for f in files}
        if "StagingBridge" not in by:
            raise Stop("NOT_A_STAGING_PROJECT")
        for n, h in expect.items():
            if n not in by or by[n].get("type") != "SERVER_JS":
                raise Stop("TARGET_FILE_MISSING_" + n)
            if sha(by[n].get("source", "")) != h:
                raise Stop("LIVE_NOT_EXPECTED_" + n)
        dep = call("GET", a.script_id + "/deployments/" + a.deployment_id)
        if not any(e.get("entryPointType") == "WEB_APP" for e in dep.get("entryPoints", [])):
            raise Stop("NOT_A_WEB_APP_DEPLOYMENT")
        current = dep.get("deploymentConfig", {}).get("versionNumber")
        if current != a.from_version:
            raise Stop("DEPLOYMENT_NOT_V%d" % a.from_version)
        before = {f["name"]: sha(f.get("source", "")) for f in files}
        summary = {"commit": a.commit, "Nhplug": {"before": before["Nhplug"][:12], "approved": APPROVED_NHPLUG[:12]},
                   "deployment": a.deployment_id[:12] + "…", "currentVersion": current}
        if not a.apply:
            print(json.dumps({"dryRun": True, **summary}, ensure_ascii=False))
            return 0
        a.backup.parent.mkdir(parents=True, exist_ok=True)
        a.backup.write_text(json.dumps({"content": content, "deployment": dep}))
        os.chmod(a.backup, 0o600)
        new = [{"name": f["name"], "type": f["type"],
                "source": wanted if f["name"] == "Nhplug" else f["source"]} for f in files]
        call("PUT", a.script_id + "/content", {"files": new})
        after = {f["name"]: f.get("source", "") for f in call("GET", a.script_id + "/content").get("files", [])}
        if sorted(after) != sorted(by):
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
                          "applied_sha256": sha(after["Nhplug"]),
                          "untouched": all(sha(after[n]) == before[n] for n in by if n != "Nhplug")}, ensure_ascii=False))
        return 0
    except Stop as error:
        print("STOP " + str(error))
        return 1


if __name__ == "__main__":
    sys.exit(main())
