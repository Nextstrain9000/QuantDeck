export const sum = (a) => a.reduce((v, x) => v + x, 0)
export const mean = (a) => (a.length ? sum(a) / a.length : null)
export const clean = (a) => a.filter(Number.isFinite)
export const pct = (v, n = 2) => (Number.isFinite(v) ? +(v * 100).toFixed(n) : null)
export const round = (v, n = 5) => (Number.isFinite(v) ? +v.toFixed(n) : null)
export const compound = (a) => a.reduce((v, r) => v * (1 + r), 1) - 1
export function quantile(a, q) {
  const nums = clean(a).sort((x, y) => x - y)
  if (!nums.length) return null
  const pos = (nums.length - 1) * q,
    i = Math.floor(pos)
  return nums[i] + (nums[Math.ceil(pos)] - nums[i]) * (pos - i)
}
export function stdev(a) {
  if (a.length < 2) return null
  const m = mean(a)
  return Math.sqrt(sum(a.map((v) => (v - m) ** 2)) / (a.length - 1))
}
export function correlation(a, b, start = 0, end = a.length) {
  let sx = 0,
    sy = 0,
    sxx = 0,
    syy = 0,
    sxy = 0,
    n = 0
  for (let j = start; j < end; j++) {
    const x = a[j],
      y = b[j]
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    sx += x
    sy += y
    sxx += x * x
    syy += y * y
    sxy += x * y
    n++
  }
  if (n < 3) return null
  const den = (n * sxx - sx * sx) * (n * syy - sy * sy)
  return den > 1e-22 ? Math.min(1, Math.max(-1, (n * sxy - sx * sy) / Math.sqrt(den))) : null
}
export function midranks(a) {
  if (!a.every(Number.isFinite)) throw Error('排名因子包含空值')
  const order = a.map((_, i) => i).sort((i, j) => a[i] - a[j])
  const out = Array(a.length)
  for (let j = 0; j < a.length;) {
    let k = j + 1
    while (k < a.length && a[order[j]] === a[order[k]]) k++
    const rank = a.length === 1 ? 0.5 : (j + k - 1) / 2 / (a.length - 1)
    while (j < k) out[order[j++]] = rank
  }
  return out
}
export function spearman(a, b) {
  if (a.length !== b.length) throw Error('秩相关观测数不同')
  return correlation(midranks(a), midranks(b))
}
// Circular moving blocks preserve short runs of losses and co-movement in paired differences.
export function blockInterval(values, { seed = 271828, nBlocks = 4000, block = 3 } = {}) {
  const n = values.length
  if (n < Math.max(9, block * 3) || !values.every(Number.isFinite)) return null
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const means = []
  for (let k = 0; k < nBlocks; k++) {
    let count = 0,
      total = 0
    while (count < n) {
      const start = Math.floor(random() * n)
      for (let j = 0; j < block && count < n; j++, count++) total += values[(start + j) % n]
    }
    means.push(total / n)
  }
  return [quantile(means, 0.025), quantile(means, 0.975)]
}
export function drawdown(path, initial = 1) {
  let high = initial,
    worst = 0,
    peak = -1,
    from = -1,
    to = -1
  path.forEach((value, i) => {
    if (value > high) {
      high = value
      peak = i
    }
    const decline = value / high - 1
    if (decline < worst) {
      worst = decline
      from = peak
      to = i
    }
  })
  return { worst, from, to }
}
export function trailingWindows(values, width) {
  return values.slice(width - 1).map((_, i) => compound(values.slice(i, i + width)))
}
