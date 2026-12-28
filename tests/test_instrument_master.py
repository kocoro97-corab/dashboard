import importlib.util
import contextlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock
import zipfile

spec = importlib.util.spec_from_file_location("master_builder", Path(__file__).resolve().parents[1] / "tools/update_instrument_master.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def archive(market, rows):
    filename, tail = module.SOURCES[market]
    text = "".join(code.ljust(9) + "KR7035720002" + name.ljust(40) + group + "0" * (tail - 3) + "\n" for code, name, group in rows)
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as output:
        output.writestr(filename, text.encode("cp949"))
    return data.getvalue()


class MasterTests(unittest.TestCase):
    def test_stock_and_etf_identity_and_provenance(self):
        data = module.build({"KOSPI": archive("KOSPI", [("000001", "Synthetic ETF", "EF")]),
                             "KOSDAQ": archive("KOSDAQ", [("000002", "Synthetic stock", "ST")])}, "fixture timestamp")
        self.assertEqual([row["type"] for row in data["instruments"]], ["ETF", "STOCK"])
        self.assertEqual(data["source"]["fetchedAt"], "fixture timestamp")
        self.assertTrue(all(len(source["sha256"]) == 64 for source in data["source"]["archives"]))

    def test_etns_and_malformed_codes_are_not_misclassified_or_truncated(self):
        rows = module.parse_archive(archive("KOSPI", [("000001", "Synthetic ETF", "EF"), ("000002", "Synthetic ETN", "EN"), ("000A01", "Alphanumeric", "ST"), ("12345", "Short invalid", "ST")]), "KOSPI")
        self.assertEqual([row["code"] for row in rows], ["000001", "000A01"])

    def test_incomplete_or_conflicting_download_is_rejected(self):
        with self.assertRaises(ValueError):
            module.build({"KOSPI": archive("KOSPI", [("000001", "Stock only", "ST")])})
        with self.assertRaises(ValueError):
            module.build({"KOSPI": archive("KOSPI", [("000001", "ETF", "EF")]), "KOSDAQ": archive("KOSDAQ", [("000001", "Conflicting", "ST")])})


def listing(stocks, etfs, at="2026-12-10T00:00:00+00:00", first=0):
    rows = [{"code": "%06d" % (first + i), "market": "KOSPI", "type": "STOCK"} for i in range(stocks)]
    rows += [{"code": "%06d" % (500000 + i), "market": "KOSPI", "type": "ETF"} for i in range(etfs)]
    return {"source": {"fetchedAt": at}, "instruments": rows}


class RefreshGuardTests(unittest.TestCase):
    """새로 받은 목록이 비었거나 크게 줄면 기존 목록을 지킨다."""
    LATER = "2026-12-28T00:00:00+00:00"

    def test_a_shrunk_group_is_rejected_even_when_the_total_barely_moves(self):
        before = listing(2000, 100)
        for after in (listing(1800, 100, self.LATER), listing(2000, 90, self.LATER), listing(2000, 0, self.LATER), listing(0, 0, self.LATER)):
            with self.assertRaisesRegex(ValueError, "기존 목록을 지킵니다"):
                module.check_against_previous(before, after)

    def test_same_count_with_swapped_codes_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "사라진 종목이 너무 많아"):
            module.check_against_previous(listing(2000, 100), listing(2000, 100, self.LATER, first=300))

    def test_older_download_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "받은 시각"):
            module.check_against_previous(listing(2000, 100, self.LATER), listing(2000, 100))

    def test_ordinary_change_reports_added_and_removed(self):
        change = module.check_against_previous(listing(2000, 100), listing(2003, 100, self.LATER, first=2))
        self.assertEqual(change, {"added": ["002000", "002001", "002002", "002003", "002004"], "removed": ["000000", "000001"]})

    def run_main(self, folder, stocks, *extra):
        for market, base in (("KOSPI", 100000), ("KOSDAQ", 300000)):
            rows = [("%06d" % (base + i), "Synthetic %d" % i, "ST") for i in range(stocks)]
            rows += [("%06d" % (base + 90000 + i), "Synthetic ETF %d" % i, "EF") for i in range(40)]
            (folder / (module.SOURCES[market][0] + ".zip")).write_bytes(archive(market, rows))
        output = folder / "list.json"
        with mock.patch.object(sys, "argv", ["x", "--archive-dir", str(folder), "--output", str(output), *extra]), contextlib.redirect_stdout(io.StringIO()):
            module.main()
        return output

    def test_main_keeps_the_existing_file_when_the_new_one_is_rejected(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            output = self.run_main(folder, 1500)
            kept = output.read_bytes()
            with self.assertRaisesRegex(ValueError, "기존 목록을 지킵니다"):
                self.run_main(folder, 1300)
            with self.assertRaises(ValueError):
                self.run_main(folder, 10)
            self.assertEqual(output.read_bytes(), kept)
            self.run_main(folder, 1501)
            self.assertEqual(len(json.loads(output.read_text(encoding="utf-8"))["instruments"]), 3082)

    def test_a_named_previous_file_that_is_missing_stops_the_refresh(self):
        with tempfile.TemporaryDirectory() as name:
            with self.assertRaises(FileNotFoundError):
                self.run_main(Path(name), 1500, "--previous", str(Path(name) / "none.json"))
            self.assertFalse((Path(name) / "list.json").exists())


if __name__ == "__main__":
    unittest.main()
