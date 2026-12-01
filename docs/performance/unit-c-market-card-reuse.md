# Unit C: Home and Global Market card rendering

Home's main and supporting card lists retain keyed DOM nodes. A new price,
percentage, source, receipt time, or freshness status updates the affected
fields without removing other cards. Market regime and assets render when
their visible text changes. The default ordering, home-only preferences,
and KST region changes still use the existing policies.

Global Market retains focused card buttons and the existing reference TICK
frame across unchanged lane notifications. The frame is only a reference;
the independently verified numeric TICK path still switches back to reference
on expiration. Receipt expiry and an actual refresh failure have separate
detail reasons. Visual clock repaint adds no network refresh except the
existing automatic market switch. The hidden legacy card list skips
byte-identical markup writes.

Packaged Chromium paired test at 344 CSS pixels against 1044a51:
- Eight identical refresh signals: observed DOM mutations 80→0 on Home
  and 96→0 on Global Market, counting each displayed group plus the hidden
  legacy card list.
- A changed KOSPI quote: 10→2 and 12→3 mutations, respectively, including
  the hidden legacy card list. Other quote card nodes and market keyboard
  focus stayed in place. Old data and refresh failure remain explicit.
- The isolated render probe triggered zero network requests in either build.

These are synthetic browser DOM counts, not live latency or Fold6 metrics.
No data provider policy, endpoint, relay, GAS, order API or deployment changed.

```sh
python tests/browser_unit_c_market_card_reuse.py --chromium /path/to/chromium
```
