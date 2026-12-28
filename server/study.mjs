import { holdings } from './holdings.mjs'
import { fiscalHistory } from './fundamentals.mjs'
import { evaluateCase } from '../shared/evidence.mjs'
import { research } from './research.mjs'
import { history, completed } from './markets.mjs'
import { historyReview } from './longseries.mjs'
import { filing } from './filings.mjs'
import { memo } from './network.mjs'
export async function study(symbol) {
  const d = await research(symbol)
  const f = d.reports[0]
  return memo(
    [
      'study4',
      symbol,
      d.timing.date,
      d.timing.state,
      f?.period,
      f?.adjusted,
      d.team?.current.start,
    ].join('-'),
    300000,
    async () => {
      const [doc, review, archive, positions] = await Promise.all([
        filing(symbol, f).catch(() => null),
        history(symbol)
          .then((bars) => historyReview(d, d.fund ? bars : completed(symbol, bars)))
          .catch(() => null),
        fiscalHistory(symbol, f).catch(() => null),
        d.fund && !d.fund.cash ? holdings(symbol).catch(() => null) : null,
      ])
      return {
        positions,
        archive,
        symbol,
        date: d.timing.date,
        report: f?.period,
        filing: doc,
        review,
        outline: evaluateCase(d, review, doc, archive, positions),
      }
    },
  )
}
