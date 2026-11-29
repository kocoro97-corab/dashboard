# Unit A: recover an ordinary cohort blocked by a corrupt storage record

The ordinary sector cohort write protects newer reception watermarks and
individual newer inputs. A damaged record could still carry a conflicting
watermark after its checksummed wire became unreadable, so a fresh analysis
could display normally but fail to re-populate the reload cache every time.

Keep the normal one-transaction write path. On a conflicting watermark only,
check the prior wire's checksum outside the transaction, independently of time
to live. Equal bytes are an immediate intact case. If the wire is demonstrably
corrupt, write the already validated ordinary candidate only if a new
transaction still finds the same corrupt wire. Preserve intact wire, a
different concurrent write, or indeterminate integrity (such as digest
failure). A digest is an integrity check, not market provenance. This does
not read an old cohort as fresh, scrape providers, touch canonical history,
or republish an investment signal.

The packaged synthetic browser exercises native IndexedDB: unreadable record
plus future watermark, restored readable candidate, intact wire protection,
checksum failure fail-closed, and a concurrent tab update between digest and
write. It also repeats original checksum/evidence memo and quota checks.

Reproduce:
`python tests/browser_phase3_general_wire_memo.py --chromium /path/to/chromium`
