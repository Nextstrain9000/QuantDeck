"""Independently recalculate QuantDeck CN price diagnostics, using Python 3.10+.

Run against the local JSON produced by npm run research -- --capture.
Only the 5 price factors are checked. The input file is never uploaded.
"""

import json
import math
import statistics
import sys
from collections import Counter
from pathlib import Path


def ranks(values):
    counts = Counter(values)
    start = 1
    table = {}
    for value in sorted(counts):
        table[value] = start + (counts[value] - 1) / 2
        start += counts[value]
    return [table[v] for v in values]


def signals(prices):
    peak = prices[0]
    drawdown = 0.0
    for value in prices:
        peak = max(peak, value)
        drawdown = min(drawdown, value / peak - 1)
    daily = [b / a - 1 for a, b in zip(prices, prices[1:])]
    vol = statistics.stdev(daily)
    if vol < 1e-12:
        return None
    return [
        prices[-1] / prices[0],
        statistics.mean(prices[-20:]) / statistics.mean(prices[-60:]),
        (statistics.mean(daily) - math.expm1(math.log(1.02) / 252)) / vol,
        drawdown,
        -vol,
    ]


def enough(n, total):
    return n >= max(12, math.ceil(total * 0.7))


def outcomes(prices):
    symbols = len(prices)
    coverage = Counter(d for row in prices.values() for d in row)
    dates = sorted(d for d, n in coverage.items() if n >= math.ceil(symbols * 0.6))
    for i in range(63, len(dates) - 21):
        day, start, end = dates[i], dates[i + 1], dates[i + 21]
        past = dates[i - 63 : i + 1]
        eligible = {}
        for symbol, row in prices.items():
            if all(d in row for d in past):
                facts = signals([row[d] for d in past])
                if facts:
                    eligible[symbol] = facts
        n = len(eligible)
        if not enough(n, symbols):
            continue
        grades = [
            [math.floor(100 * (v - 1) / (n - 1) + 0.5) for v in ranks(values)]
            for values in zip(*eligible.values())
        ]
        weights = [12, 10, 15, 10, 3]
        scores = [sum(g[j] * w for g, w in zip(grades, weights)) for j in range(n)]
        score = dict(zip(eligible, scores))
        ranked = dict(zip(eligible, ranks([-v for v in scores])))
        top = {s for s in ranked if ranked[s] <= n // 5}
        seen = {
            s: 100 * (prices[s][end] / prices[s][start] - 1)
            for s in eligible
            if start in prices[s] and end in prices[s]
        }
        group = [v for s, v in seen.items() if s in top]
        ic, edge = None, None
        if enough(len(seen), n):
            try:
                ic = statistics.correlation(
                    ranks([score[s] for s in seen]), ranks(list(seen.values()))
                )
            except statistics.StatisticsError:
                pass
            if len(top) >= 2 and len(group) >= 0.7 * len(top):
                edge = statistics.mean(group) - statistics.mean(seen.values())
        yield (i - 63) % 21, {
            "date": day, "start": start, "end": end, "n": n,
            "paired": len(seen), "topN": len(top), "topPaired": len(group),
            "ic": ic, "edge": edge,
        }


def check(got, expected, label):
    if isinstance(got, float) and isinstance(expected, (float, int)):
        if math.isclose(got, expected, rel_tol=0, abs_tol=0.000051):
            return
    if got != expected:
        raise ValueError(f"{label} 不一致，Python={got}, JS={expected}")


def verify(report):
    if report.get("scope") != "cn" or report.get("version") != 1:
        raise ValueError("仅支持沪深 300 价格检验输入 v1")
    doc = report["history"]["styles"]["综合"]
    rows = list(outcomes(report["prices"]))
    baseline = [item for shift, item in rows if shift == 0]
    if not baseline:
        raise ValueError("样本不足")
    check(len(baseline), len(doc["rows"]), "主窗口数量")
    for calc, saved in zip(baseline, doc["rows"]):
        for field, value in calc.items():
            check(value, saved[field], f'{calc["date"]} {field}')
    shifts = []
    stresses = []
    for offset in range(21):
        cohort = [row for k, row in rows if k == offset and row["ic"] is not None]
        if len(cohort) < 5:
            continue
        matches = [s for s in doc["shifts"] if s["offset"] == offset]
        check(len(matches), 1, "起点条数")
        saved = matches[0]
        coefs = [v["ic"] for v in cohort]
        edges = [v["edge"] for v in cohort if v["edge"] is not None]
        for k, v in {
            "n": len(coefs), "edgeN": len(edges), "meanIC": statistics.mean(coefs),
            "positive": sum(c > 0 for c in coefs), "beat": sum(e > 0 for e in edges),
            "edge": statistics.median(edges) if edges else None,
            "worst": min(edges) if edges else None,
        }.items():
            check(v, saved[k], f"起点 {offset} {k}")
        if edges and "worstPeriod" in saved:
            worst = min((v for v in cohort if v["edge"] is not None), key=lambda r: r["edge"])
            for field in ("start", "end", "edge"):
                check(worst[field], saved["worstPeriod"][field], f"起点 {offset} 最差窗口 {field}")
            stresses.append(worst["edge"])
        shifts.append(offset)
    check(len(shifts), len(doc["shifts"]), "有效起点数")
    if stresses:
        check(min(stresses), doc["robustness"]["worstPeriod"]["edge"], "全部有效起点最差超额")
    print(f"通过。主窗口 {len(baseline)} 期，{len(shifts)} 个起点，共 {len(rows)} 个信号日。")
    print("仅复核计算。不同起点的信号窗口有重叠，未验证数据源或投资效果。")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("python3 scripts/verify-ranking.py cn-YYYY-MM-DD-研究输入.json")
    verify(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")))
