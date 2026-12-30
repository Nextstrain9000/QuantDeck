import { decisionContext } from '../decision-context.mjs'
import { modelReview } from '../evidence.mjs'
import { requireStudy } from './snapshot.mjs'

// Keep complete records until the snapshot has been validated. Compression belongs
// only in the outbound model adapter, never in the evidence used for a decision.
export function instrumentContext(target, d, explicit = {}, last = {}, pulse) {
  if (!d || d.symbol !== target) throw Error('标的资料不一致，请重新选择')
  const same = target === last.dossier?.symbol
  const carry = same && !explicit.event
  return {
    dossier: d,
    entryOptions: explicit.entryOptions ?? (carry ? last.entryOptions : undefined),
    customHurdle: explicit.customHurdle ?? (carry ? last.customHurdle : undefined),
    point: explicit.point ?? (carry ? last.point : undefined),
    tracking: explicit.tracking || (same ? last.tracking : undefined),
    event: explicit.event || (same ? last.event : undefined),
    grades: explicit.grades,
    selected: explicit.metrics,
    from: explicit.from,
    factors: explicit.factors,
    weights: explicit.weights,
    pulse,
  }
}
export function prepareResearch(context, source, question, pins, deep) {
  const d = context.dossier
  requireStudy(d, source)
  const scenario = context.customHurdle || context.entryOptions?.assumptions
  if (scenario && !source.lens) throw Error('缺少估值资料，已停止提交。请重新加载标的。')
  const study = decisionContext(d, source, question, context, pins)
  return { study, material: JSON.stringify({ ...context, verification: modelReview(study, deep) }) }
}
