import ledger from './ledger.json' with {type:'json'}
export const researchLedger = ledger
export const mainland = code => (/^6/.test(code)?'sh':'sz') + code
export const isMainlandCode = code => typeof code==='string' && /^(?:60[0135]|68[89]|00[0123]|30[012])\d{3}$/.test(code)
export function rosterTimeline(input=ledger) {
 let active = new Set(input.members)
 function snapshot(date) {
  if(active.size!==300 || ![...active].every(isMainlandCode))throw Error('成分股代码或数量异常 '+date)
  return {date,codes:[...active].sort()}
 }
 const history=[snapshot(input.base)]
 for(const change of input.events) {
  const {date,notice,add,remove}=change
  if(date<=history.at(-1).date || date>input.verified || notice>=date || !add.length || remove.length!==add.length || new Set([...add,...remove]).size!==2*add.length || add.some(c=>active.has(c)) || remove.some(c=>!active.has(c)))throw Error('成分股变动记录异常 '+date)
  for(const c of remove)active.delete(c)
  for(const c of add)active.add(c)
  history.push(snapshot(date))
 }
 return history
}
export function rosterAt(date,history=rosterTimeline()){
 const slice=history.findLast(s=>s.date<=date)
 if(!slice)throw Error('没有该时点的成分记录')
 return slice.codes
}
export const allMembers=(history=rosterTimeline())=>[...new Set(history.flatMap(p=>p.codes))].sort()
export const sameSet=(a,b)=>a.length===b.length&&[...a].sort().join(',')===[...b].sort().join(',')
export function datedSymbols(history=rosterTimeline()){
 const seen=new Map()
 for(let i=0;i<history.length;i++){
  for(const c of history[i].codes)seen.set(mainland(c), history[i+1]?.date||'')
 }
 return seen
}
