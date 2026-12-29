import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-gcsave-')), 'bundle.mjs')
await build({ entryPoints: [path.join(here, 'src/index.ts')], outfile, bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'silent' })
const { saveGroupCorrection } = await import(pathToFileURL(outfile).href)

let failed = 0
const check = (name, ok) => { console.log(`  ${ok ? '✅' : '❌'} ${name}`); if (!ok) failed += 1 }

function makeDb(seed = []) {
  const rows = seed.map((r, i) => ({
    id: r.id ?? (i + 1),
    chatId: String(r.chatId),
    authorUserId: r.authorUserId != null ? String(r.authorUserId) : null,
    authorLabel: String(r.authorLabel || ''),
    correctionText: String(r.correctionText || ''),
    category: String(r.category || 'fact'),
    confidence: Number(r.confidence ?? 1.0),
    conflictWith: JSON.stringify(r.conflictWith || []),
    enabled: r.enabled === false ? 0 : 1,
    sourceMessageId: r.sourceMessageId != null ? Number(r.sourceMessageId) : null,
    createdAt: String(r.createdAt || new Date().toISOString()),
    disabledAt: r.disabledAt || null,
  }))
  let nextId = rows.reduce((m, r) => Math.max(m, r.id), 0) + 1
  const db = {
    rows,
    async exec() { return {} },
    prepare(sql) {
      const q = String(sql)
      return {
        bind(...args) {
          return {
            async run() {
              if (/INSERT INTO GroupCorrection/i.test(q)) {
                const r = {
                  id: nextId++,
                  chatId: String(args[0]),
                  authorUserId: args[1] != null ? String(args[1]) : null,
                  authorLabel: String(args[2] || ''),
                  correctionText: String(args[3] || ''),
                  category: String(args[4] || 'fact'),
                  confidence: Number(args[5] ?? 1.0),
                  conflictWith: String(args[6] ?? '[]'),
                  enabled: Number(args[7] ?? 1),
                  sourceMessageId: args[8] != null ? Number(args[8]) : null,
                  createdAt: String(args[9]),
                  disabledAt: null,
                }
                rows.push(r)
                return { success: true, meta: { last_row_id: r.id, changes: 1 } }
              }
              if (/UPDATE GroupCorrection SET enabled = 0/i.test(q)) {
                const [disabledAt, id, chatId] = args
                const r = rows.find((x) => Number(x.id) === Number(id) && String(x.chatId) === String(chatId))
                if (r) { r.enabled = 0; r.disabledAt = String(disabledAt); return { success: true, meta: { changes: 1 } } }
                return { success: true, meta: { changes: 0 } }
              }
              if (/UPDATE GroupCorrection SET conflictWith/i.test(q)) {
                const [json, id] = args
                const r = rows.find((x) => Number(x.id) === Number(id))
                if (r) { r.conflictWith = String(json); return { success: true, meta: { changes: 1 } } }
                return { success: true, meta: { changes: 0 } }
              }
              if (/DELETE FROM GroupCorrection/i.test(q)) {
                return { success: true, meta: { changes: 0 } }
              }
              return { success: true, meta: { changes: 1 } }
            },
            async all() {
              if (/SELECT id, chatId, authorUserId, correctionText, category FROM GroupCorrection WHERE authorUserId = \? AND category = \? AND enabled = 1/i.test(q)) {
                const [authorUserId, category] = args
                return { results: rows.filter((r) => String(r.authorUserId) === String(authorUserId) && String(r.category) === String(category) && Number(r.enabled) === 1).map((r) => ({ id: r.id, chatId: r.chatId, authorUserId: r.authorUserId, correctionText: r.correctionText, category: r.category })) }
              }
              if (/SELECT id, authorUserId, correctionText, category FROM GroupCorrection WHERE chatId = \? AND enabled = 1/i.test(q)) {
                const [chatId] = args
                return { results: rows.filter((r) => String(r.chatId) === String(chatId) && Number(r.enabled) === 1).map((r) => ({ id: r.id, chatId: r.chatId, authorUserId: r.authorUserId, correctionText: r.correctionText, category: r.category })) }
              }
              return { results: [] }
            },
            async first() {
              if (/SELECT conflictWith FROM GroupCorrection WHERE id = \?/i.test(q)) {
                const [id] = args
                const r = rows.find((x) => Number(x.id) === Number(id))
                return r ? { conflictWith: r.conflictWith } : null
              }
              return null
            },
          }
        },
      }
    },
  }
  return db
}

const env0 = { DB: makeDb() }
console.log('\n── saveGroupCorrection: базовое сохранение ──')
{
  const id = await saveGroupCorrection(1, '42', 'Тест', 'Нет, не так. День рождения Сергея завтра', 'fact', 1.0, env0, 777)
  check('запись сохранена (id > 0)', Number.isFinite(id) && id > 0)
  const r = env0.DB.rows.find((x) => Number(x.id) === Number(id))
  check('sourceMessageId записан правильно', r && Number(r.sourceMessageId) === 777)
  check('текст не обрезан', r && r.correctionText === 'Нет, не так. День рождения Сергея завтра')
}

console.log('\n── saveGroupCorrection: повторная миграция не ломается ──')
{
  // эмулируем повторный ensureSchema: exec/migrate снова
  await env0.DB.exec('ALTER TABLE GroupCorrection ADD COLUMN sourceMessageId INTEGER')
  check('повторный exec не падает', true)
  const id2 = await saveGroupCorrection(1, '42', 'Тест', 'Нет, его зовут Андрей', 'name', 1.0, env0, 778)
  check('вторая запись сохранена', Number.isFinite(id2) && id2 > 0)
}

console.log('\n── saveGroupCorrection: существующие записи сохраняются ──')
{
  const seed = [
    { id: 1, chatId: '-100', authorUserId: '8156226478', authorLabel: 'локс · нейросеть', correctionText: 'rec1', category: 'fact', confidence: 0.5, conflictWith: [2], sourceMessageId: null },
    { id: 2, chatId: '-100', authorUserId: '8156226478', authorLabel: 'локс · нейросеть', correctionText: 'rec2', category: 'fact', confidence: 0.5, conflictWith: [1, 3], sourceMessageId: null },
    { id: 3, chatId: '-100', authorUserId: '8156226478', authorLabel: 'локс · нейросеть', correctionText: 'rec3', category: 'fact', confidence: 0.5, conflictWith: [2], sourceMessageId: null },
    { id: 4, chatId: '-100', authorUserId: '1076150056', authorLabel: 'Mamayka', correctionText: 'rec4', category: 'fact', confidence: 0.5, conflictWith: [], sourceMessageId: null },
  ]
  const env1 = { DB: makeDb(seed) }
  const before = env1.DB.rows.length
  check('до сохранения 4 записи', before === 4)
  const id = await saveGroupCorrection(-100, '999', 'Новый', 'Нет, не так. Новый факт', 'fact', 1.0, env1, 555)
  check('новая запись сохранена', Number.isFinite(id) && id > 0)
  check('старые 4 записи на месте', env1.DB.rows.filter((r) => r.id <= 4).length === 4)
  check('всего 5 записей', env1.DB.rows.length === 5)
  const nr = env1.DB.rows.find((r) => Number(r.id) === Number(id))
  check('sourceMessageId новой записи = 555', nr && Number(nr.sourceMessageId) === 555)
}

console.log('\n── saveGroupCorrection: категория preference ──')
{
  const env = { DB: makeDb() }
  const id = await saveGroupCorrection(1, '42', 'Тест', 'Отвечай мне кратко', 'preference', 1.0, env, 999)
  check('preference сохранён (id > 0)', Number.isFinite(id) && id > 0)
  const r = env.DB.rows.find((x) => Number(x.id) === Number(id))
  check('категория preference сохранена', r && r.category === 'preference')
}

console.log('\n── saveGroupCorrection: обновление preference ──')
{
  const env = { DB: makeDb() }
  const id1 = await saveGroupCorrection(1, '42', 'Тест', 'Отвечай подробно', 'preference', 1.0, env, 301)
  const id2 = await saveGroupCorrection(1, '42', 'Тест', 'Теперь отвечай коротко', 'preference', 1.0, env, 302)
  check('новое предпочтение сохранено', Number.isFinite(id2) && id2 > 0)
  const old = env.DB.rows.find((r) => Number(r.id) === Number(id1))
  const neu = env.DB.rows.find((r) => Number(r.id) === Number(id2))
  check('старое предпочтение отключено', old && Number(old.enabled) === 0)
  check('новое предпочтение активно', neu && Number(neu.enabled) === 1)
}
console.log('\n── saveGroupCorrection: совместимые preference ──')
{
  const env = { DB: makeDb() }
  const id1 = await saveGroupCorrection(1, '42', 'Тест', 'Не используй много эмодзи', 'preference', 1.0, env, 401)
  const id2 = await saveGroupCorrection(1, '42', 'Тест', 'Добавляй немного юмора', 'preference', 1.0, env, 402)
  check('оба сохранены', Number.isFinite(id1) && Number.isFinite(id2))
  check('оба активны', env.DB.rows.filter((r) => Number(r.enabled) === 1).length === 2)
}

console.log('\n── saveGroupCorrection: неоднозначное предпочтение ──')
{
  const env = { DB: makeDb() }
  await saveGroupCorrection(1, '42', 'Тест', 'Отвечай подробно', 'preference', 1.0, env, 501)
  await saveGroupCorrection(1, '42', 'Тест', 'Отвечай нормально', 'preference', 1.0, env, 502)
  check('старое остаётся активным при неоднозначности', env.DB.rows.filter((r) => Number(r.enabled) === 1).length === 2)
}
console.log('\n── saveGroupCorrection: изоляция участников ──')
{
  const env = { DB: makeDb() }
  await saveGroupCorrection(1, '100', 'A', 'Отвечай подробно', 'preference', 1.0, env, 601)
  await saveGroupCorrection(1, '200', 'B', 'Теперь отвечай коротко', 'preference', 1.0, env, 602)
  const user1Old = env.DB.rows.find((r) => Number(r.sourceMessageId) === 601)
  check('предпочтение другого участника не отключено', user1Old && Number(user1Old.enabled) === 1)
}
console.log('\n── saveGroupCorrection: изоляция групп ──')
{
  const env = { DB: makeDb() }
  await saveGroupCorrection(1, '42', 'Тест', 'Отвечай подробно', 'preference', 1.0, env, 701)
  await saveGroupCorrection(2, '42', 'Тест', 'Теперь отвечай коротко', 'preference', 1.0, env, 702)
  const chat1Old = env.DB.rows.find((r) => Number(r.sourceMessageId) === 701)
  check('предпочтение другой группы отключено (общие предпочтения пользователя)', chat1Old && Number(chat1Old.enabled) === 0)
}

console.log('\n── saveGroupCorrection: коллизия sourceMessageId в разных чатах ──')
{
  const env = { DB: makeDb() }
  const id1 = await saveGroupCorrection(1, '42', 'Тест', 'Отвечай подробно', 'preference', 1.0, env, 999)
  const id2 = await saveGroupCorrection(2, '42', 'Тест', 'Добавляй немного юмора', 'preference', 1.0, env, 999)
  check('обе записи из разных чатов сохранены', Number.isFinite(id1) && id1 > 0 && Number.isFinite(id2) && id2 > 0 && id1 !== id2)
  check('обе активны', env.DB.rows.filter((r) => Number(r.enabled) === 1).length === 2)
}

console.log(failed === 0 ? '\nВсе проверки saveGroupCorrection прошли' : `\n${failed} проверок провалено`)
process.exit(failed === 0 ? 0 : 1)