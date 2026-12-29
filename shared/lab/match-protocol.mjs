// Exploratory decomposition, specified after seeing QD-WAIT-01. No decision gates.
export const matchProtocol = Object.freeze({
  id: 'QD-MATCH-01',
  base: 'QD-WAIT-01',
  minPeers: 8,
  excludeSelf: true,
  skipBlocked: true,
  groupDate: 'signal',
  control: 'same-close',
  commonEnd: true,
})
