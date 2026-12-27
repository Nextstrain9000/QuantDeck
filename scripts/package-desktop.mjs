import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
const root = process.cwd()
const platform = process.argv[2] || process.platform
const arch = process.argv[3] || (platform === 'win32' ? 'x64' : process.arch)
if (!['darwin', 'win32'].includes(platform) || !['arm64', 'x64'].includes(arch))
  throw Error('需要指定 darwin 或 win32，以及 arm64 或 x64')
const stage = resolve('.build', 'source-' + platform)
rmSync(stage, { force: true, recursive: true })
mkdirSync(stage, { recursive: true })
for (const f of ['desktop', 'server', 'shared', 'dist', 'package.json', 'package-lock.json']) {
  cpSync(join(root, f), join(stage, f), { recursive: true })
}
execFileSync(
  process.execPath,
  [process.env.npm_execpath, 'ci', '--omit=dev', '--ignore-scripts', '--no-fund', '--no-audit'],
  { cwd: stage, stdio: 'inherit' },
)
const pkg = JSON.parse(readFileSync(join(root, 'package.json')))
writeFileSync(
  join(stage, 'package.json'),
  JSON.stringify({
    name: 'quantdeck',
    productName: 'QuantDeck',
    version: pkg.version,
    main: 'desktop/main.cjs',
    type: 'module',
    dependencies: pkg.dependencies,
  }),
)
const options = {
  dir: stage,
  out: resolve('release'),
  platform,
  arch,
  name: 'QuantDeck',
  executableName: 'QuantDeck',
  appBundleId: 'app.quantdeck.research',
  electronVersion: '45.8.2',
  icon: platform === 'darwin' ? resolve('desktop/quantdeck.icns') : undefined,
  asar: true,
  prune: false,
  overwrite: true,
  ...(process.env.ELECTRON_CACHE ? { download: { cacheRoot: process.env.ELECTRON_CACHE } } : {}),
}
const [output] = await packager(options)
if (platform === 'darwin' && process.platform === 'darwin')
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', join(output, 'QuantDeck.app')], {
    stdio: 'inherit',
  })
console.log(output)
