# Unit C: same-session account return

On a screen visit, confirmed external holdings and the associated catalog can
be reused within five minutes, strictly in the current document, authenticated
session and relay endpoint. Receipts are local completion times, not dates of
holdings or quotes. Manual page refresh bypasses reuse. Partial/failed ledger
reads do not replace known holdings or get a reusable receipt. Broker balance
continues on its separate daily/manual policy, and quotes on the existing
30-second policy. Leaving the account screen invalidates incomplete follow-on
requests; no background ledger polling was added.

A reused holdings/portfolio view leaves equal report nodes in place and
reprojects on a changed input. NH and external editor tabs do not compute
portfolio summaries to render their notes. External holdings/alias tables also
skip writes for unchanged output to preserve focus and inputs, and OCR mount
and close settings remain independent of the refresh policy.

Packaged Chromium A/B against 97108c6 verified a 65-second re-entry:
external ledger and catalog requests fell from two to zero; broker and quote
requests stayed at zero; holdings table nodes were preserved and displayed
values did not change. External records were fetched again when expired, and
manual page refresh still made one broker, one ledger, and one catalog request.
The existing resume path made no private requests within the same Korean date.
Same-day mobile resume and cross-date broker refresh have separate synthetic
coverage. Counts are synthetic, not a measurement on live NH or a Fold6 device.

```sh
node --test tests/account-context-reentry.test.cjs tests/account-special-report-render.test.cjs tests/external-quotes.test.cjs
python tests/browser_unit_c_account_reentry.py --chromium /path/to/chromium
```
