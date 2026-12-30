import { fiscalKey } from '../proof.mjs'

// Identity for a single observation, shared by the API cache, UI, alerts and pins.
// A corrected statement or revised close can have the same date as its predecessor.
export function snapshotKey(d) {
  const t = d.timing
  return JSON.stringify([
    d.symbol,
    t.date,
    t.state,
    t.price,
    t.ma20,
    t.ma60,
    d.anchor?.raw,
    d.anchor?.noTrade,
    d.anchor?.validQuote,
    fiscalKey(d.reports),
    d.team?.current?.start,
    d.team?.current?.team,
    d.fund?.status,
  ])
}
export function studyMatches(d, study) {
  return (
    !!study &&
    study.symbol === d.symbol &&
    study.date === d.timing.date &&
    study.report === d.reports[0]?.period &&
    (study.fiscalKey == null || study.fiscalKey === fiscalKey(d.reports)) &&
    (study.snapshot == null || study.snapshot === snapshotKey(d))
  )
}
export class StudyChanged extends Error {
  constructor() {
    super('行情、财报或基金资料发生变化，请重新打开标的')
  }
}
export function requireStudy(d, study) {
  if (!studyMatches(d, study)) throw new StudyChanged()
  return study
}
