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
  writing = false
function validate(value) {
  const a = importedAI(JSON.stringify(value))
  if (!a.model || !a.key || a.protocol === 'ollama') throw Error('保存到本机前请填写地址、模型和密钥')
  publicUrl(a.endpoint)
  if (a.endpoint.includes(a.key) || a.model.includes(a.key)) throw Error('请把密钥单独填入密钥栏')
  return a
}
async function persist(current) {
  if (!(await storage.isAsyncEncryptionAvailable()))
    throw Error('系统加密存储暂不可用，请只在当前窗口使用')
  const data = await storage.encryptStringAsync(JSON.stringify(current))
  fs.writeFileSync(file + '.tmp', data, { mode: 0o600 })
  fs.renameSync(file + '.tmp', file)
}
export async function installDevice(vault, dir, access) {
  token = access
  storage = vault
  file = path.join(dir, 'ai-connection.bin')
  profile = null
  unreadable = false
  if (!fs.existsSync(file)) return
  try {
    const { result, shouldReEncrypt } = await storage.decryptStringAsync(fs.readFileSync(file))
    const old = JSON.parse(result)
    if (!old.id) throw Error()
    profile = { ...validate(old), id: old.id }
    if (shouldReEncrypt) await persist(profile)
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
    if (input.action === 'forget') {
      fs.rmSync(file, { force: true })
      profile = null
      unreadable = false
      return
    }
    if (input.action !== 'save') throw Error('连接操作无效')
    const data = { ...validate(input), id: randomUUID() }
    await persist(data)
    profile = data
    unreadable = false
  } finally {
    writing = false
  }
}
