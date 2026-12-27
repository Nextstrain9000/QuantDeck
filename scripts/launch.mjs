import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
if (fs.existsSync('.env')) process.loadEnvFile('.env')
const address = 'http://127.0.0.1:' + (process.env.PORT || 4173)
async function running() {
  try {
    const response = await fetch(address + '/manifest.webmanifest', {
      signal: AbortSignal.timeout(1400),
    })
    return (await response.json()).short_name === 'QuantDeck'
  } catch {
    return false
  }
}
function browse() {
  console.log('打开 ' + address)
  if (process.platform === 'darwin') spawn('open', [address])
  else if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', address])
}
function npm(args) {
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
    shell: process.platform === 'win32',
    stdio: 'inherit',
  })
  if (result.status !== 0) throw Error('请检查网络与 Node.js 版本')
}
if (await running()) browse()
else {
  if (!fs.existsSync('node_modules/express/package.json')) npm(['ci'])
  if (!fs.existsSync('dist/index.html')) npm(['run', 'build'])
  console.log('保留本窗口以便运行提醒和模拟交易。可按 Ctrl+C 停止。')
  await import('../server/main.mjs')
  browse()
}
