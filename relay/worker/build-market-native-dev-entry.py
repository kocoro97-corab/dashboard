#!/usr/bin/env python3
"""Stage review sources with verified KRX modules. No deployment or settings changes."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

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
    # Stage tracked source families for the existing transitive CJS graph only.
    for name in ("sector-insights.js", "integrated-strategy-engine.js", "work-personal-news.js"):
        (output / "js").mkdir(exist_ok=True)
        shutil.copyfile(SOURCE / "js" / name, output / "js" / name)
    for name, pattern in (("relay/worker", "*.cjs"), ("relay/worker", "*.mjs"),
                          ("server", "*.cjs"), ("offline/market-cron-review", "*.mjs"),
                          ("offline/market-runtime-link", "index-cron-host.mjs")):
        for src in (SOURCE / name).glob(pattern):
            if src.name.endswith(".test.mjs"):
                continue
            target = output / name / src.name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, target)
    shutil.copyfile(SOURCE / "relay/worker/policy.json", output / "relay/worker/policy.json")
    (output / "market-native-dev.mjs").write_text(
        f'import krx from {json.dumps(ENTRY)};\nexport * from {json.dumps(ENTRY)};\n'
        'import {composeNativeMarketDevEntry} from "./relay/worker/market-native-dev-entry.mjs";\n'
        'export function withExistingDevelopmentPorts(ordinaryPorts){\n'
        ' return composeNativeMarketDevEntry(krx,{enableSavedRead:true,ordinaryPorts});\n}\n'
        '// Saved route stays disabled unless the existing explicitly approved env flag is true.\n'
        'export default withExistingDevelopmentPorts();\n', encoding="utf-8")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("handoff", type=Path)
    p.add_argument("output", type=Path)
    args = p.parse_args()
    build(args.handoff, args.output)
    print("STAGED_REVIEW_ONLY", KRX_HASH, 27)
