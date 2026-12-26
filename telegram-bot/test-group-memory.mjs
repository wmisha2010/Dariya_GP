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
  recordBotDialogReplyExport: recordBotDialogReply,
  recordDialogMessageExport: recordDialogMessage,
  recordGroupMediaMessageExport: recordGroupMediaMessage,
  loadGroupHistoryAsHistoryExport: loadGroupHistoryAsHistory,
  handleMessage,
} = mod

function fakeGroupDb() {
  const groupMemories = []
  const cursors = new Map()
  const groupDialogHistory = []
  const groupMediaHistory = []
  return {
    groupMemories,
    cursors,
    groupDialogHistory,
    groupMediaHistory,
    async exec() { return {} },
    async batch(stmts) {
      const out = []
      for (const st of stmts || []) out.push(await st.run())
      return out
    },
    prepare(sql) {
      const q = String(sql)
      return {
        bind(...args) {
          return {
            async run() {
              if (/INSERT INTO GroupDialogHistory/i.test(q)) {
                let chatId, threadId, msgId, updateId, who, text, t, replyToMsgId
                if (args.length >= 8) {
                  [chatId, threadId, msgId, updateId, who, text, t, replyToMsgId] = args
                } else {
                  [chatId, threadId, msgId, who, text, t, replyToMsgId] = args
                  updateId = null
                }
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                const safeMsgId = msgId != null && Number.isFinite(Number(msgId)) ? Number(msgId) : null
                const safeUpdateId = updateId != null && Number.isFinite(Number(updateId)) ? Number(updateId) : null
                const safeReplyTo = replyToMsgId != null && Number.isFinite(Number(replyToMsgId)) ? Number(replyToMsgId) : null
                // дедуп по msgId
                if (safeMsgId != null) {
                  const dup = groupDialogHistory.some((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && Number(m.msgId) === safeMsgId)
                  if (dup) return { success: true, meta: { changes: 0 } }
                }
                // дедуп по update_id
                if (safeMsgId == null && safeUpdateId != null) {
                  const dup = groupDialogHistory.some((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && m.msgId == null && Number(m.update_id) === safeUpdateId)
                  if (dup) return { success: true, meta: { changes: 0 } }
                }
                // Дария без msgId/updateId: дедуп по содержимому в окне 10 сек
                if (safeMsgId == null && safeUpdateId == null && String(who) === 'Дария') {
                  const dup = groupDialogHistory.some((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && m.who === 'Дария' && m.text === String(text || '').trim().slice(0, 500) && Number(m.t) >= (Number(t) || Date.now()) - 10000)
                  if (dup) return { success: true, meta: { changes: 0 } }
                }
                groupDialogHistory.push({
                  id: groupDialogHistory.length + 1,
                  chatId: String(chatId),
                  threadId: threadIdStr,
                  msgId: safeMsgId,
                  update_id: safeUpdateId,
                  who: String(who || ''),
                  text: String(text || '').trim().slice(0, 500),
                  t: Number(t) || Date.now(),
                  replyToMsgId: safeReplyTo,
                })
                return { success: true, meta: { changes: 1 } }
              }
              if (/INSERT INTO GroupMediaHistory/i.test(q)) {
                let chatId, threadId, msgId, updateId, who, userId, t, mediaType, fileId, fileUniqueId, mimeType, fileName, fileSize, width, height, duration, caption, mediaGroupId
                // args order matches recordGroupMediaMessage
                [chatId, threadId, msgId, updateId, who, userId, t, mediaType, fileId, fileUniqueId, mimeType, fileName, fileSize, width, height, duration, caption, mediaGroupId] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                const safeMsgId = msgId != null && Number.isFinite(Number(msgId)) ? Number(msgId) : null
                const safeUpdateId = updateId != null && Number.isFinite(Number(updateId)) ? Number(updateId) : null
                if (safeMsgId != null) {
                  const dup = groupMediaHistory.some((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && Number(m.msgId) === safeMsgId)
                  if (dup) return { success: true, meta: { changes: 0 } }
                } else if (safeUpdateId != null) {
                  const dup = groupMediaHistory.some((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && m.msgId == null && Number(m.update_id) === safeUpdateId)
                  if (dup) return { success: true, meta: { changes: 0 } }
                }
                groupMediaHistory.push({
                  id: groupMediaHistory.length + 1,
                  chatId: String(chatId),
                  threadId: threadIdStr,
                  msgId: safeMsgId,
                  update_id: safeUpdateId,
                  who: String(who || ''),
                  userId: userId != null ? String(userId) : null,
                  t: Number(t) || Date.now(),
                  mediaType: String(mediaType || ''),
                  fileId: String(fileId || ''),
                  fileUniqueId: fileUniqueId != null ? String(fileUniqueId) : null,
                  mimeType: mimeType != null ? String(mimeType) : null,
                  fileName: fileName != null ? String(fileName) : null,
                  fileSize: fileSize != null ? Number(fileSize) : null,
                  width: width != null ? Number(width) : null,
                  height: height != null ? Number(height) : null,
                  duration: duration != null ? Number(duration) : null,
                  caption: caption != null ? String(caption) : null,
                  mediaGroupId: mediaGroupId != null ? String(mediaGroupId) : null,
                })
                return { success: true, meta: { changes: 1 } }
              }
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
              if (/SELECT id, who, text, t FROM GroupDialogHistory WHERE chatId = \?/i.test(q)) {
                const [chatId, threadId] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                return { results: groupDialogHistory.filter((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr).sort((a, b) => a.t - b.t || a.id - b.id).map((m) => ({ id: m.id, who: m.who, text: m.text, t: m.t })) }
              }
              if (q.includes('SELECT id, who, text, t, msgId FROM GroupDialogHistory WHERE chatId = ? AND thread_id = ?')) {
                const [chatId, threadId] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                return { results: groupDialogHistory.filter((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr).sort((a, b) => a.t - b.t || ((a.msgId == null) ? 1 : 0) - ((b.msgId == null) ? 1 : 0) || (a.msgId || 0) - (b.msgId || 0) || a.id - b.id).map((m) => ({ id: m.id, who: m.who, text: m.text, t: m.t, msgId: m.msgId != null ? m.msgId : null })) }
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

// --- Тесты общей истории группового диалога ---
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordDialogMessage(42, null, 101, 'Пользователь', 'Lift', Date.now(), null, e)
  check('recordDialogMessage: запись создана', db.groupDialogHistory.length === 1)
}
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordDialogMessage(42, null, 101, 'Пользователь', 'Lift', Date.now(), null, e)
  await recordDialogMessage(42, null, 101, 'Пользователь', 'Lift', Date.now(), null, e)
  check('повторный webhook не создаёт дубль', db.groupDialogHistory.length === 1)
}
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordDialogMessage(42, null, 101, 'Пользователь', 'Lift', 1000, null, e)
  await recordBotDialogReply(42, null, 'Что за приложение?', null, e)
  const hist = await loadGroupHistoryAsHistory(42, null, e)
  check('loadGroupHistoryAsHistory: 2 реплики', Array.isArray(hist) && hist.length === 2)
  check('loadGroupHistoryAsHistory: ответ бота assistant', hist[1]?.role === 'assistant')
  check('loadGroupHistoryAsHistory: пользователь user', hist[0]?.role === 'user')
}
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordDialogMessage(42, 2, 201, 'Пользователь', 'Lift', 1000, null, e)
  await recordDialogMessage(42, 5, 202, 'Другой', 'Другая тема', 1001, null, e)
  const hist2 = await loadGroupHistoryAsHistory(42, 2, e)
  check('изоляция тем: только 1 реплика в теме 2', hist2.length === 1)
}
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordDialogMessage(1, null, 301, 'Пользователь', 'Привет', 1000, null, e)
  await recordDialogMessage(2, null, 302, 'Пользователь', 'Пока', 1001, null, e)
  const h1 = await loadGroupHistoryAsHistory(1, null, e)
  const h2 = await loadGroupHistoryAsHistory(2, null, e)
  check('изоляция групп: чат 1 = 1', h1.length === 1)
  check('изоляция групп: чат 2 = 1', h2.length === 1)
}
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordDialogMessage(42, null, 401, 'Пользователь', 'Lift', 2000, null, e)
  await recordDialogMessage(42, null, 402, 'Пользователь', 'Приложение Lift', 1000, null, e)
  const hist = await loadGroupHistoryAsHistory(42, null, e)
  check('порядок по t: старое первым', hist[0]?.content?.includes('Приложение Lift'))
}

console.log('\n── Media history: save/dedup/isolation ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  const media = { type: 'photo', fileId: 'FILE1', fileUniqueId: 'UNIQ1', mimeType: 'image/jpeg', width: 100, height: 200, caption: 'кот' }
  await recordGroupMediaMessage(42, 2, 501, 'Пользователь', 7, 1000, null, 9001, media, e)
  check('media: запись создана', db.groupMediaHistory.length === 1)
  check('media: тип photo', db.groupMediaHistory[0].mediaType === 'photo')
  check('media: fileId сохранён', db.groupMediaHistory[0].fileId === 'FILE1')
  check('media: подпись сохранена', db.groupMediaHistory[0].caption === 'кот')
  check('media: thread_id изолирован', db.groupMediaHistory[0].threadId === '2')
  // повторная доставка по msgId
  await recordGroupMediaMessage(42, 2, 501, 'Пользователь', 7, 1000, null, 9002, media, e)
  check('media: дубль по msgId не создаётся', db.groupMediaHistory.length === 1)
  // повторная доставка по update_id
  await recordGroupMediaMessage(42, 2, null, 'Пользователь', 7, 1001, null, 9003, media, e)
  await recordGroupMediaMessage(42, 2, null, 'Пользователь', 7, 1001, null, 9003, media, e)
  check('media: дубль по update_id не создаётся', db.groupMediaHistory.length === 2)
  // изоляция чатов и тем
  await recordGroupMediaMessage(7, 5, 701, 'Другой', 9, 1002, null, 9004, { type: 'video', fileId: 'V1' }, e)
  check('media: второй чат сохранён', db.groupMediaHistory.length === 3)
  const chat42 = db.groupMediaHistory.filter((m) => m.chatId === '42')
  const chat7 = db.groupMediaHistory.filter((m) => m.chatId === '7')
  check('media: изоляция чатов', chat42.length === 2 && chat7.length === 1)
}
console.log('\n── Media history: empty text dialog ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordDialogMessage(42, null, 601, 'Пользователь', '', 1000, null, e, 9010, '[прислано изображение]')
  check('dialog: медиа без подписи сохраняется с маркером', db.groupDialogHistory.length === 1 && db.groupDialogHistory[0].text === '[прислано изображение]')
  await recordDialogMessage(42, null, 602, 'Пользователь', '', 1001, null, e, 9011, '')
  check('dialog: пустое сообщение без маркера не сохраняется', db.groupDialogHistory.length === 1)
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' провалов'}`)
process.exit(failed > 0 ? 1 : 0)
