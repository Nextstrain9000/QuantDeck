// No Electron import on Node, and no OS access from the browser. The desktop
// process installs this bridge once before the service starts.
let desktop
export function attachNativeAlerts(Driver, open, platform = process.platform) {
  let last = null
  const recent = new Set(),
    active = new Map()
  function info(mode = 'off') {
    return { mode, available: !!Driver?.isSupported(), platform, last }
  }
  function send(record, mode) {
    if (!['private', 'full'].includes(mode) || !Driver?.isSupported() || recent.has(record.id)) return
    const at = Date.now(),
      id = record.id
    recent.add(id)
    if (recent.size > 256) recent.delete(recent.values().next().value)
    const fail = () => {
      active.delete(id)
      if (!last || last.at <= at) last = { at, state: 'failed' }
    }
    try {
      const note = new Driver({
        title: mode === 'private' ? 'QuantDeck · 研究提醒' : record.title.slice(0, 90),
        body: mode === 'private' ? '有新的研究变化，打开智能提醒查看。' : record.body.slice(0, 180),
        silent: false,
      })
      active.set(id, note)
      if (active.size > 64) active.delete(active.keys().next().value)
      last = { at, state: 'requested' }
      note.once('show', () => {
        if (last?.at === at) last = { at, state: 'shown' }
      })
      note.once('click', () => {
        active.delete(id)
        open()
      })
      note.once('close', () => active.delete(id))
      note.once('failed', fail)
      note.show()
    } catch {
      fail()
    }
  }
  desktop = { info, send }
  return desktop
}
export const nativeInfo = (mode) => desktop?.info(mode)
export const nativeAlert = (record, mode) => desktop?.send(record, mode)
