"""Re-estimate every monthly style benchmark via SciPy's independent SLSQP solver."""
import argparse
import json
from pathlib import Path

import numpy as np
from scipy.optimize import minimize


def verify(p):
    d = json.loads(p.read_bytes())
    rows = d["returns"]
    expected = d["style"]["series"]
    x = np.array([r["x"] for r in rows])
    y = np.array([r["y"] for r in rows])
    k = x.shape[1]
    assert k == 6 and len(expected) == len(rows) - 25 and len(expected) >= 12
    weight_difference = 0
    return_difference = 0
    for t, obs in enumerate(expected, 25):
        a, b = x[t - 25:t - 1], y[t - 25:t - 1]
        a, b = a - a.mean(axis=0), b - b.mean()

        def objective(w):
            return 100 * (np.sum((a @ w - b) ** 2) + 1e-10 * (w @ w))

        est = minimize(
            objective, np.ones(k) / k,
            jac=lambda w: 200 * (a.T @ (a @ w - b) + 1e-10 * w),
            method="SLSQP", bounds=[(0, 1)] * k,
            constraints={"type": "eq", "fun": lambda w: sum(w) - 1},
            options={"ftol": 1e-14, "maxiter": 500},
        )
        assert est.success, (p, est.message)
        assert rows[t]["date"] == obs["date"] and rows[t-2]["date"] == obs["trainThrough"]
        assert abs(y[t] - obs["fund"]) < 1e-6
        weights = np.asarray(obs["weights"])
        assert weights.min() >= 0 and abs(weights.sum() - 1) < 1e-6
        weight_difference = max(weight_difference, max(abs(est.x - weights)))
        return_difference = max(return_difference, abs(est.x @ x[t] - obs["benchmark"]))
    print(f"{p.name} {len(expected)} months · max weight gap {weight_difference:.2g} · "
          f"max return gap {return_difference:.2g}")
    # Near-identical factors can have distinct optimal weights. Test the out-of-window return.
    assert return_difference < 2e-6
    return len(expected)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Verification requires assertions. Turn off Python optimization.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", default=Path("data/verify-style"))
    files = sorted(parser.parse_args().folder.glob("f[0-9][0-9][0-9][0-9][0-9][0-9].json"))
    if not files:
        raise SystemExit("No samples found. First run node scripts/style-inputs.mjs")
    print("Verified", sum(verify(p) for p in files), "fund-months.")
