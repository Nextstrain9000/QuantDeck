"""Rebuild QD-QVM-01 from the content-addressed source files, independently of Node.

Requires Python 3.10+, NumPy and SciPy. Run with the path to lab-v1 and a JSON
verification export produced by the lab CLI. No HTTP, account or API token.
"""
import argparse
import datetime as dt
import gzip
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from scipy.stats import rankdata

if not __debug__:
    raise SystemExit("Turn off Python optimization so that verification assertions run.")
root = Path(__file__).resolve().parent.parent
cli = argparse.ArgumentParser()
cli.add_argument("archive", type=Path)
cli.add_argument("audit", type=Path)
args = cli.parse_args()
audit = json.loads(args.audit.read_bytes())
refs = audit["manifest"]["refs"]
ledger = json.loads((root / "server/lab/ledger.json").read_bytes())
assert audit["protocol"] == "QD-QVM-01"
groups = ["能源", "材料", "工业", "可选消费", "日常消费", "医药", "金融地产", "信息技术", "通信", "公用事业"]


def load(key):
    h = refs[key]["hash"]
    assert len(h) == 64 and h.isalnum()
    data = gzip.decompress((args.archive / "objects" / (h + ".json.gz")).read_bytes())
    assert hashlib.sha256(data).hexdigest() == h
    return json.loads(data)


def cn(c):
    return ("sh" if c[0] == "6" else "sz") + c


end = audit["manifest"]["date"]
dates = [d for year in range(2017, int(end[:4]) + 1)
         for d, _ in load(f"index-000300-{year}") if d <= end]
ix = {d: t for t, d in enumerate(dates)}
months = [j for j in range(len(dates) - 1) if dates[j] >= "2018-12"
          and dates[j][:7] != dates[j + 1][:7]]
months.append(len(dates) - 1)
symbols = sorted(k[6:] for k in refs if k.startswith("price-"))
index = {s: i for i, s in enumerate(symbols)}
close = np.zeros((len(symbols), len(dates)))
linked = np.zeros_like(close)
trade = np.zeros_like(close, dtype=bool)
for i, sym in enumerate(symbols):
    row = load("price-" + sym)
    assert row["symbol"] == sym
    actions = row["actions"]
    assert actions[0][0] <= dates[0]
    pos = 0
    wealth = 1
    previous = None
    for d, c, v, _ in row["rows"]:
        while pos + 1 < len(actions) and actions[pos + 1][0] <= d:
            pos += 1
        _, mult, cash = actions[pos]
        if cash is None:
            # Absolute adjusted levels give identical ratios to adjacent factor changes.
            wealth = c / mult
        elif previous is not None:
            wealth *= (c + previous[1] - cash) / previous[0]
        if d in ix:
            j = ix[d]
            close[i, j], linked[i, j], trade[i, j] = c, wealth, v > 0
        previous = c, cash

# Carry the last mark over gaps, but never use it to admit a security at the signal.
obs = np.maximum.accumulate(np.where(linked > 0, np.arange(len(dates)), 0), axis=1)
linked = np.take_along_axis(linked, obs, axis=1)
close = np.take_along_axis(close, obs, axis=1)
returns = np.zeros_like(close)
np.divide(np.diff(linked, axis=1), linked[:, :-1], where=linked[:, :-1] > 0, out=returns[:, 1:])
day_seen = np.maximum.accumulate(np.where(trade, np.arange(len(dates)), -10000), axis=1)
excess = np.where(trade, returns - returns[index["sh000300"]], np.nan)
sector = excess[[index[f"sh000{x}"] for x in range(908, 918)]]
universe = set(audit["manifest"]["observed"]["symbols"])
assert len(universe) == 300
assert audit["manifest"]["observed"]["date"] >= ledger["verified"]
signals = {}
style_group = {}
for t in months[::-1]:
    now = dates[t]
    codes = set(universe)
    for e in reversed(ledger["events"]):
        if now < e["date"]:
            assert set(map(cn, e["add"])) <= codes
            codes.difference_update(map(cn, e["add"]))
            codes.update(map(cn, e["remove"]))
    assert len(codes) == 300
    vals = load("values-" + now + "-" + dates[t-1])["data"]
    eligible = {}
    equal = {s for s in codes if trade[index[s], t]}
    for s in sorted(equal):
        k = index[s]
        if trade[k, t-251:t+1].sum() < 230:
            continue
        if any(day_seen[k, j] < j - 5 for j in [t-252, t-21]):
            continue
        past = slice(t-119, t+1)
        e = excess[k, past]
        r = sector[:, past]
        # Pairwise missing observation treatment for proxy correlations.
        a = np.broadcast_to(e, r.shape)
        valid = np.isfinite(r) & np.isfinite(a)
        xs = np.where(valid, r, np.nan)
        ys = np.where(valid, a, np.nan)
        xs -= np.nanmean(xs, axis=1)[:, None]
        ys -= np.nanmean(ys, axis=1)[:, None]
        rho = np.nansum(xs * ys, axis=1) / np.sqrt(np.nansum(xs**2, axis=1)*np.nansum(ys**2, axis=1))
        group = groups[np.nanargmax(rho)]
        style_group[t, k] = group
        x = vals.get(s)
        if not x or not trade[k, t-1] or abs(x["close"]-close[k, t-1]) > .00501:
            continue
        if min(x["pe"] or 0, x["pb"] or 0) <= 0:
            continue
        if group != "金融地产" and (x["pcf"] or 0) <= 0:
            continue
        eligible[s] = (group, x["pb"]/x["pe"],
                       np.nan if group == "金融地产" else x["pe"]/x["pcf"],
                       linked[k, t-21]/linked[k, t-252]-1, 1/x["pe"],
                       -math.sqrt(252*np.mean(np.minimum(returns[k, t-59:t+1], 0)**2)))

    names = list(eligible)
    styles = np.array([a[0] for a in eligible.values()])
    matrix = np.array([a[1:] for a in eligible.values()])
    ranks = np.full(matrix.shape, .5)
    for f, column in enumerate(matrix.T):
        include = np.isfinite(column)
        ranks[include, f] = (rankdata(column[include]) - 1)/(include.sum()-1)
        for style in set(styles):
            use = (styles == style) & include
            if use.sum() >= 8:
                ranks[use, f] = (ranks[use, f] + (rankdata(column[use])-1)/(use.sum()-1))/2
    score = ranks @ np.array([.8/3, .4/3, .3, .2, .1])
    order = np.argsort(-score, kind="stable")
    picks = []
    counts = Counter()
    for k in order:
        if counts[styles[k]] < 4:
            picks.append(names[k])
            counts[styles[k]] += 1
        if len(picks) == 20:
            break
    actual = audit["signals"][now]
    assert set(picks) == set(actual["picks"]), (now, set(picks) ^ set(actual["picks"]))
    assert len(eligible) == actual["eligible"] and len(equal) == actual["quoted"]
    for s, val in zip(names, score):
        assert abs(actual["scores"][s] - val) < 1e-9, (s, now)
    signals[t] = picks, sorted(equal)

print(f"Verified {len(signals)} decisions, {len(signals)*300} historical membership slots.")


# Calendar loop with dense units. Money is normalized to one at inception.
exchanges = {"2025-03-17": ("sh600837", "sh601211", .62),
             "2025-09-16": ("sh601989", "sh600150", .1339),
             "2026-10-29": ("sh601059", "sh601995", .521)}
n = len(symbols)
event_at = {d+1: d for d in months[:-2]}
wide = np.array([s.startswith("sh68") for s in symbols])
growth = np.array([s.startswith("sz30") for s in symbols])
for key, charges, picks in [("primary", 1, 0), ("equal", 1, 1),
                            ("gross", 0, 0), ("doubled", 2, 0), ("tracker", 0, 2)]:
    holdings, frozen = np.zeros(n), np.zeros(n)
    cash = 1
    result = []
    peak, low = 1., 0.
    for j in range(months[0]+1, months[-2]+2):
        day = dates[j]
        band = np.where(wide | (growth & (day >= "2020-08-24")), .195, .095)
        can_sell = trade[:, j] & (returns[:, j] > -band)
        can_buy = trade[:, j] & (returns[:, j] < band)
        holdings *= 1+returns[:, j]
        if day in exchanges:
            source, dest, ratio = exchanges[day]
            x, y = index[source], index[dest]
            if holdings[x]:
                delivered = holdings[x]*ratio*close[y, j]/close[x, j-1]
                frozen[y] = (frozen[y]*holdings[y]+delivered)/(holdings[y]+delivered)
                holdings[y] += delivered
                holdings[x] = frozen[x] = 0
        sell = np.where(can_sell, holdings*frozen, 0)
        cash += sell.sum()*(1-.0025*charges)
        holdings -= sell
        frozen[can_sell] = 0
        total = cash+holdings.sum()
        peak = max(total, peak)
        low = min(low, total/peak-1)
        if j-1 in signals and j-1 != months[0]:
            result.append(total/base-1)
        if j not in event_at:
            continue
        base = total
        desired = np.zeros(n)
        stocks = signals[event_at[j]][picks] if picks < 2 else ["sh510300"]
        desired[[index[s] for s in stocks]] = total/(20 if picks == 0 else len(stocks))
        need = desired-holdings
        locked = np.where(can_sell, 0, np.maximum(-need, 0))
        frozen[:] = 0
        np.divide(locked, holdings, where=holdings > 0, out=frozen)
        sales = np.where(can_sell, np.maximum(-need, 0), 0)
        cash += sales.sum()*(1-.0025*charges)
        holdings -= sales
        wanted = np.where(can_buy, np.maximum(need, 0), 0)
        outgoing = wanted.sum()*(1+.0015*charges)
        if outgoing > 0:
            holdings += wanted*min(1., cash/outgoing)
            cash = max(0., cash-outgoing)
        low = min(low, (cash+holdings.sum())/peak-1)
    assert len(result) == len(audit["returns"][key])
    err = np.max(np.abs(np.array(result) - audit["returns"][key]))
    assert err < 1e-9, (key, err)
    assert abs(low-audit["drawdowns"][key]) < 1e-9, (key, low)
    print(f"{key:9} {len(result)} months, total {total-1:.5%}, drawdown {low:.5%}, max error {err:.1e}")

# Independent vectorized filters. No signal dates are taken from the JS output.
if "waiting" in audit:
    daily = np.array(dates, dtype="datetime64[D]").astype(int)
    phase = np.zeros_like(close, dtype=np.int8)
    gt = lambda a,b: (a-b)>1e-11*np.maximum(abs(a),abs(b))
    for k in range(n):
        js = np.flatnonzero(trade[k])
        if len(js) < 70:
            continue
        data = linked[k, js]
        x = np.lib.stride_tricks.sliding_window_view(data, 70)
        ok = (np.diff(np.lib.stride_tricks.sliding_window_view(daily[js], 70)) <= 21).all(axis=1)
        p = x[:, -1]
        ma20, ma60 = x[:, -20:].mean(axis=1), x[:, -60:].mean(axis=1)
        drop = np.round(100*(p/x[:, -60:].max(axis=1)-1), 4)
        # Price above MA20 with MA20 above MA60 precludes the two-day stop.
        trend = gt(ma20,ma60) & gt(p,ma20) & ~gt(x[:, -65:-5].mean(axis=1),ma60) & ok
        retake = np.logical_or.reduce([~gt(x[:, -d-1], x[:, -20-d:-d].mean(axis=1)) for d in range(1, 4)])
        enter = trend & retake & (drop > -4) & ~gt(p,1.06*ma20)
        rebound = trend & gt(p,x[:, -2]) & gt(p,x[:, -4]) & (drop > -12) & (drop <= -4)
        phase[k, js[69:]] = np.select([enter, rebound, ok], [2, 3, 1])
    limits = np.where(wide[:, None] | (growth[:, None] & (np.array(dates) >= "2020-08-24")), .195, .095)
    ready = trade & (returns < limits)
    count = 0
    difference = []
    verified_matched = 0
    selection = []
    for t, u, actual in zip(months, months[1:-1], audit["waiting"]["periods"], strict=False):
        start, end = t+1, u+1
        group = [index[s] for s in signals[t][1] if phase[index[s], t]]
        assert actual["date"] == dates[t] and len(group) == actual["n"]
        count += len(group)
        out, delays, by_start = [], [], []
        for k in group:
            r = phase[k, t:t+11]
            starts = [start, start+5] + [start+int(np.argmax(r == j)) if (r == j).any() else 0 for j in (2, 3)]
            delays.append(starts[2:])
            gains = []
            for j in range(start, start+11):
                if not j or not ready[k, j]:
                    gains.append(0)
                    continue
                ratio = linked[k, end]/linked[k, j]
                for day, (a, b, exchange) in exchanges.items():
                    if a != symbols[k] or not dates[j] < day <= dates[end]:
                        continue
                    k2, d0 = index[b], ix[day]
                    sale = np.flatnonzero(trade[k2, d0:end+1] & (returns[k2, d0:end+1] > -limits[k2, d0:end+1]))
                    d1 = d0+sale[0] if len(sale) else end
                    ratio *= exchange * close[k2, d0]/close[k, d0-1] * linked[k2, d1]/linked[k2, d0]
                    if len(sale):
                        ratio *= 1-.0025
                gains.append(ratio/1.0015-1)
            by_start.append(gains)
            out.append([gains[j-start] if j else 0 for j in starts] +
                       [int(bool(starts[2])), int(bool(starts[3]))])
        m = np.array(out)
        target = [actual["now"], actual["fixed"], actual["entry"]["mean"], actual["add"]["mean"]]
        assert np.allclose(m[:, :4].mean(axis=0), target, atol=1e-10, rtol=0), (dates[t], target, m.mean(axis=0))
        assert m[:, 4:].sum(axis=0).tolist() == [actual["entry"]["triggered"], actual["add"]["triggered"]]
        if actual["entry"].get("matched"):
            table = np.array(by_start)
            base = m[:, 0].mean()
            tags = np.array([style_group.get((t, k), "") for k in group])
            for column, name in enumerate(["entry", "add"]):
                effects, filled, fallback = np.zeros(4), 0, 0
                for i, k in enumerate(group):
                    entry = delays[i][column]
                    if not entry or not ready[k, entry]:
                        effects[0] -= base
                        continue
                    filled += 1
                    other = ready[group, entry].copy()
                    other[i] = False
                    style = other & (tags == tags[i])
                    rates = table[:, entry - start]
                    all_mean = rates[other].mean()
                    if not tags[i] or style.sum() < 8:
                        fallback += 1
                        style = other
                    style_mean = rates[style].mean()
                    effects[1:] += (all_mean - base, style_mean - all_mean, rates[i] - style_mean)
                effects /= len(group)
                value = actual[name]["matched"]
                expected = [value["effects"][key] for key in ("cash", "date", "style", "selection")]
                assert (filled, fallback) == (value["filled"], value["fallback"]), dates[t]
                assert np.allclose(effects, expected, atol=1e-10, rtol=0), (dates[t], effects, expected)
                assert abs(effects.sum() - actual[name]["difference"]) < 1e-10
                if dates[start] >= "2024-01-01" and name == "entry":
                    selection.append(effects[-1])
                verified_matched += 1
        if dates[start] >= "2024-01-01":
            difference.append(np.mean(m[:, 2]-m[:, 0]))
    assert len(audit["waiting"]["periods"]) == len(months)-2
    if audit["manifest"].get("engine", {}).get("revision", 0) >= 4:
        assert verified_matched == 2 * len(audit["waiting"]["periods"])
        assert abs(np.mean(selection) - audit["waiting"]["entry"]["check"]["matched"]["effects"]["selection"]) < 1e-10
        print(f"Verified {verified_matched} same-close decompositions. Test selection {np.mean(selection):.6%}.")
    print(f"Verified {count} waiting comparisons with four entry branches. Test gap {np.mean(difference):.6%}.")
