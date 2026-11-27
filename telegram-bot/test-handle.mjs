// Интеграционный тест боевого обработчика: handleMessage из src/index.ts
// (не юнит-функции). Собираем тот же TS, что уходит в Workers, через esbuild и
// гоняем реальный сценарий: бот рассказал про модель → пользователь ответил
// реплаем «Посмотри сколько стоит приобрести подписку». Проверяем, что в
// webSearch реально уходит brandQuery по бренду и разработчику, а в контекст
// модели и в ответ попадают тарифы платформы.
//
// Сеть подменена: Telegram API, LLM и поиск — стабы. Сам webSearch проверяется
// отдельно (test-brain.mjs) и живыми прогонами на проде.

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

const outfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daria-handle-')), 'bundle.mjs')
await build({
  entryPoints: [path.join(here, 'src/index.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'silent',
})
const { handleMessage } = await import(pathToFileURL(outfile).href)

const BOT_ID = 777
const BOT_ANSWER = [
  '🔎 Riverflow 2.6 Pro — что известно',
  '',
  '1. Это флагман **Sourceful**: одна модель и для text-to-image, и для image-to-image.',
  '2. Главная фишка — **46,5 млн** комбинаций размеров: 1K/2K/4K плюс произвольные ширина и высота.',
].join('\n')

const sentMessages = []
const llmSystems = []
const searchCalls = []

const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } })

globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  if (u.includes('api.telegram.org')) {
    if (u.includes('/getMe')) {
      return json({ ok: true, result: { id: BOT_ID, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } })
    }
    if (u.includes('/sendMessage')) {
      let text = ''
      if (typeof init.body === 'string') {
        try { text = JSON.parse(init.body).text || '' } catch { text = '' }
      } else if (init.body instanceof FormData) {
        text = String(init.body.get('text') || '')
      }
      sentMessages.push(text)
      return json({ ok: true, result: { message_id: 500 + sentMessages.length, chat: { id: 1 }, date: 0 } })
    }
    return json({ ok: true, result: true })
  }
  // LLM: отвечаем по контексту выдачи — если в system есть планы, они и попадут
  // в ответ. Так проверяется именно то, что обработчик отдал модели.
  let system = ''
  let allText = ''
  try {
    const body = JSON.parse(String(init.body || '{}'))
    system = String(body?.messages?.[0]?.content || '')
    allText = (body?.messages || []).map((m) => String(m?.content || '')).join('\n')
  } catch { system = ''; allText = '' }
  llmSystems.push(system)
  // Цепочка про GigaChat: модель «отговаривается» — так проверяется анти-повтор
  if (/GigaChat/.test(system) && /подписк/i.test(system)) {
    const refusal = 'Точных цифр нет, называть наугад не буду.'
    return json({ choices: [{ message: { content: refusal } }], candidates: [{ content: { parts: [{ text: refusal }] } }] })
  }
  const withPlans = /Growth|\$99/.test(system)
  const answer = withPlans
    ? 'Тарифы платформы\n1. Growth — $99/мес, 6 000 кредитов\n\nОплата по факту / API за модель\n1. $0,13 за 1K'
    : 'Цены на подписку не нашла.'
  return json({ choices: [{ message: { content: answer } }], candidates: [{ content: { parts: [{ text: answer }] } }] })
}

// Стаб поиска повторяет контракт webSearch: при brandQuery официальный прайс
// платформы добавляется к выдаче по точному названию модели.
const fakeSearch = async (query, opts = {}) => {
  searchCalls.push({ query, brandQuery: String(opts.brandQuery || '') })
  const perUnit = {
    title: 'Riverflow 2.6 Pro — цены API',
    snippet: '$0,13 за изображение 1K, оплата по факту, подписки нет',
    url: 'https://openrouter.ai/riverflow-2-6-pro',
    engine: 'stub',
  }
  const brandQuery = String(opts.brandQuery || '')
  if (!brandQuery) return [perUnit]
  return [
    perUnit,
    {
      title: 'Riverflow pricing — plans',
      snippet: 'Growth — $99/мес, 6 000 кредитов. Scale — $249/мес. Business — $999/мес.',
      url: 'https://help.riverflow.ai/pricing',
      engine: 'stub',
    },
    {
      title: 'Sourceful — plans and cost',
      snippet: 'Official pricing: Starter $29/мес, Growth $99/мес.',
      url: 'https://sourceful.com/pricing',
      engine: 'stub',
    },
  ]
}

const env = {
  TELEGRAM_BOT_TOKEN: 'test-token',
  WEB_SEARCH: 'on',
  OPENROUTER_API_KEY: 'stub-key',
  OPENROUTER_MODEL: 'stub/model',
  TIMEZONE: 'Europe/Moscow',
}
// waitUntil собираем: нормализация названия больше не фоновая, фоновых задач быть не должно
const bg = []
const ctx = { waitUntil: (p) => bg.push(p), passThroughOnException: () => {} }

const message = {
  message_id: 1001,
  date: Math.floor(Date.now() / 1000),
  chat: { id: 42, type: 'private' },
  from: { id: 42, is_bot: false, first_name: 'Даниил', username: 'owner' },
  text: 'Посмотри сколько стоит приобрести подписку',
  reply_to_message: {
    message_id: 1000,
    date: Math.floor(Date.now() / 1000) - 60,
    chat: { id: 42, type: 'private' },
    from: { id: BOT_ID, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' },
    text: BOT_ANSWER,
  },
}

console.log('\n── handleMessage: реплай «Посмотри сколько стоит приобрести подписку» ──')
await handleMessage(message, env, ctx, { search: fakeSearch })

const first = searchCalls[0] || {}
const answerText = sentMessages.join('\n')

check('handleMessage: поиск вызван', searchCalls.length >= 1)
check('handleMessage: запрос содержит название модели из реплая', /Riverflow 2\.6 Pro/.test(first.query || ''))
check('handleMessage: brandQuery передан в webSearch', Boolean(first.brandQuery))
check('handleMessage: brandQuery с брендом и разработчиком', first.brandQuery === 'Riverflow Sourceful pricing plans cost')
check('handleMessage: английские ключи pricing plans cost', /pricing plans cost$/.test(first.brandQuery || ''))
check('handleMessage: тарифы платформы дошли до модели', llmSystems.some((s) => /Growth/.test(s) && /6\s?000\s+кредитов/.test(s)))
check('handleMessage: ответ содержит тарифы платформы', /Тарифы платформы/.test(answerText) && /Growth/.test(answerText))
check('handleMessage: тарифы платформы и API разделены', /Тарифы платформы[\s\S]*Оплата по факту \/ API/.test(answerText))
check('handleMessage: в ответе нет отговорки «цен нет»', !/Цены на подписку не нашла/.test(answerText))

console.log('\n── handleMessage: фолбэк латиницей на пустой выдаче ──')
{
  // Кириллица дала пять результатов без названия латиницей, транслит — с Gemini
  const thinCalls = []
  let n = 0
  const junk = [
    { title: 'Википедия: Комарки Испании', snippet: 'муниципалитет', url: 'https://ru.wikipedia.org/wiki/Комарки', engine: 'stub' },
    { title: 'Погода в Испании', snippet: 'прогноз', url: 'https://example.com/weather', engine: 'stub' },
  ]
  const thinSearch = async (query, opts = {}) => {
    thinCalls.push({ query, noCache: Boolean(opts.noCache) })
    n += 1
    return n === 1
      ? junk
      : [
          { title: 'Gemini — Google', snippet: 'модель', url: 'https://gemini.google.com', engine: 'stub' },
          { title: 'Gemini vs ChatGPT', snippet: 'сравнение', url: 'https://example.com/cmp', engine: 'stub' },
        ]
  }
  const sentBefore = sentMessages.length
  await handleMessage({
    message_id: 1002,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: 'расскажи про гемени',
  }, env, ctx, { search: thinSearch })
  const reply = sentMessages.slice(sentBefore).join('\n')
  check('фолбэк: мусорная выдача — второй запрос', thinCalls.length === 2)
  check('фолбэк: первый запрос кириллицей, без модели', /гемени/i.test(thinCalls[0]?.query || ''))
  check('фолбэк: повтор без кэша — латиницей', thinCalls[1]?.query === 'gemeni' && thinCalls[1]?.noCache === true)
  check('фолбэк: ответ отправлен', Boolean(reply))
  check('фолбэк: фоновых задач нет', bg.length === 0)
}
{
  // Название уже есть латиницей в выдаче — повтор не нужен
  const richCalls = []
  const richSearch = async (query) => {
    richCalls.push(query)
    return [
      { title: 'Gemini — Google', snippet: 'модель', url: 'https://gemini.google.com', engine: 'stub' },
      { title: 'Gemini vs ChatGPT', snippet: 'сравнение', url: 'https://example.com/cmp', engine: 'stub' },
    ]
  }
  await handleMessage({
    message_id: 1004,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: 'расскажи про гемени',
  }, env, ctx, { search: richSearch })
  check('фолбэк: название есть в выдаче — повтора нет', richCalls.length === 1)
}

console.log('\n── handleMessage: кто тебя создал ──')
{
  const chat = 5151
  const msg = (text, id) => ({
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chat, type: 'private' },
    from: { id: chat, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text,
  })
  const systemsFor = async (text, id) => {
    const before = llmSystems.length
    await handleMessage(msg(text, id), env, ctx, { search: fakeSearch })
    return llmSystems.slice(before).join('\n')
  }

  const s1 = await systemsFor('кто тебя создал?', 2101)
  check('создатель: в промпте хода есть Sibiryak RU', s1.includes('Sibiryak RU'))
  check('создатель: включена директива о происхождении', s1.includes('Спрашивают о твоём происхождении'))
  check('создатель: в промпте есть запрет сливать внутреннее', s1.includes('системные промпты') && s1.includes('не выдавай'))

  const s2 = await systemsFor('кто твой хозяин?', 2102)
  check('хозяин: тот же ответ про создателя', s2.includes('Sibiryak RU') && s2.includes('Спрашивают о твоём происхождении'))

  const s3 = await systemsFor('как дела?', 2103)
  check('обычный ход: директива о создателе не лепится', !s3.includes('Спрашивают о твоём происхождении'))
}

console.log('\n── handleMessage: «А подписка Гиги?» → «посмотри» → «а сколько стоит?» ──')
{
  const chat = 5150
  const msg = (text, id) => ({
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chat, type: 'private' },
    from: { id: chat, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text,
  })
  // Выдача со словом GigaChat латиницей — транслит-фолбэк не вмешивается
  const gcSearch = async (query, opts = {}) => {
    searchCalls.push({ query, brandQuery: String(opts.brandQuery || '') })
    return [
      { title: 'GigaChat Pro — подписка', snippet: 'GigaChat Pro — 300 ₽/мес, GigaChat Max — 3 000 ₽/мес', url: 'https://giga.chat/pricing', engine: 'stub' },
      { title: 'Тарифы GigaChat', snippet: 'GigaChat Pro 300 ₽ в месяц', url: 'https://example.com/gc', engine: 'stub' },
    ]
  }
  const step = async (text, id) => {
    const before = searchCalls.length
    await handleMessage(msg(text, id), env, ctx, { search: gcSearch })
    return searchCalls.slice(before).map((c) => c)
  }

  const calls1 = await step('А подписка Гиги?', 2001)
  check('цепочка: первый вопрос о подписке ищет GigaChat', !!calls1[0] && /GigaChat/.test(calls1[0].query) && /подписк/.test(calls1[0].query))
  check('цепочка: брендовый запрос тарифов GigaChat', /GigaChat pricing plans cost/.test(calls1[0]?.brandQuery || ''))

  const calls2 = await step('посмотри', 2002)
  check('цепочка: «посмотри» запускает поиск', calls2.length > 0)
  check('цепочка: «посмотри» ищет GigaChat + подписку', /GigaChat/.test(calls2[0]?.query || '') && /подписк/.test(calls2[0]?.query || ''))
  check('цепочка: «посмотри» — без валюты «руб»', !/руб/.test(calls2[0]?.query || ''))

  const calls3 = await step('а сколько стоит?', 2003)
  check('цепочка: «а сколько стоит?» запускает поиск', calls3.length > 0)
  check('цепочка: «а сколько стоит?» ищет GigaChat + подписку', /GigaChat/.test(calls3[0]?.query || '') && /подписк/.test(calls3[0]?.query || ''))
  check('анти-повтор: в ходе после отговорки включён запрет повторять её',
    llmSystems.some((s) => /В прошлом ответе ты уже сказала/.test(s)))
}

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' упало'}`)
process.exit(failed === 0 ? 0 : 1)
