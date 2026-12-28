"""Build a public KRX-listed stock/ETF snapshot from KIS's official distribution.

Format references: koreainvestment/open-trading-api/stocks_info/kis_*_code_mst.py.
TLS verification stays enabled. No keys or account information are needed.
"""
import argparse
import datetime
import hashlib
import io
import json
from pathlib import Path
import re
import urllib.request
import zipfile

SOURCES = {"KOSPI": ("kospi_code.mst", 228), "KOSDAQ": ("kosdaq_code.mst", 222)}
MAX_DROP = 0.05


def parse_archive(data, market):
    filename, tail = SOURCES[market]
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        info = archive.getinfo(filename)
        if info.file_size > 10_000_000:
            raise ValueError("Master archive is unexpectedly large")
        text = archive.read(filename).decode("cp949")
    rows = []
    for line in text.splitlines(keepends=True):
        if len(line) < tail + 22:
            raise ValueError("Master format changed")
        prefix, suffix = line[:-tail], line[-tail:]
        code, isin, name = prefix[:9].strip(), prefix[9:21].strip(), prefix[21:].strip()
        group = suffix[:2]
        if group not in ("ST", "EF") or not re.fullmatch(r"[A-Z0-9]{6}", code):
            continue  # No truncation or conversion of ETNs, warrants, or malformed codes.
        if not re.fullmatch(r"KR[A-Z0-9]{10}", isin) or not name:
            raise ValueError("Invalid master identity")
        rows.append({"code": code, "name": name, "market": market, "type": "ETF" if group == "EF" else "STOCK"})
    return rows


def build(archives, fetched_at=None):
    rows, sources = [], []
    for market, data in archives.items():
        filename = SOURCES[market][0]
        rows.extend(parse_archive(data, market))
        sources.append({"url": "https://new.real.download.dws.co.kr/common/master/" + filename + ".zip", "sha256": hashlib.sha256(data).hexdigest()})
    if len({r["code"] for r in rows}) != len(rows):
        raise ValueError("Duplicate master code")
    if not any(r["type"] == "ETF" for r in rows) or not any(r["market"] == "KOSDAQ" for r in rows):
        raise ValueError("Incomplete stock/ETF coverage")
    return {"schema": 1, "source": {"provider": "한국투자증권 공식 배포 KRX 상장종목 마스터", "upstream": "KRX-listed securities; KIS distribution, not a direct KRX API response", "fetchedAt": fetched_at or datetime.datetime.now(datetime.timezone.utc).isoformat(), "archives": sources}, "instruments": sorted(rows, key=lambda r: r["code"])}


def group_counts(document):
    counts = {}
    for row in document["instruments"]:
        key = (row["market"], row["type"])
        counts[key] = counts.get(key, 0) + 1
    return counts


def check_against_previous(previous, result):
    """Reject a refresh that lost listings, so the caller keeps the previous file.

    Weekly delistings are a handful of codes. A group shrinking by more than
    MAX_DROP, or that many known codes vanishing, means a truncated or wrong file.
    """
    before, after = group_counts(previous), group_counts(result)
    for key, count in sorted(before.items()):
        if after.get(key, 0) < count * (1 - MAX_DROP):
            raise ValueError("종목 수가 크게 줄어 기존 목록을 지킵니다: %s %s %d → %d" % (*key, count, after.get(key, 0)))
    old = {row["code"] for row in previous["instruments"]}
    new = {row["code"] for row in result["instruments"]}
    if len(old - new) > len(old) * MAX_DROP:
        raise ValueError("사라진 종목이 너무 많아 기존 목록을 지킵니다: %d개" % len(old - new))
    then = datetime.datetime.fromisoformat(previous["source"]["fetchedAt"].replace("Z", "+00:00"))
    now = datetime.datetime.fromisoformat(result["source"]["fetchedAt"].replace("Z", "+00:00"))
    if now < then:
        raise ValueError("받은 시각이 기존 목록보다 앞서 기존 목록을 지킵니다")
    return {"added": sorted(new - old), "removed": sorted(old - new)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--archive-dir", type=Path)
    parser.add_argument("--output", type=Path, default=Path("data/krx-instruments.json"))
    parser.add_argument("--previous", type=Path, help="비교할 기존 목록(기본: --output 자리에 있는 파일). 지정했는데 없으면 실패")
    args = parser.parse_args()
    archives = {}
    for market, (filename, _) in SOURCES.items():
        if args.archive_dir:
            archives[market] = (args.archive_dir / (filename + ".zip")).read_bytes()
        else:
            with urllib.request.urlopen("https://new.real.download.dws.co.kr/common/master/" + filename + ".zip", timeout=30) as response:
                archives[market] = response.read(5_000_000)
    result = build(archives)
    if len(result["instruments"]) < 2500:
        raise ValueError("Master download is incomplete; previous snapshot retained")
    previous = args.previous or (args.output if args.output.exists() else None)
    if previous:
        change = check_against_previous(json.loads(previous.read_text(encoding="utf-8")), result)
        print("새로 들어온 종목 %d개, 빠진 종목 %d개" % (len(change["added"]), len(change["removed"])))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.output.with_suffix(".tmp")
    temporary.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(args.output)
    print("Verified stock/ETF master rows:", len(result["instruments"]))


if __name__ == "__main__":
    main()
