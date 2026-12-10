"""The TEST GAS Security candidate is exactly v14 plus the phase 2 change set."""
import difflib
import hashlib
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIX = os.path.join(ROOT, 'tests', 'fixtures', 'session-phase2')
BASE = os.path.join(FIX, 'base-c4f3196-Security.gs.txt')
V14 = os.path.join(FIX, 'test-gas-v14-Security.gs.txt')
NEW = os.path.join(ROOT, 'gas', 'Security.gs')
CANDIDATE = os.path.join(ROOT, 'tests', 'staging', 'Security.test-gas-v14-phase2.gs')
TOOL = os.path.join(ROOT, 'tools', 'port_security_phase2_to_test_gas.py')


def read(path):
    with open(path, encoding='utf-8', newline='') as f:
        return f.read()


def changes(a, b):
    removed, added = [], []
    for line in difflib.ndiff(a.splitlines(), b.splitlines()):
        if line.startswith('- '):
            removed.append(line[2:])
        elif line.startswith('+ '):
            added.append(line[2:])
    return sorted(removed), sorted(added)


class PortTest(unittest.TestCase):
    def test_fixture_hashes(self):
        self.assertEqual(hashlib.sha256(read(BASE).encode()).hexdigest(), '47f37bb55263e3b1554047290b0c58e1c49969aace79f607ad5e5cfb20cc8dd1')
        self.assertEqual(hashlib.sha256(read(V14).encode()).hexdigest(), 'a9ab5c96d66b702aa6a2a39dd933cd9d30f68871bee3d8392eef7274033931f9')

    def test_tool_reproduces_committed_candidate(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, 'Security.gs')
            subprocess.run([sys.executable, '-I', TOOL, BASE, NEW, V14, out], check=True, capture_output=True)
            self.assertEqual(read(out), read(CANDIDATE))

    def test_candidate_changes_equal_repo_changes(self):
        self.assertEqual(changes(read(V14), read(CANDIDATE)), changes(read(BASE), read(NEW)))

    def test_only_pre_existing_differences_remain(self):
        self.assertEqual(changes(read(CANDIDATE), read(NEW)), changes(read(V14), read(BASE)))


if __name__ == '__main__':
    unittest.main()
