"""Apply the revoke double-failure candidate (Security only) to the isolated TEST GAS.

Same checks as apply_gas_session_phase2_test_gas.py (production refused, live hash must match the
expected base before any write, written content must match the candidate hash, full backup first,
default dry run). Base: TEST Security as applied in v15-v17 (phase 2). Target: this branch's file.
"""
import sys
import apply_gas_session_phase2_test_gas as tool

tool.ALLOWED = {"Security": "tests/staging/Security.test-gas-v14-phase2.gs"}
tool.V14 = {"Security": "089c4899763fbd382b3c17495ebb6796c13a50a066db1e47eacde186075d2e2c"}
tool.APPROVED = {"Security": "931d44a87b088e2f267d587188598a3ebee2ac7cf27fbcaaff283c6e9877016d"}

if __name__ == "__main__":
    sys.exit(tool.main())
