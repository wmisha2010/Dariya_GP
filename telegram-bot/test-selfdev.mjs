// Тесты Этапа 1: самоанализ и накопление опыта.
// Проверяем парсинг ответа самоанализа и базовые инварианты.

import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-selfdev-')), 'bundle.mjs')
await build({
  entryPoints: [path.join(here, 'src/index.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
})
const { parseSelfAnalysis } = await import(pathToFileURL(outfile).href)

let failed = 0
const check = (name, ok) => {
  console.log(`  ${ok ? '✅' : '❌'} ${name}`)
  if (!ok) failed += 1
}

console.log('\n── parseSelfAnalysis ──')
{
  const r = parseSelfAnalysis('{"summary":"ok","issues":["a"],"suggestions":["b"],"candidatePrompt":null}')
  check('summary', r.summary === 'ok')
  check('issues', Array.isArray(r.issues) && r.issues[0] === 'a')
  check('suggestions', Array.isArray(r.suggestions) && r.suggestions[0] === 'b')
  check('candidatePrompt null', r.candidatePrompt === null)
}
{
  const r = parseSelfAnalysis('{"summary":"x","issues":[],"suggestions":[],"candidatePrompt":"PROMPT"}')
  check('candidatePrompt сохранён', r.candidatePrompt === 'PROMPT')
}
{
  const r = parseSelfAnalysis('not json')
  check('невалидный JSON → summary из текста', typeof r.summary === 'string' && r.summary.length > 0)
  check('невалидный JSON → issues пустой', Array.isArray(r.issues) && r.issues.length === 0)
}
{
  const long = 'x'.repeat(30000)
  const r = parseSelfAnalysis(JSON.stringify({ summary: 's', issues: [], suggestions: [], candidatePrompt: long }))
  check('candidatePrompt обрезан до 20000', r.candidatePrompt.length <= 20000)
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' ошибок'}`)
process.exit(failed === 0 ? 0 : 1)
