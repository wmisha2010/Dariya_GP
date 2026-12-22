import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-gc-')), 'bundle.mjs')
await build({
  entryPoints: [path.join(here, 'src/index.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
})
const { detectGroupCorrection, loadRelevantGroupCorrections, applyGroupCorrectionsToPrompt } = await import(pathToFileURL(outfile).href)

let failed = 0
const check = (name, ok) => {
  console.log(`  ${ok ? '✅' : '❌'} ${name}`)
  if (!ok) failed += 1
}

console.log('\n── detectGroupCorrection: базовые ──')
{
  const r = detectGroupCorrection('Нет, не так. У Сергея день рождения завтра')
  check('явное исправление распознаётся', r.isCorrection === true)
}
{
  const r = detectGroupCorrection('ты ошиблась, правильно будет завтра')
  check('ты ошиб → исправление', r.isCorrection === true)
  check('высокая уверенность', r.confidence === 1.0)
}
{
  const r = detectGroupCorrection('хаха прикол, у Сергея завтра')
  check('шутка не исправление', r.isCorrection === false)
}
{
  const r = detectGroupCorrection('я не согласен с тобой')
  check('несогласие не исправление', r.isCorrection === false)
}
{
  const r = detectGroupCorrection('правильно будет завтра, это правило')
  check('категория rule', r.category === 'rule')
}
{
  const r = detectGroupCorrection('Нет, не так. Правильно будет 15.03')
  check('категория fact по дате', r.category === 'fact')
}

console.log('\n── detectGroupCorrection: новые сценарии ──')
{
  const r = detectGroupCorrection('Дарья, ты перепутала имена')
  check('перепутала имена → исправление', r.isCorrection === true)
  check('категория name', r.category === 'name')
}
{
  const r = detectGroupCorrection('Нет, его зовут Андрей')
  check('зовут Андрей → исправление', r.isCorrection === true)
  check('категория name', r.category === 'name')
}
{
  const r = detectGroupCorrection('Я же говорил, что мы играем завтра')
  check('я же говорил → исправление', r.isCorrection === true)
}
{
  const r = detectGroupCorrection('Не так, у нас другое правило')
  check('не так + другое правило → исправление', r.isCorrection === true)
  check('категория rule', r.category === 'rule')
}
{
  const r = detectGroupCorrection('обычный разговор о погоде')
  check('обычный разговор не исправление', r.isCorrection === false)
}
{
  const r = detectGroupCorrection('сегодня хорошая погода, ха-ха')
  check('шутка с хаха не исправление', r.isCorrection === false)
}

console.log('\n── loadRelevantGroupCorrections ──')
{
  const corrs = [
    { id: 1, correctionText: 'Сергей день рождения завтра', category: 'fact', confidence: 1.0, conflictWith: [] },
    { id: 2, correctionText: 'Андрей день рождения сегодня', category: 'fact', confidence: 0.5, conflictWith: [] },
  ]
  const res = loadRelevantGroupCorrections('когда день рождения Сергея?', corrs)
  check('находит релевантное', res.length > 0)
  check('высокая уверенность первая', res[0].confidence === 1.0)
}
{
  const res = loadRelevantGroupCorrections('абракадабра', [{ id: 1, correctionText: 'x', category: 'fact', confidence: 1.0, conflictWith: [] }])
  check('мало коррекций → возвращает', res.length === 1)
}
{
  // конфликт: две коррекции с общими словами и conflictWith
  const corrs = [
    { id: 1, correctionText: 'Сергей день рождения завтра', category: 'fact', confidence: 1.0, conflictWith: [2] },
    { id: 2, correctionText: 'Сергей день рождения сегодня', category: 'fact', confidence: 0.5, conflictWith: [1] },
  ]
  const res = loadRelevantGroupCorrections('день рождения Сергея', corrs)
  check('конфликт → только одна', res.length === 1)
  check('выбрана более уверенная', res[0].confidence === 1.0)
}

console.log('\n── applyGroupCorrectionsToPrompt ──')
{
  const base = 'SYSTEM'
  const res = applyGroupCorrectionsToPrompt(base, [{ correctionText: 'Сергей завтра' }])
  check('добавляет блок', res.includes('[Исправления группы]'))
  check('содержит текст', res.includes('Сергей завтра'))
  check('сохраняет базу', res.includes('SYSTEM'))
}
{
  const base = 'SYSTEM'
  const res = applyGroupCorrectionsToPrompt(base, [])
  check('пусто → без изменений', res === base)
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' ошибок'}`)
process.exit(failed === 0 ? 0 : 1)
