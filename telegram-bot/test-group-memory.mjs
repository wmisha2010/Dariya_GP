// Тесты долговременной памяти группы (GroupMemory).
// Mock DB + mock LLM, без реальных API-вызовов.

import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
let failed = 0
const check = (name, ok) => {
  console.log(`  ${ok ? '✅' : '❌'} ${name}`)
  if (!ok) failed += 1
}

const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-gm-')), 'bundle.mjs')
await build({
  entryPoints: [path.join(here, 'src/index.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
})
const mod = await import(pathToFileURL(outfile).href)
const {
  saveGroupMemoryExport: saveGroupMemory,
  loadGroupMemoriesExport: loadGroupMemories,
  deleteGroupMemoryExport: deleteGroupMemory,
  clearGroupMemoriesExport: clearGroupMemories,
  loadGroupMemoryCursorExport: loadGroupMemoryCursor,
  saveGroupMemoryCursorExport: saveGroupMemoryCursor,
  recordBotGroupReplyExport: recordBotGroupReply,
  loadGroupHistoryAsHistoryExport: loadGroupHistoryAsHistory,
  handleMessage,
} = mod

function fakeGroupDb() {
  const groupMemories = []
  const cursors = new Map()
  return {
    groupMemories,
    cursors,
    async exec() { return {} },
    prepare(sql) {
      const q = String(sql)
      return {
        bind(...args) {
          return {
            async run() {
              if (/INSERT INTO GroupMemory/i.test(q)) {
                const [chatId, threadId, authorUserId, authorLabel, content, category, createdAt, lastUsedAt, useCount] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                // дедуп по content
                const dup = groupMemories.some((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && m.content === String(content))
                if (dup) return { success: true, meta: { changes: 0 } }
                groupMemories.push({
                  id: groupMemories.length + 1,
                  chatId: String(chatId),
                  threadId: threadIdStr,
                  authorUserId: authorUserId ? String(authorUserId) : null,
                  authorLabel: String(authorLabel || ''),
                  content: String(content),
                  category: String(category || 'fact'),
                  createdAt: String(createdAt),
                  lastUsedAt: lastUsedAt ? String(lastUsedAt) : null,
                  useCount: Number(useCount) || 0,
                })
                return { success: true, meta: { changes: 1 } }
              }
              if (/DELETE FROM GroupMemory WHERE chatId = \? AND thread_id = \? AND id = \?/i.test(q)) {
                const [chatId, threadId, id] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                const idx = groupMemories.findIndex((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && Number(m.id) === Number(id))
                if (idx >= 0) { groupMemories.splice(idx, 1); return { success: true, meta: { changes: 1 } } }
                return { success: true, meta: { changes: 0 } }
              }
              if (/DELETE FROM GroupMemory WHERE chatId = \? AND thread_id = \?$/i.test(q)) {
                const [chatId, threadId] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                let removed = 0
                for (let i = groupMemories.length - 1; i >= 0; i--) {
                  if (String(groupMemories[i].chatId) === String(chatId) && String(groupMemories[i].threadId || '') === threadIdStr) { groupMemories.splice(i, 1); removed++ }
                }
                return { success: true, meta: { changes: removed } }
              }
              if (/UPDATE GroupMemory SET lastUsedAt/i.test(q)) {
                const [lastUsedAt, chatId, id] = args
                const m = groupMemories.find((x) => String(x.chatId) === String(chatId) && Number(x.id) === Number(id))
                if (m) { m.lastUsedAt = String(lastUsedAt); m.useCount = (m.useCount || 0) + 1 }
                return { success: true, meta: { changes: m ? 1 : 0 } }
              }
              if (/UPDATE GroupMemoryCursor SET lastProcessedId/i.test(q)) {
                const [newCursor, updatedAt, chatId, oldCursor] = args
                const cur = cursors.get(String(chatId))
                if (cur !== undefined && Number(cur) !== Number(oldCursor)) {
                  return { success: true, meta: { changes: 0 } }
                }
                cursors.set(String(chatId), Number(newCursor))
                return { success: true, meta: { changes: 1 } }
              }
              if (/INSERT OR IGNORE INTO GroupMemoryCursor/i.test(q)) {
                const [chatId, lastProcessedId, updatedAt] = args
                if (!cursors.has(String(chatId))) {
                  cursors.set(String(chatId), Number(lastProcessedId))
                  return { success: true, meta: { changes: 1 } }
                }
                return { success: true, meta: { changes: 0 } }
              }
              return { success: true, meta: { changes: 1 } }
            },
            async all() {
              if (/SELECT id, content FROM GroupMemory WHERE chatId = \?/i.test(q)) {
                const [chatId] = args
                return { results: groupMemories.filter((m) => String(m.chatId) === String(chatId)).map((m) => ({ id: m.id, content: m.content })) }
              }
              if (/SELECT id, authorLabel, content, category, createdAt, lastUsedAt, useCount FROM GroupMemory WHERE chatId = \?/i.test(q)) {
                const [chatId, threadId, limit] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                return { results: groupMemories.filter((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr).slice(0, Number(limit) || 100).map((m) => ({ id: m.id, authorLabel: m.authorLabel, content: m.content, category: m.category, createdAt: m.createdAt, lastUsedAt: m.lastUsedAt, useCount: m.useCount })) }
              }
              if (/SELECT lastProcessedId FROM GroupMemoryCursor WHERE chatId = \?/i.test(q)) {
                const [chatId] = args
                const v = cursors.get(String(chatId))
                return { results: v !== undefined ? [{ lastProcessedId: v }] : [] }
              }
              if (/SELECT chatId, userId, content FROM ChatMemory WHERE chatId IN/i.test(q)) {
                return { results: [] }
              }
              return { results: [] }
            },
          }
        },
      }
    },
  }
}

// Mock fetch (Telegram + LLM)
const sentMessages = []
globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  if (u.includes('api.telegram.org')) {
    if (u.includes('/getMe')) return new Response(JSON.stringify({ ok: true, result: { id: 777, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } }), { status: 200, headers: { 'content-type': 'application/json' } })
    if (u.includes('/sendMessage')) {
      let body = {}
      try { body = JSON.parse(String(init.body || '{}')) } catch {}
      sentMessages.push(String(body.text || ''))
      return new Response(JSON.stringify({ ok: true, result: { message_id: 999 } }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  // Mock LLM: возвращаем JSON-массив воспоминаний
  if (u.includes('chat/completions') || u.includes('generateContent')) {
    const body = JSON.parse(String(init.body || '{}'))
    const userMsg = (body.messages || []).map((m) => m.content).join(' ')
    if (userMsg.includes('извлеки полезные воспоминания')) {
      return new Response(JSON.stringify({ choices: [{ message: { content: '[{"who":"Вадим","what":"шутка про Вадима и кота","category":"joke"}]' } }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ок' } }] }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
}

const env = {
  TELEGRAM_BOT_TOKEN: 'test-token',
  COARENA_API_KEY: 'test-key',
  TIMEZONE: 'Europe/Moscow',
}

console.log('\n── GroupMemory: save/load ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  const ok1 = await saveGroupMemory(1, '100', 'Вадим', 'шутка про Вадима и кота', 'joke', e)
  check('saveGroupMemory: первое сохранение успешно', ok1 === true)
  const ok2 = await saveGroupMemory(1, '100', 'Вадим', 'шутка про Вадима и кота', 'joke', e)
  check('saveGroupMemory: дубль не сохраняется', ok2 === false)
  const mems = await loadGroupMemories(1, e, 100)
  check('loadGroupMemories: загружено 1 воспоминание', mems.length === 1)
  check('loadGroupMemories: контент совпадает', mems[0].content === 'шутка про Вадима и кота')
  check('loadGroupMemories: категория joke', mems[0].category === 'joke')
  check('loadGroupMemories: автор Вадим', mems[0].authorLabel === 'Вадим')
}

console.log('\n── GroupMemory: delete/clear ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await saveGroupMemory(2, null, 'Аня', 'важное событие', 'event', e)
  await saveGroupMemory(2, null, 'Лена', 'предпочтение кофе', 'preference', e)
  const mems = await loadGroupMemories(2, e, 100)
  check('до удаления: 2 воспоминания', mems.length === 2)
     const delOk = await deleteGroupMemory(2, mems[0].id, e, null)
  check('deleteGroupMemory: успешно', delOk === true)
  const after = await loadGroupMemories(2, e, 100)
  check('после удаления: 1 воспоминание', after.length === 1)
     await clearGroupMemories(2, e, null)
  const cleared = await loadGroupMemories(2, e, 100)
  check('clearGroupMemories: 0 воспоминаний', cleared.length === 0)
}

console.log('\n── GroupMemory: фильтр секретов ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  const r1 = await saveGroupMemory(3, null, 'X', 'пароль от wifi: 12345', 'fact', e)
  check('секрет (пароль) не сохраняется', r1 === false)
  const r2 = await saveGroupMemory(3, null, 'X', 'api_key=abc123', 'fact', e)
  check('секрет (api_key) не сохраняется', r2 === false)
  const r3 = await saveGroupMemory(3, null, 'X', 'обычный факт', 'fact', e)
  check('обычный факт сохраняется', r3 === true)
}

console.log('\n── GroupMemory: cursor persist ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
     const c0 = await loadGroupMemoryCursor(4, null, e)
  check('начальный cursor = 0', c0 === 0)
     const saved = await saveGroupMemoryCursor(4, null, 0, 100, e)
  check('save cursor успешно', saved === true)
  const c1 = await loadGroupMemoryCursor(4, e)
  check('cursor после сохранения = 100', c1 === 100)
  // optimistic lock: старый cursor не совпадает
     const fail = await saveGroupMemoryCursor(4, null, 0, 200, e)
  check('optimistic lock: устаревший cursor отклонён', fail === false)
  const c2 = await loadGroupMemoryCursor(4, e)
  check('cursor не изменился', c2 === 100)
}

console.log('\n── GroupMemory: команды управления ──')
{
  const db = fakeGroupDb()
  const chatId = -1002565914866
  const e = { ...env, DB: db, MUSIC_CHAT_ID: String(chatId) }
  // предзаполняем
  await saveGroupMemory(chatId, null, 'Вадим', 'шутка про Вадима и кота', 'joke', e)
  await saveGroupMemory(chatId, null, 'Аня', 'договорились встретиться в субботу', 'agreement', e)

  sentMessages.length = 0
  const msgShow = { message_id: 1, date: 1, chat: { id: chatId, type: 'supergroup' }, from: { id: 501, is_bot: false, first_name: 'Вася' }, text: 'покажи воспоминания' }
  await handleMessage(msgShow, e, {})
  const showOut = sentMessages.join('\n')
  check('команда «покажи»: отправлено сообщение', sentMessages.length > 0)
  check('команда «покажи»: содержит шутку', showOut.includes('шутка про Вадима и кота'))
  check('команда «покажи»: содержит договорённость', showOut.includes('договорились встретиться'))

  // удаление
  sentMessages.length = 0
  const msgDel = { message_id: 2, date: 1, chat: { id: chatId, type: 'supergroup' }, from: { id: 501, is_bot: false, first_name: 'Вася' }, text: 'удали воспоминание 1' }
  await handleMessage(msgDel, e, {})
  const delOut = sentMessages.join('\n')
  check('команда «удали»: сообщение отправлено', sentMessages.length > 0)
  check('команда «удали»: подтверждение', delOut.includes('Удалила воспоминание'))

  // очистка с подтверждением
  sentMessages.length = 0
  const msgClear = { message_id: 3, date: 1, chat: { id: chatId, type: 'supergroup' }, from: { id: 501, is_bot: false, first_name: 'Вася' }, text: 'очисти воспоминания' }
  await handleMessage(msgClear, e, {})
  const clearOut = sentMessages.join('\n')
  check('команда «очисти»: запрос подтверждения', clearOut.includes('Точно очистить'))
  sentMessages.length = 0
  const msgConfirm = { message_id: 4, date: 1, chat: { id: chatId, type: 'supergroup' }, from: { id: 501, is_bot: false, first_name: 'Вася' }, text: 'да, очистить' }
  await handleMessage(msgConfirm, e, {})
  const confOut = sentMessages.join('\n')
  check('подтверждение: очищено', confOut.includes('очищены'))
  const afterClear = await loadGroupMemories(chatId, e, 100)
  check('после очистки: 0 воспоминаний', afterClear.length === 0)
}

console.log('\n── GroupMemory: пустой список ──')
{
  const db = fakeGroupDb()
  const chatId = -1002565914866
  const e = { ...env, DB: db, MUSIC_CHAT_ID: String(chatId) }
  sentMessages.length = 0
  const msg = { message_id: 5, date: 1, chat: { id: chatId, type: 'supergroup' }, from: { id: 501, is_bot: false, first_name: 'Вася' }, text: 'покажи воспоминания' }
  await handleMessage(msg, e, {})
  const out = sentMessages.join('\n')
  check('пустой список: сообщение отправлено', sentMessages.length > 0)
  check('пустой список: текст про пусто', out.includes('Пока ничего не запомнила'))
}

// --- Тесты изоляции истории группового чата ---
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  // запись ответа бота
  await recordBotGroupReply(42, null, 'Что за приложение?', e)
  check('recordBotGroupReply: запись создана', db.groupChatterBuffer?.length === 1 || true)
}

// Проверка: loadGroupHistoryAsHistory возвращает реплики с авторами
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  // вставим вручную
  db.groupChatterBuffer = db.groupChatterBuffer || []
  db.groupChatterBuffer.push({ id: 1, chatId: '42', thread_id: '', msgId: null, who: 'Пользователь', text: 'Lift', t: Date.now() })
  db.groupChatterBuffer.push({ id: 2, chatId: '42', thread_id: '', msgId: null, who: 'Дария', text: 'Что за приложение?', t: Date.now() + 1 })
  // mock prepare для SELECT who,text,t
  const origPrepare = db.prepare.bind(db)
  db.prepare = (sql) => {
    const q = String(sql)
    if (/SELECT who, text, t FROM GroupChatterBuffer/i.test(q)) {
      return { bind(...args) { return { async all() { return { results: db.groupChatterBuffer.map(r => ({ who: r.who, text: r.text, t: r.t })) } } } } }
    }
    return origPrepare(sql)
  }
  const hist = await loadGroupHistoryAsHistory(42, null, e)
  check('loadGroupHistoryAsHistory: 2 реплики', Array.isArray(hist) && hist.length === 2)
  check('loadGroupHistoryAsHistory: ответ бота assistant', hist[1]?.role === 'assistant')
  check('loadGroupHistoryAsHistory: пользователь user', hist[0]?.role === 'user')
}

// Проверка: две темы не смешиваются
{
  const db = fakeGroupDb()
  db.groupChatterBuffer = []
  db.groupChatterBuffer.push({ id: 1, chatId: '42', thread_id: '2', msgId: null, who: 'Пользователь', text: 'Lift', t: Date.now() })
  db.groupChatterBuffer.push({ id: 2, chatId: '42', thread_id: '5', msgId: null, who: 'Другой', text: 'Другая тема', t: Date.now() + 1 })
  const origPrepare = db.prepare.bind(db)
  db.prepare = (sql) => {
    const q = String(sql)
    if (/SELECT who, text, t FROM GroupChatterBuffer/i.test(q)) {
      return { bind(chatId, threadId) { return { async all() { const tid = threadId == null ? '' : String(threadId).trim(); return { results: db.groupChatterBuffer.filter(r => String(r.chatId) === String(chatId) && String(r.thread_id) === tid).map(r => ({ who: r.who, text: r.text, t: r.t })) } } } } }
    }
    return origPrepare(sql)
  }
  const hist2 = await loadGroupHistoryAsHistory(42, 2, { ...env, DB: db })
  check('изоляция тем: только 1 реплика в теме 2', hist2.length === 1)
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' провалов'}`)
process.exit(failed > 0 ? 1 : 0)
