// Change the identifier before changing the hypothesis. All fractions use decimal units.
export const protocol = Object.freeze({
 id:'QD-QVM-01',
 hypothesis:'盈利质量和中期相对强势结合估值、下行风险约束，能否在成本后跑赢等权与宽基？',
 start:'2018-12', checkFrom:'2024-01-01',
 capacity:20, groupLimit:4, minValuationCoverage:.90, minQuoteCoverage:.97,
 priceHistory:252, skip:21, riskWindow:60, groupWindow:120, minGroup:8,
 quality:.4, momentum:.3, value:.2, safety:.1,
 buyFee:.0015, sellFee:.0025, stress:2,
 nBlocks:4000, block:3, seed:271828,
 minCheck:24, minWins:.5
})
export const alternatives = Object.freeze({
 primary:'质量动量', equal:'当期等权', tracker:'沪深 300 ETF', index:'沪深 300 全收益',
 simple:'单一动量', quality:'单一质量', matched:'同风格等权', uncapped:'去掉分组上限', exQuality:'去掉质量打分',
 doubled:'双倍成本', gross:'零成本', delayed:'再晚一天'
})
