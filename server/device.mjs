import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { importedAI } from '../shared/importAI.mjs'
import { publicUrl } from './network.mjs'

let storage,
  file,
  profile,
  token,
  unreadable = false,
  writing = false,
  timeout = 15000
function validate(value) {
  const a = importedAI(JSON.stringify(value))
  if (!a.model || !a.key || a.protocol === 'ollama') throw Error('保存到本机前请填写地址、模型和密钥')
  publicUrl(a.endpoint)
  if (a.endpoint.includes(a.key) || a.model.includes(a.key)) throw Error('请把密钥单独填入密钥栏')
  return a
}
// A platform keychain can wait for an OS confirmation. Bound the wait on each
// read, and never let a late promise commit an obsolete or cancelled write.
async function keychain(operation, deadline) {
  const remaining = deadline - Date.now()
  const message =
    '等待系统加密存储超时，已保留原设置。可检查系统授权后重试，或取消记住连接后仅在本窗口使用。'
  if (remaining <= 0) throw Error(message)
  let timer
  try {
    const value = await Promise.race([
      Promise.resolve()
        .then(operation)
        .catch(() => {
          throw Error('系统加密存储不可用，请检查系统授权或仅在本窗口使用。')
        }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(message)), remaining)
      }),
    ])
    if (Date.now() > deadline) throw Error(message)
    return value
  } finally {
    clearTimeout(timer)
  }
}
async function persist(current, deadline) {
  if (!(await keychain(() => storage.isAsyncEncryptionAvailable(), deadline)))
    throw Error('系统加密存储暂不可用，请只在当前窗口使用')
  const data = await keychain(() => storage.encryptStringAsync(JSON.stringify(current)), deadline)
  if (!Buffer.isBuffer(data) || !data.length) throw Error('未取得加密结果，已保留原设置')
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, data, { mode: 0o600, flag: 'wx' })
    fs.renameSync(tmp, file)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
async function unlock(deadline) {
  const data = fs.readFileSync(file)
  const { result, shouldReEncrypt } = await keychain(() => storage.decryptStringAsync(data), deadline)
  const old = JSON.parse(result)
  if (!old.id) throw Error('本机加密连接缺少标识')
  const ready = { ...validate(old), id: old.id }
  if (shouldReEncrypt) await persist(ready, deadline)
  profile = ready
  unreadable = false
}
export async function installDevice(vault, dir, access, waitMs = 15000) {
  timeout = waitMs
  token = access
  storage = vault
  file = path.join(dir, 'ai-connection.bin')
  profile = null
  unreadable = false
  if (!fs.existsSync(file)) return
  try {
    await unlock(Date.now() + Math.min(4000, timeout))
  } catch {
    profile = null
    unreadable = true
  }
}
export function deviceAccess(req) {
  return !!token && req.get('x-quantdeck-desktop') === token
}
export function deviceInfo() {
  return profile
    ? { id: profile.id, model: profile.model, host: new URL(profile.endpoint).host }
    : unreadable
      ? { blocked: true }
      : {}
}
export function savedProfile() {
  if (!profile) throw Error('本机保存的连接不可用，请重新导入')
  return { ...profile }
}
export async function editDevice(input) {
  if (!storage || writing) throw Error('无法写入本机连接，请稍后重试')
  writing = true
  try {
    if (input.action === 'unlock') {
      if (!unreadable || !fs.existsSync(file)) throw Error('没有等待解锁的连接')
      try {
        await unlock(Date.now() + timeout)
      } catch {
        throw Error('未能解锁，原文件保留。请检查系统钥匙串或改用临时连接。')
      }
      return
    }
    if (input.action === 'forget') {
      fs.rmSync(file, { force: true })
      profile = null
      unreadable = false
      return
    }
    if (input.action !== 'save') throw Error('连接操作无效')
    const data = { ...validate(input), id: randomUUID() }
    await persist(data, Date.now() + timeout)
    profile = data
    unreadable = false
  } finally {
    writing = false
  }
}
