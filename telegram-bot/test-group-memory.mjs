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
  recordGroupMediaAnalysisExport: recordGroupMediaAnalysis,
  loadGroupMediaAnalysisExport: loadGroupMediaAnalysis,
  loadGroupMediaAnalysesExport: loadGroupMediaAnalyses,
  loadGroupMediaHistoryExport: loadGroupMediaHistory,
  loadGroupMediaByIdExport: loadGroupMediaById,
  loadGroupMediaAlbumExport: loadGroupMediaAlbum,
  loadMediaLastSearchIdsExport: loadMediaLastSearchIds,
  loadMediaLastSearchResultsExport: loadMediaLastSearchResults,
  loadGroupHistoryAsHistoryExport: loadGroupHistoryAsHistory,
  searchChatMessageArchiveExport: searchChatMessageArchive,
  buildChatMessageArchiveContextExport: buildChatMessageArchiveContext,
  isArchiveUsefulQuestionExport: isArchiveUsefulQuestion,
  isLastActivityQuestionExport: isLastActivityQuestionExport,
  isWhoActiveQuestionExport: isWhoActiveQuestionExport,
  buildLastActivityAnswerExport: buildLastActivityAnswer,
  buildWhoActiveAnswerExport: buildWhoActiveAnswer,
  buildActivityStatsExport: buildActivityStats,
  loadActivityRowsExport: loadActivityRows,
  aggregateActivityRowsExport: aggregateActivityRows,
  localPartsForTzExport: localPartsForTz,
  handleMessage,
} = mod

// brain exports (через отдельный импорт недоступны; проверяем через mod? нет). Добавим локальную проверку через global? Пропускаем.

function fakeGroupDb() {
  const groupMemories = []
  const cursors = new Map()
  const groupDialogHistory = []
  const chatMessages = []
  const groupMediaHistory = []
  const groupMediaAnalyses = []
  const mediaLastSearches = []
  return {
    groupMemories,
    cursors,
    groupDialogHistory,
    chatMessages,
    groupMediaHistory,
    groupMediaAnalyses,
    mediaLastSearches,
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
                let chatId, threadId, msgId, updateId, who, userId, isBot, text, t, replyToMsgId
                if (args.length >= 10) {
                  [chatId, threadId, msgId, updateId, who, userId, isBot, text, t, replyToMsgId] = args
                } else if (args.length >= 8) {
                  [chatId, threadId, msgId, updateId, who, text, t, replyToMsgId] = args
                  userId = null
                  isBot = 0
                } else {
                  [chatId, threadId, msgId, who, text, t, replyToMsgId] = args
                  updateId = null
                  userId = null
                  isBot = 0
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
                  userId: userId != null ? String(userId) : null,
                  isBot: isBot == null ? null : Number(isBot) === 1 ? 1 : 0,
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
              if (/INSERT INTO GroupMediaAnalysis/i.test(q)) {
                const [mediaHistoryId, chatId, threadId, description, tags, confidence, visionModel, error] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                const safeMediaHistoryId = Number(mediaHistoryId)
                const dup = groupMediaAnalyses.some((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && Number(m.mediaHistoryId) === safeMediaHistoryId)
                if (dup) return { success: true, meta: { changes: 0 } }
                groupMediaAnalyses.push({
                  id: groupMediaAnalyses.length + 1,
                  mediaHistoryId: safeMediaHistoryId,
                  chatId: String(chatId),
                  threadId: threadIdStr,
                  description: String(description || '').trim().slice(0, 4000),
                  tags: String(tags || '').trim(),
                  confidence: confidence != null && Number.isFinite(Number(confidence)) ? Number(confidence) : null,
                  visionModel: String(visionModel || '').trim(),
                  analyzedAt: new Date().toISOString(),
                  error: error != null ? String(error).trim().slice(0, 500) : null,
                })
                return { success: true, meta: { changes: 1 } }
              }
              if (/UPDATE GroupMediaAnalysis SET/i.test(q)) {
                const [description, tags, confidence, visionModel, error, id] = args
                const row = groupMediaAnalyses.find((m) => Number(m.id) === Number(id))
                if (row) {
                  row.description = String(description || '').trim().slice(0, 4000)
                  row.tags = String(tags || '').trim()
                  row.confidence = confidence != null && Number.isFinite(Number(confidence)) ? Number(confidence) : null
                  row.visionModel = String(visionModel || '').trim()
                  row.error = error != null ? String(error).trim().slice(0, 500) : null
                  row.analyzedAt = new Date().toISOString()
                  return { success: true, meta: { changes: 1 } }
                }
                return { success: true, meta: { changes: 0 } }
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
              if (/INSERT INTO MediaLastSearch/i.test(q)) {
                const [chatId, threadId, userId, mediaIds, createdAt] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                // upsert: remove previous for same key
                for (let i = mediaLastSearches.length - 1; i >= 0; i--) {
                  if (String(mediaLastSearches[i].chatId) === String(chatId) && String(mediaLastSearches[i].threadId || '') === threadIdStr && String(mediaLastSearches[i].userId) === String(userId)) mediaLastSearches.splice(i, 1)
                }
                mediaLastSearches.push({ id: mediaLastSearches.length + 1, chatId: String(chatId), threadId: threadIdStr, userId: String(userId), mediaIds: String(mediaIds || '[]'), createdAt: Number(createdAt) || Date.now() })
                return { success: true, meta: { changes: 1 } }
              }
              if (/DELETE FROM MediaLastSearch WHERE chatId = \? AND thread_id = \? AND userId = \?/i.test(q)) {
                const [chatId, threadId, userId] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                let removed = 0
                for (let i = mediaLastSearches.length - 1; i >= 0; i--) {
                  if (String(mediaLastSearches[i].chatId) === String(chatId) && String(mediaLastSearches[i].threadId || '') === threadIdStr && String(mediaLastSearches[i].userId) === String(userId)) { mediaLastSearches.splice(i, 1); removed++ }
                }
                return { success: true, meta: { changes: removed } }
              }
              if (/DELETE FROM MediaLastSearch WHERE createdAt < \?/i.test(q)) {
                const [cutoff] = args
                let removed = 0
                for (let i = mediaLastSearches.length - 1; i >= 0; i--) {
                  if (Number(mediaLastSearches[i].createdAt) < Number(cutoff)) { mediaLastSearches.splice(i, 1); removed++ }
                }
                return { success: true, meta: { changes: removed } }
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
              if (/SELECT id FROM GroupMediaAnalysis WHERE chatId = \? AND thread_id = \? AND mediaHistoryId = \?/i.test(q)) {
                const [chatId, threadId, mediaHistoryId] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                const rows = groupMediaAnalyses.filter((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && Number(m.mediaHistoryId) === Number(mediaHistoryId)).map((m) => ({ id: m.id }))
                return { results: rows }
              }
              if (/SELECT id, mediaHistoryId, chatId, thread_id, description, tags, confidence, visionModel, analyzedAt, error FROM GroupMediaAnalysis WHERE chatId = \? AND thread_id = \? AND mediaHistoryId = \?/i.test(q)) {
                const [chatId, threadId, mediaHistoryId] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                return { results: groupMediaAnalyses.filter((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && Number(m.mediaHistoryId) === Number(mediaHistoryId)) }
              }
              if (/SELECT id, mediaHistoryId, chatId, thread_id, description, tags, confidence, visionModel, analyzedAt, error FROM GroupMediaAnalysis WHERE chatId = \? AND thread_id = \? ORDER BY analyzedAt DESC/i.test(q)) {
                const [chatId, threadId, limit] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                return { results: groupMediaAnalyses.filter((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr).sort((a,b) => String(b.analyzedAt).localeCompare(String(a.analyzedAt))).slice(0, Number(limit) || 50) }
              }
              if (/SELECT id, chatId, thread_id, msgId, update_id, who, userId, t, createdAt, mediaType, fileId, fileUniqueId, mimeType, fileName, fileSize, width, height, duration, caption, mediaGroupId FROM GroupMediaHistory WHERE/i.test(q)) {
                const threadIdStr = args[1] == null ? '' : String(args[1]).trim()
                let idx = 2
                let rows = groupMediaHistory.filter((m) => String(m.chatId) === String(args[0]) && String(m.threadId || '') === threadIdStr)
                if (q.includes('mediaType = ?')) {
                  const v = args[idx++]
                  rows = rows.filter((m) => String(m.mediaType) === String(v))
                }
                if (q.includes('who = ?')) {
                  const v = args[idx++]
                  rows = rows.filter((m) => String(m.who) === String(v))
                }
                if (q.includes('caption LIKE ?')) {
                  const v = String(args[idx++] || '').replace(/^%|%$/g, '')
                  rows = rows.filter((m) => String(m.caption || '').includes(v))
                }
                if (q.includes('mediaGroupId = ?')) {
                  const v = args[idx++]
                  rows = rows.filter((m) => String(m.mediaGroupId) === String(v))
                }
                if (q.includes('t >= ?')) {
                  const v = Number(args[idx++])
                  rows = rows.filter((m) => Number(m.t) >= v)
                }
                if (q.includes('t <= ?')) {
                  const v = Number(args[idx++])
                  rows = rows.filter((m) => Number(m.t) <= v)
                }
                const limit = Number.isFinite(Number(args[args.length - 1])) ? Number(args[args.length - 1]) : rows.length
                // sort
                if (q.includes('ORDER BY t DESC')) rows = rows.slice().sort((a,b) => b.t - a.t || b.id - a.id)
                else rows = rows.slice().sort((a,b) => a.t - b.t || a.id - b.id)
                return { results: rows.slice(0, limit).map((m) => ({ ...m, thread_id: m.threadId != null ? String(m.threadId) : (m.thread_id != null ? String(m.thread_id) : '') })) }
              }
              if (/SELECT mediaIds, createdAt FROM MediaLastSearch WHERE chatId = \? AND thread_id = \? AND userId = \?/i.test(q)) {
                const [chatId, threadId, userId] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                const rows = mediaLastSearches.filter((m) => String(m.chatId) === String(chatId) && String(m.threadId || '') === threadIdStr && String(m.userId) === String(userId)).sort((a,b) => b.createdAt - a.createdAt).slice(0,1).map((m) => ({ mediaIds: m.mediaIds, createdAt: m.createdAt }))
                return { results: rows }
              }
              if (/SELECT who, t, userId, isBot FROM GroupDialogHistory WHERE chatId = \?/i.test(q)) {
                const [chatId, threadId, fromMs, toMs] = args
                const threadIdStr = threadId == null ? '' : String(threadId).trim()
                let rows = groupDialogHistory.filter((m) => String(m.chatId) === String(chatId))
                if (threadIdStr) rows = rows.filter((m) => String(m.threadId || '') === threadIdStr)
                if (fromMs != null) rows = rows.filter((m) => Number(m.t) >= Number(fromMs))
                if (toMs != null) rows = rows.filter((m) => Number(m.t) <= Number(toMs))
                rows = rows.sort((a, b) => Number(a.t) - Number(b.t) || Number(a.id) - Number(b.id))
                return { results: rows.map((m) => ({ who: m.who, t: m.t, userId: m.userId != null ? String(m.userId) : null, isBot: m.isBot == null ? null : Number(m.isBot) === 1 ? 1 : 0 })) }
              }
              if (/SELECT id, chatId, userId, role, content, createdAt FROM ChatMessage WHERE chatId = \? ORDER BY createdAt DESC/i.test(q)) {
                const [chatId] = args
                const rows = chatMessages
                  .filter((m) => String(m.chatId) === String(chatId))
                  .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
                  .slice(0, 100)
                  .map((m) => ({ id: m.id, chatId: String(m.chatId), userId: m.userId != null ? String(m.userId) : null, role: String(m.role || ''), content: String(m.content || ''), createdAt: String(m.createdAt || '') }))
                return { results: rows }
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
const sentPhotos = []
const sentMediaGroups = []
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
    if (u.includes('/sendPhoto')) {
      let body = {}
      try { body = JSON.parse(String(init.body || '{}')) } catch {}
      sentPhotos.push(body)
      if (body.photo === 'BAD') {
        return new Response(JSON.stringify({ ok: false, description: 'bad file_id' }), { status: 400, headers: { 'content-type': 'application/json' } })
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 998 } }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (u.includes('/sendMediaGroup')) {
      let body = {}
      try { body = JSON.parse(String(init.body || '{}')) } catch {}
      sentMediaGroups.push(body)
      const bad = Array.isArray(body.media) && body.media.some((m) => m && m.media === 'BAD')
      if (bad) {
        return new Response(JSON.stringify({ ok: false, description: 'bad file_id' }), { status: 400, headers: { 'content-type': 'application/json' } })
      }
      const reject = Array.isArray(body.media) && body.media.some((m) => m && m.media === 'REJECT')
      if (reject) {
        return new Response(JSON.stringify({ ok: false, description: 'rejected' }), { status: 400, headers: { 'content-type': 'application/json' } })
      }
      return new Response(JSON.stringify({ ok: true, result: [{ message_id: 997 }] }), { status: 200, headers: { 'content-type': 'application/json' } })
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


console.log('\n── GroupMediaAnalysis: save/load/dedup ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordGroupMediaMessage(7, 2, 101, 'Вася', 501, 1000, null, 201, { type: 'photo', fileId: 'fid1', fileUniqueId: 'uid1', mimeType: 'image/jpeg', caption: 'машина', mediaGroupId: 'album1' }, e)
  const rows = await loadGroupMediaHistory(7, 2, {}, e)
  check('media history: 1 запись', rows.length === 1)
  const mediaId = rows[0].id
  await recordGroupMediaAnalysis(7, 2, mediaId, 'на фото машина', ['машина', 'улица'], 0.8, 'vision-model', null, e)
  const a1 = await loadGroupMediaAnalysis(7, 2, mediaId, e)
  check('analysis: сохранено', !!a1 && a1.description === 'на фото машина')
  check('analysis: теги сохранены', a1.tags === 'машина,улица')
  check('analysis: confidence сохранён', a1.confidence === 0.8)
  // dedup: повторный анализ обновляет, а не дублирует
  await recordGroupMediaAnalysis(7, 2, mediaId, 'на фото красная машина', ['машина'], 0.9, 'vision-model', null, e)
  const all = await loadGroupMediaAnalyses(7, 2, e)
  check('analysis: нет дубля', all.length === 1)
  check('analysis: описание обновлено', all[0].description === 'на фото красная машина')
}

console.log('\n── GroupMediaHistory: фильтры и изоляция ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordGroupMediaMessage(7, 2, 101, 'Вася', 501, 1000, null, 201, { type: 'photo', fileId: 'fid1', fileUniqueId: 'uid1', mimeType: 'image/jpeg', caption: 'машина', mediaGroupId: 'album1' }, e)
  await recordGroupMediaMessage(7, 2, 102, 'Петя', 502, 2000, null, 202, { type: 'video', fileId: 'fid2', fileUniqueId: 'uid2', mimeType: 'video/mp4', caption: 'закат' }, e)
  await recordGroupMediaMessage(8, 2, 103, 'Иной', 503, 3000, null, 203, { type: 'photo', fileId: 'fid3', fileUniqueId: 'uid3', mimeType: 'image/jpeg', caption: 'море' }, e)
  await recordGroupMediaMessage(7, 5, 104, 'Вася', 501, 4000, null, 204, { type: 'photo', fileId: 'fid4', fileUniqueId: 'uid4', mimeType: 'image/jpeg', caption: 'лес' }, e)

  const byChat = await loadGroupMediaHistory(7, 2, {}, e)
  check('изоляция чата: только свой чат', byChat.length === 2)
  check('изоляция ветки: чужая ветка не попала', byChat.every((m) => String(m.thread_id) === '2'))

  const byType = await loadGroupMediaHistory(7, 2, { mediaType: 'photo' }, e)
  check('фильтр по типу', byType.length === 1 && byType[0].mediaType === 'photo')

  const byAuthor = await loadGroupMediaHistory(7, 2, { who: 'Петя' }, e)
  check('фильтр по автору', byAuthor.length === 1 && byAuthor[0].who === 'Петя')

  const byCaption = await loadGroupMediaHistory(7, 2, { caption: 'маши' }, e)
  check('фильтр по подписи', byCaption.length === 1)

  const byTime = await loadGroupMediaHistory(7, 2, { from: 1500, to: 2500 }, e)
  check('фильтр по времени', byTime.length === 1 && byTime[0].msgId === 102)

  const album = await loadGroupMediaAlbum(7, 2, 'album1', e)
  check('альбом: найдена запись', album.length === 1 && album[0].mediaGroupId === 'album1')

  const otherChat = await loadGroupMediaHistory(8, 2, {}, e)
  check('чужой чат изолирован', otherChat.length === 1 && otherChat[0].chatId === '8')

  const otherThread = await loadGroupMediaHistory(7, 5, {}, e)
  check('чужая ветка изолирована', otherThread.length === 1 && otherThread[0].thread_id === '5')
}

console.log('\n── GroupMediaAnalysis: thread_id null handling ──')
{
  const db = fakeGroupDb()
  const e = { ...env, DB: db }
  await recordGroupMediaMessage(9, null, 301, 'Вася', 501, 5000, null, 301, { type: 'photo', fileId: 'fid9', fileUniqueId: 'uid9', mimeType: 'image/jpeg', caption: 'тест' }, e)
  const rows = await loadGroupMediaHistory(9, null, {}, e)
  check('null thread: запись найдена', rows.length === 1)
  const mediaId = rows[0].id
  await recordGroupMediaAnalysis(9, null, mediaId, 'описание', ['тег'], 0.5, 'm', null, e)
  const a = await loadGroupMediaAnalysis(9, null, mediaId, e)
  check('null thread: анализ найден', !!a)
  // повторный анализ не создаёт дубль
  await recordGroupMediaAnalysis(9, null, mediaId, 'новое описание', ['тег2'], 0.6, 'm', null, e)
  const all = await loadGroupMediaAnalyses(9, null, e)
  check('null thread: нет дубля', all.length === 1)
}

{
  const db = fakeGroupDb()
  const chatId = -1002565914866
  const e = { ...env, DB: db, MUSIC_CHAT_ID: String(chatId) }
  const now = Date.now()
  const dayStart = Math.floor((now + 3*3600*1000)/86400000)*86400000 - 3*3600*1000
  await recordGroupMediaMessage(chatId, 2, 1001, 'Наташа', 501, now - 30*60*1000, null, 9101, { type: 'photo', fileId: 'F1', fileUniqueId: 'U1', mimeType: 'image/jpeg', caption: 'кот', mediaGroupId: 'album1' }, e)
  await recordGroupMediaMessage(chatId, 2, 1002, 'Петя', 502, dayStart - 12*3600*1000, null, 9102, { type: 'video', fileId: 'F2', fileUniqueId: 'U2', mimeType: 'video/mp4', caption: 'закат' }, e)
  await recordGroupMediaMessage(chatId, 5, 1003, 'Наташа', 501, now - 15*60*1000, null, 9103, { type: 'photo', fileId: 'F3', fileUniqueId: 'U3', mimeType: 'image/jpeg', caption: 'море' }, e)
  await handleMessage({ message_id: 9999, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Москва', message_thread_id: 2 }, e, {})
  sentMessages.length = 0
  await handleMessage({ message_id: 2001, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Покажи последние 5 фотографий', message_thread_id: 2 }, e, {})
  const out1 = sentMessages.join('\n')
  check('media search: последние фото найдены', sentMessages.length > 0 && /Нашла/.test(out1))
  check('media search: фото Наташи в выдаче', out1.includes('Наташа') && out1.includes('кот'))
  sentMessages.length = 0
  await handleMessage({ message_id: 2002, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Покажи видео от Петя', message_thread_id: 2 }, e, {})
  const out2 = sentMessages.join('\n')
  check('media search: по автору', out2.includes('Петя') && out2.includes('закат'))
  sentMessages.length = 0
  await handleMessage({ message_id: 2003, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Покажи фото за сегодня', message_thread_id: 2 }, e, {})
  const out3 = sentMessages.join('\n')
  check('media search: за сегодня', out3.includes('Наташа'))
  sentMessages.length = 0
  await handleMessage({ message_id: 2004, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, e, {})
  const out4 = sentMessages.join('\n')
  check('media search: альбом', /Нашла/.test(out4))
  sentMessages.length = 0
  await handleMessage({ message_id: 2005, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Покажи фото от Несуществующий', message_thread_id: 2 }, e, {})
  const out5 = sentMessages.join('\n')
  check('media search: пустой результат', out5.includes('Не нашла'))
  sentMessages.length = 0
  await handleMessage({ message_id: 2006, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Покажи фото за 99.99.9999', message_thread_id: 2 }, e, {})
  const out6 = sentMessages.join('\n')
  check('media search: неправильный период', out6.includes('Не поняла период'))
  sentMessages.length = 0
  await handleMessage({ message_id: 2007, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Покажи последние 5 фотографий', message_thread_id: 99 }, e, {})
  const out7 = sentMessages.join('\n')
  check('media search: изоляция веток', out7.includes('Не нашла'))
  sentMessages.length = 0
  await handleMessage({ message_id: 2008, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Какая сегодня погода?', message_thread_id: 2 }, e, {})
  const out8 = sentMessages.join('\n')
  check('media search: обычное сообщение не запускает поиск медиа', !/Нашла/.test(out8))
}


console.log('\n── MediaResend: повторная отправка по file_id ──')
{
  const db = fakeGroupDb()
  const chatId = -1002565914866
  const e = { ...env, DB: db, MUSIC_CHAT_ID: String(chatId) }
  const now = Date.now()
  await recordGroupMediaMessage(chatId, 2, 3001, 'Наташа', 501, now - 10*60*1000, null, 9301, { type: 'photo', fileId: 'GOOD', fileUniqueId: 'UG', mimeType: 'image/jpeg', caption: 'кот' }, e)
  await recordGroupMediaMessage(chatId, 2, 3002, 'Петя', 502, now - 30*60*1000, null, 9302, { type: 'photo', fileId: 'BAD', fileUniqueId: 'UB', mimeType: 'image/jpeg', caption: 'закат' }, e)
  sentMessages.length = 0
  sentPhotos.length = 0
  await handleMessage({ message_id: 4001, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Покажи последние 5 фотографий', message_thread_id: 2 }, e, {})
  // повторная отправка первой фотографии
  sentMessages.length = 0
  sentPhotos.length = 0
  await handleMessage({ message_id: 4002, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: '1', message_thread_id: 2 }, e, {})
  check('resend: отправлен один файл', sentPhotos.length === 1)
  check('resend: верный file_id', sentPhotos[0] && sentPhotos[0].photo === 'GOOD')
  check('resend: верная ветка', sentPhotos[0] && Number(sentPhotos[0].message_thread_id) === 2)
  // недоступный file_id
  sentMessages.length = 0
  sentPhotos.length = 0
  await handleMessage({ message_id: 4003, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: '2', message_thread_id: 2 }, e, {})
  check('resend: попытка отправки недоступного файла', sentPhotos.length === 1 && sentPhotos[0].photo === 'BAD')
  check('resend: сообщение об ошибке', /не принял|недоступен|устарел/i.test(sentMessages.join('\n')))
  // чужая ветка: кэша нет -> файл не отправляется
  sentMessages.length = 0
  sentPhotos.length = 0
  await handleMessage({ message_id: 4004, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: '1', message_thread_id: 99 }, e, {})
  check('resend: чужая ветка не отправляет файл', sentPhotos.length === 0)
}


console.log('\n── MediaLastSearch D1: TTL / unknown userId / изоляция ──')
{
  const db = fakeGroupDb()
  const chatId = -1002565914866
  const e = { ...env, DB: db, MUSIC_CHAT_ID: String(chatId) }
  const now = Date.now()
  // unknown userId: не сохраняем и не отправляем
  await recordGroupMediaMessage(chatId, 2, 5001, 'Наташа', 501, now - 5*60*1000, null, 9501, { type: 'photo', fileId: 'UID0', fileUniqueId: 'U0', mimeType: 'image/jpeg', caption: 'uid0' }, e)
  sentMessages.length = 0
  sentPhotos.length = 0
  await handleMessage({ message_id: 5002, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 0, is_bot: false, first_name: 'Тестер' }, text: 'Покажи последние 5 фотографий', message_thread_id: 2 }, e, {})
  sentPhotos.length = 0
  await handleMessage({ message_id: 5003, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 0, is_bot: false, first_name: 'Тестер' }, text: '1', message_thread_id: 2 }, e, {})
  check('D1: unknown userId не отправляет файл', sentPhotos.length === 0)
  // TTL: просроченная запись
  const uid = 77
  await recordGroupMediaMessage(chatId, 2, 5004, 'Наташа', 501, now - 5*60*1000, null, 9504, { type: 'photo', fileId: 'OLD', fileUniqueId: 'UOLD', mimeType: 'image/jpeg', caption: 'old' }, e)
  const oldRows = await loadGroupMediaHistory(chatId, 2, {}, e)
  const oldId = oldRows[oldRows.length - 1].id
  // вставляем просроченный кэш напрямую
  await db.prepare('INSERT INTO MediaLastSearch (chatId, thread_id, userId, mediaIds, createdAt) VALUES (?,?,?,?,?)').bind(String(chatId), '2', String(uid), JSON.stringify([oldId]), now - 20*60*1000).run()
  sentPhotos.length = 0
  await handleMessage({ message_id: 5005, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: '1', message_thread_id: 2 }, e, {})
  check('D1: просроченный кэш не отправляет файл', sentPhotos.length === 0)
  // изоляция пользователей
  const uidA = 88, uidB = 89
  await recordGroupMediaMessage(chatId, 2, 5006, 'Наташа', 501, now - 2*60*1000, null, 9506, { type: 'photo', fileId: 'FILEA', fileUniqueId: 'UA', mimeType: 'image/jpeg', caption: 'a' }, e)
  sentMessages.length = 0
  await handleMessage({ message_id: 5007, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uidA, is_bot: false, first_name: 'A' }, text: 'Покажи последние 5 фотографий', message_thread_id: 2 }, e, {})
  sentPhotos.length = 0
  await handleMessage({ message_id: 5008, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uidB, is_bot: false, first_name: 'B' }, text: '1', message_thread_id: 2 }, e, {})
  check('D1: чужой пользователь не использует кэш другого', sentPhotos.length === 0)
}


console.log('\n── Альбомы (этап 2.4) ──')
{
  const db = fakeGroupDb()
  const chatId = -1002565914866
  const e = { ...env, DB: db, MUSIC_CHAT_ID: String(chatId) }
  const now = Date.now()
  const uid = 123
  const gid = 'album-1'
  await recordGroupMediaMessage(chatId, 2, 6001, 'Наташа', 501, now - 3*60*1000, null, 9601, { type: 'photo', fileId: 'A1', fileUniqueId: 'UA1', mimeType: 'image/jpeg', caption: 'альбом', mediaGroupId: gid }, e)
  await recordGroupMediaMessage(chatId, 2, 6002, 'Наташа', 501, now - 3*60*1000 + 1000, null, 9602, { type: 'photo', fileId: 'A2', fileUniqueId: 'UA2', mimeType: 'image/jpeg', caption: '', mediaGroupId: gid }, e)
  // порядок
  const albumRows = await loadGroupMediaAlbum(chatId, 2, gid, e)
  check('album: загружено 2 элемента', Array.isArray(albumRows) && albumRows.length === 2)
  check('album: порядок сохранён', albumRows && albumRows[0].fileId === 'A1' && albumRows[1].fileId === 'A2')
  // поиск альбомов
  sentMessages.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 6003, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, e, {})
  // повторная отправка
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 6004, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь альбом 1', message_thread_id: 2 }, e, {})
  check('album: отправлен sendMediaGroup', sentMediaGroups.length === 1)
  check('album: 2 элемента в группе', sentMediaGroups[0] && Array.isArray(sentMediaGroups[0].media) && sentMediaGroups[0].media.length === 2)
  check('album: верный thread_id', sentMediaGroups[0] && Number(sentMediaGroups[0].message_thread_id) === 2)
  // неподдерживаемый тип
  const db2 = fakeGroupDb()
  const e2 = { ...env, DB: db2, MUSIC_CHAT_ID: String(chatId) }
  const gid2 = 'album-2'
  await recordGroupMediaMessage(chatId, 2, 6010, 'Наташа', 501, now - 2*60*1000, null, 9610, { type: 'photo', fileId: 'B1', fileUniqueId: 'UB1', mimeType: 'image/jpeg', mediaGroupId: gid2 }, e2)
  await recordGroupMediaMessage(chatId, 2, 6011, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9611, { type: 'document', fileId: 'B2', fileUniqueId: 'UB2', mimeType: 'application/pdf', mediaGroupId: gid2 }, e2)
  sentMessages.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 6012, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, e2, {})
  await handleMessage({ message_id: 6013, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь альбом 1', message_thread_id: 2 }, e2, {})
  check('album: неподдерживаемый тип не отправляет группу', sentMediaGroups.length === 0)
  // недоступный file_id
  const db3 = fakeGroupDb()
  const e3 = { ...env, DB: db3, MUSIC_CHAT_ID: String(chatId) }
  const gid3 = 'album-3'
  await recordGroupMediaMessage(chatId, 2, 6020, 'Наташа', 501, now - 2*60*1000, null, 9620, { type: 'photo', fileId: null, fileUniqueId: 'UBAD', mimeType: 'image/jpeg', mediaGroupId: gid3 }, e3)
  await recordGroupMediaMessage(chatId, 2, 6021, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9621, { type: 'photo', fileId: 'OK', fileUniqueId: 'UOK', mimeType: 'image/jpeg', mediaGroupId: gid3 }, e3)
  sentMessages.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 6022, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, e3, {})
  await handleMessage({ message_id: 6023, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь альбом 1', message_thread_id: 2 }, e3, {})
  check('album: недоступный file_id не отправляет группу', sentMediaGroups.length === 0)
  // отказ Telegram
  const db4 = fakeGroupDb()
  const e4 = { ...env, DB: db4, MUSIC_CHAT_ID: String(chatId) }
  const gid4 = 'album-4'
  await recordGroupMediaMessage(chatId, 2, 6030, 'Наташа', 501, now - 2*60*1000, null, 9630, { type: 'photo', fileId: 'REJECT', fileUniqueId: 'UREJ', mimeType: 'image/jpeg', mediaGroupId: gid4 }, e4)
  await recordGroupMediaMessage(chatId, 2, 6031, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9631, { type: 'photo', fileId: 'REJECT2', fileUniqueId: 'UREJ2', mimeType: 'image/jpeg', mediaGroupId: gid4 }, e4)
  sentMessages.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 6032, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, e4, {})
  await handleMessage({ message_id: 6033, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь альбом 1', message_thread_id: 2 }, e4, {})
  check('album: отказ Telegram отправил запрос', sentMediaGroups.length === 1)
  check('album: отказ Telegram сообщил об ошибке', sentMessages.some((t) => String(t).includes('Не смогла отправить альбом')))
  // D1 переживает перезапуск: проверка через loadMediaLastSearchIds
  const ids = await loadMediaLastSearchIds(chatId, 2, uid, e)
  check('album: D1 кэш сохранён', Array.isArray(ids) && ids.length > 0)
}

console.log('\n── Этап 2.4.1: полнота, disambiguation, лимиты ──')
{
  const chatId = -1002565914866
  const uid = 321
  // 10 элементов
  const db10 = fakeGroupDb()
  const e10 = { ...env, DB: db10, MUSIC_CHAT_ID: String(chatId) }
  const now = Date.now()
  const gid10 = 'album-10'
  for (let i = 0; i < 10; i++) {
    await recordGroupMediaMessage(chatId, 2, 7000 + i, 'Наташа', 501, now - 5*60*1000 + i*1000, null, 9700 + i, { type: 'photo', fileId: 'P' + i, fileUniqueId: 'U' + i, mimeType: 'image/jpeg', mediaGroupId: gid10 }, e10)
  }
  sentMessages.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7100, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, e10, {})
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7101, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь альбом 1', message_thread_id: 2 }, e10, {})
  check('2.4.1: 10 элементов отправляются группой', sentMediaGroups.length === 1 && sentMediaGroups[0].media.length === 10)
  // 11 элементов
  const db11 = fakeGroupDb()
  const e11 = { ...env, DB: db11, MUSIC_CHAT_ID: String(chatId) }
  const gid11 = 'album-11'
  for (let i = 0; i < 11; i++) {
    await recordGroupMediaMessage(chatId, 2, 7200 + i, 'Наташа', 501, now - 5*60*1000 + i*1000, null, 9800 + i, { type: 'photo', fileId: 'Q' + i, fileUniqueId: 'V' + i, mimeType: 'image/jpeg', mediaGroupId: gid11 }, e11)
  }
  sentMessages.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7300, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, e11, {})
  await handleMessage({ message_id: 7301, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь альбом 1', message_thread_id: 2 }, e11, {})
  check('2.4.1: 11 элементов не отправляются одной группой', sentMediaGroups.length === 0)
  check('2.4.1: 11 элементов дают понятное ограничение', sentMessages.some((t) => String(t).includes('больше 10 элементов')))
  // disambiguation: неальбомный поиск не превращает фото в альбом
  const dbD = fakeGroupDb()
  const eD = { ...env, DB: dbD, MUSIC_CHAT_ID: String(chatId) }
  const gidD = 'album-d'
  await recordGroupMediaMessage(chatId, 2, 7400, 'Наташа', 501, now - 2*60*1000, null, 9900, { type: 'photo', fileId: 'D1', fileUniqueId: 'UD1', mimeType: 'image/jpeg', mediaGroupId: gidD }, eD)
  await recordGroupMediaMessage(chatId, 2, 7401, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9901, { type: 'photo', fileId: 'D2', fileUniqueId: 'UD2', mimeType: 'image/jpeg', mediaGroupId: gidD }, eD)
  sentMessages.length = 0
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7402, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Покажи последние 5 фотографий', message_thread_id: 2 }, eD, {})
  await handleMessage({ message_id: 7403, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: '1', message_thread_id: 2 }, eD, {})
  check('2.4.1: неальбомный выбор отправляет одно фото', sentPhotos.length === 1 && sentMediaGroups.length === 0)
  // полнота: _albumCount из отдельной загрузки
  const res = await loadMediaLastSearchResults(chatId, 2, uid, e10)
  check('2.4.1: D1 хранит тип результата', Array.isArray(res) && res.length > 0 && res[0].albumGroupId === gid10)

  // Явный запрос на альбом против одиночного фото (этап 2.4.2)
  const dbS = fakeGroupDb()
  const eS = { ...env, DB: dbS, MUSIC_CHAT_ID: String(chatId) }
  const gidS = 'album-s'
  await recordGroupMediaMessage(chatId, 2, 7500, 'Наташа', 501, now - 2*60*1000, null, 9950, { type: 'photo', fileId: 'S1', fileUniqueId: 'US1', mimeType: 'image/jpeg', caption: 'альбом', mediaGroupId: gidS }, eS)
  await recordGroupMediaMessage(chatId, 2, 7501, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9951, { type: 'photo', fileId: 'S2', fileUniqueId: 'US2', mimeType: 'image/jpeg', caption: '', mediaGroupId: gidS }, eS)
  sentMessages.length = 0
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7502, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, eS, {})
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7503, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь первое фото', message_thread_id: 2 }, eS, {})
  check('2.4.2: явный запрос на фото отправляет один sendPhoto', sentPhotos.length === 1 && sentMediaGroups.length === 0)
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7504, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь только одно фото из альбома', message_thread_id: 2 }, eS, {})
  check('2.4.2: «только одно фото из альбома» отправляет один sendPhoto', sentPhotos.length === 1 && sentMediaGroups.length === 0)
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7505, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь не весь альбом', message_thread_id: 2 }, eS, {})
  check('2.4.2: «не весь альбом» отправляет один sendPhoto', sentPhotos.length === 1 && sentMediaGroups.length === 0)
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7506, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь альбом 1', message_thread_id: 2 }, eS, {})
  check('2.4.2: явный запрос на альбом отправляет sendMediaGroup', sentMediaGroups.length === 1 && sentMediaGroups[0].media.length === 2)

  const dbI = fakeGroupDb()
  const eI = { ...env, DB: dbI, MUSIC_CHAT_ID: String(chatId) }
  const gidI = 'album-i'
  await recordGroupMediaMessage(chatId, 2, 7600, 'Наташа', 501, now - 2*60*1000, null, 9960, { type: 'photo', fileId: 'I1', fileUniqueId: 'UI1', mimeType: 'image/jpeg', mediaGroupId: gidI }, eI)
  await recordGroupMediaMessage(chatId, 2, 7601, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9961, { type: 'photo', fileId: 'I2', fileUniqueId: 'UI2', mimeType: 'image/jpeg', mediaGroupId: gidI }, eI)
  sentMessages.length = 0
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7602, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, eI, {})
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7603, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь альбом 1', message_thread_id: 3 }, eI, {})
  check('2.4.2: чужая ветка не использует кэш альбома', sentPhotos.length === 0 && sentMediaGroups.length === 0)

  const dbU = fakeGroupDb()
  const eU = { ...env, DB: dbU, MUSIC_CHAT_ID: String(chatId) }
  const gidU = 'album-u'
  await recordGroupMediaMessage(chatId, 2, 7700, 'Наташа', 501, now - 2*60*1000, null, 9970, { type: 'photo', fileId: 'U1', fileUniqueId: 'UU1', mimeType: 'image/jpeg', mediaGroupId: gidU }, eU)
  await recordGroupMediaMessage(chatId, 2, 7701, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9971, { type: 'photo', fileId: 'U2', fileUniqueId: 'UU2', mimeType: 'image/jpeg', mediaGroupId: gidU }, eU)
  sentMessages.length = 0
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7702, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди альбом за прошлую неделю', message_thread_id: 2 }, eU, {})
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7703, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: 999, is_bot: false, first_name: 'Другой' }, text: 'Отправь альбом 1', message_thread_id: 2 }, eU, {})
  check('2.4.2: чужой пользователь не использует кэш альбома', sentPhotos.length === 0 && sentMediaGroups.length === 0)

  // Диагностика реального сценария
  const dbR = fakeGroupDb()
  const eR = { ...env, DB: dbR, MUSIC_CHAT_ID: String(chatId) }
  const gidR = 'album-r'
  await recordGroupMediaMessage(chatId, 2, 7800, 'Наташа', 501, now - 2*60*1000, null, 9980, { type: 'photo', fileId: 'R1', fileUniqueId: 'UR1', mimeType: 'image/jpeg', caption: 'первое', mediaGroupId: gidR }, eR)
  await recordGroupMediaMessage(chatId, 2, 7801, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9981, { type: 'photo', fileId: 'R2', fileUniqueId: 'UR2', mimeType: 'image/jpeg', caption: 'второе', mediaGroupId: gidR }, eR)
  await recordGroupMediaMessage(chatId, 2, 7802, 'Наташа', 501, now - 2*60*1000 + 2000, null, 9982, { type: 'photo', fileId: 'R3', fileUniqueId: 'UR3', mimeType: 'image/jpeg', caption: 'третье', mediaGroupId: gidR }, eR)
  sentMessages.length = 0
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7803, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди последний альбом', message_thread_id: 2 }, eR, {})
  const cached = await loadMediaLastSearchResults(chatId, 2, uid, eR)
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7804, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь первое фото', message_thread_id: 2 }, eR, {})
  check('диагностика: «Найди последний альбом» → «Отправь первое фото» отправляет один sendPhoto', sentPhotos.length === 1 && sentMediaGroups.length === 0)

  // Регрессия: выбор альбома при явной команде на весь альбом
  const dbA = fakeGroupDb()
  const eA = { ...env, DB: dbA, MUSIC_CHAT_ID: String(chatId) }
  const gidA = 'album-a'
  await recordGroupMediaMessage(chatId, 2, 7900, 'Наташа', 501, now - 2*60*1000, null, 9990, { type: 'photo', fileId: 'A1', fileUniqueId: 'UA1', mimeType: 'image/jpeg', caption: 'a1', mediaGroupId: gidA }, eA)
  await recordGroupMediaMessage(chatId, 2, 7901, 'Наташа', 501, now - 2*60*1000 + 1000, null, 9991, { type: 'photo', fileId: 'A2', fileUniqueId: 'UA2', mimeType: 'image/jpeg', caption: 'a2', mediaGroupId: gidA }, eA)
  await recordGroupMediaMessage(chatId, 2, 7902, 'Наташа', 501, now - 2*60*1000 + 2000, null, 9992, { type: 'photo', fileId: 'A3', fileUniqueId: 'UA3', mimeType: 'image/jpeg', caption: 'a3', mediaGroupId: gidA }, eA)
  sentMessages.length = 0
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7903, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Найди последний альбом', message_thread_id: 2 }, eA, {})
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7904, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь первый альбом целиком', message_thread_id: 2 }, eA, {})
  check('регрессия: «Отправь первый альбом целиком» отправляет sendMediaGroup', sentMediaGroups.length === 1 && sentMediaGroups[0].media.length === 3)
  check('регрессия: «Отправь первый альбом целиком» не отправляет sendPhoto', sentPhotos.length === 0)
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7905, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь весь первый альбом', message_thread_id: 2 }, eA, {})
  check('регрессия: «Отправь весь первый альбом» отправляет sendMediaGroup', sentMediaGroups.length === 1 && sentMediaGroups[0].media.length === 3)
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7906, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь первый альбом', message_thread_id: 2 }, eA, {})
  check('регрессия: «Отправь первый альбом» отправляет sendMediaGroup', sentMediaGroups.length === 1 && sentMediaGroups[0].media.length === 3)
  sentPhotos.length = 0
  sentMediaGroups.length = 0
  await handleMessage({ message_id: 7907, date: Math.floor(now/1000), chat: { id: chatId, type: 'supergroup' }, from: { id: uid, is_bot: false, first_name: 'Тестер' }, text: 'Отправь первое фото из альбома', message_thread_id: 2 }, eA, {})
  check('регрессия: «Отправь первое фото из альбома» отправляет sendPhoto', sentPhotos.length === 1 && sentMediaGroups.length === 0)
}

console.log('\n── ChatMessage archive ──')
{
  const db = fakeGroupDb()
  db.chatMessages.push({ id: 1, chatId: '42', userId: '100', role: 'user', content: 'Вадим сказал про Lift бесплатный', createdAt: '2026-11-25T10:00:00Z' })
  db.chatMessages.push({ id: 2, chatId: '42', userId: null, role: 'assistant', content: 'Дария ответила про Lift', createdAt: '2026-11-25T10:01:00Z' })
  db.chatMessages.push({ id: 3, chatId: '99', userId: '200', role: 'user', content: 'другой чат Lift', createdAt: '2026-11-25T10:02:00Z' })
  const e = { ...env, DB: db }
  const rows = await searchChatMessageArchive(42, e, 'Lift', 20)
  check('archive search: finds records in same chat', rows.length === 2)
  check('archive search: filters by chatId', !rows.some((r) => String(r.chatId) === '99'))
  const ctx = await buildChatMessageArchiveContext(42, e, 'Lift', 'Europe/Moscow', Date.now())
  check('archive context: not empty', ctx.length > 0)
  check('archive context: contains limitation', ctx.includes('неполный'))
  check('archive context: size <= 4000', ctx.length <= 4000)
  const emptyDb = fakeGroupDb()
  const emptyCtx = await buildChatMessageArchiveContext(42, { ...env, DB: emptyDb }, 'Lift', 'Europe/Moscow', Date.now())
  check('archive context: empty result -> empty', emptyCtx === '')
  check('isArchiveUsefulQuestion: history question true', isArchiveUsefulQuestion('Что мы раньше обсуждали?') === true)
  check('isArchiveUsefulQuestion: stats question false', isArchiveUsefulQuestion('Статистика активности') === false)
  db.chatMessages.push({ id: 4, chatId: '42', userId: null, role: 'user', content: 'неизвестный автор', createdAt: '2026-11-25T10:03:00Z' })
  const rows2 = await searchChatMessageArchive(42, e, 'неизвестный', 20)
  check('archive search: unknown author included as archive record', rows2.length === 1)
  for (let i = 0; i < 30; i++) db.chatMessages.push({ id: 100 + i, chatId: '42', userId: '1', role: 'user', content: 'Lift ' + 'x'.repeat(200), createdAt: '2026-11-25T10:04:00Z' })
  const bigCtx = await buildChatMessageArchiveContext(42, e, 'Lift', 'Europe/Moscow', Date.now())
  check('archive context: size limited', bigCtx.length <= 4000)
}

console.log(`
Итого: ${failed === 0 ? "все проверки прошли" : failed + " провалов"}`)
console.log(`
Итого: ${failed === 0 ? 'все проверки прошли' : failed + ' провалов'}`)

console.log('\n── Activity helpers ──')
{
  const now = Date.now()
  const db = fakeGroupDb()
  db.groupDialogHistory.push({ id: 1, chatId: '42', threadId: '', msgId: 1, update_id: null, who: 'Анна', userId: '1', isBot: 0, text: 'привет', t: now - 8 * 60 * 1000, replyToMsgId: null })
  db.groupDialogHistory.push({ id: 2, chatId: '42', threadId: '', msgId: 2, update_id: null, who: 'Борис', userId: '2', isBot: 0, text: 'ок', t: now - 3 * 60 * 60 * 1000, replyToMsgId: null })
  const e = { ...env, DB: db }
  const last = await buildLastActivityAnswer(42, '', e, 'Europe/Moscow', now)
  check('last activity: minutes', last.includes('8 минут'))
  const last2 = await buildLastActivityAnswer(42, '', { ...env, DB: fakeGroupDb() }, 'Europe/Moscow', now)
  check('last activity: empty history', last2 === 'Сохранённых сообщений пока нет.')
  const db2 = fakeGroupDb()
  db2.groupDialogHistory.push({ id: 1, chatId: '42', threadId: '', msgId: 1, update_id: null, who: 'Анна', userId: '1', isBot: 0, text: 'hi', t: now - 3 * 60 * 60 * 1000, replyToMsgId: null })
  const lastH = await buildLastActivityAnswer(42, '', { ...env, DB: db2 }, 'Europe/Moscow', now)
  check('last activity: hours', lastH.includes('час'))
  const whoLast = await buildWhoActiveAnswer(42, '', e, 'Europe/Moscow', now, 'Кто писал последним?')
  check('who active: latest author Anna', whoLast.includes('Последним писал: Анна'))
  const whoAll = await buildWhoActiveAnswer(42, '', e, 'Europe/Moscow', now, 'Кто активничал?')
  check('who active: multiple authors', whoAll.includes('Анна — 1') && whoAll.includes('Борис — 1'))
  const dbU = fakeGroupDb()
  dbU.groupDialogHistory.push({ id: 1, chatId: '42', threadId: '', msgId: 1, update_id: null, who: '', userId: null, isBot: null, text: 'x', t: now - 1000, replyToMsgId: null })
  const whoU = await buildWhoActiveAnswer(42, '', { ...env, DB: dbU }, 'Europe/Moscow', now, 'Кто активничал?')
  check('who active: unknown author', whoU.includes('Неизвестный автор — 1'))
  const dbB = fakeGroupDb()
  dbB.groupDialogHistory.push({ id: 1, chatId: '42', threadId: '', msgId: 1, update_id: null, who: 'Дария', userId: '777', isBot: 1, text: 'я', t: now - 2000, replyToMsgId: null })
  dbB.groupDialogHistory.push({ id: 2, chatId: '42', threadId: '', msgId: 2, update_id: null, who: 'BotX', userId: '888', isBot: 1, text: 'бип', t: now - 1000, replyToMsgId: null })
  const whoB = await buildWhoActiveAnswer(42, '', { ...env, DB: dbB }, 'Europe/Moscow', now, 'Кто активничал?')
  check('who active: Daria separated', whoB.includes('Дария — 1 (бот, не человек-участник)'))
  check('who active: bot separated', whoB.includes('BotX — 1'))
  const dbT = fakeGroupDb()
  dbT.groupDialogHistory.push({ id: 1, chatId: '42', threadId: '1', msgId: 1, update_id: null, who: 'A', userId: '1', isBot: 0, text: 'x', t: now - 1000, replyToMsgId: null })
  dbT.groupDialogHistory.push({ id: 2, chatId: '42', threadId: '2', msgId: 2, update_id: null, who: 'B', userId: '2', isBot: 0, text: 'y', t: now - 1000, replyToMsgId: null })
  dbT.groupDialogHistory.push({ id: 3, chatId: '99', threadId: '1', msgId: 3, update_id: null, who: 'C', userId: '3', isBot: 0, text: 'z', t: now - 1000, replyToMsgId: null })
  const rowsT = await loadActivityRows(42, '1', { ...env, DB: dbT }, null, null)
  check('activity: thread/chat filter', rowsT.length === 1 && rowsT[0].who === 'A')
  const agg = aggregateActivityRows([{ who: 'A', t: Date.UTC(2026, 0, 1, 10, 0, 0), userId: '1', isBot: false }], 'UTC')
  check('hourly: UTC hour', agg.hours[10] === 1)
  const lp = localPartsForTz(Date.UTC(2026, 0, 1, 10, 0, 0), 'Europe/Warsaw')
  check('Warsaw: hour shifted', lp.hour === 11)
  const lp2 = localPartsForTz(Date.UTC(2026, 6, 1, 10, 0, 0), 'Europe/Warsaw')
  check('Warsaw DST: summer hour', lp2.hour === 12)
  check('isLastActivityQuestion: true', isLastActivityQuestionExport('Когда была последняя активность?') === true)
  check('isWhoActiveQuestion: true', isWhoActiveQuestionExport('Кто писал последним?') === true)
}

process.exit(failed > 0 ? 1 : 0)
