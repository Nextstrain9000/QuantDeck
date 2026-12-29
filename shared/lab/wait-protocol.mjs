// Register the waiting rules before examining their returns. All numbers in returns are fractions.
export const timingProtocol = Object.freeze({
  id: 'QD-WAIT-01',
  from: '2018-12',
  testFrom: '2024-01-01',
  lookback: 70,
  maxDelay: 10,
  fixedDelay: 5,
  personalHorizon: 20,
  fee: 0.0015,
  minimumMonths: 24,
  minimumEvents: 12,
  minimumHalf: 5,
  seed: 314159,
  repetitions: 4000,
  block: 3,
})
