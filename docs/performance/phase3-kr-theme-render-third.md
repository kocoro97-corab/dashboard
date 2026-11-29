# Phase 3 checkpoint 3: Korean day-theme presentation work
Baseline: f63e55dcce63fae73195aedc1056813271d80af4. This is an isolated candidate; no deployment.

The document-local calculation cache keys public theme records by immutable input object and generation. Fully verified live theme/symbol arrays are frozen only after assembly. Restored ordinary public day records already freeze normalized rows. Mutable or shallow-frozen rows are not eligible for cross-render reuse. A corrected live receipt creates fresh data references; previous accepted data remains in place when a refresh fails or is partial. No historical position rewards, safety thresholds, rank formula, tie ordering, permitted provider, session policy, or instrument coverage changed.

This removes repeated source ordering, breadth and trade-value aggregation, leader ordering, constituent filtering and symbol label scans from same-data view rebuilds. Candidate also reads the holdings snapshot once per ranked card drawn set, instead of once per card. The public calculation cache contains no account, holdings, token, watch state, or identifying diagnostics. A public constituent index includes source name precedence and matched themes in established rank order. Telemetry counts actual calculations and hits in memory and is cleared with existing logout cache reset. No new network call or cross-document prefetch.

## Exact comparison
A contribution-level oracle compared 100 synthetic generations with the prior formulas (ranking, breadth, turnover, trade-value leader order, source-name precedence, membership). The packaged Chromium fixture uses the real dev entry point with controlled public responses, never live API/real accounts. Eight unchanged Korean theme redraws gave baseline -> candidate: rank 16 -> 0, breadth 32 -> 0, leaders 16 -> 0, and constituent filters 152 -> 0. Both made zero market/relay requests during redraws. Card and overview text matched for unchanged data and the corrected constituent generation. Comparators counted entry to uncached prior operations and misses in the new memo, not elapsed render or network speed.

Separate packaged-browser regressions: Korean theme/industry day cache and partial recovery; US theme valid reload retained 31 -> 0 chart requests, zero comparison windows; stock/strategy durable reload remained zero matching chart requests plus zero technical formulas. Node and Python full suites retained. Real PC and Fold6 speed or provider measurements remain unverified; no percent reduction in elapsed time is claimed.

## Reproduction
- `node --test tests/*.test.cjs tests/*.test.js`
- `python -m unittest discover -s tests -p 'test_*.py'`
- `git worktree add --detach /tmp/myinvest-theme-base f63e55d`
- `python tests/browser_phase3_kr_theme_render_reuse.py --baseline-root /tmp/myinvest-theme-base --chromium <installed binary>`
- `python tests/browser_phase2_kr_day.py --chromium <installed binary>`
- `python tests/browser_phase2_screen_reuse.py --chromium <installed binary>`
- `python tests/browser_phase3_durable_indicators.py --chromium <installed binary>`
