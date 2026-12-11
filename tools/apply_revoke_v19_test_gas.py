"""Apply revoke v19 (4ab8fed, Security only) over TEST v18 (bb262c3). Same guards as the phase 2 tool.
Users column F values are data in the sheet and are not touched by a code update."""
import sys
import apply_gas_session_phase2_test_gas as tool

tool.ALLOWED = {"Security": "tests/staging/Security.test-gas-v14-phase2.gs"}
tool.V14 = {"Security": "931d44a87b088e2f267d587188598a3ebee2ac7cf27fbcaaff283c6e9877016d"}
tool.APPROVED = {"Security": "1282046348655648328defb7fbe02ccff0b04c0fc8e5ed93f274c48ce6e0fa9b"}

if __name__ == "__main__":
    sys.exit(tool.main())
