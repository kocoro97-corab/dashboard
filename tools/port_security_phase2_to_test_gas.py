#!/usr/bin/env python3
"""Port the phase 2 Security.gs change set onto the TEST GAS Security file (v14).

The TEST GAS runs an older Security.gs than the repository (no sessionInfo
briefing fields, no privateMorningBriefing route). Uploading the repository file
would bring those unrelated changes along, so this tool applies only the line
changes between the approved base (c4f3196) and the candidate gas/Security.gs.

Every changed block must be found exactly once in the target, otherwise the tool
stops. Output is deterministic; tests/test_phase2_test_gas_port.py pins it.

Usage:
  port_security_phase2_to_test_gas.py BASE NEW TARGET OUT
"""
import difflib
import hashlib
import sys


def lines(path):
    with open(path, encoding='utf-8', newline='') as f:
        return f.read().splitlines(keepends=True)


def find_unique(haystack, block):
    hits = [i for i in range(len(haystack) - len(block) + 1) if haystack[i:i + len(block)] == block]
    if len(hits) != 1:
        raise SystemExit('PORT_ANCHOR_NOT_UNIQUE %d: %r' % (len(hits), ''.join(block)[:80]))
    return hits[0]


def port(base, new, target):
    edits = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, base, new, autojunk=False).get_opcodes():
        if tag == 'equal':
            continue
        if i2 > i1:
            at = find_unique(target, base[i1:i2])
            edits.append((at, at + (i2 - i1), new[j1:j2]))
        else:
            if i1 == 0:
                raise SystemExit('PORT_INSERT_AT_START')
            at = find_unique(target, [base[i1 - 1]]) + 1
            edits.append((at, at, new[j1:j2]))
    edits.sort()
    for a, b in zip(edits, edits[1:]):
        if a[1] > b[0]:
            raise SystemExit('PORT_OVERLAP')
    out = list(target)
    for start, end, repl in reversed(edits):
        out[start:end] = repl
    return out, len(edits)


def main(argv):
    if len(argv) != 5:
        raise SystemExit(__doc__)
    out, count = port(lines(argv[1]), lines(argv[2]), lines(argv[3]))
    data = ''.join(out).encode('utf-8')
    with open(argv[4], 'wb') as f:
        f.write(data)
    print('PORTED edits=%d sha256=%s' % (count, hashlib.sha256(data).hexdigest()))


if __name__ == '__main__':
    main(sys.argv)
