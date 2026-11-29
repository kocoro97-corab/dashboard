"""Local multi-process publishing rehearsals; no GitHub or provider client."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from dev_multiprocess_publish_rehearsal import (
    CALENDAR, CRASH_AFTER, CRASH_BEFORE, REFERENCES, ROOT, STALE, Preview,
    build_release, owned_update, references_time, rehearse, unique_document,
)


class DevMultiprocessRehearsalTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_competing_writers_interruption_retry_and_safe_rollback(self):
        # Source data and HTML are read from snapshots of the same working tree,
        # but distinct synthetic SHAs exercise revision cache-busting/markers.
        result = rehearse(self.root, ROOT, 'a' * 40, ROOT, 'b' * 40)
        self.assertEqual(result['status'], 'PASS')
        self.assertEqual(result['generations'], [0, 2, 3, 4])
        self.assertEqual(sorted(result['concurrentExitCodes'].values()), [0, STALE])
        self.assertEqual(result['staleFrontendExitCode'], STALE)
        self.assertEqual(result['interruptedBeforeExitCode'], CRASH_BEFORE)
        self.assertEqual(result['interruptedAfterExitCode'], CRASH_AFTER)
        self.assertEqual(result['replayExitCode'], STALE)
        self.assertTrue(result['calendarAndReferenceRetained'])
        second_race = result['frontendRefreshRace']
        self.assertEqual(sorted(second_race['exitCodes'].values()), [0, STALE])
        self.assertEqual(second_race['exitCodes'][second_race['winner']], 0)
        self.assertEqual(second_race['finalGeneration'], 6)
        self.assertTrue(second_race['frontendAndReferenceRetained'])
        self.assertEqual(result['recovered']['revision'], 'a' * 40)
        self.assertNotEqual(result['recovered']['manifest'], result['previous']['manifest'])
        self.assertFalse(result['remoteChanges'])
        self.assertFalse(result['deployPerformed'])
        self.assertEqual(result['externalProviderCalls'], 0)

    def test_reference_files_with_different_refresh_times_reject_as_a_pair(self):
        for rel in REFERENCES:
            dest = self.root / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes((ROOT / rel).read_bytes())
        theme = self.root / REFERENCES[1]
        doc = unique_document(theme)
        doc['retrievedAt'] = '2030-01-01T00:00:00Z'
        theme.write_text(json.dumps(doc), encoding='utf-8')
        with self.assertRaisesRegex(RuntimeError, 'PUBLIC_REFERENCE_PAIR_INCONSISTENT'):
            references_time(self.root)

    def test_public_calendar_domain_cannot_change_reference_or_frontend(self):
        preview = Preview(self.root)
        start = build_release(preview, 'initial', ROOT, 'a' * 40)
        preview.initialize(start)
        before = preview.current()
        with self.assertRaisesRegex(RuntimeError, 'DOMAIN_WRITE_OUTSIDE_ALLOWLIST'):
            owned_update(preview, before, 'unauthorized', {REFERENCES[0]: {}}, CALENDAR)
        self.assertEqual(preview.current(), before)

    def test_damaged_staged_payload_cannot_advance_public_ref(self):
        preview = Preview(self.root)
        start = build_release(preview, 'initial', ROOT, 'a' * 40)
        preview.initialize(start)
        before = preview.current()
        candidate = build_release(preview, 'candidate', ROOT, 'b' * 40)
        (preview.path(candidate) / 'index.html').write_text('partial copy', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'ARTIFACT_CONTENT_MISMATCH'):
            preview.advance(before, candidate)
        self.assertEqual(preview.current(), before)
