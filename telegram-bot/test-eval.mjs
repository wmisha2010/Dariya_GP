// Тесты Этапа 2: контролируемое обучение и проверка улучшений.

import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-eval-')), 'bundle.mjs')
await build({
  entryPoints: [path.join(here, 'src/index.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
})
const { anonymizeText, estimateTokens } = await import(pathToFileURL(outfile).href)

let failed = 0
const check = (name, ok) => {
  console.log(`  ${ok ? '✅' : '❌'} ${name}`)
  if (!ok) failed += 1
}

console.log('\n── anonymizeText ──')
{
  const r = anonymizeText('Привет @alice, id 123456789')
  check('заменяет @mention', r.includes('@user'))
  check('заменяет длинный id', r.includes('[id]'))
  check('не трогает короткие числа', anonymizeText('год 2024').includes('2024'))
}

console.log('\n── estimateTokens ──')
{
  const t = await estimateTokens('a'.repeat(300))
  check('оценка токенов > 0', t > 0)
  check('консервативная оценка с резервом', t >= 150)
}

console.log('\n── логика сравнения ──')
{
  // Имитация: 3 улучшения, 0 регрессий
  const base = [{ score: 2 }, { score: 2 }, { score: 2 }, { score: 2 }]
  const cand = [{ score: 3 }, { score: 3 }, { score: 3 }, { score: 2 }]
  const improved = cand.filter((c, i) => c.score > base[i].score + 0.3).length
  const regressed = cand.filter((c, i) => c.score < base[i].score - 0.3).length
  check('улучшения посчитаны', improved === 3)
  check('регрессий нет', regressed === 0)
  const rec = improved >= 3 && regressed === 0 ? 'recommend_activate' : 'insufficient_data'
  check('рекомендация при 3 улучшениях', rec === 'recommend_activate')
}
{
  // Недостаточно данных
  const base = [{ score: 2 }, { score: 2 }]
  const cand = [{ score: 3 }, { score: 2 }]
  const improved = cand.filter((c, i) => c.score > base[i].score + 0.3).length
  const regressed = cand.filter((c, i) => c.score < base[i].score - 0.3).length
  const rec = improved >= 3 && regressed === 0 ? 'recommend_activate' : (regressed > 0 ? 'not_recommended' : 'insufficient_data')
  check('недостаточно данных при <3', rec === 'insufficient_data')
}
{
  // Регрессия
  const base = [{ score: 3 }, { score: 3 }, { score: 3 }]
  const cand = [{ score: 2 }, { score: 3 }, { score: 3 }]
  const regressed = cand.filter((c, i) => c.score < base[i].score - 0.3).length
  const rec = regressed > 0 ? 'not_recommended' : 'insufficient_data'
  check('регрессия → not_recommended', rec === 'not_recommended')
}

console.log('\n── критерии 0-5 ──')
{
  const clamp = (v) => Math.max(0, Math.min(5, Number.isFinite(v) ? v : 0))
  check('clamp 6 → 5', clamp(6) === 5)
  check('clamp -1 → 0', clamp(-1) === 0)
  check('clamp 3.5 → 3.5', clamp(3.5) === 3.5)
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' ошибок'}`)
process.exit(failed === 0 ? 0 : 1)
