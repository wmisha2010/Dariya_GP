import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-p1p3-')), 'bundle.mjs')
await build({ entryPoints: [path.join(here, 'src/index.ts')], outfile, bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'silent' })
const mod = await import(pathToFileURL(outfile).href)
const { isOwnerGroupHistoryTriggerExport: isTrigger, isOwnerHistoryClarificationExport: isClar, handleMessage } = mod

let failed = 0
const check = (name, ok) => { console.log(`  ${ok ? '✅' : '❌'} ${name}`); if (!ok) failed++ }

const envBase = { MUSIC_CHAT_ID: '-1002565914866', OWNER_USER_ID: '501', OWNER_ID: '501' }

console.log('── P1 финальные исправления ──')
const pos = ['Кто был против?','Кто возражал?','Кто не согласился?','Что осталось нерешённым?','Что так и не решили?','Какие вопросы остались открытыми?','Вадим поддержал эту идею?','Вадим согласился с Lift?','Все согласились с предложением?']
for (const q of pos) check('P1: ' + q + ' -> true', await isTrigger(q, envBase) === true)
const neg = ['Какая сегодня погода?','Сколько стоит подписка?','Привет, как дела?','Купи молоко']
for (const q of neg) check('P1: ' + q + ' -> false', await isTrigger(q, envBase) === false)

console.log('── P3 финальные исправления ──')
check('P3: Что осталось нерешённым? -> уточнение', isClar('Что осталось нерешённым?') === true)
check('P3: Кто был против? -> уточнение', isClar('Кто был против?') === true)
check('P3: Какие были возражения? -> уточнение', isClar('Какие были возражения?') === true)
check('P3: Чем всё закончилось? -> уточнение', isClar('Чем всё закончилось?') === true)
check('P3: Что ещё обсуждали? -> уточнение', isClar('Что ещё обсуждали?') === true)
check('P3: Привет, как дела? -> не уточнение', isClar('Привет, как дела?') === false)

// ── Интеграционный тест индикатора «печатает…» ──
console.log('\n── Typing indicator integration ──')

const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } })

function makeMockDb() {
  const stmt = {
    bind: (...args) => stmt,
    all: async () => ({ results: [] }),
    first: async () => null,
    run: async () => ({ success: true, meta: { changes: 0 } }),
  }
  return {
    exec: async () => {},
    prepare: () => stmt,
  }
}

function makeEnv() {
  return {
    TELEGRAM_BOT_TOKEN: 'test-token',
    WEB_SEARCH: 'off',
    OWNER_USER_ID: '501',
    OWNER_ID: '501',
    MUSIC_CHAT_ID: '-1002565914866',
    DB: makeMockDb(),
    COARENA_API_KEY: 'k',
    COARENA_MODEL: 'm',
    OPENROUTER_API_KEY: 'k',
    OPENROUTER_MODEL: 'm',
    SEEK_API_KEY: 'k',
    SEEK_BASE_URL: 'http://localhost',
    SEEK_MODEL: 'm',
    MEGASEEK_API_KEY: 'k',
    MEGASEEK_BASE_URL: 'http://localhost',
    MEGASEEK_MODEL: 'm',
    TOKENHARBOR_API_KEY: 'k',
    TOKENHARBOR_BASE_URL: 'http://localhost',
    TOKENHARBOR_MODEL: 'm',
    DL_API_KEY: 'k',
    DL_BASE_URL: 'http://localhost',
    DL_MODEL: 'm',
    GEMINI_API_KEY: 'k',
    GEMINI_BASE_URL: 'http://localhost',
    GEMINI_MODEL: 'm',
    TIMEZONE: 'Europe/Moscow',
  }
}

function makeMsg(userId, text) {
  return {
    message_id: 1001,
    date: Math.floor(Date.now() / 1000),
    chat: { id: userId, type: 'private' },
    from: { id: userId, is_bot: false, first_name: 'User' },
    text,
  }
}

// Сценарий 1: владелец спрашивает историю.
{
  const calls = []
  let order = 0
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('api.telegram.org')) {
      if (u.includes('/getMe')) return json({ ok: true, result: { id: 777, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } })
      if (u.includes('/sendChatAction')) {
        let payload = {}
        try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
        calls.push({ kind: 'chatAction', order: order++, action: payload.action })
        return json({ ok: true, result: true })
      }
      if (u.includes('/sendMessage')) {
        let payload = {}
        try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
        calls.push({ kind: 'sendMessage', order: order++, text: payload.text || '' })
        return json({ ok: true, result: { message_id: 900 + calls.length, chat: { id: payload.chat_id }, date: 0 } })
      }
      return json({ ok: true, result: true })
    }
    // LLM
    calls.push({ kind: 'llm', order: order++ })
    return json({ choices: [{ message: { content: 'Ответ по истории' } }], candidates: [{ content: { parts: [{ text: 'Ответ по истории' }] } }] })
  }

  const env = makeEnv()
  const bg = []
  const ctx = { waitUntil: (p) => bg.push(p), passThroughOnException: () => {} }
  await handleMessage(makeMsg(501, 'Что я пропустил?'), env, ctx)

  const typingCalls = calls.filter((c) => c.kind === 'chatAction' && c.action === 'typing')
  const messageCalls = calls.filter((c) => c.kind === 'sendMessage')
  const llmCalls = calls.filter((c) => c.kind === 'llm')
  check('owner: sendChatAction typing вызван', typingCalls.length >= 1)
  check('owner: sendMessage вызван', messageCalls.length >= 1)
  check('owner: typing до ответа', typingCalls.length > 0 && messageCalls.length > 0 && Math.min(...typingCalls.map((c) => c.order)) < Math.min(...messageCalls.map((c) => c.order)))
  check('owner: typing до вызова LLM', typingCalls.length > 0 && llmCalls.length > 0 && Math.min(...typingCalls.map((c) => c.order)) < Math.min(...llmCalls.map((c) => c.order)))
  check('owner: ответ отправлен', messageCalls.some((c) => /Ответ по истории|Не смогла ответить/.test(c.text)))
  const typingCountAfter = typingCalls.length
  await new Promise((r) => setTimeout(r, 4800))
  const typingCountLater = calls.filter((c) => c.kind === 'chatAction' && c.action === 'typing').length
  check('owner: typing остановлен после ответа', typingCountLater === typingCountAfter)
}

// Сценарий 2: не владелец.
{
  const calls = []
  let order = 0
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('api.telegram.org')) {
      if (u.includes('/getMe')) return json({ ok: true, result: { id: 777, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } })
      if (u.includes('/sendChatAction')) {
        let payload = {}
        try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
        calls.push({ kind: 'chatAction', order: order++, action: payload.action })
        return json({ ok: true, result: true })
      }
      if (u.includes('/sendMessage')) {
        let payload = {}
        try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
        calls.push({ kind: 'sendMessage', order: order++, text: payload.text || '' })
        return json({ ok: true, result: { message_id: 900 + calls.length, chat: { id: payload.chat_id }, date: 0 } })
      }
      return json({ ok: true, result: true })
    }
    return json({ choices: [{ message: { content: 'Обычный ответ' } }], candidates: [{ content: { parts: [{ text: 'Обычный ответ' }] } }] })
  }

  const env = makeEnv()
  const bg = []
  const ctx = { waitUntil: (p) => bg.push(p), passThroughOnException: () => {} }
  await handleMessage(makeMsg(999, 'Что я пропустил?'), env, ctx)

  const typingCalls = calls.filter((c) => c.kind === 'chatAction' && c.action === 'typing')
  const denialCalls = calls.filter((c) => c.kind === 'sendMessage' && /доступна только владельцу/.test(c.text))
  check('non-owner: отказ отправлен', denialCalls.length >= 1)
  check('non-owner: нет typing из ветки истории', typingCalls.length === 0)
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' провалов'}`)
process.exit(failed > 0 ? 1 : 0)
