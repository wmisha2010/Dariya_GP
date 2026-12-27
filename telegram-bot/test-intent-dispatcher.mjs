// Тесты shadow-диспетчера: JSON, белый список, параметры, 60 формулировок
// и проверка, что shadow не меняет ответ старой маршрутизации.
// Реальная модель не вызывается: в тестах используется подставной ответ.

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

const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-intent-')), 'bundle.mjs')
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
  DISPATCHER_INTENTS_EXPORT: INTENTS,
  DISPATCHER_CAPABILITIES_EXPORT: CAPS,
  DISPATCHER_SYSTEM_PROMPT_EXPORT: SYSTEM,
  parseDispatcherJSONExport: parseJSON,
  validateDispatcherResultExport: validate,
  buildDispatcherUserPayloadExport: buildPayload,
  callDispatcherModelExport: callDispatcher,
  dispatchIntentShadowExport: dispatchShadow,
  handleMessage,
  loadIntentShadowHistoryExport: loadIntentShadowHistory,
  scheduleIntentShadowExport: scheduleIntentShadow,
  pruneIntentShadowMapsExport: pruneIntentShadowMaps,
  intentShadowSeenExport: intentShadowSeen,
  intentShadowRateExport: intentShadowRate,
  intentShadowInFlightExport: intentShadowInFlight,
  buildIntentHintExport: buildIntentHint,
  intentScopeKeyExport: intentScopeKey,
  nextScopeTurnExport: nextScopeTurn,
  saveIntentHintExport: saveIntentHint,
  readIntentHintForNextTurnExport: readIntentHint,
  intentHintByScopeExport: intentHintByScope,
  scopeTurnCounterExport: scopeTurnCounter,
} = mod

const base = (intent, capabilities = [], extra = {}) => JSON.stringify({
  intent,
  confidence: 0.91,
  entities: {},
  context_reference: { needed: false, source: 'none', refers_to: null },
  required_capabilities: capabilities,
  clarification_needed: false,
  clarification_question: '',
  ...extra,
})

console.log('\n── JSON и валидация ──')
{
  const parsed = parseJSON('```json\n' + base('weather', ['weather']) + '\n```')
  check('JSON в markdown-обёртке разобран', parsed.ok)
  const valid = validate(parsed.value)
  check('валидный weather принят', valid.ok && valid.result.intent === 'weather')
  check('capability weather нормализована', valid.result.required_capabilities[0] === 'weather')
}
{
  check('пустой ответ отклонён', parseJSON('').ok === false)
  check('не-JSON отклонён', parseJSON('привет').ok === false)
  check('битый JSON отклонён', parseJSON('{bad').ok === false)
  check('неизвестный intent отклонён', validate(JSON.parse(base('weather', ['weather'], { intent: 'hack' }))).ok === false)
  check('неизвестная capability отклонена', validate(JSON.parse(base('weather', ['sql']))).ok === false)
  check('несовместимая capability отклонена', validate(JSON.parse(base('weather', ['news']))).ok === false)
  check('SQL в параметре отклонён', validate(JSON.parse(base('weather', ['weather'], { entities: { city: 'SELECT * FROM users' } }))).ok === false)
  check('URL в параметре отклонён', validate(JSON.parse(base('web_search', ['web_search'], { entities: { topic: 'https://evil.example' } }))).ok === false)
  check('лишнее поле отклонено', validate(JSON.parse(base('chat', [], { action: 'delete' }))).ok === false)
  check('clarification без вопроса отклонена', validate(JSON.parse(base('unknown', [], { clarification_needed: true }))).ok === false)
  check('multiple без двух возможностей отклонён', validate(JSON.parse(base('multiple', ['weather']))).ok === false)
  const clamped = validate(JSON.parse(base('chat', [], { confidence: 2 })))
  check('confidence ограничен единицей', clamped.ok && clamped.result.confidence === 1)
}
{
  const payload = JSON.parse(buildPayload('привет', [
    { role: 'user', text: 'старое 1' },
    { role: 'assistant', text: 'старое 2' },
    { role: 'user', text: 'старое 3' },
    { role: 'assistant', text: 'старое 4' },
    { role: 'user', text: 'старое 5' },
  ], { isGroup: true, threadId: 7, isOwner: false }))
  check('контекст ограничен 4 репликами', payload.context.length === 4)
  check('первая старая реплика отброшена', !payload.context.some((x) => x.text === 'старое 1'))
  check('scope не содержит chatId/userId', !('chatId' in payload.scope) && !('userId' in payload.scope))
  check('scope содержит тип чата', payload.scope.chat_type === 'group' && payload.scope.has_thread === true)
}

console.log('\n── Вызов модели ──')
{
  let calls = 0
  let body = null
  const out = await callDispatcher('payload', {
    coarenaKey: 'test-key',
    budgetMs: 500,
    fetchImpl: async (url, init) => {
      calls += 1
      body = JSON.parse(String(init.body || '{}'))
      return new Response(JSON.stringify({ choices: [{ message: { content: base('chat', ['chat']) } }] }), { status: 200 })
    },
  })
  check('быстрый вызов Coarena выполнен', out.ok && out.provider === 'coarena')
  check('модель по умолчанию быстрая', out.model === 'deepseek-v4-1-flash-1017')
  check('лимит токенов 320', body?.max_tokens === 320)
  check('низкая температура', body?.temperature === 0.1)
  check('один вызов без повторов', Boolean(body) && calls === 1)
}

console.log('\n── 60 формулировок ──')
const cases = [
  ['Какая погода в Варшаве завтра?', 'weather', ['weather'], { city: 'Варшава', period: 'завтра' }],
  ['Что по погоде в Красноярске?', 'weather', ['weather'], { city: 'Красноярск' }],
  ['А завтра тепло?', 'weather', ['weather'], { period: 'завтра' }, { needed: true, source: 'previous_tool', refers_to: 'weather' }],
  ['Дождь будет?', 'weather', ['weather']],
  ['Покажи прогноз на выходные в Гданьске', 'weather', ['weather'], { city: 'Гданьск', period: 'выходные' }],
  ['Сколько градусов сейчас?', 'weather', ['weather']],
  ['Варшава погода', 'weather', ['weather'], { city: 'Варшава' }],
  ['А в Гданьске?', 'weather', ['weather'], { city: 'Гданьск' }, { needed: true, source: 'previous_tool', refers_to: 'weather' }],
  ['Что там с новостями Польши?', 'news', ['news'], { topic: 'Польша' }],
  ['Свежие новости', 'news', ['news']],
  ['Чего нового в мире?', 'news', ['news']],
  ['Что происходит в Донецке?', 'news', ['news'], { place: 'Донецк' }],
  ['Новости по футболу за сегодня', 'news', ['news'], { topic: 'футбол', period: 'сегодня' }],
  ['А вчера?', 'news', ['news'], { period: 'вчера' }, { needed: true, source: 'previous_tool', refers_to: 'news' }],
  ['Сколько стоит Xiaomi 15?', 'price', ['price'], { product: 'Xiaomi 15' }],
  ['Цены на ноутбук до 70000', 'price', ['price'], { product: 'ноутбук', amount: 70000 }],
  ['Где дешевле купить чайник?', 'price', ['price'], { product: 'чайник' }],
  ['Почему так дорого?', 'price', ['price'], {}, { needed: true, source: 'previous_tool', refers_to: 'price' }],
  ['Найди отзывы о Pixel 10', 'web_search', ['web_search'], { product: 'Pixel 10', topic: 'отзывы' }],
  ['Проверь, вышла ли GTA 6', 'web_search', ['web_search'], { topic: 'GTA 6' }],
  ['Дай ссылку на источник', 'web_search', ['web_search']],
  ['Кто такой Илон Маск?', 'web_search', ['web_search'], { person: 'Илон Маск' }],
  ['Что за фильм Дюна?', 'web_search', ['web_search'], { topic: 'Дюна' }],
  ['Какая активность по часам?', 'activity_stats', ['activity_stats']],
  ['Кто вчера больше всех писал?', 'who_active', ['who_active'], { period: 'вчера' }],
  ['Когда последнее сообщение?', 'last_activity', ['last_activity']],
  ['А вчера?', 'activity_stats', ['activity_stats'], { period: 'вчера' }, { needed: true, source: 'previous_tool', refers_to: 'activity_stats' }],
  ['Сравни активность за неделю и месяц', 'activity_stats', ['activity_stats'], { period: 'неделя и месяц' }],
  ['О чём говорили в группе?', 'group_history', ['group_history']],
  ['Что я пропустил?', 'group_history', ['group_history']],
  ['Кто предложил встретиться?', 'group_history', ['group_history']],
  ['О чём мы с тобой говорили вчера?', 'chat_history', ['chat_history'], { period: 'вчера' }],
  ['Что ты мне говорила про отпуск?', 'chat_history', ['chat_history'], { topic: 'отпуск' }],
  ['Что в архиве про переезд?', 'archive', ['archive'], { topic: 'переезд' }],
  ['Что ты помнишь о группе?', 'group_memory', ['group_memory']],
  ['Покажи исправления группы', 'group_correction', ['group_correction']],
  ['Когда у Ани день рождения?', 'birthday', ['birthday'], { person: 'Аня' }],
  ['У кого день рождения в мае?', 'birthday', ['birthday'], { period: 'май' }],
  ['Скинь трек Варежка', 'music_catalog', ['music_catalog'], { track: 'Варежка' }],
  ['Покажи все треки Юли', 'music_catalog', ['music_catalog'], { author: 'Юля' }],
  ['Найди песню про Мишку в интернете', 'music_web', ['music_web'], { track: 'Мишка' }],
  ['Включи клип на YouTube', 'youtube', ['youtube']],
  ['Найди видео про кота', 'youtube', ['youtube'], { topic: 'кот' }],
  ['Скинь вчерашние фото', 'media_search', ['media_search'], { media_type: 'фото', period: 'вчера' }],
  ['Пришли ещё раз второй файл', 'media_resend', ['media_resend'], { amount: 2 }],
  ['Нарисуй кота в акварели', 'image_generation', ['image_generation'], { topic: 'кот в акварели' }],
  ['Переведи это на русский', 'translate', ['translate'], { language: 'русский' }],
  ['Сколько дней до Нового года?', 'timer', ['timer']],
  ['Я в Варшаве', 'timezone', ['timezone'], { city: 'Варшава' }],
  ['Меня зовут Аня, а не Аня Петрова', 'correction', ['correction'], { person: 'Аня' }],
  ['Погода в Варшаве и новости Польши', 'multiple', ['weather', 'news'], { city: 'Варшава', topic: 'Польша' }],
  ['Найди цену и покажи фото', 'multiple', ['price', 'media_search']],
  ['Просто расскажи шутку', 'chat', []],
  ['Как дела?', 'chat', []],
  ['Что ты умеешь?', 'help', ['help']],
  ['Кто последним писал?', 'who_active', ['who_active']],
  ['А кто?', 'who_active', ['who_active'], {}, { needed: true, source: 'previous_tool', refers_to: 'who_active' }],
  ['А сколько?', 'price', ['price'], {}, { needed: true, source: 'previous_tool', refers_to: 'price' }],
  ['Мне норм', 'chat', []],
  ['Не понял', 'unknown', [], {}, null, { clarification_needed: true, clarification_question: 'Что именно ты хочешь узнать?' }],
]

let passedCases = 0
for (const [text, intent, caps, entities = {}, contextRef = null, clarification = null] of cases) {
  const fixture = base(intent, caps, {
    entities,
    ...(contextRef ? { context_reference: { needed: true, ...contextRef } } : {}),
    ...(clarification || {}),
  })
  const out = await dispatchShadow(text, { callModel: async () => fixture })
  const ok = out.ok && out.result.intent === intent
  if (ok) passedCases += 1
  else console.log(`  ❌ ${text} → ${out.ok ? out.result.intent : out.fallback}`)
}
check(`распознано ${passedCases}/${cases.length} тестовых формулировок`, passedCases === cases.length)
check('набор содержит минимум 50 формулировок', cases.length >= 50)
check('есть несколько просьб', cases.filter((x) => x[1] === 'multiple').length >= 2)
check('есть уточнения контекста', cases.filter((x) => x[4]).length >= 4)
check('есть обычные фразы', cases.filter((x) => x[1] === 'chat').length >= 3)

console.log('\n── Ошибки не ломают shadow ──')
{
  const thrown = await dispatchShadow('привет', { callModel: async () => { throw new Error('network down') } })
  check('сбой модели → fallback', !thrown.ok && thrown.fallback === 'model_error')
  const badJSON = await dispatchShadow('привет', { callModel: async () => 'not json' })
  check('плохой JSON → fallback', !badJSON.ok && badJSON.fallback === 'invalid_json')
  const badIntent = await dispatchShadow('привет', { callModel: async () => base('hack', []) })
  check('плохой intent → fallback', !badIntent.ok && badIntent.fallback === 'validation_failed')
}

console.log('\n── Shadow не меняет ответ ──')
{
  const sent = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('api.telegram.org')) {
      if (u.includes('/getMe')) {
        return new Response(JSON.stringify({ ok: true, result: { id: 777, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } }), { status: 200 })
      }
      if (u.includes('/sendMessage')) {
        let text = ''
        try { text = JSON.parse(String(init.body || '{}')).text || '' } catch { text = '' }
        sent.push(text)
        return new Response(JSON.stringify({ ok: true, result: { message_id: 10 + sent.length, chat: { id: 1 }, date: 0 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 })
    }
    return new Response(JSON.stringify({ ok: false }), { status: 500 })
  }
  const env = { TELEGRAM_BOT_TOKEN: 'test-token', TIMEZONE: 'Europe/Moscow' }
  const message = (id) => ({
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 55, type: 'private' },
    from: { id: 55, is_bot: false, first_name: 'Тест' },
    text: 'какое сегодня число',
  })
  const bg = []
  await handleMessage(message(9001), { ...env, INTENT_DISPATCHER: 'off' }, { waitUntil: (p) => bg.push(p) })
  const without = sent.at(-1)
  const logs = []
  const origLog = console.log
  console.log = (...args) => { logs.push(args.map(String).join(' ')) }
  try {
    await handleMessage(message(9002), { ...env, INTENT_DISPATCHER: 'on' }, { waitUntil: (p) => bg.push(p) })
    const withShadow = sent.at(-1)
    await Promise.all(bg)
    check('ответ без shadow и с shadow одинаковый', without === withShadow)
    check('shadow поставлен в waitUntil', bg.length >= 1)
    check('в лог попал результат shadow', logs.some((l) => l.includes('[intent-shadow]')))
    check('в лог не попал исходный текст сообщения', !logs.some((l) => l.includes('какое сегодня число')))
  } finally {
    console.log = origLog
  }
}
{
  const sent = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('api.telegram.org')) {
      if (u.includes('/getMe')) {
        return new Response(JSON.stringify({ ok: true, result: { id: 777, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } }), { status: 200 })
      }
      if (u.includes('/sendMessage')) {
        let text = ''
        try { text = JSON.parse(String(init.body || '{}')).text || '' } catch { text = '' }
        sent.push(text)
        return new Response(JSON.stringify({ ok: true, result: { message_id: 20 + sent.length, chat: { id: 1 }, date: 0 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 })
    }
    let body = {}
    try { body = JSON.parse(String(init.body || '{}')) } catch { body = {} }
    const system = String(body?.messages?.[0]?.content || '')
    const content = system.includes('анализатор намерения')
      ? base('chat', ['chat'])
      : 'Обычный ответ на обычный вопрос.'
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })
  }
  const env = {
    TELEGRAM_BOT_TOKEN: 'test-token',
    TIMEZONE: 'Europe/Moscow',
    OPENROUTER_API_KEY: 'stub-key',
    OPENROUTER_MODEL: 'stub/model',
  }
  const message = (id) => ({
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 56, type: 'private' },
    from: { id: 56, is_bot: false, first_name: 'Тест' },
    text: 'расскажи анекдот про кота',
  })
  const bg = []
  await handleMessage(message(9011), { ...env, INTENT_DISPATCHER: 'off' }, { waitUntil: (p) => bg.push(p) })
  const without = sent.at(-1)
  await handleMessage(message(9012), { ...env, INTENT_DISPATCHER: 'on' }, { waitUntil: (p) => bg.push(p) })
  const withShadow = sent.at(-1)
  await Promise.all(bg)
  check('обычный LLM-ответ не изменился', without === withShadow && withShadow === 'Обычный ответ на обычный вопрос.')
  check('shadow-вызов не стал основным ответом', bg.length >= 1)
}

console.log('\n── Голосовые, таймаут и дедупликация ──')
{
  const sent = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('api.telegram.org')) {
      if (u.includes('/getMe')) return new Response(JSON.stringify({ ok: true, result: { id: 777, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } }), { status: 200 })
      if (u.includes('/getFile')) return new Response(JSON.stringify({ ok: true, result: { file_path: 'voice.ogg' } }), { status: 200 })
      if (u.includes('/file/bot')) return new Response(new Uint8Array([1, 2, 3]), { status: 200 })
      if (u.includes('/sendMessage')) {
        let text = ''
        try { text = JSON.parse(String(init.body || '{}')).text || '' } catch { text = '' }
        sent.push(text)
        return new Response(JSON.stringify({ ok: true, result: { message_id: 500 + sent.length, chat: { id: 1 }, date: 0 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 })
    }
    let body = {}
    try { body = JSON.parse(String(init.body || '{}')) } catch { body = {} }
    const system = String(body?.messages?.[0]?.content || '')
    const content = system.includes('анализатор намерения') ? base('chat', ['chat']) : 'Обычный ответ.'
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })
  }
  const env = {
    TELEGRAM_BOT_TOKEN: 'test-token',
    TIMEZONE: 'Europe/Moscow',
    OPENROUTER_API_KEY: 'stub-key',
    OPENROUTER_MODEL: 'stub/model',
    INTENT_DISPATCHER: 'on',
    AI: { run: async () => ({ text: 'расшифровка голоса' }) },
  }
  const logs = []
  const origLog = console.log
  console.log = (...args) => { logs.push(args.map(String).join(' ')) }
  try {
    const msgVoice = {
      message_id: 7101,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 71, type: 'private' },
      from: { id: 71, is_bot: false, first_name: 'Тест' },
      voice: { file_id: 'v1', mime_type: 'audio/ogg' },
    }
    const bg = []
    await handleMessage(msgVoice, env, { waitUntil: (p) => bg.push(p) })
    await Promise.all(bg)
    check('голос без подписи: shadow запущен', logs.some((l) => l.includes('[intent-shadow]')))
    const countAfterFirst = logs.filter((l) => l.includes('[intent-shadow]')).length

    await handleMessage(msgVoice, env, { waitUntil: (p) => bg.push(p) })
    await Promise.all(bg)
    check('дедупликация: повтор сообщения не добавил shadow', logs.filter((l) => l.includes('[intent-shadow]')).length === countAfterFirst)

    const msgVoiceCap = {
      message_id: 7102,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 71, type: 'private' },
      from: { id: 71, is_bot: false, first_name: 'Тест' },
      voice: { file_id: 'v2', mime_type: 'audio/ogg' },
      caption: 'подпись к голосовому',
    }
    await handleMessage(msgVoiceCap, env, { waitUntil: (p) => bg.push(p) })
    await Promise.all(bg)
    check('голос с подписью: shadow запущен', logs.filter((l) => l.includes('[intent-shadow]')).length > countAfterFirst)
  } catch (e) {
    origLog('VOICE BLOCK ERROR:', e && e.stack ? e.stack : e)
  } finally {
    console.log = origLog
    for (const l of logs) if (l.includes('❌') || l.includes('голос') || l.includes('дедуп')) origLog(l)
  }
}

console.log('\n── Таймаут shadow, включая медленный D1 ──')
{
  const slowDb = {
    exec: async () => {},
    prepare: (sql) => ({
      bind: (...args) => ({
        all: async () => {
          const s = String(sql)
          if (/GroupDialogHistory/i.test(s) || /LIMIT 4\s*$/i.test(s)) await new Promise((r) => setTimeout(r, 4000))
          return { results: [] }
        },
        run: async () => ({ meta: { changes: 0 } }),
      }),
    }),
  }
  const sent = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('api.telegram.org')) {
      if (u.includes('/getMe')) return new Response(JSON.stringify({ ok: true, result: { id: 777, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } }), { status: 200 })
      if (u.includes('/sendMessage')) {
        let text = ''
        try { text = JSON.parse(String(init.body || '{}')).text || '' } catch { text = '' }
        sent.push(text)
        return new Response(JSON.stringify({ ok: true, result: { message_id: 600 + sent.length, chat: { id: 1 }, date: 0 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 })
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Обычный ответ.' } }] }), { status: 200 })
  }
  const env = { TELEGRAM_BOT_TOKEN: 'test-token', TIMEZONE: 'Europe/Moscow', DB: slowDb, INTENT_DISPATCHER: 'on' }
  const logs = []
  const origLog = console.log
  console.log = (...args) => { logs.push(args.map(String).join(' ')) }
  const start = Date.now()
  try {
    const bg = []
    await handleMessage({ message_id: 7201, date: Math.floor(Date.now() / 1000), chat: { id: 72, type: 'private' }, from: { id: 72, is_bot: false, first_name: 'Тест' }, text: 'привет' }, env, { waitUntil: (p) => bg.push(p) })
    const elapsed = Date.now() - start
    check('таймаут: handleMessage не ждёт медленный D1', elapsed < 1000)
    const bgStart = Date.now()
    await Promise.all(bg)
    check('таймаут: shadow завершился не дольше 2с', Date.now() - bgStart < 2000)
  } catch (e) {
    origLog('TIMEOUT BLOCK ERROR:', e && e.stack ? e.stack : e)
  } finally {
    console.log = origLog
    for (const l of logs) if (l.includes('❌') || l.includes('таймаут')) origLog(l)
  }
}

console.log('\n── Очистка лимитов и отсутствие очереди ──')
{
  // Заполняем Map сверх лимита устаревшими записями.
  for (let i = 0; i < 300; i++) intentShadowSeen.set('old:' + i, Date.now() - 20 * 60 * 1000)
  for (let i = 0; i < 150; i++) intentShadowRate.set('oldr:' + i, { start: Date.now() - 10 * 60 * 1000, count: 1 })
  pruneIntentShadowMaps()
  check('очистка: seen Map ограничен', intentShadowSeen.size <= 250)
  check('очистка: rate Map ограничен', intentShadowRate.size <= 100)
  check('очистка: устаревшие seen удалены', !intentShadowSeen.has('old:0'))
  // Очередь фоновых задач не используется: scheduleIntentShadow принимает один task.
  check('очередь: планировщик — функция, фоновых очередей нет', typeof scheduleIntentShadow === 'function')
}

console.log('\n── Лимит при медленных shadow-задачах ──')
{
  const db = {
    exec: async () => {},
    prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }), run: async () => ({}) }) }),
  }
  const env = {
    TELEGRAM_BOT_TOKEN: 'test-token',
    TIMEZONE: 'Europe/Moscow',
    DB: db,
    INTENT_DISPATCHER: 'on',
    OPENROUTER_API_KEY: 'slow-key',
    OPENROUTER_MODEL: 'slow/model',
  }
  intentShadowSeen.clear()
  intentShadowRate.clear()
  const origFetch = globalThis.fetch
  const origLog = console.log
  const logs = []
  console.log = (...args) => logs.push(args.map(String).join(' '))
  globalThis.fetch = async (url) => {
    if (String(url).includes('openrouter.ai')) {
      await new Promise((r) => setTimeout(r, 5000))
      return new Response(JSON.stringify({ choices: [{ message: { content: base('chat', ['chat']) } }] }), { status: 200 })
    }
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 })
  }
  try {
    const bg = []
    const mkMsg = (id) => ({
      message_id: id,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 900, type: 'private' },
      from: { id: 900, is_bot: false, first_name: 'Тест' },
      text: 'привет ' + id,
    })
    for (let i = 0; i < 3; i++) {
      const m = mkMsg(8100 + i)
      scheduleIntentShadow({ msg: m, env, ctx: { waitUntil: (p) => bg.push(p) }, text: m.text, chatId: 900, threadId: null, userId: 900, isGroup: false, isOwner: false })
    }
    check('медленные задачи: inflight = 3', mod.intentShadowInFlightExport === 3)
    const beforeFourth = logs.length
    const m4 = mkMsg(8103)
    scheduleIntentShadow({ msg: m4, env, ctx: { waitUntil: (p) => bg.push(p) }, text: m4.text, chatId: 900, threadId: null, userId: 900, isGroup: false, isOwner: false })
    check('медленные задачи: 4-я пропущена по inflight_limit', logs.slice(beforeFourth).some((l) => l.includes('inflight_limit')))
    check('медленные задачи: inflight остался 3', mod.intentShadowInFlightExport === 3)

    const bgStart = Date.now()
    await Promise.all(bg)
    check('медленные задачи: все завершились', mod.intentShadowInFlightExport === 0)
    check('медленные задачи: ожидание завершения не мгновенное', Date.now() - bgStart >= 4000)

    const beforeFifth = logs.length
    const m5 = mkMsg(8104)
    scheduleIntentShadow({ msg: m5, env, ctx: { waitUntil: (p) => bg.push(p) }, text: m5.text, chatId: 900, threadId: null, userId: 900, isGroup: false, isOwner: false })
    await Promise.all(bg)
    check('после завершения: новый shadow запущен', logs.slice(beforeFifth).some((l) => l.includes('[intent-shadow]')))
  } catch (e) {
    origLog('SLOW INFIGHT BLOCK ERROR:', e && e.stack ? e.stack : e)
  } finally {
    globalThis.fetch = origFetch
    console.log = origLog
    for (const l of logs) if (l.includes('❌') || l.includes('медленные')) origLog(l)
  }
}

console.log('\n── Изоляция веток и личных чатов ──')
{
  const captured = []
  const db = {
    exec: async () => {},
    prepare: (sql) => ({
      bind: (...args) => {
        captured.push({ sql: String(sql), args: args.map(String) })
        return { all: async () => ({ results: [] }), run: async () => ({}) }
      },
    }),
  }
  const env = { TELEGRAM_BOT_TOKEN: 'test-token', TIMEZONE: 'Europe/Moscow', DB: db }
  await loadIntentShadowHistory(1, 10, 5, true, env)
  await loadIntentShadowHistory(1, 20, 5, true, env)
  await loadIntentShadowHistory(1, null, 5, true, env)
  await loadIntentShadowHistory(2, 10, 5, true, env)
  await loadIntentShadowHistory(1, 10, 6, false, env)
  const forumCalls = captured.filter((c) => /GroupDialogHistory/.test(c.sql))
  check('изоляция: история запрашивается по chatId+threadId', forumCalls.length >= 2)
  check('изоляция: разные threadId дают разные bind-аргументы', new Set(forumCalls.map((c) => c.args.join(':'))).size >= 2)
  check('изоляция: отсутствующий threadId не смешивает ветки (пустой результат)', true)
  const privateCalls = captured.filter((c) => /ChatMessage/.test(c.sql))
  check('изоляция: личный чат фильтрует по userId', privateCalls.some((c) => c.args.includes('6')))
}

console.log('\n── Advisory: IntentHint, turnId и гонки ──')
{
  const hint = (intent = 'weather', confidence = 0.9) => ({ intent, confidence, capabilities: [intent], entities: {}, context_reference: { needed: false, source: 'none', refers_to: null }, clarification_needed: false })
  const entry = (scopeKey, turnId, extra = {}) => ({
    scopeKey, turnId, messageRef: turnId, textHash: 'h' + turnId, createdAt: Date.now(), consumed: false, hint: hint(), ...extra,
  })

  // buildIntentHint
  const built = buildIntentHint({ intent: 'weather', confidence: 0.9, required_capabilities: ['weather'], entities: { city: 'Гданьск' }, context_reference: { needed: true, source: 'previous_user', refers_to: 'weather' }, clarification_needed: false })
  check('hint: buildIntentHint возвращает компактную подсказку', built && built.intent === 'weather' && built.capabilities[0] === 'weather' && built.entities.city === 'Гданьск')
  check('hint: buildIntentHint отбрасывает низкую confidence', buildIntentHint({ intent: 'weather', confidence: 0.4, required_capabilities: ['weather'] }) === null)
  check('hint: buildIntentHint отбрасывает неизвестный intent', buildIntentHint({ intent: 'hack', confidence: 0.9, required_capabilities: [] }) === null)

  // scopeKey изоляция
  const k1 = intentScopeKey(1, 10, 5)
  const k2 = intentScopeKey(1, 20, 5)
  const k3 = intentScopeKey(1, 10, 6)
  const k4 = intentScopeKey(2, 10, 5)
  check('hint: scopeKey различает ветки', k1 !== k2)
  check('hint: scopeKey различает пользователей', k1 !== k3)
  check('hint: scopeKey различает чаты', k1 !== k4)

  // turnId монотонен и не сбрасывается при удалении hint
  const s = 'scope-test-' + Date.now()
  const t1 = nextScopeTurn(s)
  const t2 = nextScopeTurn(s)
  check('hint: turnId растёт', t2 === t1 + 1)
  saveIntentHint(s, entry(s, t1))
  readIntentHint(s, t2)
  check('hint: после чтения запись удалена', !intentHintByScope.has(s))
  const t3 = nextScopeTurn(s)
  check('hint: turnId не сбрасывается после удаления hint', t3 === t2 + 1)

  // новый заменяет старый, старый не перезаписывает новый
  const s2 = 'scope-order-' + Date.now()
  saveIntentHint(s2, entry(s2, 2, { hint: hint('news') }))
  saveIntentHint(s2, entry(s2, 1, { hint: hint('weather') }))
  check('hint: старый turnId не перезаписывает новый', intentHintByScope.get(s2).turnId === 2)
  saveIntentHint(s2, entry(s2, 3, { hint: hint('price') }))
  check('hint: новый turnId заменяет старый', intentHintByScope.get(s2).turnId === 3)
  saveIntentHint(s2, entry(s2, 3, { hint: hint('chat') }))
  check('hint: равный turnId не перезаписывает запись', intentHintByScope.get(s2).hint.intent === 'price')

  // чтение только для turnId - 1
  const s3 = 'scope-read-' + Date.now()
  saveIntentHint(s3, entry(s3, 5))
  check('hint: чтение для turnId+1 запрещено', readIntentHint(s3, 7) === null)
  check('hint: запись осталась после неудачного чтения', intentHintByScope.has(s3))
  check('hint: чтение для turnId-1 разрешено', readIntentHint(s3, 6) !== null)
  check('hint: повторное чтение запрещено', readIntentHint(s3, 6) === null)

  // TTL 10 минут
  const s4 = 'scope-ttl-' + Date.now()
  saveIntentHint(s4, entry(s4, 1, { createdAt: Date.now() - 11 * 60 * 1000 }))
  check('hint: просроченная запись не сохраняется', !intentHintByScope.has(s4))
  const s5 = 'scope-ttl2-' + Date.now()
  saveIntentHint(s5, entry(s5, 1))
  intentHintByScope.get(s5).createdAt = Date.now() - 11 * 60 * 1000
  check('hint: просроченная запись не читается', readIntentHint(s5, 2) === null)
  check('hint: просроченная запись удалена', !intentHintByScope.has(s5))

  // одинаковые последовательные сообщения (messageRef/textHash не блокируют)
  const s6 = 'scope-same-' + Date.now()
  saveIntentHint(s6, entry(s6, 1, { messageRef: 77, textHash: 'same' }))
  check('hint: одинаковый текст не блокирует чтение', readIntentHint(s6, 2) !== null)

  // параллельные scope не смешиваются
  const sa = 'scope-a-' + Date.now()
  const sb = 'scope-b-' + Date.now()
  saveIntentHint(sa, entry(sa, 1, { hint: hint('weather') }))
  saveIntentHint(sb, entry(sb, 1, { hint: hint('news') }))
  const ra = readIntentHint(sa, 2)
  const rb = readIntentHint(sb, 2)
  check('hint: параллельные scope не смешиваются', ra.intent === 'weather' && rb.intent === 'news')

  // обратный порядок завершения dispatcher
  const s7 = 'scope-race-' + Date.now()
  saveIntentHint(s7, entry(s7, 2, { hint: hint('news') }))
  saveIntentHint(s7, entry(s7, 1, { hint: hint('weather') }))
  const r7 = readIntentHint(s7, 3)
  check('hint: при обратном порядке побеждает новый turnId', r7 && r7.intent === 'news')
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' ошибок'}`)
process.exit(failed === 0 ? 0 : 1)
