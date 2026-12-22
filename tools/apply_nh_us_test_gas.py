"""Apply NH US-stock quotes and daily bars (read-only quote inquiry) to the isolated TEST GAS only.

NhUsQuotesV2 comes byte-exact from --commit and must match --expect-file. Security and
NhGatewayV2 are not replaced: Security gets two dispatch lines before the nhTradeExecutions
branch, the gateway gets the /gbstock/quote/v1/period inquiry route after the
/gbstock/quote/v1/current route. Live files must equal --expect-*-before hashes and results must
equal --expect-*-after. Every other file stays byte-identical. Never production.
Default is a dry run that prints live hashes; --apply writes, creates a version and moves only
the given web-app deployment.
"""
import argparse, json, os, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from apply_nh_executions_test_gas import call, sha, Stop, defined, PRODUCTION_SCRIPT_ID, PRODUCTION_DEPLOYMENT_ID

ROOT = Path(__file__).resolve().parents[1]
SEC_ANCHOR = "    if(action==='nhTradeExecutions')return"
SEC_LINE = (
    "    if(action==='nhUsQuotes')return typeof handleNhUsQuotesV2_==='function'?"
    "handleNhUsQuotesV2_(body.token,body.codes):jsonResponse({success:false,code:'NH_US_DISABLED'});\n"
    "    if(action==='nhUsDaily')return typeof handleNhUsDailyV2_==='function'?"
    "handleNhUsDailyV2_(body.token,body.codes,body.days):jsonResponse({success:false,code:'NH_US_DISABLED'});\n")
GW_ANCHOR = "    [api,'/gbstock/quote/v1/current','post','inquiry'],\n"
GW_LINE = "    [api,'/gbstock/quote/v1/period','post','inquiry'],\n"
REQUIRED = ["nhCall_", "nhForeignReferenceV2_", "verifyAdmin", "jsonResponse"]


def insert(src, anchor, line, after, name):
    if line in src:
        raise Stop("ALREADY_HAS_LINE_" + name)
    if src.count(anchor) != 1:
        raise Stop("ANCHOR_NOT_UNIQUE_" + name)
    return src.replace(anchor, anchor + line, 1) if after else src.replace(anchor, line + anchor, 1)


def plan(content, module, a):
    files = content.get("files", [])
    by = {f["name"]: f for f in files}
    if "StagingBridge" not in by:
        raise Stop("NOT_A_STAGING_PROJECT")
    actions, wanted, live = {}, {}, {}
    cur = by.get("NhUsQuotesV2")
    if cur is None:
        actions["NhUsQuotesV2"] = "add"; wanted["NhUsQuotesV2"] = module
    elif cur.get("source") == module:
        actions["NhUsQuotesV2"] = "already-identical"
    else:
        raise Stop("LIVE_DIFFERS_NhUsQuotesV2")
    for name, anchor, line, after, before, target in [
            ("Security", SEC_ANCHOR, SEC_LINE, False, a.expect_security_before, a.expect_security_after),
            ("NhGatewayV2", GW_ANCHOR, GW_LINE, True, a.expect_gateway_before, a.expect_gateway_after)]:
        src = by.get(name, {}).get("source")
        if src is None:
            raise Stop("TARGET_FILE_MISSING_" + name)
        live[name] = sha(src)
        if target and sha(src) == target:
            actions[name] = "already-identical"; continue
        new = insert(src, anchor, line, after, name)
        live[name + "_after"] = sha(new)
        if a.apply:
            if sha(src) != before:
                raise Stop("LIVE_NOT_EXPECTED_" + name)
            if sha(new) != target:
                raise Stop("PATCH_HASH_MISMATCH_" + name)
        actions[name] = "insert-line"; wanted[name] = new
    missing = [f for f in REQUIRED if f not in defined([wanted.get(f["name"], f.get("source", "")) for f in files] + [module])]
    if missing:
        raise Stop("MISSING_DEPENDENCY_" + ",".join(missing))
    return files, by, actions, wanted, live


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--script-id", required=True)
    ap.add_argument("--deployment-id", required=True)
    ap.add_argument("--commit", required=True)
    ap.add_argument("--expect-file", required=True)
    ap.add_argument("--expect-security-before", default="")
    ap.add_argument("--expect-security-after", default="")
    ap.add_argument("--expect-gateway-before", default="")
    ap.add_argument("--expect-gateway-after", default="")
    ap.add_argument("--backup", type=Path, required=True)
    ap.add_argument("--description", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    try:
        if a.script_id == PRODUCTION_SCRIPT_ID or a.deployment_id == PRODUCTION_DEPLOYMENT_ID:
            raise Stop("PRODUCTION_REFUSED")
        module = subprocess.run(["git", "show", a.commit + ":gas/NhUsQuotesV2.gs"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
        if sha(module) != a.expect_file:
            raise Stop("APPROVED_HASH_MISMATCH_NhUsQuotesV2")
        content = call("GET", a.script_id + "/content")
        files, by, actions, wanted, live = plan(content, module, a)
        dep = call("GET", a.script_id + "/deployments/" + a.deployment_id)
        if not any(e.get("entryPointType") == "WEB_APP" for e in dep.get("entryPoints", [])):
            raise Stop("NOT_A_WEB_APP_DEPLOYMENT")
        summary = {"actions": actions, "liveSha256": live, "deployment": a.deployment_id[:12] + "…",
                   "currentVersion": dep.get("deploymentConfig", {}).get("versionNumber")}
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
