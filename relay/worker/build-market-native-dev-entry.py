#!/usr/bin/env python3
"""Stage review sources with verified KRX modules. No deployment or settings changes."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

KRX_HASH = "d0bc6c0ef5cd10bfc98c5b1b6446d0e1ff6a811c904791a3ffcc7b925cde4406"
ENTRY = "./krx-approved/myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs"
SOURCE = Path(__file__).resolve().parents[2]


def build(handoff, output):
    manifest = (handoff / "candidate-module-hashes.json").read_bytes()
    if hashlib.sha256(manifest).hexdigest() != KRX_HASH:
        raise ValueError("KRX_MANIFEST_MISMATCH")
    expected = json.loads(manifest)
    tree = handoff / "candidate-modules"
    names = {p.relative_to(tree).as_posix() for p in tree.rglob("*.mjs")}
    if len(expected) != 27 or names != set(expected):
        raise ValueError("KRX_MODULE_SET_MISMATCH")
    modules = {name: (tree / name).read_bytes() for name in expected}
    if any(hashlib.sha256(data).hexdigest() != expected[name] for name, data in modules.items()):
        raise ValueError("KRX_MODULE_HASH_MISMATCH")
    output.mkdir(parents=True, exist_ok=False)
    for name, data in modules.items():
        target = output / "krx-approved" / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    # Compile the exact existing saved bridge and the explicitly allowlisted
    # ordinary closure into ES modules using the same Worker SHA-256 contract.
    spec = importlib.util.spec_from_file_location(
        "build_saved", SOURCE / "tools/build_market_saved_worker_bridge.py")
    compiler = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(compiler)
    relay = output / "relay/worker"
    relay.mkdir(parents=True)
    manifest = json.loads((SOURCE / "relay/worker/review-integration-manifest.json").read_text())
    saved = compiler.bundle().encode("utf-8")
    if hashlib.sha256(saved).hexdigest() != manifest["reviewSavedBridgeBundleSha256"]:
        raise ValueError("APPROVED_SAVED_BRIDGE_PIN_MISMATCH")
    policy = (SOURCE / "relay/worker/policy.json").read_bytes()
    if hashlib.sha256(policy).hexdigest() != manifest["approvedPolicySha256"]:
        raise ValueError("APPROVED_POLICY_PIN_MISMATCH")
    # Pin the canonical bundle unchanged. Its transitive analysis code uses
    # only Buffer.byteLength; provide a scoped UTF-8 equivalent in the staged
    # module, without modifying the approved bundle or any Worker globals.
    scoped_buffer = (
        b"const Buffer=Object.freeze({byteLength(value){"
        b"if(typeof value!=='string')throw TypeError('UTF8_STRING_REQUIRED');"
        b"return new TextEncoder().encode(value).byteLength;}});\n"
    )
    (relay / "market-saved-d1-bridge.staged.mjs").write_bytes(scoped_buffer + saved)
    (relay / "market-index-ordinary-plan.staged.mjs").write_text(
        compiler.bundle(entry=compiler.ORDINARY_ENTRY), encoding="utf-8")
    (relay / "policy.staged.mjs").write_text(
        "export default " + json.dumps(json.loads(policy), separators=(",", ":")) + ";\n",
        encoding="utf-8")
    def stage(name, substitutions=None):
        source = (SOURCE / name).read_text(encoding="utf-8")
        for old, new in (substitutions or {}).items():
            if source.count(old) != 1:
                raise ValueError("UNEXPECTED_STAGE_IMPORT: " + name)
            source = source.replace(old, new)
        target = output / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(source, encoding="utf-8")
    stage("relay/worker/market-native-dev-entry.mjs", {
        "./market-saved-d1-bridge.cjs": "./market-saved-d1-bridge.staged.mjs"})
    stage("relay/worker/market-saved-review-worker.mjs", {
        "./market-saved-d1-bridge.cjs": "./market-saved-d1-bridge.staged.mjs",
        "'./policy.json' with {type:'json'}": "'./policy.staged.mjs'"})
    stage("relay/worker/market-saved-host.mjs")
    stage("relay/worker/saved-d1-sha256.mjs")
    stage("offline/market-runtime-link/index-cron-host.mjs", {
        "../../relay/worker/market-index-ordinary-plan.cjs":
        "../../relay/worker/market-index-ordinary-plan.staged.mjs"})
    for name in ("market-cron-resource-overlay", "collection-cadence-v1",
                 "cf-free-usage-snapshot", "query-meter", "shared-state", "sha256"):
        stage("offline/market-cron-review/" + name + ".mjs")
    (output / "market-native-dev.mjs").write_text(
        f'import krx from {json.dumps(ENTRY)};\nexport * from {json.dumps(ENTRY)};\n'
        'import {composeNativeMarketDevEntry} from "./relay/worker/market-native-dev-entry.mjs";\n'
        'export function withExistingDevelopmentPorts(ordinaryPorts){\n'
        ' return composeNativeMarketDevEntry(krx,{enableSavedRead:true,ordinaryPorts,reportUnlinkedOrdinary:true});\n}\n'
        '// Saved route stays disabled unless the existing explicitly approved env flag is true.\n'
        'export default withExistingDevelopmentPorts();\n', encoding="utf-8")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("handoff", type=Path)
    p.add_argument("output", type=Path)
    args = p.parse_args()
    build(args.handoff, args.output)
    print("STAGED_REVIEW_ONLY", KRX_HASH, 27)
