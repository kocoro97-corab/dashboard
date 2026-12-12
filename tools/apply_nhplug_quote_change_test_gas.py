"""Apply the NH quote change fields (nhExternalChange_) in Nhplug to the isolated TEST GAS only.

The live Nhplug must equal the pinned "before" hash (repo 4fa4864~1); the written file must
equal the pinned "after" hash (repo 4fa4864, two spots: new nhExternalChange_ + prices[code]
Object.assign). Every other file stays byte-identical. Never the production script.
Default is a dry run; --apply writes, creates a version and moves only the given web-app
deployment. A full backup is written (mode 600) before any write.
"""
import argparse, json, os, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from apply_nh_executions_test_gas import call, sha, Stop, PRODUCTION_SCRIPT_ID, PRODUCTION_DEPLOYMENT_ID

ROOT = Path(__file__).resolve().parents[1]
BEFORE = "6efeda45f31898eff2dc369fd9bf6ff0a51679d92a6ed879249e61e273557a67"
AFTER_COMMIT = "4fa4864"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--script-id", required=True)
    ap.add_argument("--deployment-id", required=True)
    ap.add_argument("--after", required=True, help="sha256 of gas/Nhplug.gs at 4fa4864")
    ap.add_argument("--backup", type=Path, required=True)
    ap.add_argument("--description", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    try:
        if a.script_id == PRODUCTION_SCRIPT_ID or a.deployment_id == PRODUCTION_DEPLOYMENT_ID:
            raise Stop("PRODUCTION_REFUSED")
        target = subprocess.run(["git", "show", AFTER_COMMIT + ":gas/Nhplug.gs"], cwd=ROOT, check=True,
                                capture_output=True, text=True).stdout
        if sha(target) != a.after:
            raise Stop("APPROVED_HASH_MISMATCH")
        content = call("GET", a.script_id + "/content")
        files = content.get("files", [])
        by = {f["name"]: f for f in files}
        if "StagingBridge" not in by:
            raise Stop("NOT_A_STAGING_PROJECT")
        live = by.get("Nhplug", {}).get("source")
        if live is None:
            raise Stop("TARGET_FILE_MISSING_Nhplug")
        if live == target:
            print(json.dumps({"applied": False, "reason": "ALREADY_IDENTICAL"}))
            return 0
        if sha(live) != BEFORE:
            raise Stop("LIVE_NOT_EXPECTED_Nhplug")
        dep = call("GET", a.script_id + "/deployments/" + a.deployment_id)
        if not any(e.get("entryPointType") == "WEB_APP" for e in dep.get("entryPoints", [])):
            raise Stop("NOT_A_WEB_APP_DEPLOYMENT")
        summary = {"before": BEFORE[:12], "after": a.after[:12], "deployment": a.deployment_id[:12] + "…",
                   "currentVersion": dep.get("deploymentConfig", {}).get("versionNumber")}
        if not a.apply:
            print(json.dumps({"dryRun": True, **summary}, ensure_ascii=False))
            return 0
        a.backup.parent.mkdir(parents=True, exist_ok=True)
        a.backup.write_text(json.dumps({"content": content, "deployment": dep}))
        os.chmod(a.backup, 0o600)
        new = [{"name": f["name"], "type": f["type"], "source": target if f["name"] == "Nhplug" else f["source"]} for f in files]
        call("PUT", a.script_id + "/content", {"files": new})
        after = {f["name"]: f.get("source", "") for f in call("GET", a.script_id + "/content").get("files", [])}
        if sorted(after) != sorted(by) or any(after[f["name"]] != f["source"] for f in new):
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
        print(json.dumps({"applied": True, **summary, "newVersion": version,
                          "entryPointsUnchanged": now.get("entryPoints") == dep.get("entryPoints")}, ensure_ascii=False))
        return 0
    except Stop as error:
        print("STOP " + str(error))
        return 1


if __name__ == "__main__":
    sys.exit(main())
