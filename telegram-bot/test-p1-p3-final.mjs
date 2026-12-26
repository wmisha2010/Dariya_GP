import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-p1p3-')), 'bundle.mjs')
await build({ entryPoints: [path.join(here, 'src/index.ts')], outfile, bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'silent' })
const mod = await import(pathToFileURL(outfile).href)
const { isOwnerGroupHistoryTriggerExport: isTrigger, isOwnerHistoryClarificationExport: isClar } = mod

let failed = 0
const check = (name, ok) => { console.log(`  ${ok ? '✅' : '❌'} ${name}`); if (!ok) failed++ }

const env = { MUSIC_CHAT_ID: '-1002565914866', OWNER_USER_ID: '501', OWNER_ID: '501' }

console.log('── P1 финальные исправления ──')
const pos = ['Кто был против?','Кто возражал?','Кто не согласился?','Что осталось нерешённым?','Что так и не решили?','Какие вопросы остались открытыми?','Вадим поддержал эту идею?','Вадим согласился с Lift?','Все согласились с предложением?']
for (const q of pos) check('P1: ' + q + ' -> true', await isTrigger(q, env) === true)
const neg = ['Какая сегодня погода?','Сколько стоит подписка?','Привет, как дела?','Купи молоко']
for (const q of neg) check('P1: ' + q + ' -> false', await isTrigger(q, env) === false)

console.log('── P3 финальные исправления ──')
check('P3: Что осталось нерешённым? -> уточнение', isClar('Что осталось нерешённым?') === true)
check('P3: Кто был против? -> уточнение', isClar('Кто был против?') === true)
check('P3: Какие были возражения? -> уточнение', isClar('Какие были возражения?') === true)
check('P3: Чем всё закончилось? -> уточнение', isClar('Чем всё закончилось?') === true)
check('P3: Что ещё обсуждали? -> уточнение', isClar('Что ещё обсуждали?') === true)
check('P3: Привет, как дела? -> не уточнение', isClar('Привет, как дела?') === false)

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' провалов'}`)
process.exit(failed > 0 ? 1 : 0)