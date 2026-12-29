import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { attachNativeAlerts } from '../server/native-alerts.mjs'

test('desktop sends once, redacts by default, opens the alert center and handles OS failures', () => {
  const shown = []
  class Driver extends EventEmitter {
    constructor(options) {
      super()
      this.options = options
    }
    static isSupported() {
      return true
    }
    show() {
      shown.push(this)
      this.emit('show')
    }
  }
  let opens = 0
  const bridge = attachNativeAlerts(Driver, () => opens++)
  const record = { id: 'test', title: '股票 · 000525', body: '收盘 5.47 元' }
  bridge.send(record, 'off')
  assert.equal(shown.length, 0)
  bridge.send(record, 'private')
  bridge.send(record, 'full')
  assert.equal(shown.length, 1)
  assert.ok(!JSON.stringify(shown[0].options).includes('000525'))
  assert.ok(!JSON.stringify(shown[0].options).includes('5.47'))
  assert.equal(bridge.info().last.state, 'shown')
  shown[0].emit('click')
  assert.equal(opens, 1)
  bridge.send({ ...record, id: 'another' }, 'full')
  assert.equal(shown.at(-1).options.body, record.body)
  shown.at(-1).emit('failed')
  assert.equal(bridge.info().last.state, 'failed')
})
test('a missing OS notification service never prevents saving the underlying event', () => {
  class Unavailable {
    static isSupported() {
      return false
    }
  }
  const b = attachNativeAlerts(Unavailable, () => assert.fail())
  assert.equal(b.info().available, false)
  assert.doesNotThrow(() => b.send({ id: 'a' }, 'private'))
  const c = attachNativeAlerts(
    class {
      static isSupported() {
        return true
      }
      constructor() {
        throw Error('OS error')
      }
    },
    () => assert.fail(),
  )
  assert.doesNotThrow(() => c.send({ id: 'b' }, 'private'))
  assert.equal(c.info().last.state, 'failed')
})
