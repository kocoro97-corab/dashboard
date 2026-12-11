"""Apply the login race fix (3ed9b1f, Security only) over TEST v19 (4ab8fed). Same guards as the phase 2 tool."""
import sys
import apply_gas_session_phase2_test_gas as tool

tool.ALLOWED = {"Security": "tests/staging/Security.test-gas-v14-phase2.gs"}
tool.V14 = {"Security": "1282046348655648328defb7fbe02ccff0b04c0fc8e5ed93f274c48ce6e0fa9b"}
tool.APPROVED = {"Security": "f3337de11cc404edfa07a0caa3ad89788b66e1381d209f067dbfcc818901e215"}

if __name__ == "__main__":
    sys.exit(tool.main())
