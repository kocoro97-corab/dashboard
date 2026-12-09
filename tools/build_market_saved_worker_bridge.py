"""Build the saved read-only bridge as one Worker-compatible module.

Only the reachable relative CommonJS files and the existing SHA-256 contract
are allowed. The output is for integration into the existing dev Worker,
not a deployment, configuration change, or alternative entry point.
"""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENTRY = 'relay/worker/market-saved-d1-bridge.cjs'
ORDINARY_ENTRY = 'relay/worker/market-index-ordinary-plan.cjs'
ORDINARY_RELAY_FILES = frozenset({
    'relay/worker/market-index-dev-projection.cjs',
    'relay/worker/market-index-d1-project.cjs',
})
DEP = re.compile(r"""\brequire\((['"])([^'"\n]+)\1\)""")
EXACT_CRYPTO = 'node:crypto'

def bundle(root=ROOT, *, entry=ENTRY):
    if entry not in (ENTRY, ORDINARY_ENTRY):
        raise ValueError('unexpected bridge entry')
    sources = {}
    def visit(key):
        if key in sources:
            return
        source = (root / key).read_text(encoding='utf-8')
        sources[key] = None
        def substitute(match):
            spec = match[2]
            if spec == EXACT_CRYPTO:
                return '__crypto'
            if not spec.startswith('.') or not spec.endswith(('.cjs','.js')):
                raise ValueError('non-portable dependency: ' + spec)
            dep = (root / key).parent.joinpath(spec).resolve().relative_to(root).as_posix()
            if not dep.startswith(('server/','js/')) and not (
                    entry == ORDINARY_ENTRY and dep in ORDINARY_RELAY_FILES
            ):
                raise ValueError('unexpected dependency root')
            visit(dep)
            return '__load(' + json.dumps(dep) + ')'
        code = DEP.sub(substitute, source)
        if re.search(r'\brequire\s*\(', code):
            raise ValueError('unresolved require: ' + key)
        sources[key] = code
    visit(entry)
    parts = ["""import {sha256} from './saved-d1-sha256.mjs';
const __crypto=Object.freeze({createHash(algo){
 if(algo!=='sha256')throw Error('HASH_ALGORITHM');
 return {update(x){if(typeof x!=='string')throw Error('HASH_INPUT');return {digest(fmt){
  if(fmt!=='hex')throw Error('HASH_FORMAT');return sha256(x);
 }}}};
}});
const __modules=Object.create(null),__cache=Object.create(null);
function __load(k){
 if(!Object.hasOwn(__cache,k)){const m={exports:{}};__cache[k]=m;__modules[k](m);}
 return __cache[k].exports;
}"""]
    for key, code in sorted(sources.items()):
        parts.append('__modules[' + json.dumps(key) + ']=function(module){\n' + code + '\n};')
    parts.append('export default __load(' + json.dumps(entry) + ');')
    return '\n'.join(parts)+'\n'

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    args.output.write_text(bundle(),encoding='utf-8')
