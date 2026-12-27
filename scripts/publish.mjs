// Create a new private repository only. Never retarget an existing origin or force a push.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
function run(command, args, options = {}) {
  const r = spawnSync(command, args, { encoding: 'utf8', stdio: 'inherit', ...options })
  if (r.status !== 0) throw Error(r.error?.message || command + ' 执行失败。请检查上面的提示。')
  return r.stdout?.trim()
}
const read = (...args) => run('git', args, { stdio: 'pipe' })
const cli =
  process.env.GH_EXECUTABLE ||
  (!spawnSync('gh', ['--version']).error
    ? 'gh'
    : existsSync('../../work/gh')
      ? resolve('../../work/gh')
      : 'gh')
try {
  if (spawnSync(cli, ['--version']).status !== 0)
    throw Error('请先安装 GitHub CLI（https://cli.github.com/）')
  if (!existsSync('.git')) throw Error('请在原始本地 Git 仓库中运行，或先初始化并提交源码。')
  if (read('remote').split('\n').includes('origin'))
    throw Error('已配置 origin。请先核对 git remote -v，再使用 git push。')
  if (read('status', '--porcelain')) throw Error('有未提交修改，请先检查并提交项目。')
  if (
    read('ls-files')
      .split('\n')
      .some((f) => /^data\/|^\.env($|\.(?!example$))|^node_modules\//.test(f))
  )
    throw Error('发现私密文件或依赖被追踪，请检查 Git 历史。')
  if (spawnSync(cli, ['auth', 'status', '--hostname', 'github.com']).status !== 0)
    run(cli, [
      'auth',
      'login',
      '--hostname',
      'github.com',
      '--web',
      '--git-protocol',
      'https',
      '--skip-ssh-key',
    ])
  const name = process.argv[2] || 'QuantDeck'
  if (!/^[a-zA-Z0-9_-]{1,70}$/.test(name)) throw Error('仓库名称仅限字母、数字、连字符和下划线。')
  run('git', ['config', '--local', '--replace-all', 'credential.https://github.com.helper', ''])
  run('git', [
    'config',
    '--local',
    '--add',
    'credential.https://github.com.helper',
    '!"' + cli + '" auth git-credential',
  ])
  run(cli, [
    'repo',
    'create',
    name,
    '--private',
    '--source=.',
    '--remote=origin',
    '--push',
    '--description',
    'QuantDeck · 股票与基金研究、策略回测、模拟交易、智能提醒和 AI 分析',
  ])
  const remote = read('ls-remote', 'origin', 'refs/heads/main').split(/\s+/)[0]
  if (remote !== read('rev-parse', 'HEAD')) throw Error('未能确认远端 main，请检查仓库。')
  console.log('推送完成 · ' + read('remote', 'get-url', 'origin'))
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
