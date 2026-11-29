# Unit C: independent NH holding quote path

Target: the existing NH general-account holdings table, without changing the
broker-reported evaluation amount, P/L, return, or portfolio totals. No relay,
GAS, permissions, storage, order, or provider contract changes.

- The existing manual balance action still requests the entire supported broker
  balance explicitly. Completed same-session balances are reusable within the
  KST day; a partial result is not marked as a reusable complete balance.
- The separate domestic quote action works on the previously loaded snapshot and
  sends only deduplicated, KRX master-verified six-character stock/ETF codes.
  It may reuse a fresh domestic balance price or the shared NH quote observation
  for less than 30 seconds. No independent foreign quote capability is assumed.
- General and external accounts join overlapping in-flight quote codes; the
  existing 40-code limit and serial quote batches are preserved. Malformed,
  missing, expired, mismatched, and late previous-session observations are not
  displayed as separate current values. Quote cache storage is memory-only and
  scoped to the login/endpoint; no balance or valuation is written back.
- Separate quotes are labelled beneath the broker's balance price, expire from
  the DOM, and update only those slots rather than rebuilding the holdings
  table. Failed independent quote requests leave broker-reported cells intact.
- Quote observations lacking independent provider time use local receipt only
  for the short reuse window; this does not establish market-time freshness.

Verification: focused Node checks for duplicate codes, late session responses
and KST rollover; packaged Chromium with the synthetic Worker and synthetic GAS
at 344px and 1440px CSS widths. Fresh balance-price reuse was 0 quote requests.
After expiration, checking the same domestic symbol across two general balances
and an ISA generated one quote request and zero balance reads; an explicit
balance request generated one balance read and zero quote requests. All four rows'
valuation cells remained identical. A same-code conflicting label and the
foreign USD row did not display a domestic quote. These are synthetic request
and DOM counts, not live NH, PC, or Fold6 speed measurements.

Reproduce:
```sh
node --test tests/external-quotes.test.cjs tests/query_preview_account-priority.test.cjs
python tests/browser_unit_c_nh_quote_lane.py --chromium /path/to/chromium
```

Remaining: independent overseas quotes require a verified existing overseas
quote contract and correct identity/currency; mobile automatic refresh policy,
menu return and rendering optimizations remain separately tracked.
