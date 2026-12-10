"""Apply the dev-only Google News reader to the isolated TEST GAS via the Apps Script API.

Approved 2026-12-10. Never the production script. Default is a dry run; --apply writes.
The OAuth bearer is injected by the network proxy; no source text, token or ID beyond the
script/deployment identifiers is printed. The original content is backed up to --backup.
"""
import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = "https://script.googleapis.com/v1/projects/"
PRODUCTION_SCRIPT_ID = "1WwqTZuH36L3sYdwmz8POXLmW-1Xw4oC4AGkFPSeueaEVBMB31ua_CkYL"
PRODUCTION_DEPLOYMENT_ID = "AKfycbxySfUKUai418Ar7C8RI6gwBJpjSZXH4y8EX2JhJZG9nGz7RVB0WCZGl3H1wHxOWGVd"
FLAG = ",typeof devNewsRssEnabled_==='function'&&devNewsRssEnabled_()?{developmentNewsRss:1}:{}"
ROUTE_ANCHOR = "    if(['nhSnapshotRead','nhSnapshotCapture','nhSnapshotRestore'].includes(action))"
ROUTE = "    if(action==='devNewsRss')return jsonResponse(typeof devNewsRssRead_==='function'?devNewsRssRead_(body):{success:false,code:'DEV_NEWS_DISABLED'});\n"
SWITCH = "/* MY INVEST V2 TEST GAS only: turns on DevNewsRss while MYINVEST_DEV_NEWS_RSS is unset.\n * Set the script property MYINVEST_DEV_NEWS_RSS=false to turn it off without redeploying. */\nfunction devNewsRssSwitch_(){return true}\n"


class Stop(Exception):
    pass


def call(method, path, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(API + path, data=data, method=method, headers={
        "Authorization": "Bearer " + os.environ.get("GOOGLE_OAUTH_TOKEN", "proxy-injected"),
        "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as error:
        # Only the status and Google's error reason, never a body that could echo source.
        try:
            reason = json.load(error).get("error", {}).get("status", "")
        except Exception:
            reason = ""
        raise Stop(f"API_{method}_{error.code}_{reason}")


def plan(files):
    by = {f["name"]: f for f in files}
    sec = by.get("Security")
    if not sec or sec.get("type") != "SERVER_JS":
        raise Stop("SECURITY_FILE_MISSING")
    src = sec["source"]
    changed = False
    lines = src.split("\n")
    app = [i for i, l in enumerate(lines) if l.lstrip().startswith("if(action==='appVersion')return jsonResponse(")]
    if len(app) != 1:
        raise Stop("APPVERSION_LINE_NOT_UNIQUE")
    line = lines[app[0]]
    if FLAG not in line:
        # The TEST GAS feature list may differ from the repository; anchor on the single readOnly:true}.
        if line.count("readOnly:true}") != 1 or "features:[" not in line:
            raise Stop("APPVERSION_ANCHOR_NOT_UNIQUE")
        lines[app[0]] = line.replace("readOnly:true}", "readOnly:true}" + FLAG)
        src = "\n".join(lines)
        changed = True
    if ROUTE not in src:
        if src.count(ROUTE_ANCHOR) != 1:
            raise Stop("ROUTE_ANCHOR_NOT_UNIQUE")
        session, password, anchor = src.find("if(!session)return"), src.find("if(session.p)return"), src.find(ROUTE_ANCHOR)
        if not (0 <= session < anchor and 0 <= password < anchor):
            raise Stop("ROUTE_NOT_AFTER_SESSION_CHECKS")
        src = src.replace(ROUTE_ANCHOR, ROUTE + ROUTE_ANCHOR)
        changed = True
    reader = (ROOT / "gas/DevNewsRss.gs").read_text()
    for name, body in (("DevNewsRss", reader), ("DevNewsRssSwitch", SWITCH)):
        old = by.get(name)
        if old and old.get("source") != body and not old.get("source", "").startswith(body.splitlines()[0]):
            raise Stop("FOREIGN_FILE_" + name)
    out = []
    for f in files:
        if f["name"] == "Security":
            f = {**f, "source": src}
        if f["name"] not in ("DevNewsRss", "DevNewsRssSwitch"):
            out.append({k: f[k] for k in ("name", "type", "source")})
    out.append({"name": "DevNewsRss", "type": "SERVER_JS", "source": reader})
    out.append({"name": "DevNewsRssSwitch", "type": "SERVER_JS", "source": SWITCH})
    return out, changed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--script-id", required=True)
    ap.add_argument("--deployment-id")
    ap.add_argument("--backup", type=Path, required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    try:
        if a.script_id == PRODUCTION_SCRIPT_ID or a.deployment_id == PRODUCTION_DEPLOYMENT_ID:
            raise Stop("PRODUCTION_REFUSED")
        content = call("GET", a.script_id + "/content")
        files = content.get("files", [])
        names = sorted(f["name"] for f in files)
        if "StagingBridge" not in names:
            raise Stop("NOT_A_STAGING_PROJECT")
        new, sec_changed = plan(files)
        deployments = call("GET", a.script_id + "/deployments").get("deployments", [])
        webapps = [d for d in deployments if any(e.get("entryPointType") == "WEB_APP" for e in d.get("entryPoints", [])) and d.get("deploymentConfig", {}).get("versionNumber")]
        target = [d for d in webapps if d["deploymentId"] == a.deployment_id] if a.deployment_id else webapps
        if len(target) != 1:
            raise Stop(f"WEB_APP_DEPLOYMENT_AMBIGUOUS:{len(target)}")
        dep = target[0]
        if dep["deploymentId"] == PRODUCTION_DEPLOYMENT_ID:
            raise Stop("PRODUCTION_REFUSED")
        summary = {"files": names, "securityChanged": sec_changed, "deployment": dep["deploymentId"][:12] + "…",
                   "currentVersion": dep["deploymentConfig"]["versionNumber"]}
        if not a.apply:
            print(json.dumps({"dryRun": True, **summary}, ensure_ascii=False))
            return 0
        a.backup.parent.mkdir(parents=True, exist_ok=True)
        a.backup.write_text(json.dumps({"content": content, "deployment": dep}))
        os.chmod(a.backup, 0o600)
        call("PUT", a.script_id + "/content", {"files": new})
        check = {f["name"]: f["source"] for f in call("GET", a.script_id + "/content").get("files", [])}
        if any(check.get(f["name"]) != f["source"] for f in new):
            raise Stop("CONTENT_NOT_CONFIRMED")
        version = call("POST", a.script_id + "/versions", {"description": "MY INVEST dev: Google News via TEST GAS (2026-12-10)"})["versionNumber"]
        config = {"scriptId": a.script_id, "versionNumber": version, "manifestFileName": "appsscript",
                  "description": "MY INVEST dev: Google News via TEST GAS (2026-12-10)"}
        # Observed 2026-12-10: the first update can be acknowledged without taking effect; re-send and re-read.
        for attempt in range(3):
            reply = call("PUT", a.script_id + "/deployments/" + dep["deploymentId"], {"deploymentConfig": config})
            after = call("GET", a.script_id + "/deployments/" + dep["deploymentId"])
            if reply.get("deploymentConfig", {}).get("versionNumber") == version and after.get("deploymentConfig", {}).get("versionNumber") == version:
                break
            time.sleep(3)
        else:
            raise Stop("DEPLOYMENT_NOT_CONFIRMED")
        digest = hashlib.sha256((ROOT / "gas/DevNewsRss.gs").read_bytes()).hexdigest()[:12]
        print(json.dumps({"applied": True, **summary, "newVersion": version, "readerSha256": digest}, ensure_ascii=False))
        return 0
    except Stop as error:
        print("STOP " + str(error))
        return 1


if __name__ == "__main__":
    sys.exit(main())
