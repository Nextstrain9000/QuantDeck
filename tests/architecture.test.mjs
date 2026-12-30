import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, relative, sep } from 'node:path'
import { isBuiltin } from 'node:module'
import { parseSync } from 'vite'

// Check imports statically without starting a market data process or loading user data.
function imports(file, source) {
  const { module, errors } = parseSync(file, source)
  assert.equal(errors.length, 0, file)
  const dynamic = module.dynamicImports.map(({ moduleRequest: { start, end } }) => {
    const path = source.slice(start, end)
    if (!/^(['"])[^'"]+\1$/.test(path)) throw Error(file + ' uses a non-literal module path')
    return path.slice(1, -1)
  })
  return [
    ...module.staticImports.map((x) => x.moduleRequest.value),
    ...module.staticExports.flatMap((x) => x.entries.map((e) => e.moduleRequest?.value).filter(Boolean)),
    ...dynamic,
  ]
}
export function enforce(file, source) {
  const [root, sub] = file.split('/')
  for (const id of imports(file, source)) {
    const edge = file + ' → ' + id
    if (!id.startsWith('.')) {
      if (root === 'shared') assert.fail('Shared research must be runtime independent: ' + edge)
      if (root === 'src') assert.ok(!isBuiltin(id) && id !== 'electron' && sub !== 'research', edge)
      if (root === 'server') assert.ok(!/^(react|react-dom|electron)(\/|$)/.test(id), edge)
      continue
    }
    const path = resolve(dirname(file), id)
    const target = relative(process.cwd(), path).split(sep).join('/')
    assert.ok(target.startsWith(root + '/') || target.startsWith('shared/'), edge)
    if (root === 'src' && sub === 'research')
      assert.ok(!target.endsWith('.tsx') && !existsSync(path + '.tsx'), edge)
  }
}
test('runtime dependencies stay on their side of the research boundary', () => {
  for (const dir of ['server', 'src', 'shared'])
    for (const entry of readdirSync(dir, { recursive: true })) {
      if (!/\.(ts|tsx|mjs)$/.test(entry)) continue
      const file = dir + '/' + entry.split(sep).join('/')
      enforce(file, readFileSync(file, 'utf8'))
    }
})
test('architecture guard rejects an inverted dependency through imports, lazy imports or re-exports', () => {
  for (const s of [
    "import '../server/study.mjs'",
    "import('node:fs')",
    "export {studio} from '../src/studio'",
  ]) {
    assert.throws(() => enforce('shared/rule.mjs', s))
  }
  assert.throws(() => enforce('src/research/context.ts', "import {Scorecard} from '../Scorecard'"))
})
