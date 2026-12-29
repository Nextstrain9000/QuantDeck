import { entryDecision, supported } from '../shared/entry-window.mjs'
import { valuationStudy } from '../shared/expectations.mjs'
import { valueHistory } from './valuation.mjs'
import { fundStyle } from './lab/styles.mjs'
import { securityBrief } from './lab/views.mjs'
import { holdings } from './holdings.mjs'
import { fiscalHistory } from './fundamentals.mjs'
import { evaluateCase } from '../shared/evidence.mjs'
import { research } from './research.mjs'
import { history, completed } from './markets.mjs'
import { historyReview } from './longseries.mjs'
import { fiscalKey } from '../shared/proof.mjs'
import { checkFilings } from './filings.mjs'
import { memo } from './network.mjs'
export async function study(symbol) {
  const d = await research(symbol)
  const f = d.reports[0]
  return memo(
    [
      'study5',
      symbol,
      d.timing.date,
      d.timing.state,
      f?.period,
      fiscalKey(d.reports),
      d.team?.current.start,
    ].join('-'),
    300000,
    async () => {
      const [{ filing: doc, proof }, review, archive, positions, valuationData, style] =
        await Promise.all([
          checkFilings(d),
          history(symbol)
            .then((bars) => historyReview(d, d.fund ? bars : completed(symbol, bars)))
            .catch(() => null),
          fiscalHistory(symbol, f).catch(() => null),
          d.fund && !d.fund.cash ? holdings(symbol).catch(() => null) : null,
          f ? valueHistory(symbol, d.timing.date).catch(() => null) : null,
          d.fund ? fundStyle(d).catch(() => ({ error: '净值或参照数据暂不可用，稍后重试。' })) : null,
        ])
      const result = {
        proof,
        fiscalKey: fiscalKey(d.reports),
        lens: f ? valuationStudy(d, valuationData, archive, doc, proof) : null,
        style,
        strategy: securityBrief(symbol),
        positions,
        archive,
        symbol,
        date: d.timing.date,
        report: f?.period,
        filing: doc,
        review,
        outline: evaluateCase(d, review, doc, archive, positions, proof),
      }
      if (supported(d))
        result.conditions = Object.fromEntries(
          ['entry', 'add'].map((mode) => [mode, entryDecision(d, result, { mode })]),
        )
      return result
    },
  )
}
