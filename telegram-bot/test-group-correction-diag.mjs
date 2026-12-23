import { build } from 'esbuild'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import fs from 'node:fs'

const here = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-gcdiag-')), 'bundle.mjs')
await build({ entryPoints: [path.join(here, 'src/index.ts')], outfile, bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', logLevel: 'silent' })
const { handleMessage } = await import(pathToFileURL(outfile).href)

let failed = 0
const check = (name, ok) => { console.log(`  ${ok ? '✅' : '❌'} ${name}`); if (!ok) failed += 1 }

const sentMessages = []
globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  if (u.includes('sendMessage')) {
    const body = JSON.parse(init.body || '{}')
    sentMessages.push(body.text || '')
    return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  if (u.includes('getMe')) {
    return new Response(JSON.stringify({ ok: true, result: { id: 777 } }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200, headers: { 'content-type': 'application/json' } })
}

const env = {
  TELEGRAM_BOT_TOKEN: 'test-token',
  OWNER_ID: '1323849345',
  OWNER_USER_ID: '1323849345',
  GROUP_LEARNING_ENABLED: 'on',
  OPENROUTER_API_KEY: 'stub-key',
  OPENROUTER_MODEL: 'stub/model',
}
const ctx = { waitUntil: (p) => {}, passThroughOnException: () => {} }
const OWNER_ID = 1323849345

console.log('\n── GroupCorrection диагностика: личка владельца ──')
for (const text of ['исправления', 'обучение', 'исправления 50']) {
  sentMessages.length = 0
  const msg = {
    message_id: 2001,
    date: Math.floor(Date.now() / 1000),
    chat: { id: OWNER_ID, type: 'private' },
    from: { id: OWNER_ID, is_bot: false, first_name: 'Owner' },
    text,
  }
  await handleMessage(msg, env, ctx, {})
  const last = sentMessages[sentMessages.length - 1] || ''
  check(`"${text}": отправлено диагностическое сообщение`, /Обучение на исправлениях/.test(last))
  check(`"${text}": не ушло в LLM (нет "мозг молчит")`, !/мозг (сегодня )?молчит|ни один провайдер/i.test(last))
}

console.log('\n── GroupCorrection диагностика: не владелец не получает данные ──')
{
  sentMessages.length = 0
  const msg = {
    message_id: 2002,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 999, type: 'private' },
    from: { id: 999, is_bot: false, first_name: 'Other' },
    text: 'исправления',
  }
  await handleMessage(msg, env, ctx, {})
  const last = sentMessages[sentMessages.length - 1] || ''
  check('чужой пользователь: нет диагностического блока', !/Обучение на исправлениях/.test(last))
}

console.log('\n── GroupCorrection диагностика: в группе не публикуется ──')
{
  sentMessages.length = 0
  const msg = {
    message_id: 2003,
    date: Math.floor(Date.now() / 1000),
    chat: { id: -1001, type: 'group' },
    from: { id: OWNER_ID, is_bot: false, first_name: 'Owner' },
    text: 'исправления',
  }
  await handleMessage(msg, env, ctx, {})
  const last = sentMessages[sentMessages.length - 1] || ''
  check('группа: нет диагностического блока', !/Обучение на исправлениях/.test(last))
}

if (failed > 0) { console.error(`\nИтого: ${failed} проверок провалено`); process.exit(1) }
else console.log('\nИтого: все проверки прошли')
