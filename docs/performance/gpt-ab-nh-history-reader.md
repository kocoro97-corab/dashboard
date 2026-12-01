# GPT AB follow-up: NH bounded historical reader (unwired)

Base: Unit B d1967aa1cd75ebb94901c7e0c214e67c2e3466bc (extracted source; local Git metadata is not the upstream SHA).

This is a **new, isolated executable adapter**, not an activated API or a change to the production gateway. It uses the existing confirmed-history-plan-v1 end/count planner and an injected, trusted server-side read transport. It does not load from index.html. No live calls, credentials, new grants, broker account data, or canonical writes. Do not expose its contract or transport to arbitrary browser inputs.

Official public specification inspected 2026-11-27:
- https://www.nhplug.com/openapi-docs/krstock/openapi.json — `/krstock/quote/v1/period`, KRX equity, `edate`, `array_cnt`, day code `1`, core flag `Y`, Output_0 identity and Output_1 history. `out1_scale_change=2` requests single-share volume.
- https://www.nhplug.com/openapi-docs/gbstock/openapi.json — `/gbstock/quote/v1/period`, individual security, `end_dt`, `count`, day code `3`, `xtick=0001`, core flag `1`, Output_0 array identity and Output_1 historical rows. Index/FX uses another path and is excluded here.
- These particular historical endpoints are documented as live-only. The public schema does not establish the user's entitlement, actual response order, supported count, exact end-date inclusion, adjustment basis/revision proof or valid `maxavg=000` behavior. The chosen maxavg value and documented units require a verified contract; test flags are synthetic, not provider receipts. The local limit of 400 is a defensive cap, not an NH quota. The current planner further caps each date span at 31 calendar days and tasks at four. The initial adapter intentionally does not fetch continuation pages automatically; an incomplete/ambiguous result is held, not silently retried. A real transport must enforce a deadline, shared rate limit, authentication, and server-owned identity/contract/calendar evidence. The injected signal is cooperative; a transport that ignores it is not forcibly stopped.

## Behavior
- Exact missing trading dates only, no arbitrary URL, account ID, order or ticker alias.
- Typed finite positive OHLC; safe nonnegative integer volume; exact newest-first dates; identity/currency/market contract; no partial-window use.
- Identical complete history plan has zero calls. A successful query returns *observation-only*, never a canonical record or a revision attestation. Existing confirmed bars remain untouched. A failed later chunk withholds all rows; no hidden fallback or retry.
- A real Gateway integration must independently establish verified evidence and explicitly enable only the two narrow read routes in an authorized isolated environment. It must use the existing normalized OHLCV/revision policy for any future canonical commit; successful transport alone is insufficient. Do not splice into Yahoo history or treat an unchanged locally asserted revision as a provider proof.

## Verification
`node --test tests/nh-confirmed-history-reader-v1.test.cjs tests/confirmed-history-plan-v1.test.cjs tests/nh-request-boundary.test.cjs`
`node --test tests/*.test.cjs tests/*.test.js`
The tests use synthetic response objects and an injected fake reader; no actual NH requests. Production gateway allowlist, GAS, existing UI, accounts, storage and A-03/A-05 patch are unchanged. Separate GPT patch integration remains with 코로; this patch adds only new files, avoiding parallel changes to C. Next steps: real read route and capability validation with authorization; partial/continuation handling; independent source/basis/revision evidence; actual integration with confirmed history store; Korean session policy and long-term archive work.
