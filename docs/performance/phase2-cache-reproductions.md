# Phase 2 local baseline reproductions

This is a browser baseline of two known defects, not a passing test for the proposed fixes. The test exercises the packaged dashboard and a loopback synthetic Worker with no real data calls. Reproduction at desktop-container Chromium 158.0.8127.0 / width 344 px, no inference about Fold6 elapsed time. Base runtime unchanged from the approved Phase 2 worktree at `2fb66d3`.

```sh
python tests/browser_phase2_cache_findings.py --chromium /path/to/chromium
```

| Scenario | Observed baseline | Accept when integrating |
| --- | --- | --- |
| Korea industry, ordinary 20→5 then 5→20 | Initial membership read 1; 20→5 membership +1 and chart +0; 5→20 membership +0; five-day return matches fixture closes. | 20→5 membership +0 only with the same still-valid completed membership/ranking input; identical values and coverage. Manual refresh, expiry, changed scope, invalid response and logout must not reuse. |
| US industry, one unavailable ETF with the other 10 valid, same page revisited after source recovers | Terminal timing says partial; initial 10 rows; revisit keeps 10 but requests zero missing-ETF inputs. Explicit refresh on restored fixture reaches 11. | Keep all 10 valid rows on revisit, call only the recovered input (no 10 successful series repetition or benchmark re-read while its proof matches), show 11 only once reacquired and validated. If retry fails, leave those 10 visible with explicit status and prevent unqualified ranks/strategy promotion. |

## Integration traps to test independently

- The industry reader's WeakMap uses context object identity; the analytics page constructs a new wrapper per run for cancellation. The shell owns a stable AppContext for its lifetime, including logout; blindly rekeying on shell context alone risks cross-session reuse. A completed-only cache can use an opaque session generation (not a credential), verified source/group and market/session scope; drop it on logout and forced refresh, and fence late completions. A selection's aborted request must never publish into another generation. Do not bind completed cache eligibility to a later abort of one former caller.
- Industry member payload also carries turnover/order and quote observations used by the selected sample, not just symbol membership. Reuse must be limited to the same verified scope and approved freshness. If the necessary turnover/status is unknown, refresh rather than assume unchanged rank. This separate fix must not relax the 160 ms uncached burst debounce or alter the sample rule.
- Interim partial and terminal partial are different. The present completed cache object lacks the flag the existing guard uses to detect a partial; adding the flag alone risks an indefinite “loading” UI or full retry. Plan the missing dependencies from an explicit terminal state, preserve correct rows, and keep the existing workflow/coverage gates. Recheck logout, manual refresh during retry, late result, hard benchmark failure and partial→ready separately.
- This does not address the distinct US theme document-reload 31-call baseline. It does not modify the Phase 1 independent review candidate or any runtime/deployments.
