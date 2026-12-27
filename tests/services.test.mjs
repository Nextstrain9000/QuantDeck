import {test} from 'node:test'
import assert from 'node:assert/strict'
import {completed,fund,quotes,history} from '../server/markets.mjs'
import {parseFeed} from '../server/feeds.mjs'
import {publicUrl} from '../server/network.mjs'
import {requestBody,extract} from '../server/ai.mjs'
test('market close uses local time, handles daylight saving for US',()=>{
 const days=[{date:'2026-06-01'},{date:'2026-06-02'}]
 assert.equal(completed('sh600519',days,new Date('2026-06-02T07:10:00Z')).length,1)
 assert.equal(completed('sh600519',days,new Date('2026-06-02T07:20:00Z')).length,2)
 assert.equal(completed('hk00700',days,new Date('2026-06-02T07:20:00Z')).length,1)
 assert.equal(completed('usAAPL',days,new Date('2026-06-02T20:20:00Z')).length,2)
})
test('RSS and Atom support single entries and only HTTP article links',()=>{
 const xml='<rss><channel><item><title><![CDATA[<b>Market</b>]]></title><link>https://example.com/1</link></item><item><title>bad</title><link>javascript:bad()</link></item></channel></rss>'
 const items=parseFeed(xml,'Sample')
 assert.equal(items.length,1);assert.equal(items[0].title,'Market')
 assert.equal(parseFeed('<feed><entry><title>Article</title><link href="https://example.com"/></entry></feed>','sample')[0].url,'https://example.com')
 assert.throws(()=>parseFeed('<!DOCTYPE document><feed/>','sample'))
})
test('custom service addresses are public HTTPS, no embedded credentials',()=>{
 for(const url of ['http://localhost:8000','https://127.0.0.1','https://[::1]','https://169.254.169.254','https://foo:bar@example.com','https://192.168.1.10','https://10.0.0.2','https://0.0.0.0','file:///tmp/rss.xml'])assert.throws(()=>publicUrl(url))
 assert.equal(publicUrl('https://www.example.com/path').pathname,'/path')
})
test('all four AI message formats and response envelopes',()=>{
 for(const [protocol,response] of [
  ['messages',{content:[{text:'ok'}]}],['responses',{output:[{content:[{text:'ok'}]}]}],
  ['chat',{choices:[{message:{content:'ok'}}]}],['ollama',{message:{content:'ok'}}]]){
  const {headers,body}=requestBody(protocol,'test','secret','hello')
  const parsed=JSON.parse(body)
  assert.equal(parsed.input||parsed.messages.at(-1).content,'hello')
  assert.equal(headers['x-api-key']||headers.Authorization,protocol==='messages'?'secret':'Bearer secret')
  assert.equal(body.includes('secret'),false)
  assert.equal(extract(response),'ok')
 }
 assert.throws(()=>extract({}))
})
test('fund NAV series reinvests reported daily changes, money market uses per-10000 income',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
   const cash=url.includes('000198')
   const value=url.includes('DetailInformation')?{Datas:{FTYPE:cash?'货币型':'股票型',FCODE:cash?'000198':'110022',SHORTNAME:'样本'}}:
   url.includes('HisNetList')?{Datas:[{FSRQ:'2026-06-02',DWJZ:cash?'0.2000':'1.0100',LJJZ:'1.3',JZZZL:'2.00'},{FSRQ:'2026-06-01',DWJZ:'1',JZZZL:'0'}]}:null
   return new Response(value?JSON.stringify(value):'交易状态：</span><span class="staticCell">暂停申购</span><span class="staticCell">开放赎回</span>')
 })
 const normal=await fund('110022'), cash=await fund('000198')
 assert.equal(normal.tags,'暂停申购 开放赎回')
 assert.equal(normal.bars[1].price,1.02)
 assert.equal(normal.bars[1].nav,1.01)
 assert.equal(cash.bars[1].price,1.00002)
 assert.equal(cash.bars[1].seven,1.3)
})
