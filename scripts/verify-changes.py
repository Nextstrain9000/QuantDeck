"""Independently rank the four observed and crossed panels of QD-CHANGE-01.

Uses Python 3.10+ standard library only. Reads a saved comparison and the
two frozen result packets, not the JS implementation or future price outcomes.
"""
import argparse
import gzip
import json
import re
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from pathlib import Path

if not __debug__:
    raise SystemExit("Run without -O so verification assertions are enabled.")

root = Path(__file__).resolve().parents[1]
cli = argparse.ArgumentParser()
cli.add_argument("comparison", type=Path)
cli.add_argument("--dir", type=Path, default=root / "data/lab-v1")
args = cli.parse_args()
report = json.loads(args.comparison.read_bytes())
assert report["id"] == "QD-CHANGE-01"


def load(key):
    run = report[key]["run"]
    assert re.fullmatch("[0-9a-f]{64}", run)
    source = args.dir / "runs" / run / "results.json.gz"
    if not source.exists():
        folder = root / "server/lab"
        name = next((s for s in ("reference","previous")
                     if json.loads((folder / f"{s}-check.json").read_bytes())["run"] == run), None)
        if not name:
            raise SystemExit(f"Missing archive for {run}")
        source = folder / f"{name}.json.gz"
    with gzip.open(source, "rt", encoding="utf-8") as data:
        packet = json.load(data)
    assert packet["summary"]["run"] == run
    assert packet["summary"]["protocol"]["id"] == "QD-QVM-01"
    return packet


def index(rows):
    records = {r["symbol"]: r for r in rows}
    assert len(records) == len(rows) == 300
    return records


def position(ordered, value):
    if len(ordered) == 1:
        return .5
    a = bisect_left(ordered, value)
    b = bisect_right(ordered, value)
    return (a + b - 1) / (2 * (len(ordered) - 1))


def calculate(observation):
    data = {code: v for code, v in observation.items() if not v.get("block") and not v.get("veto")}
    inputs = {}
    for code, r in data.items():
        inputs[code] = (r["profitability"], r.get("conversion"), r["momentum"], 1/r["pe"], -r["downside"])
    scores = {s: [] for s in data}
    for k in range(5):
        peers = defaultdict(list)
        for code, values in inputs.items():
            if values[k] is not None:
                peers[data[code]["group"]].append(values[k])
        market = sorted(v for p in peers.values() for v in p)
        for seq in peers.values():
            seq.sort()
        for code, values in inputs.items():
            value = values[k]
            if value is None:
                assert k == 1 and data[code]["cashNeutral"]
                scores[code].append(.5)
                continue
            pool = peers[data[code]["group"]]
            rank = position(market, value)
            if len(pool) >= 8:
                rank = .5 * (rank + position(pool, value))
            scores[code].append(rank)
    total = {s: (.4 * (2*a+b)/3 + .3*c + .2*d + .1*e)*100 for s, (a,b,c,d,e) in scores.items()}
    filled = Counter()
    ranking = {}
    for n, code in enumerate(sorted(total, key=lambda s: (-total[s], s)), start=1):
        group = data[code]["group"]
        chosen = sum(filled.values()) < 20 and filled[group] < 4
        if chosen:
            filled[group] += 1
        ranking[code] = (total[code], n, chosen)
    return ranking


def check(expected, actual):
    assert expected["selected"] == actual[2]
    assert expected["rank"] == actual[1], (expected, actual)
    assert abs(expected["score"] - actual[0]) <= 5.1e-6, (expected, actual)


left, right = load("from"), load("to")
assert report["after"] == right["summary"]["asOf"]
if report["mode"] == "month":
    assert report["from"]["run"] == report["to"]["run"]
    assert report["before"] == max(d for d in left["cases"] if d < report["after"])
    assert report["history"] is None
else:
    assert report["before"] == left["summary"]["asOf"]
    assert report["from"]["run"] != report["to"]["run"]
    assert report["history"]["sharedSignals"] == len(set(left["cases"]) & set(right["cases"]))
a = index(left["cases"][report["before"]]["rows"])
d = index(right["cases"][report["after"]]["rows"])
start, end = calculate(a), calculate(d)
symbols = {r["symbol"] for r in report["rows"]}
assert symbols == a.keys() | d.keys()
assert len(symbols) == len(report["rows"])
assert report["reproducible"], "Ranking did not reproduce; cross attribution is intentionally unavailable."
n = 0
max_error = 0.0
counts = Counter()
for row in report["rows"]:
    s = row["symbol"]
    old = s in start and start[s][2]
    new = s in end and end[s][2]
    key = ("kept" if old else "entered") if new else ("exited" if old else "other")
    counts[key] += 1
    assert key == row["status"]
    if s in start:
        check(row["before"], start[s])
    if s in end:
        check(row["after"], end[s])
    if s not in start or s not in end:
        assert "split" not in row and "delta" not in row
        continue
    n += 1
    split = row["split"]
    only_stock = calculate({**a, s: d[s]})[s]
    only_peers = calculate({**d, s: a[s]})[s]
    check(split["ownOnly"], only_stock)
    check(split["peersOnly"], only_peers)
    company = .5 * (only_stock[0] - start[s][0] + end[s][0] - only_peers[0])
    environment = end[s][0] - start[s][0] - company
    max_error = max(max_error, abs(company - split["own"]), abs(environment - split["peers"]))
    assert abs(sum(f["points"] for f in row["factors"]) - row["delta"]) < .00005
assert max_error < .000012
assert all(counts[k] == report["counts"][k] for k in report["counts"])
print(f"Verified {len(symbols)} symbols, {n*2} crossed panels, max contribution gap {max_error:.8f} points.")
