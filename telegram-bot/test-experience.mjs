import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-exp-')), 'bundle.mjs')
await build({
  entryPoints: [path.join(here, 'src/index.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
})
const { loadRelevantExperience, applyExperienceToPrompt } = await import(pathToFileURL(outfile).href)

let failed = 0
const check = (name, ok) => {
  console.log(`  ${ok ? '✅' : '❌'} ${name}`)
  if (!ok) failed += 1
}

const rules = [
  { id: 1, title: 'Короткие ответы', category: 'style', content: 'Отвечай коротко', priority: 1, conflictsWith: [] },
  { id: 2, title: 'Поиск людей', category: 'search', content: 'Не притягивай посторонних', priority: 2, conflictsWith: [] },
  { id: 3, title: 'Цены', category: 'price', content: 'Выводи конкретные суммы', priority: 1, conflictsWith: [2] },
]

console.log('\n── loadRelevantExperience ──')
{
  const res = loadRelevantExperience('поиск людей', rules)
  check('находит релевантное правило', res.length > 0)
  check('правило поиска выбрано', res.some(r => r.id === 2))
}
{
  const res = loadRelevantExperience('абракадабра xyz', rules)
  check('нет совпадений → пусто', res.length === 0)
}
{
  // Конфликт: правило 2 и 3 конфликтуют
  const res = loadRelevantExperience('цены поиск человек', rules)
  const ids = res.map(r => r.id)
  check('не применяются конфликтующие одновременно', !(ids.includes(2) && ids.includes(3)))
}
{
  // Лимит 5 правил
  const many = Array.from({ length: 10 }, (_, i) => ({ id: 10 + i, title: 'rule', category: 'cat', content: 'c', priority: 0, conflictsWith: [] }))
  const res = loadRelevantExperience('rule cat', many)
  check('не более 5 правил', res.length <= 5)
}
{
  // Лимит 500 символов
  const big = [{ id: 99, title: 'big', category: 'x', content: 'a'.repeat(600), priority: 1, conflictsWith: [] }]
  const res = loadRelevantExperience('x', big)
  check('правило >500 символов не применяется', res.length === 0)
}

console.log('\n── applyExperienceToPrompt ──')
{
  const base = 'SYSTEM PROMPT'
  const res = applyExperienceToPrompt(base, [{ title: 'T', content: 'C' }])
  check('добавляет блок', res.includes('[Накопленный опыт]'))
  check('содержит правило', res.includes('T: C'))
  check('сохраняет базовый промпт', res.includes('SYSTEM PROMPT'))
}
{
  const base = 'SYSTEM PROMPT'
  const res = applyExperienceToPrompt(base, [])
  check('пустой список → без изменений', res === base)
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' ошибок'}`)
process.exit(failed === 0 ? 0 : 1)
