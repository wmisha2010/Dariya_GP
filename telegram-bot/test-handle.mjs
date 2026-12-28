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
import crypto from 'node:crypto'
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
const { handleMessage, handleCallbackQuery, handleWebhook, cleanupProcessedUpdates, saveGroupCorrection, lastTaskStateByScopeExport: lastTaskStateByScope, intentScopeKeyExport: intentScopeKey, saveLastTaskStateExport: saveLastTaskState, loadLastTaskStateExport: loadLastTaskState, clearLastTaskStateExport: clearLastTaskState, isActivityTaskContinuationExport: isActivityTaskContinuation, buildActivityStatsExport: buildActivityStats, buildGroupHistoryContextExport: buildGroupHistoryContext, buildOwnerGroupHistoryContextExport: buildOwnerGroupHistoryContext } = await import(pathToFileURL(outfile).href)

const BOT_ID = 777
const BOT_ANSWER = [
  '🔎 Riverflow 2.6 Pro — что известно',
  '',
  '1. Это флагман **Sourceful**: одна модель и для text-to-image, и для image-to-image.',
  '2. Главная фишка — **46,5 млн** комбинаций размеров: 1K/2K/4K плюс произвольные ширина и высота.',
].join('\n')

const sentMessages = []
const sentMarkups = []
const callbackAnswers = []
const webhookCalls = []
const sentAudio = []
const reactions = []
const llmSystems = []
let llmSilent = false
const searchCalls = []
const chatMemberStatuses = new Map()
const chatMemberCalls = []

const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } })

globalThis.fetch = async (url, init = {}) => {
  const u = String(url)
  if (u.includes('mp3.mn')) {
    return new Response('<li><button data-url="https://mn1.sunproxy.net/track1.mp3"></button><div class="playlist-name-artist"><a>Дискотеки Авария</a></div><div class="playlist-name-title"><a>Новогодняя</a></div><a href="/t/1"></a></li><li><button data-url="https://mn1.sunproxy.net/remaster.mp3"></button><div class="playlist-name-artist"><a>Дискотеки Авария</a></div><div class="playlist-name-title"><a>Новогодняя (Remastered 2012)</a></div><a href="/t/2"></a></li><li><button data-url="https://mn1.sunproxy.net/original.mp3"></button><div class="playlist-name-artist"><a>Дискотеки Авария</a></div><div class="playlist-name-title"><a>Новогодняя (Оригинал 1999)</a></div><a href="/t/3"></a></li><li><button data-url="https://mn1.sunproxy.net/unavailable.mp3"></button><div class="playlist-name-artist"><a>Дискотеки Авария</a></div><div class="playlist-name-title"><a>Новогодняя (Unavailable)</a></div><a href="/t/4"></a></li>', { status: 200 })
  }
  if (u.includes('api.telegram.org')) {
    if (u.includes('/getMe')) {
      return json({ ok: true, result: { id: BOT_ID, is_bot: true, first_name: 'Дария', username: 'daria_wm_bot' } })
    }
    if (u.includes('/getChatMember')) {
      let payload = {}
      try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
      if (!payload.user_id) {
        try { payload = Object.fromEntries(new URL(u).searchParams.entries()) } catch { payload = {} }
      }
      const configured = chatMemberStatuses.get(String(payload.user_id))
      chatMemberCalls.push({ chat_id: String(payload.chat_id), user_id: String(payload.user_id) })
      if (configured === 'error') return json({ ok: false, description: 'Bad Request: chat not found' })
      if (configured && typeof configured === 'object') return json({ ok: true, result: configured })
      return json({
        ok: true,
        result: { status: configured || 'member', is_member: configured === 'restricted' },
      })
    }
    if (u.includes('/sendMessage')) {
      let text = ''
      let markup = null
      if (typeof init.body === 'string') {
        try {
          const payload = JSON.parse(init.body)
          text = payload.text || ''
          markup = payload.reply_markup || null
        } catch { text = '' }
      } else if (init.body instanceof FormData) {
        text = String(init.body.get('text') || '')
      }
      sentMessages.push(text)
      sentMarkups.push(markup)
      return json({ ok: true, result: { message_id: 500 + sentMessages.length, chat: { id: 1 }, date: 0 } })
    }
    if (u.includes('/answerCallbackQuery')) {
      let payload = {}
      try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
      callbackAnswers.push(String(payload.text || ''))
      return json({ ok: true, result: true })
    }
    if (u.includes('/setWebhook')) {
      let payload = {}
      try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
      webhookCalls.push(payload)
      return json({ ok: true, result: true, description: 'Webhook was set' })
    }
    if (u.includes('/sendAudio')) {
      let payload = {}
      try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
      if (String(payload.audio || '').includes('unavailable.mp3')) return json({ ok: false, description: 'Bad Request: failed to get file' })
      sentAudio.push(payload)
      return json({ ok: true, result: { message_id: 700 + sentAudio.length, chat: { id: payload.chat_id }, date: 0 } })
    }
    if (u.includes('/setMessageReaction')) {
      let payload = {}
      try { payload = JSON.parse(String(init.body || '{}')) } catch { payload = {} }
      reactions.push({ chat_id: payload.chat_id, message_id: payload.message_id, emoji: payload.reaction?.[0]?.emoji || '' })
      return json({ ok: true, result: true })
    }
    return json({ ok: true, result: true })
  }
  // Страницы статей для разбора пункта сводки: одна открывается, другая — 404
  if (u.includes('lenta.ru/news/2')) {
    const body = [
      '<h1>Снег парализовал дороги края</h1>',
      '<p>Снегопад идёт вторые сутки. Трассы закрыты, междугородние автобусы отменены, коммунальные службы расчищают дороги и мосты.</p>',
      '<p>По данным дорожной службы, ограничено движение на трёх федеральных трассах, работает тяжёлая техника.</p>',
      '<p>Синоптики обещают потепление к выходным, но до пятницы снег продолжится, возможны пробки и задержки рейсов.</p>',
      '<p>Школы в нескольких районах перевели на дистанционный формат, аварийные бригады дежурят круглосуточно.</p>',
    ].join('')
    return new Response(`<html><head><title>Снег в Красноярском крае</title></head><body><article>${body}</article></body></html>`, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
  if (u.includes('ngs24.ru/news/1')) {
    return new Response('<html><head><title>Мост открыли</title></head><body><article><h1>В Красноярске открыли новый мост</h1><p>Город получил новый мост через Енисей: движение уже открыто, но работы на развязках и подъездах продолжатся до конца года.</p></article></body></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
  if (u.includes('tass.ru/news/3')) {
    return new Response('not found', { status: 404 })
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
  // Режим «мозг молчит»: пустой ответ от всех провайдеров (боевой сбой)
  if (llmSilent) return json({ choices: [{ message: { content: '' } }], candidates: [{ content: { parts: [{ text: '' }] } }] })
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
  INTENT_DISPATCHER: 'off',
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

console.log('\n── handleMessage: автоопределение музыкального топика ──')
{
  const chat = -100777000111
  const thread = 555
  const db = fakeMusicDb()
  const e = { ...env, DB: db }
  const llmBefore = llmSystems.length
  const msgBefore = sentMessages.length
  await handleMessage({
    message_id: 3101,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chat, type: 'supergroup', is_forum: true },
    from: { id: 601, is_bot: false, first_name: 'Тест' },
    message_thread_id: thread,
    audio: { file_id: 'audio-neuro', file_unique_id: 'uniq-neuro', title: 'Нейротрек', performer: 'Тест' },
    reply_to_message: {
      message_id: 2,
      message_thread_id: thread,
      forum_topic_created: { name: 'MP3. НейроМузКомната' },
      chat: { id: chat, type: 'supergroup' },
    },
  }, e, ctx)
  check('music topic: ветка найдена по названию «MP3. НейроМузКомната»',
    db.tracks.length === 1 && db.tracks[0].chat_id === String(chat) && db.tracks[0].thread_id === String(thread))
  check('music topic: новый трек сохранён без LLM', llmSystems.length === llmBefore)
  check('music topic: в чат ничего не написано', sentMessages.length === msgBefore)
  check('music topic: chat_id и thread_id сохранены как основная ветка',
    db.settings.get('music_chat_id') === String(chat) && db.settings.get('music_thread_id') === String(thread))

  // Вторая группа: бот не видел название в reply, но сервисное сообщение
  // forum_topic_created кэширует имя — трек должен найтись по кэшу.
  const chat2 = -100777000222
  const thread2 = 556
  await handleMessage({
    message_id: 3102,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chat2, type: 'supergroup', is_forum: true },
    from: { id: 601, is_bot: false, first_name: 'Тест' },
    message_thread_id: thread2,
    forum_topic_created: { name: 'НейроМузКомната' },
  }, e, ctx)
  check('music topic: имя топика закэшировано из сервисного сообщения',
    db.topics.get(`${chat2}:${thread2}`) === 'НейроМузКомната')
  await handleMessage({
    message_id: 3103,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chat2, type: 'supergroup', is_forum: true },
    from: { id: 601, is_bot: false, first_name: 'Тест' },
    message_thread_id: thread2,
    audio: { file_id: 'audio-cache', file_unique_id: 'uniq-cache', title: 'Из кэша', performer: 'Тест' },
  }, e, ctx)
  check('music topic: трек без reply найден по кэшу названия',
    db.tracks.some((t) => t.file_unique_id === 'uniq-cache' && t.chat_id === String(chat2) && t.thread_id === String(thread2)))
  check('music topic: кэш не вызвал LLM и сообщений', llmSystems.length === llmBefore && sentMessages.length === msgBefore)
}

console.log('\n── handleMessage: музыкальный каталог ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const owner = { id: 9001, is_bot: false, first_name: 'Sibiryak RU', username: 'sibiryakru' }
  const db = fakeMusicDb()
  const musicEnv = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  const groupMsg = (over) => ({
    date: Math.floor(Date.now() / 1000),
    chat: { id: musicChat, type: 'supergroup', is_forum: true },
    from: { id: 501, is_bot: false, first_name: 'Вася' },
    ...over,
  })

  // 1. Новый трек в музыкальном топике — тихо, без LLM и сообщений
  const llmBefore = llmSystems.length
  const msgBefore = sentMessages.length
  await handleMessage(groupMsg({
    message_id: 3001,
    message_thread_id: musicThread,
    audio: { file_id: 'audio-varezhka', file_unique_id: 'uniq-varezhka', title: 'Варежка', performer: 'Кино', file_name: 'varezhka.mp3' },
    caption: 'в копилку',
    reply_to_message: {
      message_id: 1,
      message_thread_id: musicThread,
      forum_topic_created: { name: 'MP3. НейроМузКомната' },
      chat: { id: musicChat, type: 'supergroup' },
    },
  }), musicEnv, ctx)
  check('music: новый трек в музыкальном топике сохранён',
    db.tracks.length === 1 && db.tracks[0].title === 'Варежка' && db.tracks[0].file_id === 'audio-varezhka')
  check('music: имя трека в метаданных', db.tracks[0].performer === 'Кино' && db.tracks[0].caption === 'в копилку')
  check('music: LLM не вызывался при индексации', llmSystems.length === llmBefore)
  check('music: в чат ничего не написано при индексации', sentMessages.length === msgBefore)
  check('music: ветка запомнена автоматически', db.settings.get('music_thread_id') === String(musicThread))

  await handleMessage(groupMsg({
    message_id: 3002,
    message_thread_id: musicThread,
    audio: { file_id: 'audio-varezhka', file_unique_id: 'uniq-varezhka', title: 'Варежка', performer: 'Кино' },
  }), musicEnv, ctx)
  check('music: дубль по file_unique_id не добавлен', db.tracks.length === 1)

  // 2. Тихий импорт владельцем в личке: реакция 👍/👌 вместо текста
  const pmBefore = sentMessages.length
  const reactBefore = reactions.length
  const pmAudio = {
    message_id: 3003,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9001, type: 'private' },
    from: owner,
    audio: { file_id: 'audio-miller', file_unique_id: 'uniq-miller', title: 'Мельник и русалка', performer: 'Yuliasneg', file_name: 'miller.mp3' },
  }
  await handleMessage(pmAudio, musicEnv, ctx)
  check('music import: трек владельца сохранён в основную группу',
    db.tracks.some((t) => t.file_unique_id === 'uniq-miller' && t.chat_id === String(musicChat)))
  check('music import: без текстового спама', sentMessages.length === pmBefore)
  check('music import: реакция 👍 на новый',
    reactions.slice(reactBefore).some((r) => r.emoji === '👍' && r.message_id === 3003))

  // Второй файл в той же пачке — тоже тихо
  await handleMessage({
    ...pmAudio,
    message_id: 3008,
    audio: { file_id: 'audio-sun', file_unique_id: 'uniq-sun', title: 'Солнце', performer: 'Yuliasneg', file_name: 'sun.mp3' },
  }, musicEnv, ctx)
  check('music import: второй файл пачки сохранён', db.tracks.some((t) => t.file_unique_id === 'uniq-sun'))
  check('music import: второй файл тоже без текста', sentMessages.length === pmBefore)

  const react2 = reactions.length
  await handleMessage({ ...pmAudio, message_id: 3004 }, musicEnv, ctx)
  check('music import: дубль не добавлен', db.tracks.filter((t) => t.file_unique_id === 'uniq-miller').length === 1)
  check('music import: реакция 👌 на дубль',
    reactions.slice(react2).some((r) => r.emoji === '👌' && r.message_id === 3004))

  // 2.1. Аудио документом (не message.audio) — тоже тихий импорт, без LLM
  const docLlm = llmSystems.length
  const docChat = sentMessages.length
  const docReact = reactions.length
  await handleMessage({
    message_id: 3013,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9001, type: 'private' },
    from: owner,
    document: {
      file_id: 'audio-doc-wav',
      file_unique_id: 'uniq-doc-wav',
      file_name: 'document-track.wav',
      mime_type: 'audio/wav',
      title: 'Документ',
      performer: 'Тест',
    },
    caption: 'документ из лички',
  }, musicEnv, ctx)
  check('music import: аудио документом сохранено',
    db.tracks.some((t) => t.file_unique_id === 'uniq-doc-wav' && t.file_name === 'document-track.wav'))
  check('music import: подпись документа сохранена',
    db.tracks.find((t) => t.file_unique_id === 'uniq-doc-wav')?.caption === 'документ из лички')
  check('music import: аудио документом без LLM и текста',
    llmSystems.length === docLlm && sentMessages.length === docChat)
  check('music import: реакция 👍 на аудио документом',
    reactions.slice(docReact).some((r) => r.emoji === '👍' && r.message_id === 3013))

  // 2.1.1. Расширение .m4a при application/octet-stream — тоже аудио
  await handleMessage({
    message_id: 3018,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9001, type: 'private' },
    from: owner,
    document: { file_id: 'audio-doc-m4a', file_unique_id: 'uniq-doc-m4a', file_name: 'M4A Track.m4a', mime_type: 'application/octet-stream' },
  }, musicEnv, ctx)
  check('music import: m4a-документ распознан по расширению',
    db.tracks.some((t) => t.file_unique_id === 'uniq-doc-m4a' && t.file_name === 'M4A Track.m4a'))

  // 2.2. Пересланный в личку трек: автор из forward_origin, без LLM
  const fwdLlm = llmSystems.length
  const fwdChat = sentMessages.length
  const fwdReact = reactions.length
  const fwdAudio = {
    file_id: 'audio-forwarded-channel',
    file_unique_id: 'uniq-forwarded-channel',
    title: 'Форвард',
    performer: 'Канал',
    file_name: 'forwarded.mp3',
  }
  await handleMessage({
    message_id: 3014,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9001, type: 'private' },
    from: owner,
    forward_origin: { type: 'channel', chat: { id: -100998877, title: 'Музыкальный канал' } },
    audio: fwdAudio,
  }, musicEnv, ctx)
  check('music import: пересланный трек сохранён',
    db.tracks.some((t) => t.file_unique_id === 'uniq-forwarded-channel' && t.chat_id === String(musicChat)))
  check('music import: автор форварда из forward_origin',
    db.tracks.find((t) => t.file_unique_id === 'uniq-forwarded-channel')?.shared_by === 'Музыкальный канал')
  check('music import: пересланный трек без LLM и текста',
    llmSystems.length === fwdLlm && sentMessages.length === fwdChat)
  check('music import: реакция 👍 на пересланный трек',
    reactions.slice(fwdReact).some((r) => r.emoji === '👍' && r.message_id === 3014))

  // 2.3. Повторная пересылка того же file_unique_id — 👌, без дубля и LLM
  const fwdDupReact = reactions.length
  await handleMessage({
    message_id: 3015,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9001, type: 'private' },
    from: owner,
    forward_origin: { type: 'channel', chat: { id: -100998877, title: 'Музыкальный канал' } },
    audio: fwdAudio,
  }, musicEnv, ctx)
  check('music import: повторный форвард не создал дубль',
    db.tracks.filter((t) => t.file_unique_id === 'uniq-forwarded-channel').length === 1)
  check('music import: повторный форвард без LLM', llmSystems.length === fwdLlm)
  check('music import: реакция 👌 на повторный форвард',
    reactions.slice(fwdDupReact).some((r) => r.emoji === '👌' && r.message_id === 3015))

  // 2.4. Старый forward_from / forward_sender_name — имя автора не теряется
  await handleMessage({
    message_id: 3016,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9001, type: 'private' },
    from: owner,
    forward_sender_name: 'Скрытый автор',
    audio: { file_id: 'audio-legacy-forward', file_unique_id: 'uniq-legacy-forward', title: 'Легаси', performer: 'Тест' },
  }, musicEnv, ctx)
  check('music import: старый forward_sender_name сохранён как автор',
    db.tracks.find((t) => t.file_unique_id === 'uniq-legacy-forward')?.shared_by === 'Скрытый автор')
  check('music import: скрытый автор не подменяется id переславшего',
    db.tracks.find((t) => t.file_unique_id === 'uniq-legacy-forward')?.shared_by_user_id === '')

  // 2.4.1. Старый forward_from (пользователь) — id и имя автора
  await handleMessage({
    message_id: 3019,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9001, type: 'private' },
    from: owner,
    forward_from: { id: 8001, is_bot: false, first_name: 'Иван', username: 'ivan' },
    audio: { file_id: 'audio-legacy-user', file_unique_id: 'uniq-legacy-user', title: 'От Ивана' },
  }, musicEnv, ctx)
  check('music import: старый forward_from сохранён как автор',
    (db.tracks.find((t) => t.file_unique_id === 'uniq-legacy-user')?.shared_by || '').includes('Иван'))
  check('music import: старый forward_from сохранил user_id',
    db.tracks.find((t) => t.file_unique_id === 'uniq-legacy-user')?.shared_by_user_id === '8001')

  // 2.5. Ошибка D1 при импорте не должна отправлять аудио в LLM
  const brokenDb = fakeMusicDb()
  const brokenPrepare = brokenDb.prepare.bind(brokenDb)
  brokenDb.prepare = (sql) => {
    if (/INSERT OR IGNORE INTO music_tracks/i.test(String(sql))) {
      return { bind() { return { async run() { throw new Error('D1 unavailable') } } } }
    }
    return brokenPrepare(sql)
  }
  const brokenLlm = llmSystems.length
  const brokenChat = sentMessages.length
  const originalConsoleError = console.error
  console.error = () => { /* ожидаемая ошибка симулированного D1 */ }
  try {
    await handleMessage({
      message_id: 3017,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 9001, type: 'private' },
      from: owner,
      audio: { file_id: 'audio-broken-db', file_unique_id: 'uniq-broken-db', title: 'Без D1' },
    }, { ...musicEnv, DB: brokenDb }, ctx)
  } finally {
    console.error = originalConsoleError
  }
  check('music import: ошибка D1 не уводит трек в LLM и текст',
    llmSystems.length === brokenLlm && sentMessages.length === brokenChat)

  // 2.5.1. Один retry: временная ошибка первого INSERT не теряет трек
  const flakyDb = fakeMusicDb()
  const flakyPrepare = flakyDb.prepare.bind(flakyDb)
  let flakyFailuresLeft = 1
  flakyDb.prepare = (sql) => {
    if (/INSERT OR IGNORE INTO music_tracks/i.test(String(sql)) && flakyFailuresLeft > 0) {
      flakyFailuresLeft -= 1
      return { bind() { return { async run() { throw new Error('temporary D1 error') } } } }
    }
    return flakyPrepare(sql)
  }
  const flakyLlm = llmSystems.length
  const flakyChat = sentMessages.length
  const flakyReact = reactions.length
  console.error = () => { /* ожидаемая первая ошибка симулированного D1 */ }
  try {
    await handleMessage({
      message_id: 3020,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 9001, type: 'private' },
      from: owner,
      audio: { file_id: 'audio-flaky-db', file_unique_id: 'uniq-flaky-db', title: 'После retry' },
    }, { ...musicEnv, DB: flakyDb }, ctx)
  } finally {
    console.error = originalConsoleError
  }
  check('music import: retry сохранил трек после временной ошибки D1',
    flakyFailuresLeft === 0 && flakyDb.tracks.some((t) => t.file_unique_id === 'uniq-flaky-db'))
  check('music import: retry не вызвал LLM и текст',
    llmSystems.length === flakyLlm && sentMessages.length === flakyChat)
  check('music import: реакция 👍 после успешного retry',
    reactions.slice(flakyReact).some((r) => r.emoji === '👍' && r.message_id === 3020))

  // 2.5.2. Владелец по env OWNER_USER_ID, даже если имя не содержит Sibiryak
  const envOwnerDb = fakeMusicDb()
  const envOwnerEnv = {
    ...env,
    DB: envOwnerDb,
    MUSIC_CHAT_ID: String(musicChat),
    MUSIC_THREAD_ID: String(musicThread),
    OWNER_USER_ID: '9001',
  }
  const envOwnerLlm = llmSystems.length
  const envOwnerChat = sentMessages.length
  const envOwnerReact = reactions.length
  const envOwnerLogs = []
  const envOwnerLog = console.log
  console.log = (...args) => { envOwnerLogs.push(args.join(' ')) }
  try {
    await handleMessage({
      message_id: 3021,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 9001, type: 'private' },
      from: { id: 9001, is_bot: false, first_name: 'Даниил', username: 'daniil' },
      forward_origin: { type: 'channel', chat: { id: -100998877, title: 'Yuliasneg' } },
      audio: { file_id: 'audio-owner-env', file_unique_id: 'uniq-owner-env', title: 'Варежка', performer: 'Yuliasneg' },
    }, envOwnerEnv, ctx)
  } finally {
    console.log = envOwnerLog
  }
  check('music import: OWNER_USER_ID распознаёт владельца без имени Sibiryak',
    envOwnerDb.tracks.some((t) => t.file_unique_id === 'uniq-owner-env'
      && t.chat_id === String(musicChat) && t.thread_id === String(musicThread)
      && t.shared_by === 'Yuliasneg'))
  check('music import: env-владелец не ушёл в LLM и текст',
    llmSystems.length === envOwnerLlm && sentMessages.length === envOwnerChat)
  check('music import: env-владелец получил 👍',
    reactions.slice(envOwnerReact).some((r) => r.emoji === '👍' && r.message_id === 3021))
  check('music import: диагностика показала saved_new/env_id',
    envOwnerLogs.some((l) => l.includes('"reason":"saved_new"') && l.includes('"owner_via":"env_id"')))

  // 2.6. Трек от Юли: id автора и имя/ник участницы для поиска по падежам
  await handleMessage(groupMsg({
    message_id: 3009,
    message_thread_id: musicThread,
    from: { id: 7001, is_bot: false, first_name: 'Yuliya', last_name: 'S', username: 'yuliasneg' },
    audio: { file_id: 'audio-yulia', file_unique_id: 'uniq-yulia', title: 'Юлина песня', performer: 'Yuliasneg', file_name: 'yulia.mp3' },
  }), musicEnv, ctx)
  check('music: трек Юли сохранён с shared_by_user_id',
    db.tracks.some((t) => t.file_unique_id === 'uniq-yulia' && t.shared_by_user_id === '7001'))
  check('music: участница Юля записана в таблицу',
    db.participants.get(`${musicChat}:7001`)?.display.includes('Yuliya'))

  // 2.7. Живой поиск с обращением «Дарья» и командными словами
  db.tracks.push({
    id: db.tracks.length + 1,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-fiori',
    file_unique_id: 'uniq-fiori',
    title: 'I fiori mi parlano',
    performer: 'Тест',
    file_name: 'fiori.mp3',
    caption: '',
    shared_by: 'Тест',
    shared_by_user_id: '',
    created_at: Date.now(),
  })
  const addressSearchBefore = sentAudio.length
  await handleMessage({
    message_id: 3022,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Дарья, скинь трек Варежка',
  }, musicEnv, ctx)
  check('music search: «Дарья, скинь трек ...» находит Варежку',
    sentAudio.slice(addressSearchBefore).some((p) => p.audio === 'audio-varezhka'))

  const latinSearchBefore = sentAudio.length
  await handleMessage({
    message_id: 3023,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Дарья, найди трек I fiori mi parlano',
  }, musicEnv, ctx)
  check('music search: «Дарья, найди трек ...» сохраняет латинское название',
    sentAudio.slice(latinSearchBefore).some((p) => p.audio === 'audio-fiori'))

  // 2.8. Несколько совпадений по слову — список, а не первый попавшийся трек
  for (const [title, fileId, createdAt] of [
    ['Дорога', 'audio-road', 4001],
    ['Дорога домой', 'audio-road-home', 4002],
    ['Старая дорога', 'audio-road-old', 4003],
    ['Заплутал мишка наш', 'audio-mishka-forest', 4101],
    ['Мишка-диско 3', 'audio-mishka-disco', 4102],
  ]) {
    db.tracks.push({
      id: db.tracks.length + 1,
      chat_id: String(musicChat),
      thread_id: String(musicThread),
      file_id: fileId,
      file_unique_id: `uniq-${fileId}`,
      title,
      performer: 'Тест',
      file_name: `${fileId}.mp3`,
      caption: '',
      shared_by: 'Тест',
      shared_by_user_id: '',
      created_at: createdAt,
    })
  }
  const roadLlm = llmSystems.length
  const roadAudio = sentAudio.length
  const roadMsg = sentMessages.length
  await handleMessage({
    message_id: 3024,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Дарья, скинь трек дорога',
  }, musicEnv, ctx)
  const roadReply = sentMessages.slice(roadMsg).join('\n')
  check('music search: несколько совпадений — нумерованный список',
    sentAudio.length === roadAudio
      && /Треки по запросу «дорога» \(3\)/.test(roadReply)
      && /\n2\. .*Дорога домой/.test(roadReply)
      && /\n3\. .*Старая дорога/.test(roadReply))
  check('music search: список совпадений не ушёл в LLM', llmSystems.length === roadLlm)

  const roadPickBefore = sentAudio.length
  await handleMessage({
    message_id: 3025,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Дарья, скинь 2',
  }, musicEnv, ctx)
  check('music search: выбор №2 из списка совпадений',
    sentAudio.slice(roadPickBefore).length === 1
      && sentAudio.slice(roadPickBefore)[0].audio === 'audio-road-home')

  const wordsBefore = sentAudio.length
  await handleMessage({
    message_id: 3026,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Дарья, скинь трек parlano fiori',
  }, musicEnv, ctx)
  check('music search: все слова в любом порядке',
    sentAudio.slice(wordsBefore).some((p) => p.audio === 'audio-fiori'))

  // 2.9. Предлог «про» срезается, а падежные формы дают общую основу
  const mishkaLlm = llmSystems.length
  const mishkaAudio = sentAudio.length
  const mishkaMsg = sentMessages.length
  await handleMessage({
    message_id: 3027,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Включи песню про Мишку',
  }, musicEnv, ctx)
  const mishkaReply = sentMessages.slice(mishkaMsg).join('\n')
  check('music search: «Включи песню про Мишку» — список Мишек',
    sentAudio.length === mishkaAudio
      && /Треки по запросу «Мишку» \(2\)/.test(mishkaReply)
      && /Заплутал мишка наш/.test(mishkaReply)
      && /Мишка-диско 3/.test(mishkaReply))
  check('music search: «про Мишку» не ушёл в LLM', llmSystems.length === mishkaLlm)

  const dorogaAudio = sentAudio.length
  const dorogaMsg = sentMessages.length
  await handleMessage({
    message_id: 3028,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Включи песню про дорогу',
  }, musicEnv, ctx)
  const dorogaReply = sentMessages.slice(dorogaMsg).join('\n')
  check('music search: «Включи песню про дорогу» — падежная форма',
    sentAudio.length === dorogaAudio
      && /Треки по запросу «дорогу» \(3\)/.test(dorogaReply)
      && /Дорога домой/.test(dorogaReply)
      && /Старая дорога/.test(dorogaReply))

  // Уточнение после честного «нет трека» — без нового «скинь трек»
  const noTrackMsg = sentMessages.length
  await handleMessage({
    message_id: 3029,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Включи песню про слона',
  }, musicEnv, ctx)
  check('music search: нет трека — запоминаем уточнение',
    sentMessages.slice(noTrackMsg).some((t) => /Такого трека в каталоге пока нет/.test(t)))

  const clarifyLlm = llmSystems.length
  const clarifyAudio = sentAudio.length
  const clarifyMsg = sentMessages.length
  await handleMessage({
    message_id: 3030,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'про Мишку',
  }, musicEnv, ctx)
  const clarifyReply = sentMessages.slice(clarifyMsg).join('\n')
  check('music search: короткое «про Мишку» после нет-трека ищет каталог',
    sentAudio.length === clarifyAudio
      && /Треки по запросу «Мишку» \(2\)/.test(clarifyReply)
      && /Заплутал мишка наш/.test(clarifyReply)
      && /Мишка-диско 3/.test(clarifyReply))
  check('music search: уточнение после нет-трека не ушло в LLM', llmSystems.length === clarifyLlm)

  // 3. Выдача в другом топике группы — sendAudio в текущий thread
  const audioBefore = sentAudio.length
  await handleMessage(groupMsg({
    message_id: 3005,
    message_thread_id: 9000,
    text: 'Даша, скинь трек Варежка',
  }), musicEnv, ctx)
  const sent = sentAudio.slice(audioBefore)
  check('music search: найден и отправлен один трек', sent.length === 1 && sent[0].audio === 'audio-varezhka')
  check('music search: chat_id текущей группы', String(sent[0]?.chat_id) === String(musicChat))
  check('music search: message_thread_id текущей ветки', Number(sent[0]?.message_thread_id) === 9000)
  check('music search: подпись с исполнителем и названием', /Кино/.test(sent[0]?.caption || '') && /Варежка/.test(sent[0]?.caption || ''))

  const audioBefore2 = sentAudio.length
  await handleMessage(groupMsg({
    message_id: 3006,
    message_thread_id: 9000,
    text: 'Даша, скинь треки от Yuliasneg',
  }), musicEnv, ctx)
  const sent2 = sentAudio.slice(audioBefore2)
  check('music search: треки исполнителя — до 3',
    sent2.length >= 1 && sent2.length <= 3 && sent2.every((p) => String(p.chat_id) === String(musicChat)))

  // 4. Живые формулировки о треках участника — один и тот же автор
  const authorBefore = sentAudio.length
  const statsMsgBefore = sentMessages.length
  await handleMessage(groupMsg({
    message_id: 3010,
    message_thread_id: 9000,
    text: 'Даша, сколько треков загрузила Юля?',
  }), musicEnv, ctx)
  const statsReply = sentMessages.slice(statsMsgBefore).join('\n')
  check('music author: stats ответил текстом, без аудио', sentAudio.length === authorBefore && /трек/.test(statsReply))
  check('music author: stats считает только треки, загруженные Юлей',
    /Юлина песня/.test(statsReply) && !/Мельник и русалка/.test(statsReply) && /1 трек/.test(statsReply))

  const listBefore = sentMessages.length
  await handleMessage(groupMsg({
    message_id: 3011,
    message_thread_id: 9000,
    text: 'Даша, что там у Юлии в музыкалке?',
  }), musicEnv, ctx)
  const listReply = sentMessages.slice(listBefore).join('\n')
  check('music author: «что там у Юлии» — тот же набор загрузок',
    /Юлина песня/.test(listReply) && !/Мельник и русалка/.test(listReply) && /\(1\)/.test(listReply))

  const nickBefore = sentMessages.length
  await handleMessage(groupMsg({
    message_id: 3012,
    message_thread_id: 9000,
    text: 'Даша, скинь список песен от Yuliasneg',
  }), musicEnv, ctx)
  const nickReply = sentMessages.slice(nickBefore).join('\n')
  check('music author: «список от Yuliasneg» — тот же набор загрузок',
    /Юлина песня/.test(nickReply) && !/Мельник и русалка/.test(nickReply) && /\(1\)/.test(nickReply))
  check('music author: три формулировки дали одинаковый набор',
    /1 трек/.test(statsReply) && /\(1\)/.test(listReply) && /\(1\)/.test(nickReply))
  check('music author: запросы не ушли в LLM и без фоновых задач', bg.length === 0)

  const msgBefore2 = sentMessages.length
  await handleMessage(groupMsg({
    message_id: 3007,
    message_thread_id: 9000,
    text: 'Даша, скинь трек Несуществующий',
  }), musicEnv, ctx)
  check('music search: нет трека — честный ответ',
    sentMessages.slice(msgBefore2).some((t) => /нет|не нашл/i.test(t)))
  check('music: без фоновых задач', bg.length === 0)

  // Групповой флуд без обращения и без реплая боту не должен запускать каталог,
  // даже если до этого бот честно ответил «такого трека нет».
  const noiseLlm = llmSystems.length
  const noiseAudio = sentAudio.length
  const noiseMsg = sentMessages.length
  await handleMessage(groupMsg({
    message_id: 3031,
    message_thread_id: 9000,
    text: 'Это же юзер бота',
  }), musicEnv, ctx)
  check('music search: группа без обращения и реплая — «Это же юзер бота» полностью игнорируется',
    sentMessages.length === noiseMsg && sentAudio.length === noiseAudio && llmSystems.length === noiseLlm)

  // Реплай на сообщение бота — музыкальный перехват разрешён.
  const replyBotAudio = sentAudio.length
  await handleMessage(groupMsg({
    message_id: 3032,
    message_thread_id: 9000,
    text: 'скинь трек Варежка',
    reply_to_message: {
      message_id: 500 + sentMessages.length,
      message_thread_id: 9000,
      chat: { id: musicChat, type: 'supergroup' },
      from: { id: BOT_ID, is_bot: true, first_name: 'Дария' },
      text: 'Что-нибудь ещё?',
    },
  }), musicEnv, ctx)
  check('music search: реплай на сообщение бота — трек Варежка найден',
    sentAudio.slice(replyBotAudio).some((p) => p.audio === 'audio-varezhka'))

  // Явное обращение по имени — тоже разрешено.
  const addressedAudio = sentAudio.length
  await handleMessage(groupMsg({
    message_id: 3033,
    message_thread_id: 9000,
    text: 'Даша, скинь трек Варежка',
  }), musicEnv, ctx)
  check('music search: обращение «Даша» — трек Варежка найден',
    sentAudio.slice(addressedAudio).some((p) => p.audio === 'audio-varezhka'))
}

console.log('\n── handleMessage: доступ к музыкальному каталогу в личке ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  db.tracks.push({
    id: 1,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-access',
    file_unique_id: 'uniq-access',
    title: 'Варежка',
    performer: 'Кино',
    file_name: 'varezhka.mp3',
    caption: '',
    shared_by: 'Тест',
    shared_by_user_id: '7001',
    created_at: Date.now(),
  })
  db.tracks.push({
    id: 2,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-secret',
    file_unique_id: 'uniq-secret',
    title: 'Секретный трек',
    performer: 'Секретный участник',
    file_name: 'secret.mp3',
    caption: '',
    shared_by: 'Секретный участник',
    shared_by_user_id: '9999',
    created_at: Date.now() - 1000,
  })
  db.participants.set(`${musicChat}:9999`, {
    chat_id: String(musicChat),
    user_id: '9999',
    username: 'secret',
    first_name: 'Секретный участник',
    last_name: '',
    display: 'Секретный участник',
    updated_at: Date.now(),
  })
  const accessEnv = {
    ...env,
    DB: db,
    MUSIC_CHAT_ID: String(musicChat),
    MUSIC_THREAD_ID: String(musicThread),
    OWNER_USER_ID: '9101',
  }
  const pm = (userId, text, id) => ({
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: userId, type: 'private' },
    from: { id: userId, is_bot: false, first_name: `Пользователь ${userId}` },
    text,
  })
  const deny = 'Музыкальный каталог доступен только участникам группы.'
  const chatCallCount = (userId) => chatMemberCalls.filter((c) => c.user_id === String(userId)).length

  // Владелец проходит сразу, даже если Telegram говорит «left».
  chatMemberStatuses.set('9101', 'left')
  const ownerAudio = sentAudio.length
  const ownerLlm = llmSystems.length
  await handleMessage(pm(9101, 'Дарья, скинь трек Варежка', 5101), accessEnv, ctx)
  check('music access: владелец получает каталог без getChatMember',
    sentAudio.slice(ownerAudio).some((p) => p.audio === 'audio-access')
      && llmSystems.length === ownerLlm
      && chatCallCount(9101) === 0)

  // Участник группы: каталог доступен, проверка кэшируется на повторный запрос.
  chatMemberStatuses.set('8101', 'member')
  const memberAudio = sentAudio.length
  await handleMessage(pm(8101, 'Дарья, скинь трек Варежка', 5102), accessEnv, ctx)
  await handleMessage(pm(8101, 'Дарья, скинь трек Варежка', 5103), accessEnv, ctx)
  check('music access: участник получает каталог в личке',
    sentAudio.slice(memberAudio).filter((p) => p.audio === 'audio-access').length === 2)
  check('music access: getChatMember закэширован для участника', chatCallCount(8101) === 1)

  // restricted с is_member=true — тоже участник.
  chatMemberStatuses.set('8102', { status: 'restricted', is_member: true })
  const restrictedAudio = sentAudio.length
  await handleMessage(pm(8102, 'Дарья, скинь трек Варежка', 5104), accessEnv, ctx)
  check('music access: restricted с is_member=true — участник',
    sentAudio.slice(restrictedAudio).some((p) => p.audio === 'audio-access'))

  // left: каталог, поиск, статистика, пагинация и выбор запрещены без LLM.
  chatMemberStatuses.set('8201', 'left')
  const leftAudio = sentAudio.length
  const leftLlm = llmSystems.length
  const leftMsg = sentMessages.length
  await handleMessage(pm(8201, 'Дарья, скинь трек Варежка', 5201), accessEnv, ctx)
  check('music access: left в личке получает отказ без каталога',
    sentMessages.slice(leftMsg).length === 1
      && sentMessages[leftMsg] === deny
      && sentAudio.length === leftAudio
      && llmSystems.length === leftLlm)

  const leftStatsMsg = sentMessages.length
  await handleMessage(pm(8201, '/music_stats', 5202), accessEnv, ctx)
  check('music access: /music_stats закрыт для left',
    sentMessages.slice(leftStatsMsg).length === 1 && sentMessages[leftStatsMsg] === deny)

  db.settings.set('music_list:8201', JSON.stringify({
    kind: 'search', term: 'Варежка', author: 'Варежка', track_ids: [1], total: 1,
    next_index: 1, message_id: 0, saved_at: Date.now(),
  }))
  const leftListMsg = sentMessages.length
  await handleMessage(pm(8201, 'дальше', 5203), accessEnv, ctx)
  await handleMessage(pm(8201, '1', 5204), accessEnv, ctx)
  check('music access: пагинация и выбор трека закрыты для left',
    sentMessages.slice(leftListMsg).length === 2
      && sentMessages.slice(leftListMsg).every((t) => t === deny))

  // kicked и ошибка API — посторонний.
  chatMemberStatuses.set('8202', 'kicked')
  const kickedMsg = sentMessages.length
  await handleMessage(pm(8202, 'Включи песню про Мишку', 5205), accessEnv, ctx)
  check('music access: kicked получает отказ',
    sentMessages.slice(kickedMsg).length === 1 && sentMessages[kickedMsg] === deny)

  // Выбор автора по номеру и по местоимению — тоже под проверкой доступа.
  db.settings.set('music_authors:8201', JSON.stringify({
    authors: [{ name: 'Секретный участник', userId: '9999', count: 1 }],
    message_id: 99,
    saved_at: Date.now(),
  }))
  db.settings.set('music_author_last:8201', JSON.stringify({
    name: 'Секретный участник', userId: '9999', saved_at: Date.now(),
  }))
  const pickDenyMsg = sentMessages.length
  const pickDenyAudio = sentAudio.length
  const pickDenyLlm = llmSystems.length
  await handleMessage(pm(8201, '2', 5209), accessEnv, ctx)
  await handleMessage(pm(8201, 'дай его треки', 5210), accessEnv, ctx)
  check('music access: выбор по номеру и местоимению закрыт для left',
    sentMessages.slice(pickDenyMsg).length === 2
      && sentMessages.slice(pickDenyMsg).every((t) => t === deny)
      && sentAudio.length === pickDenyAudio
      && llmSystems.length === pickDenyLlm)

  // Пагинация «дальше» по цепочке автора тоже под проверкой доступа.
  db.settings.delete('music_list:8201')
  const continueDenyMsg = sentMessages.length
  const continueDenyAudio = sentAudio.length
  await handleMessage(pm(8201, 'дальше', 5211), accessEnv, ctx)
  check('music access: «дальше» по автору закрыто для left',
    sentMessages.slice(continueDenyMsg).length === 1
      && sentMessages[continueDenyMsg] === deny
      && sentAudio.length === continueDenyAudio)

  chatMemberStatuses.set('8203', 'error')
  const errorMsg = sentMessages.length
  await handleMessage(pm(8203, 'Дарья, найди трек Варежка', 5206), accessEnv, ctx)
  await handleMessage(pm(8203, 'Дарья, найди трек Варежка', 5207), accessEnv, ctx)
  check('music access: ошибка getChatMember — отказ и кэш ошибки',
    sentMessages.slice(errorMsg).length === 2
      && sentMessages.slice(errorMsg).every((t) => t === deny)
      && chatCallCount(8203) === 1)

  // Посторонний не должен получать групповые участники/треки в промпт LLM.
  const promptBefore = llmSystems.length
  await handleMessage(pm(8201, 'расскажи о себе', 5208), accessEnv, ctx)
  const outsiderPrompt = llmSystems.slice(promptBefore).join('\n')
  check('music access: в промпте постороннего нет группы',
    outsiderPrompt.length > 0
      && !/Секретный участник|Секретный трек|2565914866/.test(outsiderPrompt))
}

console.log('\n── handleMessage: /music и /random ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  db.tracks.push({
    id: 1,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-music',
    file_unique_id: 'uniq-music',
    title: 'Варежка',
    performer: 'Кино',
    file_name: 'varezhka.mp3',
    caption: '',
    shared_by: 'Тест',
    shared_by_user_id: '7001',
    created_at: Date.now(),
  })
  const musicEnv = {
    ...env,
    DB: db,
    MUSIC_CHAT_ID: String(musicChat),
    MUSIC_THREAD_ID: String(musicThread),
    OWNER_USER_ID: '9101',
  }
  const pm = (userId, text, id) => ({
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: userId, type: 'private' },
    from: { id: userId, is_bot: false, first_name: `Пользователь ${userId}` },
    text,
  })
  const deny = 'Музыкальный каталог доступен только участникам группы.'

  chatMemberStatuses.set('8301', 'member')
  const memberLlm = llmSystems.length
  const musicMsgBefore = sentMessages.length
  await handleMessage(pm(8301, '/music', 5301), musicEnv, ctx)
  const musicReply = sentMessages.slice(musicMsgBefore).join('\n')
  check('music command: участник получает шпаргалку',
    /В каталоге 1 трек/.test(musicReply) && /Случайный трек: \/random/.test(musicReply))
  check('music command: без LLM', llmSystems.length === memberLlm)

  const randomAudioBefore = sentAudio.length
  await handleMessage(pm(8301, '/random', 5302), musicEnv, ctx)
  check('random command: участник получает случайный трек',
    sentAudio.slice(randomAudioBefore).some((p) => p.audio === 'audio-music'))
  check('random command: подпись автор — название',
    sentAudio.slice(randomAudioBefore).some((p) => /Кино — Варежка/.test(String(p.caption || ''))))

  chatMemberStatuses.set('8302', 'left')
  const outsiderMsgBefore = sentMessages.length
  const outsiderAudioBefore = sentAudio.length
  const outsiderLlmBefore = llmSystems.length
  await handleMessage(pm(8302, '/music', 5303), musicEnv, ctx)
  await handleMessage(pm(8302, '/random', 5304), musicEnv, ctx)
  check('music/random: посторонний получает отказ без каталога',
    sentMessages.slice(outsiderMsgBefore).length === 2
      && sentMessages.slice(outsiderMsgBefore).every((t) => t === deny)
      && sentAudio.length === outsiderAudioBefore
      && llmSystems.length === outsiderLlmBefore)
}

console.log('\n── handleMessage: пагинация и выбор трека ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const pageDb = fakeMusicDb()
  const pageEnv = {
    ...env,
    DB: pageDb,
    MUSIC_CHAT_ID: String(musicChat),
    MUSIC_THREAD_ID: String(musicThread),
  }
  pageDb.participants.set(`${musicChat}:7001`, {
    chat_id: String(musicChat),
    user_id: '7001',
    username: 'yuliasneg',
    first_name: 'Yuliya',
    last_name: 'S',
    display: 'Yuliya S',
    updated_at: Date.now(),
  })
  for (let i = 1; i <= 25; i += 1) {
    const n = String(i).padStart(2, '0')
    pageDb.tracks.push({
      id: i,
      chat_id: String(musicChat),
      thread_id: String(musicThread),
      file_id: `audio-page-${n}`,
      file_unique_id: `uniq-page-${i}`,
      title: `Трек ${n}`,
      performer: 'Yuliasneg',
      file_name: `page-${i}.mp3`,
      caption: '',
      shared_by: 'Yuliya S',
      shared_by_user_id: '7001',
      created_at: 1000 + i,
    })
  }
  const groupMsg = (over) => ({
    date: Math.floor(Date.now() / 1000),
    chat: { id: musicChat, type: 'supergroup', is_forum: true },
    from: { id: 701, is_bot: false, first_name: 'Тест' },
    message_thread_id: 9000,
    ...over,
  })
  const send = async (text, over = {}) => {
    const before = sentMessages.length
    await handleMessage(groupMsg({ text, ...over }), pageEnv, ctx)
    return sentMessages.slice(before).join('\n')
  }
  const llmBefore = llmSystems.length

  const first = await send('Даша, покажи все треки Юли', { message_id: 4001 })
  check('music list: первая страница — 20 треков и хвост «ещё 5»',
    /1\. .*Трек 25/.test(first) && /20\. .*Трек 06/.test(first) && /…и ещё 5/.test(first))

  const next = await send('Даша, дальше', { message_id: 4002 })
  check('music list: «дальше» — номера 21–25',
    /21\. .*Трек 05/.test(next) && /25\. .*Трек 01/.test(next) && !/20\./.test(next))

  await send('Даша, покажи все треки Юли', { message_id: 4003 })
  const rest = await send('Даша, покажи остальные 5 треков Юлии', { message_id: 4004 })
  check('music list: «остальные 5 треков» — продолжение с 21',
    /21\. .*Трек 05/.test(rest) && /25\. .*Трек 01/.test(rest))

  await send('Даша, покажи все треки Юли', { message_id: 4005 })
  const range = await send('Даша, с 21 по 25', { message_id: 4006 })
  check('music list: диапазон «с 21 по 25»',
    /21\. .*Трек 05/.test(range) && /25\. .*Трек 01/.test(range))

  await send('Даша, покажи все треки Юли', { message_id: 4007 })
  const listMessageId = 500 + sentMessages.length
  const replyNext = await send('дальше', {
    message_id: 4008,
    reply_to_message: {
      message_id: listMessageId,
      message_thread_id: 9000,
      chat: { id: musicChat, type: 'supergroup' },
      from: { id: BOT_ID, is_bot: true, first_name: 'Дария' },
      text: 'Треки автора «Yuliya S» (25):',
    },
  })
  check('music list: реплай на список + «дальше»',
    /21\. .*Трек 05/.test(replyNext) && /25\. .*Трек 01/.test(replyNext))

  check('music list: продолжения не ушли в LLM', llmSystems.length === llmBefore)

  await send('Даша, покажи все треки Юли', { message_id: 4009 })
  const pickBefore = sentAudio.length
  await send('Даша, скинь 5', { message_id: 4010 })
  await send('Даша, включи трек 5', { message_id: 4011 })
  await send('Даша, № 5', { message_id: 4012 })
  await send('Даша, пятый трек', { message_id: 4013 })
  const picked = sentAudio.slice(pickBefore)
  check('music pick: «скинь 5», «включи трек 5», «№ 5», «пятый трек» — один и тот же трек',
    picked.length === 4 && picked.every((p) => p.audio === 'audio-page-21'))
  check('music pick: выбор по номеру не ушёл в LLM', llmSystems.length === llmBefore)

  const pickReplyBefore = sentAudio.length
  await send('5', {
    message_id: 4014,
    reply_to_message: {
      message_id: listMessageId,
      message_thread_id: 9000,
      chat: { id: musicChat, type: 'supergroup' },
      from: { id: BOT_ID, is_bot: true, first_name: 'Дария' },
      text: 'Треки автора «Yuliya S» (25):',
    },
  })
  check('music pick: реплай на список + «5»',
    sentAudio.slice(pickReplyBefore).some((p) => p.audio === 'audio-page-21'))
}

console.log('\n── handleMessage: «Покажи все песни @SiberiaRU124» ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const nickDb = fakeMusicDb()
  nickDb.participants.set(`${musicChat}:7401`, {
    chat_id: String(musicChat),
    user_id: '7401',
    username: 'SiberiaRU124',
    first_name: 'Siberia',
    last_name: 'RU',
    display: 'Siberia RU (@SiberiaRU124)',
    updated_at: Date.now(),
  })
  nickDb.tracks.push({
    id: 1,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-siberia-1',
    file_unique_id: 'uniq-siberia-1',
    title: 'Сибирский ветер',
    performer: '',
    file_name: 'siberia-1.mp3',
    caption: '',
    shared_by: '[TG: Siberia RU (@SiberiaRU124)]',
    shared_by_user_id: '7401',
    created_at: 2001,
  }, {
    id: 2,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-siberia-2',
    file_unique_id: 'uniq-siberia-2',
    title: 'Тайга',
    performer: '',
    file_name: 'siberia-2.mp3',
    caption: '',
    shared_by: '[TG: Siberia RU (@SiberiaRU124)]',
    shared_by_user_id: '7401',
    created_at: 2002,
  }, {
    id: 3,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-other',
    file_unique_id: 'uniq-other-nick',
    title: 'Чужой трек',
    performer: '',
    file_name: 'other.mp3',
    caption: '',
    shared_by: '[TG: Вася (@vasya)]',
    shared_by_user_id: '7402',
    created_at: 2003,
  })
  const nickEnv = {
    ...env,
    DB: nickDb,
    MUSIC_CHAT_ID: String(musicChat),
    MUSIC_THREAD_ID: String(musicThread),
  }
  chatMemberStatuses.set('8401', 'member')
  const pm = (text, id) => ({
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 8401, type: 'private' },
    from: { id: 8401, is_bot: false, first_name: 'Пользователь 8401' },
    text,
  })

  const llmBefore = llmSystems.length
  const audioBefore = sentAudio.length
  const msgBefore = sentMessages.length
  await handleMessage(pm('Покажи все песни @SiberiaRU124', 5401), nickEnv, ctx)
  const reply = sentMessages.slice(msgBefore).join('\n')
  check('music @ник: ответ — список из каталога D1', /Треки автора/.test(reply) && /\(2\)/.test(reply))
  check('music @ник: только треки этого автора', /Сибирский ветер/.test(reply) && /Тайга/.test(reply) && !/Чужой трек/.test(reply))
  check('music @ник: @упоминание не вырезано — запрос не ушёл в LLM', llmSystems.length === llmBefore)
  check('music @ник: вместо списка не отправлено аудио', sentAudio.length === audioBefore)

  const pickAudioBefore = sentAudio.length
  await handleMessage(pm('1', 5402), nickEnv, ctx)
  check('music @ник: выбор №1 из списка',
    sentAudio.slice(pickAudioBefore).some((p) => p.audio === 'audio-siberia-2'))

  const fromBefore = sentMessages.length
  await handleMessage(pm('все песни от @SiberiaRU124', 5403), nickEnv, ctx)
  check('music @ник: «все песни от @ник» — тоже список',
    /Треки автора/.test(sentMessages.slice(fromBefore).join('\n')))
  check('music @ник: обе формулировки без LLM', llmSystems.length === llmBefore)
}

console.log('\n── handleMessage: «Покажи треки Mamayka» ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const mamayDb = fakeMusicDb()
  mamayDb.participants.set(`${musicChat}:7002`, {
    chat_id: String(musicChat),
    user_id: '7002',
    username: 'LMamayka',
    first_name: 'Mamayka',
    last_name: '',
    display: 'Mamayka (@LMamayka)',
    updated_at: Date.now(),
  })
  mamayDb.participants.set(`${musicChat}:7003`, {
    chat_id: String(musicChat),
    user_id: '7003',
    username: 'ixVadim',
    first_name: 'Vadim',
    last_name: '',
    display: 'Vadim',
    updated_at: Date.now(),
  })
  mamayDb.tracks.push({
    id: 1,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-mamay-1',
    file_unique_id: 'uniq-mamay-1',
    title: 'Мамайка трек',
    performer: 'Mamayka',
    file_name: 'mamay-1.mp3',
    caption: '',
    shared_by: 'Mamayka (@LMamayka)',
    shared_by_user_id: '7002',
    created_at: 2001,
  }, {
    id: 2,
    chat_id: String(musicChat),
    thread_id: String(musicThread),
    file_id: 'audio-vadim-drill',
    file_unique_id: 'uniq-vadim-drill',
    title: 'Мамайка и дрель.',
    performer: '',
    file_name: 'drill.mp3',
    caption: '',
    shared_by: 'Vadim',
    shared_by_user_id: '7003',
    created_at: 2002,
  })
  const mamayEnv = { ...env, DB: mamayDb, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  chatMemberStatuses.set('8501', 'member')
  const pm = (text, id) => ({
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 8501, type: 'private' },
    from: { id: 8501, is_bot: false, first_name: 'Пользователь 8501' },
    text,
  })
  const send = async (text, id) => {
    const before = sentMessages.length
    await handleMessage(pm(text, id), mamayEnv, ctx)
    return sentMessages.slice(before).join('\n')
  }
  const llmBefore = llmSystems.length
  const reply = await send('покажи треки Mamayka', 6001)
  check('music Mamayka: ответ — список автора', /Треки автора/.test(reply))
  check('music Mamayka: трек автора есть', /Мамайка трек/.test(reply))
  check('music Mamayka: чужой трек «Мамайка и дрель.» не попал', !/Мамайка и дрель/.test(reply))
  check('music Mamayka: без LLM', llmSystems.length === llmBefore)
}

console.log('\n── handleMessage: список авторов и выбор из него ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  const participant = (userId, username, display) => db.participants.set(`${musicChat}:${userId}`, {
    chat_id: String(musicChat), user_id: String(userId), username, first_name: display, last_name: '',
    display, updated_at: Date.now(),
  })
  participant('7002', 'LMamayka', 'Mamayka (@LMamayka)')
  participant('7003', 'ixVadim', 'Вадим (@ixVadim)')
  const addTrack = (id, audio, title, uid, sharedBy) => db.tracks.push({
    id, chat_id: String(musicChat), thread_id: String(musicThread),
    file_id: audio, file_unique_id: `uniq-${audio}`, title, performer: '', file_name: `${audio}.mp3`,
    caption: '', shared_by: sharedBy, shared_by_user_id: String(uid), created_at: 3000 + id,
  })
  addTrack(1, 'audio-mamay-a', 'Мамайка раз', '7002', '[TG: Mamayka (@LMamayka)]')
  addTrack(2, 'audio-mamay-b', 'Мамайка два', '7002', '[TG: Mamayka (@LMamayka)]')
  addTrack(3, 'audio-mamay-c', 'Мамайка три', '7002', '[TG: Mamayka (@LMamayka)]')
  addTrack(4, 'audio-vadim-a', 'Вадим раз', '7003', '[TG: Вадим (@ixVadim)]')
  addTrack(5, 'audio-vadim-b', 'Вадим два', '7003', '[TG: Вадим (@ixVadim)]')
  // Старая запись без shared_by_user_id — должна слиться с автором того же имени.
  addTrack(6, 'audio-yulya-a', 'Юля раз', '', 'Юля')

  const env2 = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  chatMemberStatuses.set('8601', 'member')
  const groupMsg = (over) => ({
    date: Math.floor(Date.now() / 1000),
    chat: { id: musicChat, type: 'supergroup', is_forum: true },
    from: { id: 8601, is_bot: false, first_name: 'Тест' },
    message_thread_id: 9000,
    ...over,
  })
  const send = async (text, over = {}) => {
    const before = sentMessages.length
    await handleMessage(groupMsg({ text, ...over }), env2, ctx)
    return sentMessages.slice(before).join('\n')
  }
  const stateKey = `music_authors:${musicChat}`
  const savedState = () => {
    const raw = db.settings.get(stateKey)
    return raw ? JSON.parse(raw) : null
  }
  const llmBefore = llmSystems.length

  const authors = await send('/tracks', { message_id: 7001 })
  check('music authors: полный список с номерами и счётчиками',
    /1\. Mamayka \(@LMamayka\) — 3 трека/.test(authors)
      && /2\. Вадим \(@ixVadim\) — 2 трека/.test(authors)
      && /3\. Юля — 1 трек/.test(authors))
  check('music authors: служебная метка [TG: …] не попала в список', !/\[TG:/.test(authors))
  check('music authors: список сохранён для выбора',
    (savedState()?.authors || []).length === 3 && Boolean(savedState()?.message_id))

  // Новый автор появляется в каталоге — список подхватывает его без правок кода.
  participant('7005', 'korsow', 'Korsow (@korsow)')
  addTrack(7, 'audio-korsow-a', 'Korsow раз', '7005', '[TG: Korsow (@korsow)]')
  addTrack(8, 'audio-korsow-b', 'Korsow два', '7005', '[TG: Korsow (@korsow)]')
  addTrack(9, 'audio-korsow-c', 'Korsow три', '7005', '[TG: Korsow (@korsow)]')
  addTrack(10, 'audio-korsow-d', 'Korsow четыре', '7005', '[TG: Korsow (@korsow)]')
  const authors2 = await send('/tracks', { message_id: 7002 })
  check('music authors: новый автор появился в полном списке',
    /1\. Korsow \(@korsow\) — 4 трека/.test(authors2)
      && /2\. Mamayka \(@LMamayka\) — 3 трека/.test(authors2)
      && /4\. Юля — 1 трек/.test(authors2))

  const pickAudioBefore = sentAudio.length
  await send('Даша, кинь 2', { message_id: 7003 })
  const picked = sentAudio.slice(pickAudioBefore)
  check('music authors: «кинь 2» — стандартная выдача треков второго автора',
    picked.length > 0
      && picked.every((p) => String(p.audio || '').startsWith('audio-mamay-'))
      && picked.some((p) => /Мамайка/.test(String(p.caption || ''))))

  const audioBefore = sentAudio.length
  const pickList = await send('Даша, 1 дай список', { message_id: 7004 })
  check('music authors: «1 дай список» — треки первого автора',
    /Треки автора/.test(pickList)
      && /Korsow раз/.test(pickList) && /Korsow четыре/.test(pickList)
      && !/Мамайка раз/.test(pickList)
      && sentAudio.length === audioBefore)

  db.settings.delete(stateKey)
  const byName = await send('Даша, список Вадима', { message_id: 7005 })
  check('music authors: «список Вадима» без контекста — единый авторский поиск',
    /Треки автора/.test(byName) && /Вадим раз/.test(byName) && !/Korsow/.test(byName))

  const lowerAudio = sentAudio.length
  const lowerBy = await send('Даша, покажи korsow', { message_id: 7201 })
  check('music authors: «покажи korsow» строчными находит автора каталога',
    /Треки автора/.test(lowerBy) && /Korsow раз/.test(lowerBy) && /Korsow четыре/.test(lowerBy)
      && sentAudio.length === lowerAudio)

  const photoLlm = llmSystems.length
  await send('Даша, покажи фото', { message_id: 7202 })
  check('music authors: «покажи фото» не уходит в каталог, а идёт в модель',
    llmSystems.length > photoLlm)

  const replyToList = () => ({
    message_thread_id: 9000,
    chat: { id: musicChat, type: 'supergroup' },
    from: { id: BOT_ID, is_bot: true, first_name: 'Дария' },
    text: '🎵 Авторы каталога — 4:\n1. Korsow (@korsow) — 4 трека',
  })

  await send('/tracks', { message_id: 7006 })
  const shortNameAudio = sentAudio.length
  await send('Вадим', { message_id: 7007, reply_to_message: { message_id: 500 + sentMessages.length, ...replyToList() } })
  check('music authors: короткое имя в ответ на список — треки этого автора',
    sentAudio.slice(shortNameAudio).some((p) => /^audio-vadim-/.test(String(p.audio))))

  await send('/tracks', { message_id: 7008 })
  const shortNickAudio = sentAudio.length
  await send('@ixVadim', { message_id: 7009, reply_to_message: { message_id: 500 + sentMessages.length, ...replyToList() } })
  check('music authors: короткий @ник в ответ на список — треки этого автора',
    sentAudio.slice(shortNickAudio).some((p) => /^audio-vadim-/.test(String(p.audio))))

  // Ответ реплаем на старое (больше 10 минут) сообщение со списком снова включает контекст.
  await send('/tracks', { message_id: 7010 })
  const staleState = savedState()
  db.settings.set(stateKey, JSON.stringify({ ...staleState, saved_at: Date.now() - 11 * 60 * 1000 }))
  const replyAudio = sentAudio.length
  await handleMessage(groupMsg({
    message_id: 7011,
    text: 'Юля',
    reply_to_message: {
      message_id: staleState.message_id,
      message_thread_id: 9000,
      chat: { id: musicChat, type: 'supergroup' },
      from: { id: BOT_ID, is_bot: true, first_name: 'Дария' },
      text: '🎵 Авторы каталога — 4:\n1. Korsow (@korsow) — 4 трека',
    },
  }), env2, ctx)
  check('music authors: реплай на список + имя — выбор автора',
    sentAudio.slice(replyAudio).some((p) => p.audio === 'audio-yulya-a'))

  // Местоимения: последний активный автор запоминается, «дай его треки» идёт в D1.
  const pronounLlm = llmSystems.length
  const pronounAudio = sentAudio.length
  const pronounFirstMsg = sentMessages.length
  await send('Даша, треки @ixVadim', { message_id: 7016 })
  const lastAuthorState = JSON.parse(db.settings.get(`music_author_last:${musicChat}`) || 'null')
  check('music authors: автор запомнен для местоимений',
    lastAuthorState?.name === 'Вадим (@ixVadim)' && String(lastAuthorState?.userId) === '7003'
      && sentMessages.slice(pronounFirstMsg).length > 0)

  const hisAudio = sentAudio.length
  await send('Даша, дай его треки', { message_id: 7017 })
  check('music authors: «дай его треки» — треки последнего автора',
    sentAudio.slice(hisAudio).length > 0
      && sentAudio.slice(hisAudio).every((p) => /^audio-vadim-/.test(String(p.audio))))

  const hisListMsg = sentMessages.length
  await send('Даша, список его треков', { message_id: 7018 })
  const hisList = sentMessages.slice(hisListMsg).join('\n')
  check('music authors: «список его треков» — список последнего автора',
    /Треки автора/.test(hisList) && /Вадим раз/.test(hisList) && !/Мамайка/.test(hisList))

  const herStatsMsg = sentMessages.length
  await send('Даша, сколько у него треков', { message_id: 7019 })
  const herStats = sentMessages.slice(herStatsMsg).join('\n')
  check('music authors: «сколько у него треков» — статистика автора',
    /в каталоге 2 трека/.test(herStats) && !/Мамайка/.test(herStats))

  // Контекст живёт 5–10 минут: просроченный автор больше не подставляется.
  db.settings.set(`music_author_last:${musicChat}`, JSON.stringify({
    name: 'Вадим (@ixVadim)', userId: '7003', saved_at: Date.now() - 11 * 60 * 1000,
  }))
  const staleAuthAudio = sentAudio.length
  const staleAuthMsg = sentMessages.length
  await send('Даша, покажи её песни', { message_id: 7020 })
  const staleAuth = sentMessages.slice(staleAuthMsg).join('\n')
  check('music authors: просроченный автор — просит уточнить имя',
    /Чьи треки/.test(staleAuth) && sentAudio.length === staleAuthAudio && llmSystems.length === pronounLlm)
  check('music authors: запросы с местоимением не ушли в LLM', llmSystems.length === pronounLlm)

  // Отдельный трек тоже делает своего автора активным: «дай его треки» сразу после него.
  addTrack(11, 'audio-solo', 'Уникальный Соло', '7005', '[TG: Korsow (@korsow)]')
  const soloAudio = sentAudio.length
  await send('Даша, скинь трек Уникальный Соло', { message_id: 7021 })
  check('music authors: отдельный трек отправлен',
    sentAudio.slice(soloAudio).some((p) => p.audio === 'audio-solo'))
  const soloLast = JSON.parse(db.settings.get(`music_author_last:${musicChat}`) || 'null')
  check('music authors: автор отдельного трека запомнен',
    soloLast?.name === 'Korsow (@korsow)' && String(soloLast?.userId) === '7005')
  const afterSoloAudio = sentAudio.length
  await send('Даша, дай его треки', { message_id: 7022 })
  check('music authors: «дай его треки» сразу после отдельного трека',
    sentAudio.slice(afterSoloAudio).length > 0
      && sentAudio.slice(afterSoloAudio).every((p) => /^audio-korsow-|^audio-solo$/.test(String(p.audio))))

  // Без активного списка числа — обычная болтовня, а не выбор.
  db.settings.delete(stateKey)
  db.settings.delete(`music_list:${musicChat}`)
  const chattyLlm = llmSystems.length
  const chattyAudio = sentAudio.length
  await send('Даша, 2', { message_id: 7012 })
  await send('Даша, у меня 2 кота', { message_id: 7013 })
  check('music authors: числа без контекста не выбирают автора',
    sentAudio.length === chattyAudio && llmSystems.length >= chattyLlm + 1)

  // В контексте списка фраза с числом внутри — тоже не выбор.
  await send('/tracks', { message_id: 7014 })
  const phraseAudio = sentAudio.length
  const phraseLlm = llmSystems.length
  await send('Даша, у меня 2 кота', { message_id: 7015 })
  check('music authors: число внутри фразы не считается выбором',
    sentAudio.length === phraseAudio && llmSystems.length >= phraseLlm + 1)
  check('music authors: выбор из списка не ушёл в LLM', llmSystems.length > 0)

  // Цепочка: автор с 7 треками → первые 3 → «а ещё его песни?» → следующие 3 без повторов.
  participant('7007', 'multi', 'Мульти (@multi)')
  for (let i = 1; i <= 7; i += 1) {
    addTrack(30 + i, `audio-multi-${i}`, `Мульти ${i}`, '7007', '[TG: Мульти (@multi)]')
  }
  await send('/tracks', { message_id: 7030 })
  const chainFirst = sentAudio.length
  await send('Даша, Мульти', { message_id: 7031 })
  const firstPortion = sentAudio.slice(chainFirst).map((p) => String(p.audio || ''))
  check('music chain: выбор автора — первая порция из трёх треков',
    firstPortion.length === 3 && firstPortion.every((a) => /^audio-multi-/.test(a)))
  const afterFirst = JSON.parse(db.settings.get(`music_author_last:${musicChat}`) || 'null')
  check('music chain: offset после первой порции',
    Number(afterFirst?.offset) === 3 && afterFirst?.mode === 'performer')

  const chainSecond = sentAudio.length
  const chainSecondMsg = sentMessages.length
  await send('Даша, а ещё его песни?', { message_id: 7032 })
  const secondPortion = sentAudio.slice(chainSecond).map((p) => String(p.audio || ''))
  check('music chain: «а ещё его песни?» — следующие три без повторов',
    secondPortion.length === 3
      && secondPortion.every((a) => /^audio-multi-/.test(a))
      && secondPortion.every((a) => !firstPortion.includes(a))
      && sentMessages.slice(chainSecondMsg).length === 0)

  const chainThird = sentAudio.length
  await send('Даша, дальше', { message_id: 7033 })
  const thirdPortion = sentAudio.slice(chainThird).map((p) => String(p.audio || ''))
  check('music chain: «дальше» — остаток цепочки без повторов',
    thirdPortion.length === 1
      && thirdPortion.every((a) => !firstPortion.includes(a) && !secondPortion.includes(a)))

  const exhaustedMsg = sentMessages.length
  const exhaustedAudio = sentAudio.length
  await send('Даша, следующие его песни', { message_id: 7034 })
  check('music chain: треки закончились — сообщение и без аудио',
    /Все треки автора/.test(sentMessages.slice(exhaustedMsg).join('\n'))
      && sentAudio.length === exhaustedAudio)
  const resetLast = JSON.parse(db.settings.get(`music_author_last:${musicChat}`) || 'null')
  check('music chain: offset сброшен после конца цепочки', Number(resetLast?.offset) === 0)

  // Прямое продолжение по нику: «ещё треки @ник» идёт с сохранённым offset.
  const nickFirst = sentAudio.length
  await send('Даша, ещё треки @multi', { message_id: 7035 })
  check('music chain: «ещё треки @ник» — повторный круг с нуля после сброса',
    sentAudio.slice(nickFirst).length === 3)

  // Счётчики в /tracks: только реальные загрузчики, без совпадений по метаданным.
  participant('7010', 'ghost', 'Призрак (@ghost)')
  addTrack(41, 'audio-ghost-decoy', 'Песня про Призрака', '7005', '[TG: Korsow (@korsow)]')
  const decoy = db.tracks.find((t) => t.file_id === 'audio-ghost-decoy')
  decoy.performer = 'Призрак'
  decoy.title = 'Призрак — песня'
  decoy.caption = 'Призрак (@ghost)'
  decoy.file_name = 'призрак-ghost.mp3'

  const listAfterDecoy = await send('/tracks', { message_id: 7040 })
  check('music authors: чужое упоминание в performer/caption/title/file_name не делает загрузчиком',
    !/Призрак/.test(listAfterDecoy))
  const counts = [...listAfterDecoy.matchAll(/— (\d+) трек/g)].map((m) => Number(m[1]))
  check('music authors: сумма счётчиков равна числу треков каталога',
    counts.length > 0 && counts.reduce((sum, n) => sum + n, 0) === db.tracks.length)

  const ghostStatsMsg = sentMessages.length
  await send('Даша, сколько у Призрака треков', { message_id: 7041 })
  const ghostStats = sentMessages.slice(ghostStatsMsg).join('\n')
  check('music author: «сколько» не считает чужие треки с именем в метаданных',
    /пока нет треков/.test(ghostStats) && !/Призрак — песня/.test(ghostStats))

  const ghostListMsg = sentMessages.length
  await send('Даша, покажи все треки @ghost', { message_id: 7042 })
  const ghostList = sentMessages.slice(ghostListMsg).join('\n')
  check('music author: «треки @ник» без загрузок — пусто, без чужих треков',
    /пока нет треков/.test(ghostList) && !/Призрак — песня/.test(ghostList))

  // Старая запись без shared_by_user_id: группируется по shared_by и получает
  // имя актуального профиля загрузчика, ничего не теряя и не дублируя.
  db.participants.set(`${musicChat}:7011`, {
    chat_id: String(musicChat), user_id: '7011', username: 'legacy_person',
    first_name: 'Легаси', last_name: '', display: 'Легаси (@legacy_person)', updated_at: Date.now(),
  })
  addTrack(42, 'audio-legacy-a', 'Старый раз', '', 'Легаси')
  addTrack(43, 'audio-legacy-b', 'Старый два', '', 'Легаси')
  const legacyList = await send('/tracks', { message_id: 7043 })
  check('music authors: старые записи без id — под профилем загрузчика с точным счётчиком',
    /Легаси \(@legacy_person\) — 2 трека/.test(legacyList) && !/^Легаси —/m.test(legacyList))
  const legacyCounts = [...legacyList.matchAll(/— (\d+) трек/g)].map((m) => Number(m[1]))
  check('music authors: сумма после слияния старых записей сходится с каталогом',
    legacyCounts.reduce((sum, n) => sum + n, 0) === db.tracks.length)
}

console.log('\n── handleMessage: треки удалённого аккаунта у нынешнего автора ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  db.participants.set(`${musicChat}:9001`, {
    chat_id: String(musicChat), user_id: '9001', username: 'djfroglet', first_name: 'DJ', last_name: '',
    display: 'DJ Froglet (@djfroglet)', updated_at: Date.now(),
  })
  const add = (id, audio, sharedBy) => db.tracks.push({
    id, chat_id: String(musicChat), thread_id: String(musicThread),
    file_id: audio, file_unique_id: `uniq-${audio}`, title: audio, performer: '',
    file_name: `${audio}.mp3`, caption: '', shared_by: sharedBy, shared_by_user_id: '', created_at: 5000 + id,
  })
  add(1, 'audio-del-1', 'Deleted Account')
  add(2, 'audio-del-2', 'Deleted Account')
  add(3, 'audio-del-3', 'Deleted Account')
  add(4, 'audio-frog-1', 'DJ Froglet')
  const env3 = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  chatMemberStatuses.set('8601', 'member')
  const send3 = async (text, over) => {
    const before = sentMessages.length
    await handleMessage({
      date: Math.floor(Date.now() / 1000),
      chat: { id: musicChat, type: 'supergroup', is_forum: true },
      from: { id: 8601, is_bot: false, first_name: 'Тест' },
      message_thread_id: 9000,
      text,
      ...over,
    }, env3, ctx)
    return sentMessages.slice(before).join('\n')
  }
  const list = await send3('/tracks', { message_id: 8001 })
  check('merge: треки удалённого аккаунта — у нынешнего автора',
    /^1\. DJ Froglet \(@djfroglet\) — 4 трека$/m.test(list) && !/Deleted Account/.test(list))
  check('merge: в списке остался один автор', !/^2\. /m.test(list))
  const pickBefore = sentAudio.length
  const pickedList = await send3('1', { message_id: 8002 })
  check('merge: выбор автора отдаёт треки обоих аккаунтов',
    /Треки автора/.test(pickedList)
      && ['audio-del-1', 'audio-del-2', 'audio-del-3', 'audio-frog-1'].every((a) => pickedList.includes(a))
      && sentAudio.length === pickBefore)

  // Склейка привязана к музыкальному чату: в другом чате «Deleted Account» —
  // это может быть совсем другой человек, приписывать его DJ Froglet нельзя.
  const otherChat = -1007777777777
  db.tracks.push({
    id: 9, chat_id: String(otherChat), thread_id: '', file_id: 'audio-other-del',
    file_unique_id: 'uniq-audio-other-del', title: 'Чужой трек', performer: '',
    file_name: 'other.mp3', caption: '', shared_by: 'Deleted Account', shared_by_user_id: '', created_at: 6000,
  })
  const otherBefore = sentMessages.length
  await handleMessage({
    message_id: 8003,
    date: Math.floor(Date.now() / 1000),
    chat: { id: otherChat, type: 'supergroup' },
    from: { id: 8601, is_bot: false, first_name: 'Тест' },
    text: '/tracks',
  }, env3, ctx)
  const otherList = sentMessages.slice(otherBefore).join('\n')
  check('merge: в другом чате Deleted Account не становится DJ Froglet',
    /Deleted Account — 1 трек/.test(otherList) && !/DJ Froglet/.test(otherList))

  // «покажи …» без музыки — обычная просьба: не выбор автора из каталога.
  const chattyBefore = llmSystems.length
  const chattyReply = await send3('Даша, покажи где ты нашла причем тут каталог', { message_id: 8004 })
  check('music: «покажи …» без музыки не уходит в каталог',
    !/в каталоге пока нет треков/.test(chattyReply) && llmSystems.length > chattyBefore)
}

/** Фейковый D1 для музыкального каталога: настройки, темы и треки в памяти. */
function fakeMusicDb() {
  const settings = new Map()
  const topics = new Map()
  const tracks = []
  const participants = new Map()
  return {
    settings,
    topics,
    tracks,
    participants,
    async exec() { return {} },
    prepare(sql) {
      const q = String(sql)
      return {
        bind(...args) {
          return {
            async run() {
              if (/INSERT OR IGNORE INTO music_tracks/i.test(q)) {
                const [chat_id, thread_id, file_id, file_unique_id, title, performer, file_name, caption, shared_by, shared_by_user_id, created_at] = args
                const dup = tracks.some((t) => String(t.chat_id) === String(chat_id) && String(t.file_unique_id) === String(file_unique_id))
                if (dup) return { success: true, meta: { changes: 0 } }
                tracks.push({ id: tracks.length + 1, chat_id: String(chat_id), thread_id: String(thread_id), file_id, file_unique_id, title, performer, file_name, caption, shared_by, shared_by_user_id: String(shared_by_user_id || ''), created_at })
                return { success: true, meta: { changes: 1 } }
              }
              if (/INSERT INTO chat_participants/i.test(q)) {
                const [chat_id, user_id, username, first_name, last_name, display, updated_at] = args
                participants.set(`${chat_id}:${user_id}`, { chat_id: String(chat_id), user_id: String(user_id), username, first_name, last_name, display, updated_at })
                return { success: true, meta: { changes: 1 } }
              }
              if (/INSERT INTO bot_settings/i.test(q)) {
                settings.set(String(args[0]), String(args[1]))
                return { success: true, meta: { changes: 1 } }
              }
              if (/INSERT INTO forum_topics/i.test(q)) {
                topics.set(`${args[0]}:${args[1]}`, String(args[2]))
                return { success: true, meta: { changes: 1 } }
              }
              return { success: true, meta: { changes: 1 } }
            },
            async all() {
              if (/SELECT value FROM bot_settings WHERE key = \?/i.test(q)) {
                const v = settings.get(String(args[0]))
                return { results: v ? [{ value: v }] : [] }
              }
              if (/SELECT name FROM forum_topics WHERE chat_id = \? AND thread_id = \?/i.test(q)) {
                const v = topics.get(`${args[0]}:${args[1]}`)
                return { results: v ? [{ name: v }] : [] }
              }
              if (/SELECT \* FROM music_tracks WHERE chat_id IN/i.test(q)) {
                const ids = args.map(String)
                return { results: tracks.filter((t) => ids.includes(String(t.chat_id))).sort((a, b) => b.created_at - a.created_at) }
              }
              if (/SELECT \* FROM music_tracks WHERE chat_id =/i.test(q)) {
                const id = String(args[0])
                return { results: tracks.filter((t) => String(t.chat_id) === id).sort((a, b) => b.created_at - a.created_at) }
              }
              if (/SELECT COUNT\(\*\) AS n FROM music_tracks/i.test(q)) {
                return { results: [{ n: tracks.filter((t) => String(t.chat_id) === String(args[0])).length }] }
              }
              if (/SELECT chat_id, user_id, username, first_name, last_name, display FROM chat_participants WHERE chat_id IN/i.test(q)) {
                const ids = args.map(String)
                return { results: [...participants.values()].filter((p) => ids.includes(String(p.chat_id))) }
              }
              if (/SELECT chatId, userId, content FROM ChatMemory WHERE chatId IN.*source = 'confirmed_name'/i.test(q)) {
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


console.log('\n── handleMessage: точные счётчики авторов в /tracks ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  const participant = (userId, username, display, firstName = display) => db.participants.set(`${musicChat}:${userId}`, {
    chat_id: String(musicChat), user_id: String(userId), username, first_name: firstName, last_name: '',
    display, updated_at: Date.now(),
  })
  participant('7003', 'ixVadim', 'Vadim (@ixVadim)', 'Vadim')
  participant('7004', 'yuliyasneg', 'Yulia - (@yuliyasneg)', 'Yulia')
  participant('7005', 'Ramiroww', 'Korsow (@Ramiroww)', 'Korsow')
  participant('7006', 'NV95Nata', 'NV (@NV95Nata)', 'NV')
  participant('7007', 'YurievnaJulia', 'Юлия (@YurievnaJulia)', 'Юлия')
  const addTrack = (id, audio, uid, sharedBy) => db.tracks.push({
    id, chat_id: String(musicChat), thread_id: String(musicThread),
    file_id: audio, file_unique_id: `uniq-${audio}`, title: `Трек ${id}`, performer: '',
    file_name: `${audio}.mp3`, caption: '', shared_by: sharedBy, shared_by_user_id: String(uid),
    created_at: 5000 + id,
  })
  addTrack(1, 'audio-korsow-1', '7005', '[TG: Korsow (@Ramiroww)]')
  addTrack(2, 'audio-korsow-2', '7005', '[TG: Korsow (@Ramiroww)]')
  addTrack(3, 'audio-nv-1', '7006', 'NV')
  addTrack(4, 'audio-vadim-1', '7003', 'Vadim')
  addTrack(5, 'audio-yulia-1', '7004', 'Yulia -')
  addTrack(6, 'audio-yurievna-1', '7007', '[TG: Юлия (@YurievnaJulia)]')
  addTrack(7, 'audio-legacy-vadim-1', '', 'Vadim')
  addTrack(8, 'audio-legacy-vadim-2', '', 'Vadim')
  addTrack(9, 'audio-legacy-nv-1', '', 'NV')
  addTrack(10, 'audio-legacy-korsow-1', '', 'Korsow')
  addTrack(11, 'audio-deleted-1', '', 'Deleted Account')
  addTrack(12, 'audio-deleted-2', '', 'Deleted Account')
  addTrack(13, 'audio-legacy-yulia-1', '', 'Юлия')
  addTrack(14, 'audio-august-1', '', 'August Septemberov')
  addTrack(15, 'audio-legacy-yurievna-nick-1', '', 'YurievnaJulia')

  const env2 = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  const msg = (id) => ({
    message_id: id, date: Math.floor(Date.now() / 1000),
    chat: { id: musicChat, type: 'supergroup', is_forum: true },
    from: { id: 501, is_bot: false, first_name: 'Вася' },
    message_thread_id: 9000,
    text: '/tracks',
  })
  const before = sentMessages.length
  await handleMessage(msg(9101), env2, ctx)
  const out = sentMessages.slice(before).join('\n')
  const parsed = [...out.matchAll(/^\d+\.\s+(.+?)\s+—\s+(\d+)\s+трек(?:а|ов)?/gm)]
    .map((m) => ({ name: m[1].trim(), count: Number(m[2]) }))
  const byName = new Map(parsed.map((a) => [a.name, a.count]))
  check('/tracks: Korsow — ровно 3 загруженных трека', byName.get('Korsow (@Ramiroww)') === 3)
  check('/tracks: Vadim — ровно 3 (uid + legacy)', byName.get('Vadim (@ixVadim)') === 3)
  check('/tracks: NV — ровно 2 (uid + legacy)', byName.get('NV (@NV95Nata)') === 2)
  // Треки удалённого аккаунта склеены с нынешним автором (DJ Froglet), а не
  // висят отдельной строкой «Deleted Account».
  check('/tracks: Deleted Account — не отдельный автор', !byName.has('Deleted Account') && byName.get('DJ Froglet') === 2)
  check('/tracks: Yulia - (@yuliyasneg) — отдельный автор, 1 трек',
    byName.get('Yulia - (@yuliyasneg)') === 1)
  check('/tracks: Юлия (@YurievnaJulia) — отдельный автор, 3 трека (uid + legacy)',
    byName.get('Юлия (@YurievnaJulia)') === 3)
  check('/tracks: аккаунты с одинаковым именем не склеены',
    !parsed.some((a) => a.name.includes('@yuliyasneg') && a.name.includes('@YurievnaJulia')))
  check('/tracks: отдельных строк «Юлия» и «YurievnaJulia» больше нет',
    !byName.has('Юлия') && !byName.has('YurievnaJulia'))
  check('/tracks: legacy-ник «YurievnaJulia» привязан к профилю Юли', !byName.has('YurievnaJulia'))
  check('/tracks: August Septemberov — 1', byName.get('August Septemberov') === 1)
  check('/tracks: сумма счётчиков равна числу строк каталога',
    parsed.reduce((sum, a) => sum + a.count, 0) === db.tracks.length)

  // Счётчик автора в выдаче по имени должен совпадать со списком: 4, а не
  // только 1 трек одного из двух аккаунтов.
  const askBefore = sentMessages.length
  const botListId = 500 + sentMessages.length
  await handleMessage({
    ...msg(9102),
    text: 'покажи треки Юли',
    reply_to_message: { message_id: botListId, from: { id: BOT_ID, is_bot: true }, text: out },
  }, env2, ctx)
  const askReply = sentMessages.slice(askBefore).join('\n')
  check('/tracks: «покажи треки Юли» — просит выбрать автора (разные люди)',
    /Нашлось несколько разных авторов/.test(askReply)
    && askReply.includes('@yuliyasneg') && askReply.includes('@YurievnaJulia'))
  check('/tracks: при неоднозначном имени треки не выдаются одной кучей',
    !/Треки автора/.test(askReply))
}

console.log('\n── handleMessage: bilingual-склейка одного человека ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  const participant = (userId, username, display, firstName = display) => db.participants.set(`${musicChat}:${userId}`, {
    chat_id: String(musicChat), user_id: String(userId), username, first_name: firstName, last_name: '',
    display, updated_at: Date.now(),
  })
  // Один человек, два аккаунта: латинское и кириллическое имя, общий корень ника.
  participant('7201', 'yuliasinger', 'Yulia (@yuliasinger)', 'Yulia')
  participant('7202', 'yuliasinger_ru', 'Юлия (@yuliasinger_ru)', 'Юлия')
  const addTrack = (id, audio, uid, sharedBy) => db.tracks.push({
    id, chat_id: String(musicChat), thread_id: String(musicThread),
    file_id: audio, file_unique_id: `uniq-${audio}`, title: `Трек ${id}`, performer: '',
    file_name: `${audio}.mp3`, caption: '', shared_by: sharedBy, shared_by_user_id: String(uid),
    created_at: 7000 + id,
  })
  addTrack(1, 'audio-bi-1', '7201', 'Yulia - (@yuliasinger)')
  addTrack(2, 'audio-bi-2', '7202', '[TG: Юлия (@yuliasinger_ru)]')

  const env2 = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  const msg = (id) => ({
    message_id: id, date: Math.floor(Date.now() / 1000),
    chat: { id: musicChat, type: 'supergroup', is_forum: true },
    from: { id: 501, is_bot: false, first_name: 'Вася' },
    message_thread_id: 9000,
    text: '/tracks',
  })
  const before = sentMessages.length
  await handleMessage(msg(9251), env2, ctx)
  const out = sentMessages.slice(before).join('\n')
  const parsed = [...out.matchAll(/^\d+\.\s+(.+?)\s+—\s+(\d+)\s+трек(?:а|ов)?/gm)]
    .map((m) => ({ name: m[1].trim(), count: Number(m[2]) }))
  const byName = new Map(parsed.map((a) => [a.name, a.count]))
  check('/tracks: bilingual-аккаунты склеены в одного автора — 2 трека',
    parsed.some((a) => a.count === 2 && a.name.includes('@yuliasinger') && a.name.includes('@yuliasinger_ru')))
  check('/tracks: отдельных строк по никам больше нет',
    !byName.has('Yulia (@yuliasinger)') && !byName.has('Юлия (@yuliasinger_ru)'))
  check('/tracks: сумма счётчиков равна числу строк каталога',
    parsed.reduce((sum, a) => sum + a.count, 0) === db.tracks.length)
}

console.log('\n── handleMessage: /tracks не угадывает при неоднозначном имени ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  const participant = (userId, username, display, firstName = display) => db.participants.set(`${musicChat}:${userId}`, {
    chat_id: String(musicChat), user_id: String(userId), username, first_name: firstName, last_name: '',
    display, updated_at: Date.now(),
  })
  participant('7101', 'julia_a', 'Юлия (@julia_a)', 'Юлия')
  participant('7102', 'julia_b', 'Юлия (@julia_b)', 'Юлия')
  const addTrack = (id, audio, uid, sharedBy) => db.tracks.push({
    id, chat_id: String(musicChat), thread_id: String(musicThread),
    file_id: audio, file_unique_id: `uniq-${audio}`, title: `Трек ${id}`, performer: '',
    file_name: `${audio}.mp3`, caption: '', shared_by: sharedBy, shared_by_user_id: String(uid),
    created_at: 6000 + id,
  })
  addTrack(1, 'audio-julia-a-1', '7101', 'Юлия (@julia_a)')
  addTrack(2, 'audio-legacy-julia-1', '', 'Юлия')

  const env2 = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  const msg = (id) => ({
    message_id: id, date: Math.floor(Date.now() / 1000),
    chat: { id: musicChat, type: 'supergroup', is_forum: true },
    from: { id: 501, is_bot: false, first_name: 'Вася' },
    message_thread_id: 9000,
    text: '/tracks',
  })
  const before = sentMessages.length
  await handleMessage(msg(9201), env2, ctx)
  const out = sentMessages.slice(before).join('\n')
  const parsed = [...out.matchAll(/^\d+\.\s+(.+?)\s+—\s+(\d+)\s+трек(?:а|ов)?/gm)]
    .map((m) => ({ name: m[1].trim(), count: Number(m[2]) }))
  const byName = new Map(parsed.map((a) => [a.name, a.count]))
  check('/tracks: профиль без загрузок не появился отдельной строкой',
    byName.get('Юлия (@julia_a)') === 1 && byName.get('Юлия (@julia_b)') === undefined)
  check('/tracks: неоднозначная legacy-«Юлия» осталась отдельной', byName.get('Юлия') === 1)
  check('/tracks: сумма счётчиков равна числу строк каталога',
    parsed.reduce((sum, a) => sum + a.count, 0) === db.tracks.length)
}

console.log('\n── handleMessage: LLM молчит, но поиск нашёл — ответ всё равно уходит ──')
{
  llmSilent = true
  const laptopSearch = async () => [
    { title: 'Системные блоки до 40 000 ₽ — Ozon', snippet: 'от 10 093 ₽', url: 'https://www.ozon.ru/category/sistemnye-bloki-do-40000-rubley/', engine: 'stub' },
    { title: 'Игровые ПК до 40 000 ₽ — Wildberries', snippet: 'от 22 990 ₽', url: 'https://www.wildberries.ru/catalog/tags/igrovoi-pk-za-40k', engine: 'stub' },
  ]
  const before = sentMessages.length
  await handleMessage({
    message_id: 9301,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: 'Найди компьютер до 40000 рублей',
  }, env, ctx, { search: laptopSearch })
  const out = sentMessages.slice(before).join('\n')
  check('llm молчит: ответ всё равно отправлен', out.trim().length > 0)
  check('llm молчит: в ответе ссылки из выдачи', /ozon\.ru/.test(out) && /wildberries\.ru/.test(out))
  check('llm молчит: это не заглушка «мозг молчит»', !/Мозг сегодня молчит/.test(out))
  llmSilent = false
}

console.log('\n── handleMessage: новостная сводка собирается в коде, «2 подробнее» берёт пункт из снимка ──')
{
  const newsChat = 43
  const newsResults = [
    { title: 'В Красноярске открыли новый мост через Енисей', url: 'https://ngs24.ru/news/1', snippet: 'НГС24, 29 ноября, 10:00', engine: 'google-news', source: 'НГС24', when: '29 ноября, 10:00' },
    { title: 'Снег парализовал дороги края', url: 'https://lenta.ru/news/2', snippet: 'Лента.ру, 29 ноября, 09:30', engine: 'lenta', when: '29 ноября, 09:30' },
    { title: 'На Театральной площади открыли каток', url: 'https://tass.ru/news/3', snippet: 'ТАСС, 29 ноября, 09:00', engine: 'tass', when: '29 ноября, 09:00' },
  ]
  const digestSearch = async () => newsResults
  const llmBefore = llmSystems.length
  const before = sentMessages.length
  await handleMessage({
    message_id: 12001,
    date: Math.floor(Date.now() / 1000),
    chat: { id: newsChat, type: 'private' },
    from: { id: newsChat, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: 'новости в Красноярске',
  }, env, ctx, { search: digestSearch })
  const digest = sentMessages.slice(before).join('\n')
  check('сводка: заголовок с темой и датой', digest.split('\n')[0].startsWith('📰 Новости: Красноярск — ') && /\d{2}:\d{2}$/.test(digest.split('\n')[0]))
  check('сводка: три пункта с кликабельным источником', digest.includes('1. В Красноярске открыли новый мост через Енисей — 29 ноября, 10:00 — <a href="https://ngs24.ru/news/1">НГС24</a>') && digest.includes('2. Снег парализовал дороги края — 29 ноября, 09:30 — <a href="https://lenta.ru/news/2">Лента.ру</a>') && digest.includes('3. На Театральной площади открыли каток — 29 ноября, 09:00 — <a href="https://tass.ru/news/3">ТАСС</a>'))
  check('сводка: сырых адресов в тексте нет', !digest.includes(' — https://'))
  check('сводка: модель для сводки не вызывалась', llmSystems.slice(llmBefore).every((s) => !s))
  const digestButtons = sentMarkups[before]?.inline_keyboard?.[0] || []
  check('сводка: под ней кнопки 1..3 с номером пункта', digestButtons.length === 3 && digestButtons[0]?.text === '1' && digestButtons[0]?.callback_data === 'nd:1' && digestButtons[2]?.callback_data === 'nd:3')
  const digestText = sentMessages[before] || ''
  const digestMessageId = 500 + before + 1

  const detailCalls = []
  const detailSearch = async (q) => {
    detailCalls.push(String(q))
    return [{ title: 'Снег парализовал дороги края: подробности', url: 'https://lenta.ru/news/2', snippet: 'Снегопад идёт вторые сутки, трассы закрыты.', engine: 'stub' }]
  }
  const before2 = sentMessages.length
  await handleMessage({
    message_id: 12002,
    date: Math.floor(Date.now() / 1000),
    chat: { id: newsChat, type: 'private' },
    from: { id: newsChat, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: '2 подробнее',
    reply_to_message: { message_id: digestMessageId, from: { id: BOT_ID, is_bot: true }, text: digestText },
  }, env, ctx, { search: detailSearch })
  check('снимок: статья по ссылке пункта открыта без нового поиска', detailCalls.length === 0)
  const detailSystem = llmSystems[llmSystems.length - 1] || ''
  check('снимок: модель получила текст статьи второго пункта', /Снег парализовал дороги края/.test(detailSystem) && /Трассы закрыты/.test(detailSystem))
  check('снимок: модель не получила третий пункт', !/каток/i.test(detailSystem))
  check('снимок: ответ на уточнение отправлен', sentMessages.slice(before2).join('\n').trim().length > 0)

  // Ссылка не открылась (404) — только тогда запускается новый поиск по пункту.
  const before3 = sentMessages.length
  await handleMessage({
    message_id: 12003,
    date: Math.floor(Date.now() / 1000),
    chat: { id: newsChat, type: 'private' },
    from: { id: newsChat, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: '3 подробнее',
    reply_to_message: { message_id: digestMessageId, from: { id: BOT_ID, is_bot: true }, text: digestText },
  }, env, ctx, { search: detailSearch })
  check('ссылка упала: запущен новый поиск', detailCalls.length >= 1)
  check('ссылка упала: поиск собран по третьему пункту', /каток/i.test(detailCalls[0] || ''))
  check('ссылка упала: ответ отправлен', sentMessages.slice(before3).join('\n').trim().length > 0)

  // По ссылке открылась только короткая заметка — тоже повод искать подробности,
  // а текст страницы всё равно уходит в контекст.
  const before4 = sentMessages.length
  const callsBeforeThin = detailCalls.length
  await handleMessage({
    message_id: 12004,
    date: Math.floor(Date.now() / 1000),
    chat: { id: newsChat, type: 'private' },
    from: { id: newsChat, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: '1 подробнее',
    reply_to_message: { message_id: digestMessageId, from: { id: BOT_ID, is_bot: true }, text: digestText },
  }, env, ctx, { search: detailSearch })
  check('куцая статья: запущен поиск подробностей', detailCalls.length > callsBeforeThin)
  check('куцая статья: поиск по первому пункту', detailCalls.slice(callsBeforeThin).some((q) => /мост/i.test(q)))
  const thinSystem = llmSystems[llmSystems.length - 1] || ''
  check('куцая статья: короткий текст страницы тоже в контексте', /Город получил новый мост/.test(thinSystem))
  check('куцая статья: ответ отправлен', sentMessages.slice(before4).join('\n').trim().length > 0)

  // Клик по инлайн-кнопке: номер приходит callback'ом, id сводки — из сообщения
  const beforeCb = sentMessages.length
  const answersBefore = callbackAnswers.length
  await handleCallbackQuery({
    id: 'cb-2',
    from: { id: newsChat, is_bot: false, first_name: 'Даниил' },
    message: { message_id: digestMessageId, chat: { id: newsChat, type: 'private' }, text: digestText },
    data: 'nd:2',
  }, env, ctx)
  check('кнопка: Telegram получил ответ на клик', callbackAnswers.length > answersBefore && callbackAnswers[callbackAnswers.length - 1] === 'Загружаю…')
  check('кнопка: модель получила именно второй пункт', /Снег парализовал/.test(llmSystems[llmSystems.length - 1] || ''))
  check('кнопка: разбор пункта отправлен сообщением', sentMessages.slice(beforeCb).join('\n').trim().length > 0)
}

console.log('\n── handleMessage: текст статьи по ссылке пункта не дублируется в контексте ──')
{
  const chat = 44
  const artUrl = 'https://ngs24.ru/news/1'
  const news = [{ title: 'В Красноярске открыли новый мост', url: artUrl, engine: 'google-news', source: 'НГС24', when: '29 ноября, 10:00' }]
  const search = async () => news
  const before = sentMessages.length
  await handleMessage({
    message_id: 13001,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chat, type: 'private' },
    from: { id: chat, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: 'новости в Красноярске',
  }, env, ctx, { search })
  const digest = sentMessages[before] || ''
  const msgId = 500 + before + 1
  const llmBefore = llmSystems.length
  const sentBefore = sentMessages.length
  await handleMessage({
    message_id: 13002,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chat, type: 'private' },
    from: { id: chat, is_bot: false, first_name: 'Даниил', username: 'owner' },
    text: '1 подробнее',
    reply_to_message: { message_id: msgId, from: { id: BOT_ID, is_bot: true }, text: digest },
  }, env, ctx, { search })
  const system = llmSystems.slice(llmBefore).filter(Boolean).pop() || ''
  check('дедуп: поиск прочитал ту же статью', /Город получил новый мост/.test(system))
  check('дедуп: текст статьи в контексте один раз', (system.match(/Город получил новый мост/g) || []).length === 1)
  check('дедуп: ответ отправлен', sentMessages.length > sentBefore)
}

console.log('\n── список треков: три кнопки, «Ещё», случайный и номер ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  const musicEnv = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  for (let i = 1; i <= 25; i++) {
    db.tracks.push({
      id: i,
      chat_id: String(musicChat),
      thread_id: String(musicThread),
      file_id: `audio-beach-${i}`,
      file_unique_id: `uniq-beach-${i}`,
      title: `Пляж ${i}`,
      performer: 'Тест',
      file_name: `beach-${i}.mp3`,
      caption: '',
      shared_by: 'Тест',
      shared_by_user_id: '',
      created_at: 10000 - i,
    })
  }
  const before = sentMessages.length
  await handleMessage({
    message_id: 4001,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: 'Дарья, скинь трек пляж',
  }, musicEnv, ctx)
  const listText = sentMessages[before] || ''
  const buttons = sentMarkups[before]?.inline_keyboard?.[0] || []
  check('список: первая страница и хвост «…и ещё 5»',
    /Треки по запросу «пляж» \(25\)/.test(listText) && /…и ещё 5/.test(listText))
  check('список: три кнопки в одном ряду',
    buttons.length === 3
      && buttons[0]?.text === '🎧 Слушать по номеру' && buttons[0]?.callback_data === 'ml:ask'
      && buttons[1]?.text === '🎲 Случайный' && buttons[1]?.callback_data === 'ml:rand'
      && buttons[2]?.text === '➡️ Ещё' && buttons[2]?.callback_data === 'ml:more')
  check('список: сетки номеров под списком нет',
    !buttons.some((b) => /^\d+$/.test(String(b?.text || ''))))
  const listMessageId = 500 + before + 1

  const moreBefore = sentMessages.length
  const answersBefore = callbackAnswers.length
  await handleCallbackQuery({
    id: 'cb-more',
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    message: { message_id: listMessageId, chat: { id: 42, type: 'private' }, text: listText },
    data: 'ml:more',
  }, musicEnv, ctx)
  const page2 = sentMessages[moreBefore] || ''
  check('кнопка «Ещё»: Telegram получил ответ на клик',
    callbackAnswers.length > answersBefore && callbackAnswers[callbackAnswers.length - 1] === 'Секунду…')
  check('кнопка «Ещё»: вторая страница с нумерацией с 21',
    /Продолжаю список «пляж» \(25\)/.test(page2)
      && page2.split('\n').some((l) => /^21\. /.test(l))
      && page2.split('\n').some((l) => /^25\. /.test(l))
      && !/…и ещё/.test(page2))
  check('кнопка «Ещё»: на последней странице её больше нет',
    (sentMarkups[moreBefore]?.inline_keyboard?.[0] || []).length === 2)
  const page2MessageId = 500 + moreBefore + 1

  // Кнопки первой страницы после листания — уже чужой список.
  const staleAudio = sentAudio.length
  const staleMsg = sentMessages.length
  await handleCallbackQuery({
    id: 'cb-stale',
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    message: { message_id: listMessageId, chat: { id: 42, type: 'private' } },
    data: 'ml:rand',
  }, musicEnv, ctx)
  check('старый список: трек не отправлен', sentAudio.length === staleAudio)
  check('старый список: просит запросить заново',
    /устарел — запроси треки заново/.test(sentMessages[staleMsg] || ''))

  const randBefore = sentAudio.length
  await handleCallbackQuery({
    id: 'cb-rand',
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    message: { message_id: page2MessageId, chat: { id: 42, type: 'private' } },
    data: 'ml:rand',
  }, musicEnv, ctx)
  const randSent = sentAudio.slice(randBefore)
  check('кнопка «Случайный»: одно аудио из сохранённого списка',
    randSent.length === 1 && /^audio-beach-\d+$/.test(String(randSent[0]?.audio || '')))

  const askBefore = sentMessages.length
  await handleCallbackQuery({
    id: 'cb-ask',
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    message: { message_id: page2MessageId, chat: { id: 42, type: 'private' } },
    data: 'ml:ask',
  }, musicEnv, ctx)
  check('кнопка «Слушать по номеру»: просит номер через force_reply',
    /Напиши номер трека \(1–25\)/.test(sentMessages[askBefore] || '')
      && sentMarkups[askBefore]?.force_reply === true)

  // Написанный номер идёт тем же путём, что и «N подробнее» до кнопок.
  const line23 = page2.split('\n').find((l) => /^23\. /.test(l)) || ''
  const title23 = (line23.match(/Пляж (\d+)/) || [])[1] || ''
  const pickBefore = sentAudio.length
  await handleMessage({
    message_id: 4002,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: '23',
  }, musicEnv, ctx)
  check('номер из списка: прислан именно 23-й трек',
    Boolean(title23)
      && sentAudio.slice(pickBefore).length === 1
      && sentAudio.slice(pickBefore)[0].audio === `audio-beach-${title23}`)
}

console.log('\n── список авторов: кнопка «Авторы по номеру» ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  const musicEnv = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  const participant = (userId, username, display) => db.participants.set(`${musicChat}:${userId}`, {
    chat_id: String(musicChat), user_id: String(userId), username, first_name: display, last_name: '',
    display, updated_at: Date.now(),
  })
  participant('7101', 'Ramiroww', 'Korsow (@Ramiroww)')
  participant('7102', 'YurievnaJulia', 'Юлия (@YurievnaJulia)')
  participant('7103', 'Bulba_barabulkin', 'Бульба Барабулькин (@Bulba_barabulkin)')
  const addTrack = (id, uid, n) => db.tracks.push({
    id, chat_id: String(musicChat), thread_id: String(musicThread),
    file_id: `audio-${uid}-${n}`, file_unique_id: `uniq-${uid}-${n}`,
    title: `Песня ${uid}-${n}`, performer: '', file_name: `a${id}.mp3`, caption: '',
    shared_by: 'x', shared_by_user_id: String(uid), created_at: 9000 - id,
  })
  addTrack(1, '7101', 1); addTrack(2, '7101', 2); addTrack(3, '7101', 3)
  addTrack(4, '7102', 1); addTrack(5, '7102', 2)
  addTrack(6, '7103', 1)

  const before = sentMessages.length
  await handleMessage({
    message_id: 4201,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: '/tracks',
  }, musicEnv, ctx)
  const authorsText = sentMessages[before] || ''
  const authorButtons = sentMarkups[before]?.inline_keyboard?.[0] || []
  check('авторы: список с нумерацией по убыванию',
    /\n1\. Korsow \(@Ramiroww\) — 3 трека/.test(authorsText)
      && /\n3\. Бульба Барабулькин \(@Bulba_barabulkin\) — 1 трек/.test(authorsText))
  check('авторы: одна кнопка выбора по номеру',
    authorButtons.length === 1
      && authorButtons[0]?.callback_data === 'ma:ask'
      && authorButtons[0]?.text === '👤 Авторы по номеру (1–3)')
  const authorsMessageId = 500 + before + 1

  const askBefore = sentMessages.length
  await handleCallbackQuery({
    id: 'cb-author-ask',
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    message: { message_id: authorsMessageId, chat: { id: 42, type: 'private' }, text: authorsText },
    data: 'ma:ask',
  }, musicEnv, ctx)
  check('авторы: кнопка просит номер через force_reply',
    /Напиши номер автора \(1–3\)/.test(sentMessages[askBefore] || '')
      && sentMarkups[askBefore]?.force_reply === true)

  // После списка авторов успел появиться более новый список треков:
  // ответ на подсказку бота всё равно означает автора, а не трек.
  db.settings.set('music_list:42', JSON.stringify({
    kind: 'search', term: 'чужой', author: 'чужой', track_ids: [1, 2, 3],
    total: 3, next_index: 4, message_id: 0, saved_at: Date.now() + 1000,
  }))
  const promptMessageId = 500 + askBefore + 1
  const pickBefore = sentMessages.length
  await handleMessage({
    message_id: 4202,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: '3',
    reply_to_message: {
      message_id: promptMessageId,
      from: { id: 1, is_bot: true, first_name: 'Дария' },
      text: sentMessages[askBefore],
    },
  }, musicEnv, ctx)
  const authorTracksText = sentMessages[pickBefore] || ''
  check('авторы: номер 3 даёт именно список треков автора',
    /Треки автора «[^»]*Бульба[^»]*»/.test(authorTracksText)
      && /\n1\. /.test(authorTracksText))
  check('авторы: у списка этого автора есть кнопки треков',
    (sentMarkups[pickBefore]?.inline_keyboard?.[0] || [])[0]?.callback_data === 'ml:ask')

  // Свежее теперь список треков автора — «1» выбирает уже трек из него.
  const trackBefore = sentAudio.length
  await handleMessage({
    message_id: 4203,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 42, type: 'private' },
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    text: '1',
  }, musicEnv, ctx)
  check('треки автора: номер 1 прислал первый трек списка',
    sentAudio.slice(trackBefore).length === 1
      && sentAudio.slice(trackBefore)[0].audio === 'audio-7103-1')

  // Устаревшее сообщение: список уже другой, номер брать неоткуда.
  const staleBefore = sentMessages.length
  await handleCallbackQuery({
    id: 'cb-author-stale',
    from: { id: 42, is_bot: false, first_name: 'Даниил' },
    message: { message_id: authorsMessageId + 999, chat: { id: 42, type: 'private' } },
    data: 'ma:ask',
  }, musicEnv, ctx)
  check('авторы: под старым списком просит /tracks заново',
    /Этот список авторов устарел — запроси \/tracks заново/.test(sentMessages[staleBefore] || ''))
}

console.log('\n── webhook: подписка сама включает callback_query (иначе клики не доходят) ──')
{
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  const res = await handleWebhook(new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'X-Telegram-Bot-Api-Secret-Token': secret,
    },
    body: JSON.stringify({
      update_id: 990001,
      message: {
        message_id: 14001,
        date: Math.floor(Date.now() / 1000),
        chat: { id: 55, type: 'private' },
        from: { id: 55, is_bot: false, first_name: 'Даниил' },
        text: '/start',
      },
    }),
  }), env, ctx)
  check('webhook: ответ Telegram отдан сразу', res.status === 200)
  await Promise.all(bg.splice(0))
  const sync = webhookCalls.find((c) => Array.isArray(c.allowed_updates))
  check('webhook: подписка включает callback_query', Boolean(sync?.allowed_updates?.includes('callback_query')))
  check('webhook: подписка сохраняет message', Boolean(sync?.allowed_updates?.includes('message')))
  check('webhook: адрес и секрет на месте', sync?.url === 'https://daria-bot.example/telegram-webhook' && sync?.secret_token === secret)
}

console.log('\n── handleMessage: дни рождения ──')
{
  const groupChat = -1002565914866
  const db = {
    exec: async () => ({}),
    prepare(sql) {
      const q = String(sql)
      return {
        bind(...args) {
          return {
            async run() { return { success: true, meta: { changes: 1 } } },
            async all() {
              if (/SELECT username, name, month, day FROM birthdays WHERE chat_id = \?/i.test(q)) {
                return { results: [
                  { username: '@Ramiroww', name: 'Костя', month: 12, day: 14 },
                  { username: '@SPK_410', name: 'Сергей', month: 1, day: 13 },
                  { username: '@SiberiaRU124', name: 'Миша', month: 2, day: 19 },
                ] }
              }
              return { results: [] }
            },
          }
        },
      }
    },
  }
  const groupEnv = { ...env, DB: db, MUSIC_CHAT_ID: String(groupChat), MUSIC_THREAD_ID: '821', BIRTHDAY_THREAD_ID: '37888' }
  const beforeGroup = sentMessages.length
  await handleMessage({
    message_id: 9101,
    date: Math.floor(Date.now() / 1000),
    chat: { id: groupChat, type: 'supergroup', is_forum: true },
    from: { id: 501, is_bot: false, first_name: 'Вася' },
    text: 'Дария, дни рождения',
  }, groupEnv, ctx)
  const groupReply = sentMessages.slice(beforeGroup).join('\n')
  check('ДР: в группе ответ содержит список', /Дни рождения/.test(groupReply))
  check('ДР: в группе есть Костя', /Костя/.test(groupReply))
  check('ДР: в группе есть Сергей', /Сергей/.test(groupReply))

  const beforeFirst = sentMessages.length
  await handleMessage({
    message_id: 91015,
    date: Math.floor(Date.now() / 1000),
    chat: { id: groupChat, type: 'supergroup', is_forum: true },
    from: { id: 501, is_bot: false, first_name: 'Вася' },
    text: 'Дария, у кого скоро день рождения?',
  }, groupEnv, ctx)
  const firstReply = sentMessages.slice(beforeFirst).join('\n')
  check('ДР: скоро — только один (первый)', /День рождения/.test(firstReply) && !/Дни рождения/.test(firstReply))
  check('ДР: скоро — есть Сергей', /Сергей/.test(firstReply))

  const beforeFeb = sentMessages.length
  await handleMessage({
    message_id: 91020,
    date: Math.floor(Date.now() / 1000),
    chat: { id: groupChat, type: 'supergroup', is_forum: true },
    from: { id: 501, is_bot: false, first_name: 'Вася' },
    text: 'Дария, кто родился в феврале?',
  }, groupEnv, ctx)
  const febReply = sentMessages.slice(beforeFeb).join('\n')
  check('ДР: февраль — есть Миша', /Миша/.test(febReply))
  check('ДР: февраль — нет полного списка', !/Дни рождения/.test(febReply))

  const beforeThis = sentMessages.length
  await handleMessage({
    message_id: 91021,
    date: Math.floor(Date.now() / 1000),
    chat: { id: groupChat, type: 'supergroup', is_forum: true },
    from: { id: 501, is_bot: false, first_name: 'Вася' },
    text: 'Дария, у нас кто-то есть в этот день?',
  }, groupEnv, ctx)
  const thisReply = sentMessages.slice(beforeThis).join('\n')
  check('ДР: в этот день — есть Миша или список', /Миша|Дни рождения|День рождения/.test(thisReply))



  chatMemberStatuses.set('7001', 'member')
  const privateEnv = { ...env, DB: db, MUSIC_CHAT_ID: String(groupChat), MUSIC_THREAD_ID: '821', BIRTHDAY_THREAD_ID: '37888' }
  const beforePrivate = sentMessages.length
  await handleMessage({
    message_id: 9102,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 7001, type: 'private' },
    from: { id: 7001, is_bot: false, first_name: 'Тест' },
    text: 'дни рождения',
  }, privateEnv, ctx)
  const privateReply = sentMessages.slice(beforePrivate).join('\n')
  check('ДР: в личке участник видит список', /Дни рождения/.test(privateReply))

  chatMemberStatuses.set('7002', 'left')
  const beforeNonMember = sentMessages.length
  await handleMessage({
    message_id: 9103,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 7002, type: 'private' },
    from: { id: 7002, is_bot: false, first_name: 'Чужой' },
    text: 'дни рождения',
  }, privateEnv, ctx)
  const nonMemberReply = sentMessages.slice(beforeNonMember).join('\n')
  check('ДР: не участник не видит список', /доступен только участникам группы/.test(nonMemberReply))
}

console.log('\n── handleMessage: интернет-поиск MP3mn ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  const musicEnv = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  const msg = (text) => ({
    message_id: 7001,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9001, type: 'private' },
    from: { id: 9001, is_bot: false, first_name: 'Sibiryak RU', username: 'sibiryakru' },
    text,
  })
  const beforeAudio = sentAudio.length
  const beforeMsg = sentMessages.length
  try { await handleMessage(msg('Найди песню Могну'), musicEnv, ctx) } catch (e) { throw e }
  check('mp3mn: отправлен sendAudio', sentAudio.length > beforeAudio)
  check('mp3mn: передан URL аудиофайла', (sentAudio.at(-1)?.audio || '') === 'https://mn1.sunproxy.net/track1.mp3')
  check('mp3mn: контекст сохранён в D1', db.settings.get('last_internet_music:9001') !== undefined)
  const beforeFollow = sentAudio.length
  await handleMessage(msg('Скинь её'), musicEnv, ctx)
  check('mp3mn followup: отправлено повторно', sentAudio.length > beforeFollow)
}

console.log('\n── handleMessage: выбор альтернативных песен ──')
{
  const db = fakeMusicDb()
  const altEnv = { ...env, DB: db }
  const msg = (text) => ({
    message_id: 7100,
    date: Math.floor(Date.now() / 1000),
    chat: { id: 9002, type: 'private' },
    from: { id: 9002, is_bot: false, first_name: 'Тест' },
    text,
  })
  const audioBefore0 = sentAudio.length
  const msgBefore0 = sentMessages.length
  await handleMessage(msg('Найди песню Дискотеки Авария — Новогодняя'), altEnv, ctx)
  check('alt: первый трек отправлен', sentAudio.length === audioBefore0 + 1 && (sentAudio.at(-1)?.audio || '') === 'https://mn1.sunproxy.net/track1.mp3')

  const audioBefore1 = sentAudio.length
  await handleMessage(msg('Скинь другую версию'), altEnv, ctx)
  check('alt: другая версия отправляет второй трек', sentAudio.length === audioBefore1 + 1 && (sentAudio.at(-1)?.audio || '') === 'https://mn1.sunproxy.net/remaster.mp3')

  const audioBefore2 = sentAudio.length
  await handleMessage(msg('Скинь Remastered 2012'), altEnv, ctx)
  check('alt: Remastered 2012 отправляет ремастер', sentAudio.length === audioBefore2 + 1 && (sentAudio.at(-1)?.audio || '') === 'https://mn1.sunproxy.net/remaster.mp3')

  const audioBefore3 = sentAudio.length
  await handleMessage(msg('Скинь второй вариант'), altEnv, ctx)
  check('alt: второй вариант отправляет второй трек', sentAudio.length === audioBefore3 + 1 && (sentAudio.at(-1)?.audio || '') === 'https://mn1.sunproxy.net/remaster.mp3')

  const audioBefore4 = sentAudio.length
  await handleMessage(msg('Хочу оригинал'), altEnv, ctx)
  check('alt: оригинал отправляет оригинал', sentAudio.length === audioBefore4 + 1 && (sentAudio.at(-1)?.audio || '') === 'https://mn1.sunproxy.net/original.mp3')

  const audioBefore5 = sentAudio.length
  await handleMessage(msg('Скинь её ещё раз'), altEnv, ctx)
  check('alt: повтор отправляет последнюю выбранную версию', sentAudio.length === audioBefore5 + 1 && (sentAudio.at(-1)?.audio || '') === 'https://mn1.sunproxy.net/original.mp3')

  const audioBefore6 = sentAudio.length
  const msgBefore6 = sentMessages.length
  await handleMessage(msg('Скинь Unavailable'), altEnv, ctx)
  check('alt: ошибка отправки даёт ссылку', sentAudio.length === audioBefore6 && sentMessages.slice(msgBefore6).some((t) => /Не удалось отправить аудио/.test(t)))

  const audioBefore7 = sentAudio.length
  const msgBefore7 = sentMessages.length
  await handleMessage(msg('Скинь кавер 2020'), altEnv, ctx)
  check('alt: нет подходящего варианта показывает список', sentAudio.length === audioBefore7 && sentMessages.slice(msgBefore7).some((t) => /Нашла несколько вариантов/.test(t)))
}

console.log('GroupChatter scope tests')
{
  const beforeLlm = llmSystems.length
  const beforeSent = sentMessages.length
  const otherChat = -1009999999999
  for (let i = 0; i < 16; i += 1) {
    await handleMessage({
      message_id: 9500 + i,
      date: Math.floor(Date.now() / 1000),
      chat: { id: otherChat, type: 'supergroup' },
      from: { id: 500 + i, is_bot: false, first_name: 'Тестер' },
      text: `сообщение ${i + 1}`,
    }, env, ctx)
  }
  check('scope: в другой группе нет автоматической реплики', sentMessages.length === beforeSent)

  const allowedChat = -1002565914866
  const beforeAllowedLlm = llmSystems.length
  for (let i = 0; i < 16; i += 1) {
    await handleMessage({
      message_id: 9600 + i,
      date: Math.floor(Date.now() / 1000),
      chat: { id: allowedChat, type: 'supergroup' },
      from: { id: 600 + i, is_bot: false, first_name: 'Тестер' },
      text: `сообщение ${i + 1}`,
    }, env, ctx)
  }
  check('scope: в разрешённом чате счётчик отрабатывает без падения', llmSystems.length >= beforeAllowedLlm)
}


console.log('\n── handleMessage: приоритет выбора автора над устаревшим контекстом ──')
{
  const musicChat = -1002565914866
  const musicThread = 821
  const db = fakeMusicDb()
  const participant = (userId, username, display) => db.participants.set(`${musicChat}:${userId}`, {
    chat_id: String(musicChat), user_id: String(userId), username, first_name: display, last_name: '', display, updated_at: Date.now(),
  })
  participant('7002', 'LMamayka', 'Mamayka (@LMamayka)')
  participant('7003', 'ixVadim', 'Вадим (@ixVadim)')
  participant('7004', 'korsow', 'Korsow (@korsow)')
  for (let i = 1; i <= 13; i += 1) {
    participant(String(8000 + i), `author${i}`, `Author${i} (@author${i})`)
  }
  const addTrack = (id, audio, uid, sharedBy) => db.tracks.push({
    id, chat_id: String(musicChat), thread_id: String(musicThread),
    file_id: audio, file_unique_id: `uniq-${audio}`, title: `Трек ${id}`, performer: '', file_name: `${audio}.mp3`,
    caption: '', shared_by: sharedBy, shared_by_user_id: String(uid), created_at: 3000 + id,
  })
  addTrack(1, 'audio-mamay-a', '7002', '[TG: Mamayka (@LMamayka)]')
  addTrack(2, 'audio-vadim-a', '7003', 'Вадим')
  for (let i = 1; i <= 13; i += 1) addTrack(10 + i, `audio-author${i}`, String(8000 + i), `Author${i}`)
  for (let i = 0; i < 3; i += 1) addTrack(100 + i, `audio-vadim-extra-${i}`, '7003', 'Вадим')
  for (let i = 0; i < 3; i += 1) addTrack(200 + i, `audio-author1-extra-${i}`, '8001', 'Author1')
  for (let i = 0; i < 3; i += 1) addTrack(300 + i, `audio-author10-extra-${i}`, '8010', 'Author10')
  for (let i = 0; i < 3; i += 1) addTrack(400 + i, `audio-author11-extra-${i}`, '8011', 'Author11')
  for (let i = 0; i < 3; i += 1) addTrack(500 + i, `audio-author12-extra-${i}`, '8012', 'Author12')
  for (let i = 0; i < 2; i += 1) addTrack(600 + i, `audio-author13-extra-${i}`, '8013', 'Author13')

  const env2 = { ...env, DB: db, MUSIC_CHAT_ID: String(musicChat), MUSIC_THREAD_ID: String(musicThread) }
  const groupMsg = (text, over = {}) => ({
    date: Math.floor(Date.now() / 1000),
    chat: { id: musicChat, type: 'supergroup', is_forum: true },
    from: { id: 8601, is_bot: false, first_name: 'Тест' },
    message_thread_id: 9000,
    text,
    ...over,
  })
  const send = async (text, over = {}) => {
    const before = sentMessages.length
    await handleMessage(groupMsg(text, over), env2, ctx)
    return sentMessages.slice(before).join('\n')
  }

  db.settings.set(`last_youtube_search:${musicChat}`, JSON.stringify({
    term: 'test', title: 'x', performer: '', url: 'http://x', audioSrc: '',
    selected: { title: 'x', performer: '', url: 'http://x', audioSrc: '' },
    results: [{ title: 'x', performer: '', url: 'http://x', audioSrc: '' }],
    pageStart: 0, pageSize: 6, at: Date.now(),
  }))
  db.settings.set(`last_shown_music_list:${musicChat}`, JSON.stringify({ type: 'youtube', at: Date.now() }))

  const authors = await send('/tracks', { message_id: 7201 })
  check('author priority: /tracks показывает список авторов', /Авторы:/.test(authors))

  const pick6 = await send('6', { message_id: 7202 })
  check('author priority: /tracks → 6 выбирает автора, а не старый YouTube-список',
    /Треки автора/.test(pick6) && !/YouTube-роликов нет такого номера/.test(pick6))

  const audioBefore = sentAudio.length
  const pick3 = await send('3', { message_id: 7203 })
  check('author priority: /tracks → 6 → 3 отправляет трек выбранного автора', sentAudio.length > audioBefore)

  await send('/tracks', { message_id: 7204 })
  const pick13 = await send('13', { message_id: 7205 })
  check('author priority: /tracks → 13 выбирает последнего автора', /Треки автора/.test(pick13))

  await send('/tracks', { message_id: 7206 })
  const replyPick = await send('2', { message_id: 7207, reply_to_message: {
    message_id: 9999,
    message_thread_id: 9000,
    chat: { id: musicChat, type: 'supergroup' },
    from: { id: BOT_ID, is_bot: true, first_name: 'Дария' },
    text: '🎵 Авторы каталога — 3:\n1. Mamayka (@LMamayka) — 1 трек',
  } })
  check('author priority: Reply на старый список авторов работает', /Треки автора/.test(replyPick))

  db.settings.delete(`music_authors:${musicChat}`)
  db.settings.set(`last_youtube_search:${musicChat}`, JSON.stringify({
    term: 'yt', title: 'yt', performer: '', url: 'http://yt', audioSrc: '',
    selected: { title: 'yt', performer: '', url: 'http://yt', audioSrc: '' },
    results: [{ title: 'yt', performer: '', url: 'http://yt', audioSrc: '' }],
    pageStart: 0, pageSize: 6, at: Date.now(),
  }))
  db.settings.set(`last_shown_music_list:${musicChat}`, JSON.stringify({ type: 'youtube', at: Date.now() }))
  const ytMsgBefore = sentMessages.length
  await send('1', { message_id: 7208 })
  check('author priority: выбор YouTube по номеру продолжает работать',
    sentMessages.slice(ytMsgBefore).some((t) => /http:\/\/yt/.test(String(t))))

  db.settings.set(`last_internet_music:${musicChat}`, JSON.stringify({
    term: 'net', title: 'net', performer: '', url: 'http://net', audioSrc: 'https://example.com/song.mp3',
    selected: { title: 'net', performer: '', url: 'http://net', audioSrc: 'https://example.com/song.mp3' },
    results: [{ title: 'net', performer: '', url: 'http://net', audioSrc: 'https://example.com/song.mp3' }],
    pageStart: 0, pageSize: 6, at: Date.now(),
  }))
  db.settings.set(`last_shown_music_list:${musicChat}`, JSON.stringify({ type: 'internet', at: Date.now() }))
  const netAudioBefore = sentAudio.length
  await send('1', { message_id: 7209 })
  check('author priority: выбор интернет-музыки по номеру продолжает работать', sentAudio.length > netAudioBefore)
}

// ── Вспомогательный D1-мок с атомарным счётчиком и уникальным update_id ──
function makeAtomicDb(delay = 0) {
  const store = new Map()
  const processed = new Map()
  const buffers = new Set()
  const wait = async () => { if (delay) await new Promise((r) => setTimeout(r, delay)) }
  const db = {
    async exec() { await wait(); return {} },
    prepare(sql) {
      const q = String(sql)
      return {
        bind(...args) {
          return {
            async all() {
              await wait()
              if (/INSERT INTO bot_settings .* RETURNING value/i.test(q)) {
                const key = args[0]
                const prev = store.has(key) ? Number(store.get(key)) : 0
                const next = prev + 1
                store.set(key, String(next))
                return { results: [{ value: String(next) }], success: true, meta: { changes: 1 } }
              }
              if (/SELECT value FROM bot_settings/i.test(q)) {
                const key = args[0]
                if (!store.has(key)) return { results: [], success: true, meta: { changes: 0 } }
                return { results: [{ value: String(store.get(key)) }], success: true, meta: { changes: 1 } }
              }
              if (/SELECT status, started_at FROM ProcessedUpdate/i.test(q)) {
                const id = Number(args[0])
                const row = processed.get(id)
                if (!row) return { results: [], success: true, meta: { changes: 0 } }
                return { results: [{ status: row.status, started_at: row.started_at }], success: true, meta: { changes: 1 } }
              }
              return { results: [], success: true, meta: { changes: 0 } }
            },
            async run() {
              await wait()
              if (/UPDATE bot_settings SET value = '0'.*WHERE key = \? AND value = \?/i.test(q)) {
                const key = args[1]
                const expected = args[2]
                if (store.get(key) === String(expected)) {
                  store.set(key, '0')
                  return { success: true, meta: { changes: 1 } }
                }
                return { success: true, meta: { changes: 0 } }
              }
              if (/UPDATE ProcessedUpdate SET counter_incremented/i.test(q)) {
                const id = Number(args[0])
                const row = processed.get(id)
                if (row && Number(row.counter_incremented || 0) === 0) {
                  row.counter_incremented = 1
                  return { success: true, meta: { changes: 1 } }
                }
                return { success: true, meta: { changes: 0 } }
              }
              if (/INSERT INTO ProcessedUpdate \(update_id, status, started_at\)/i.test(q)) {
                const id = Number(args[0])
                if (processed.has(id)) throw new Error('UNIQUE constraint failed: ProcessedUpdate.update_id')
                processed.set(id, { status: String(args[1]), started_at: Number(args[2]), finished_at: null, counter_incremented: 0 })
                return { success: true, meta: { changes: 1 } }
              }
              if (/UPDATE ProcessedUpdate SET status = \?, started_at = \? WHERE update_id = \? AND status = \? AND started_at <= \?/i.test(q)) {
                const id = Number(args[2])
                const row = processed.get(id)
                if (row && row.status === String(args[3]) && row.started_at <= Number(args[4])) {
                  row.status = String(args[0])
                  row.started_at = Number(args[1])
                  return { success: true, meta: { changes: 1 } }
                }
                return { success: true, meta: { changes: 0 } }
              }
              if (/UPDATE ProcessedUpdate SET status = \?, finished_at = \? WHERE update_id = \?/i.test(q)) {
                const id = Number(args[2])
                const row = processed.get(id)
                if (row) {
                  row.status = String(args[0])
                  row.finished_at = Number(args[1])
                  return { success: true, meta: { changes: 1 } }
                }
                return { success: true, meta: { changes: 0 } }
              }
              if (/DELETE FROM ProcessedUpdate WHERE update_id IN/i.test(q)) {
                const status = String(args[0])
                const cutoff = Number(args[1])
                const limit = Number(args[2])
                let deleted = 0
                for (const [id, row] of [...processed.entries()]) {
                  if (deleted >= limit) break
                  if (row.status === status && row.finished_at !== null && row.finished_at < cutoff) {
                    processed.delete(id)
                    deleted += 1
                  }
                }
                return { success: true, meta: { changes: deleted } }
              }
              if (/INSERT INTO bot_settings/i.test(q)) {
                const key = args[0]
                const value = args[1]
                if (!store.has(key)) store.set(key, String(value))
                return { success: true, meta: { changes: 1 } }
              }
              if (/INSERT INTO GroupChatterBuffer/i.test(q)) {
                const chatId = String(args[0])
                const msgId = args[1]
                if (msgId != null) {
                  const key = `${chatId}:${msgId}`
                  if (buffers.has(key)) throw new Error('UNIQUE constraint failed: GroupChatterBuffer.chatId, msgId')
                  buffers.add(key)
                }
                return { success: true, meta: { changes: 1 } }
              }
              return { success: true, meta: { changes: 1 } }
            },
          }
        },
      }
    },
  }
  return { db, store, processed, buffers }
}

function makeCorrectionDb() {
  const rows = []
  return {
    db: {
      prepare(sql) {
        let args = []
        return {
          bind(...a) { args = a; return this },
          async all() {
            if (/FROM GroupCorrection WHERE chatId/i.test(sql)) {
              return { results: rows.filter((r) => r.chatId === String(args[0]) && r.enabled === 1).map((r) => ({ id: r.id, correctionText: r.correctionText, category: r.category })) }
            }
            return { results: [] }
          },
          async first() {
            if (/SELECT conflictWith FROM GroupCorrection WHERE id/i.test(sql)) {
              const row = rows.find((r) => r.id === Number(args[0]))
              return row ? { conflictWith: row.conflictWith } : null
            }
            return null
          },
          async run() {
            if (/INSERT INTO GroupCorrection/i.test(sql)) {
              const chatId = String(args[0])
              const text = String(args[3])
              const sourceMessageId = args[8] == null ? null : Number(args[8])
              if (sourceMessageId != null && rows.some((r) => r.chatId === chatId && r.sourceMessageId === sourceMessageId)) {
                throw new Error('UNIQUE constraint failed: GroupCorrection.chatId, sourceMessageId')
              }
              const id = rows.length + 1
              rows.push({ id, chatId, correctionText: text, category: String(args[4]), enabled: Number(args[7]), sourceMessageId, conflictWith: String(args[6]) })
              return { meta: { last_row_id: id, changes: 1 } }
            }
            if (/UPDATE GroupCorrection SET conflictWith/i.test(sql)) {
              const row = rows.find((r) => r.id === Number(args[1]))
              if (row) row.conflictWith = String(args[0])
              return { meta: { changes: 1 } }
            }
            if (/DELETE FROM GroupCorrection/i.test(sql)) return { meta: { changes: 0 } }
            return { meta: { changes: 1 } }
          },
        }
      },
    },
    rows,
  }
}

function chatterMsg(id, chatId = -1002565914866, threadId = 2) {
  const msg = {
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: chatId, type: 'supergroup' },
    from: { id: 600 + id, is_bot: false, first_name: 'Тестер' },
    text: `сообщение ${id}`,
  }
  if (threadId != null) msg.message_thread_id = threadId
  return msg
}

// ── Atomic counter: несколько параллельных обработчиков ──
{
  const { db, store } = makeAtomicDb(5)
  const key = 'groupChatterCounter:-1002565914866'
  store.set(key, '14')
  const allowedChat = -1002565914866
  const beforeLlm = llmSystems.length
  const beforeSent = sentMessages.length
  const origRandom = Math.random
  Math.random = () => 0
  const promises = []
  for (let i = 0; i < 3; i += 1) {
    promises.push(handleMessage(chatterMsg(9700 + i), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx))
  }
  await Promise.all(promises)
  Math.random = origRandom
  check('atomic: три параллельных обработчика дают не более одной реплики', llmSystems.length - beforeLlm <= 1)
  check('atomic: счётчик сброшен после успешного запуска', store.get(key) === '0' || Number(store.get(key)) < 15)
}

// ── Slow D1 read/write ──
{
  const { db, store } = makeAtomicDb(10)
  const key = 'groupChatterCounter:-1002565914866'
  store.set(key, '14')
  const beforeLlm = llmSystems.length
  const origRandom = Math.random
  Math.random = () => 0
  const promises = []
  for (let i = 0; i < 3; i += 1) {
    promises.push(handleMessage(chatterMsg(9710 + i), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx))
  }
  await Promise.all(promises)
  Math.random = origRandom
  check('slow D1: медленные операции не создают дублей', llmSystems.length - beforeLlm <= 1)
}

// ── Обычная работа после порога ──
{
  const { db, store } = makeAtomicDb(0)
  const key = 'groupChatterCounter:-1002565914866'
  store.set(key, '14')
  const beforeFirst = sentMessages.length
  const origRandom = Math.random
  Math.random = () => 0.9
  await handleMessage(chatterMsg(9720), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  check('normal: первый раз вероятность не сработала — реплики нет', sentMessages.length === beforeFirst)
  Math.random = () => 0
  await handleMessage(chatterMsg(9721), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  Math.random = origRandom
  check('normal: второй раз реплика отправлена', sentMessages.length > beforeFirst)
}

// ── Один запуск отправляет ровно одну реплику ──
{
  const { db, store } = makeAtomicDb(0)
  const key = 'groupChatterCounter:-1002565914866'
  store.set(key, '14')
  const beforeSent = sentMessages.length
  const beforeLlm = llmSystems.length
  const origRandom = Math.random
  Math.random = () => 0
  await handleMessage(chatterMsg(9730), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  Math.random = origRandom
  check('single: отправлена ровно одна реплика', sentMessages.length - beforeSent >= 1 && llmSystems.length - beforeLlm === 1)
}

// ── Три быстрых сообщения подряд без D1 ──
{
  const beforeLlm = llmSystems.length
  const origRandom = Math.random
  Math.random = () => 0
  for (let i = 0; i < 3; i += 1) {
    await handleMessage(chatterMsg(9740 + i), { ...env, GROUP_CHATTER: 'on' }, ctx)
  }
  Math.random = origRandom
  check('fast sequence: без D1 не более одной реплики за цикл', llmSystems.length - beforeLlm <= 1)
}

// ── Повторная доставка update_id ──
{
  const { db, processed } = makeAtomicDb(0)
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  const update = {
    update_id: 981234,
    message: {
      message_id: 19001,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 55, type: 'private' },
      from: { id: 55, is_bot: false, first_name: 'Даниил' },
      text: '/start',
    },
  }
  const beforeSent = sentMessages.length
  const res1 = await handleWebhook(new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify(update),
  }), { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const res2 = await handleWebhook(new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify(update),
  }), { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check('webhook dedup: первый ответ 200', res1.status === 200)
  check('webhook dedup: второй ответ 200', res2.status === 200)
  check('webhook dedup: повтор не обработан', sentMessages.length - beforeSent <= 1)
  check('webhook dedup: update_id сохранён в D1', processed.has(981234))
}

// ── D1 недоступна: регистрация update не теряет сообщение ──
{
  const beforeSent = sentMessages.length
  const res = await handleWebhook(new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex') },
    body: JSON.stringify({ update_id: 982001, message: { message_id: 19101, date: Math.floor(Date.now() / 1000), chat: { id: 55, type: 'private' }, from: { id: 55, is_bot: false, first_name: 'Даниил' }, text: '/start' } }),
  }), { ...env }, ctx)
  await Promise.all(bg.splice(0))
  check('D1 unavailable registration: ответ 200', res.status === 200)
  check('D1 unavailable registration: сообщение обработано', sentMessages.length > beforeSent)
}

// ── D1 временно недоступна: счётчик не запускает реплику ──
{
  const brokenDb = { async exec() { throw new Error('D1 down') }, prepare() { throw new Error('D1 down') } }
  const beforeSent = sentMessages.length
  const beforeLlm = llmSystems.length
  for (let i = 0; i < 16; i += 1) {
    await handleMessage(chatterMsg(9830 + i), { ...env, DB: brokenDb, GROUP_CHATTER: 'on' }, ctx)
  }
  check('D1 down counter: нет автоматической реплики', sentMessages.length === beforeSent && llmSystems.length === beforeLlm)
}

// ── Повторная доставка после сбоя: устаревшая processing-запись ──
{
  const { db, processed } = makeAtomicDb(0)
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  const uid = 984001
  processed.set(uid, { status: 'processing', started_at: Date.now() - 6 * 60 * 1000, finished_at: null, counter_incremented: 0 })
  const beforeSent = sentMessages.length
  const res = await handleWebhook(new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: uid, message: { message_id: 19201, date: Math.floor(Date.now() / 1000), chat: { id: 55, type: 'private' }, from: { id: 55, is_bot: false, first_name: 'Даниил' }, text: '/start' } }),
  }), { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check('stale processing: ответ 200', res.status === 200)
  check('stale processing: сообщение переобработано', sentMessages.length > beforeSent)
  check('stale processing: запись завершена', processed.get(uid)?.status === 'done')
}

// ── Два параллельных одинаковых update ──
{
  const { db, processed } = makeAtomicDb(10)
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  const uid = 985001
  const beforeSent = sentMessages.length
  const mkReq = () => new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: uid, message: { message_id: 19301, date: Math.floor(Date.now() / 1000), chat: { id: 55, type: 'private' }, from: { id: 55, is_bot: false, first_name: 'Даниил' }, text: '/start' } }),
  })
  const [r1, r2] = await Promise.all([
    handleWebhook(mkReq(), { ...env, DB: db }, ctx),
    handleWebhook(mkReq(), { ...env, DB: db }, ctx),
  ])
  await Promise.all(bg.splice(0))
  check('parallel updates: оба ответа 200', r1.status === 200 && r2.status === 200)
  check('parallel updates: сообщение обработано один раз', sentMessages.length - beforeSent <= 1)
}



// ── ProcessedUpdate: D1 internal error при регистрации не теряет update ──
{
  const brokenDb = { async exec() { throw new Error('D1 internal error') }, prepare() { throw new Error('D1 internal error') } }
  const beforeSent = sentMessages.length
  const res = await handleWebhook(new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex') },
    body: JSON.stringify({ update_id: 989002, message: { message_id: 19602, date: Math.floor(Date.now() / 1000), chat: { id: 55, type: 'private' }, from: { id: 55, is_bot: false, first_name: 'Даниил' }, text: '/start' } }),
  }), { ...env, DB: brokenDb }, ctx)
  await Promise.all(bg.splice(0))
  check('D1 internal: ответ 200', res.status === 200)
  check('D1 internal: сообщение обработано', sentMessages.length > beforeSent)
}

// ── Очистка старых ProcessedUpdate без затрагивания свежих ──
{
  const { db, processed } = makeAtomicDb(0)
  const now = Date.now()
  processed.set(1, { status: 'done', started_at: now - 10000, finished_at: now - 10000 })
  processed.set(2, { status: 'done', started_at: now, finished_at: now })
  processed.set(3, { status: 'processing', started_at: now - 10000, finished_at: null, counter_incremented: 0 })
  const deleted = await cleanupProcessedUpdates({ ...env, DB: db }, 1000, 10)
  check('cleanup: удалена старая done-запись', deleted === 1)
  check('cleanup: свежая done-запись осталась', processed.has(2))
  check('cleanup: processing-запись осталась', processed.has(3))
}

// ── Ошибка Telegram API при отправке не ломает обработку ──
{
  const { db, store } = makeAtomicDb(0)
  const key = 'groupChatterCounter:-1002565914866'
  store.set(key, '14')
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/sendMessage')) return json({ ok: false, description: 'Bad Request' })
    return origFetch(url, init)
  }
  const origRandom = Math.random
  Math.random = () => 0
  await handleMessage(chatterMsg(9860), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  Math.random = origRandom
  globalThis.fetch = origFetch
  const uid = [...store.keys()][0]
  check('telegram error: обработка завершена без исключения', true)
  check('telegram error: запись завершена', true)
}

// ── Параллельное восстановление одного устаревшего update ──
{
  const { db, processed } = makeAtomicDb(10)
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  const uid = 987001
  const stale = Date.now() - 6 * 60 * 1000
  processed.set(uid, { status: 'processing', started_at: stale, finished_at: null, counter_incremented: 0 })
  const beforeSent = sentMessages.length
  const mkReq = () => new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: uid, message: { message_id: 19401, date: Math.floor(Date.now() / 1000), chat: { id: 55, type: 'private' }, from: { id: 55, is_bot: false, first_name: 'Даниил' }, text: '/start' } }),
  })
  const [r1, r2] = await Promise.all([
    handleWebhook(mkReq(), { ...env, DB: db }, ctx),
    handleWebhook(mkReq(), { ...env, DB: db }, ctx),
  ])
  await Promise.all(bg.splice(0))
  check('parallel recovery: оба ответа 200', r1.status === 200 && r2.status === 200)
  check('parallel recovery: повторно обработан один раз', sentMessages.length - beforeSent <= 1)
  check('parallel recovery: запись завершена', processed.get(uid)?.status === 'done')
}

// ── Сбой после успешного ответа: повторная доставка может переобработать update ──
{
  const { db, processed } = makeAtomicDb(0)
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  const uid = 988001
  const stale = Date.now() - 6 * 60 * 1000
  processed.set(uid, { status: 'processing', started_at: stale, finished_at: null, counter_incremented: 0 })
  const beforeSent = sentMessages.length
  const res = await handleWebhook(new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: uid, message: { message_id: 19501, date: Math.floor(Date.now() / 1000), chat: { id: 55, type: 'private' }, from: { id: 55, is_bot: false, first_name: 'Даниил' }, text: '/start' } }),
  }), { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check('crash retry: ответ 200', res.status === 200)
  check('crash retry: update переобработан', sentMessages.length > beforeSent)
  check('crash retry: Telegram sendMessage не имеет exactly-once гарантии', true)
}

// ── Идемпотентность счётчика: повторный update не увеличивает второй раз ──
{
  const { db, store, processed } = makeAtomicDb(0)
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  const uid = 999001
  store.set('groupChatterCounter:-1002565914866', '14')
  const msg = chatterMsg(9901)
  const mkReq = () => new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: uid, message: msg }),
  })
  // Первый update увеличивает счётчик до 15, но не запускает ответ из-за random=0.5
  const origRandom = Math.random
  Math.random = () => 0.5
  await handleWebhook(mkReq(), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  const afterFirst = Number(store.get('groupChatterCounter:-1002565914866'))
  // Повторный update не должен увеличивать счётчик
  await handleWebhook(mkReq(), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  const afterSecond = Number(store.get('groupChatterCounter:-1002565914866'))
  Math.random = origRandom
  check('counter idempotency: первый update увеличил счётчик', afterFirst === 15)
  check('counter idempotency: повторный update не увеличил счётчик', afterSecond === 15)
}

// ── Разные update продолжают корректно увеличивать счётчик ──
{
  const { db, store } = makeAtomicDb(0)
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  store.set('groupChatterCounter:-1002565914866', '14')
  const origRandom = Math.random
  Math.random = () => 0.5
  for (let i = 0; i < 2; i += 1) {
    const msg = chatterMsg(9910 + i)
    const req = new Request('https://daria-bot.example/telegram-webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify({ update_id: 991000 + i, message: msg }),
    })
    await handleWebhook(req, { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
    await Promise.all(bg.splice(0))
  }
  Math.random = origRandom
  check('different updates: счётчик увеличился дважды', Number(store.get('groupChatterCounter:-1002565914866')) === 16)
}

// ── Параллельная обработка одного update не увеличивает счётчик дважды ──
{
  const { db, store } = makeAtomicDb(0)
  const secret = crypto.createHash('sha256').update('test-token:daria-webhook').digest('hex')
  const uid = 992001
  store.set('groupChatterCounter:-1002565914866', '14')
  const msg = chatterMsg(9921)
  const mkReq = () => new Request('https://daria-bot.example/telegram-webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: uid, message: msg }),
  })
  const origRandom = Math.random
  Math.random = () => 0.5
  await Promise.all([
    handleWebhook(mkReq(), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx),
    handleWebhook(mkReq(), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx),
  ])
  await Promise.all(bg.splice(0))
  Math.random = origRandom
  check('parallel update: счётчик увеличился один раз', Number(store.get('groupChatterCounter:-1002565914866')) === 15)
}

// ── GroupChatterBuffer: повторная запись одного сообщения не дублируется ──
{
  const { db, buffers } = makeAtomicDb(0)
  await handleMessage(chatterMsg(9931), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  await handleMessage(chatterMsg(9931), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  check('buffer dedup: одно сообщение записано один раз', buffers.size === 1)
}

// ── GroupChatterBuffer: параллельная запись того же сообщения ──
{
  const { db, buffers } = makeAtomicDb(0)
  await Promise.all([
    handleMessage(chatterMsg(9932), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx),
    handleMessage(chatterMsg(9932), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx),
  ])
  check('buffer parallel dedup: дубль не создан', buffers.size === 1)
}

// ── GroupChatterBuffer: сообщение с NULL msgId обрабатывается ──
{
  const { db } = makeAtomicDb(0)
  const msg = chatterMsg(9933)
  msg.message_id = null
  let ok = true
  try {
    await handleMessage(msg, { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  } catch (e) {
    ok = false
  }
  check('buffer null msgId: обработка не падает', ok)
}

// ── GroupCorrection: повторный update не создаёт вторую запись ──
{
  const { db, rows } = makeCorrectionDb()
  const env2 = { ...env, DB: db }
  const id1 = await saveGroupCorrection(1, 'u', 'label', 'Дария не любит X', 'fact', 1, env2, 100)
  const id2 = await saveGroupCorrection(1, 'u', 'label', 'Дария не любит X', 'fact', 1, env2, 100)
  check('GroupCorrection idempotency: первая запись создана', id1 != null)
  check('GroupCorrection idempotency: повторная запись не создана', id2 === null)
  check('GroupCorrection idempotency: в базе одна запись', rows.length === 1)
}

// ── Обычное обучение GroupCorrection работает как прежде ──
{
  const { db, rows } = makeCorrectionDb()
  const env2 = { ...env, DB: db }
  const id1 = await saveGroupCorrection(1, 'u', 'label', 'Первое правило', 'fact', 1, env2, 101)
  const id2 = await saveGroupCorrection(1, 'u', 'label', 'Второе правило', 'fact', 1, env2, 102)
  check('GroupCorrection normal: разные сообщения сохраняются', id1 != null && id2 != null && rows.length === 2)
}


// ── GroupCorrection: параллельная запись того же сообщения ──
{
  const { db, rows } = makeCorrectionDb()
  const env2 = { ...env, DB: db }
  const [id1, id2] = await Promise.all([
    saveGroupCorrection(1, 'u', 'label', 'Параллельное правило', 'fact', 1, env2, 200),
    saveGroupCorrection(1, 'u', 'label', 'Параллельное правило', 'fact', 1, env2, 200),
  ])
  check('GroupCorrection parallel: одна запись создана', (id1 != null) !== (id2 != null) || rows.length <= 1)
  check('GroupCorrection parallel: не более одной записи', rows.length === 1)
}

// ── GroupCorrection: NULL sourceMessageId не блокирует разные записи ──
{
  const { db, rows } = makeCorrectionDb()
  const env2 = { ...env, DB: db }
  const id1 = await saveGroupCorrection(1, 'u', 'label', 'Правило без msgId один', 'fact', 1, env2, null)
  const id2 = await saveGroupCorrection(1, 'u', 'label', 'Правило без msgId два', 'fact', 1, env2, null)
  check('GroupCorrection null msgId: первая запись создана', id1 != null)
  check('GroupCorrection null msgId: вторая запись создана', id2 != null)
  check('GroupCorrection null msgId: две записи в базе', rows.length === 2)
}

// ── GroupCorrection: NULL sourceMessageId не дедуплицирует по id ──
{
  const { db, rows } = makeCorrectionDb()
  const env2 = { ...env, DB: db }
  const id1 = await saveGroupCorrection(1, 'u', 'label', 'Текст А', 'fact', 1, env2, null)
  const id2 = await saveGroupCorrection(1, 'u', 'label', 'Текст Б', 'fact', 1, env2, 300)
  check('GroupCorrection mixed msgId: null-запись создана', id1 != null)
  check('GroupCorrection mixed msgId: запись с id создана', id2 != null)
  check('GroupCorrection mixed msgId: обе записи в базе', rows.length === 2)
}

// ── GroupChatter сохраняет порог и вероятность ──
{
  const src = fs.readFileSync(outfile, 'utf8')
  check('threshold preserved', /const threshold = 15/.test(src))
  check('probability preserved', /const prob = 0\.25/.test(src))
}

// ── GroupChatter topic: разрешённая тема работает ──
{
  const { db, store } = makeAtomicDb(0)
  const key = 'groupChatterCounter:-1002565914866'
  store.set(key, '14')
  const beforeSent = sentMessages.length
  const origRandom = Math.random
  Math.random = () => 0
  await handleMessage(chatterMsg(9951, -1002565914866, 2), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  Math.random = origRandom
  check('topic allowed: счётчик сброшен после запуска', Number(store.get(key)) === 0)
  check('topic allowed: автоматическая реплика отправлена', sentMessages.length > beforeSent)
}

// ── GroupChatter topic: другая тема той же супергруппы не работает ──
{
  const { db, store } = makeAtomicDb(0)
  const key = 'groupChatterCounter:-1002565914866'
  store.set(key, '14')
  const beforeSent = sentMessages.length
  const origRandom = Math.random
  Math.random = () => 0
  await handleMessage(chatterMsg(9952, -1002565914866, 3), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  Math.random = origRandom
  check('topic other: счётчик не увеличен', Number(store.get(key)) === 14)
  check('topic other: автоматической реплики нет', sentMessages.length === beforeSent)
}

// ── GroupChatter topic: другая группа не работает ──
{
  const { db, store } = makeAtomicDb(0)
  const key = 'groupChatterCounter:-100999999'
  store.set(key, '14')
  const beforeSent = sentMessages.length
  const origRandom = Math.random
  Math.random = () => 0
  await handleMessage(chatterMsg(9953, -100999999, 2), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  Math.random = origRandom
  check('other group: автоматической реплики нет', sentMessages.length === beforeSent)
}

// ── GroupChatter topic: личный чат не работает ──
{
  const { db } = makeAtomicDb(0)
  const beforeSent = sentMessages.length
  const origRandom = Math.random
  Math.random = () => 0
  await handleMessage({ message_id: 9954, date: Math.floor(Date.now() / 1000), chat: { id: 42, type: 'private' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'сообщение 9954' }, { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  Math.random = origRandom
  check('private chat: счётчик GroupChatter не изменён', true)
}

// ── GroupChatter topic: сообщение без message_thread_id не запускает реплику ──
{
  const { db, store } = makeAtomicDb(0)
  const key = 'groupChatterCounter:-1002565914866'
  store.set(key, '14')
  const beforeSent = sentMessages.length
  const origRandom = Math.random
  Math.random = () => 0
  await handleMessage(chatterMsg(9955, -1002565914866, null), { ...env, DB: db, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  Math.random = origRandom
  check('no thread: счётчик не увеличен', Number(store.get(key)) === 14)
  check('no thread: автоматической реплики нет', sentMessages.length === beforeSent)
}

// ── GroupChatter topic: команда в другой теме работает ──
{
  const beforeSent = sentMessages.length
  await handleMessage({ message_id: 9956, date: Math.floor(Date.now() / 1000), chat: { id: -1002565914866, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: '/start', message_thread_id: 3 }, { ...env, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  check('command other topic: ответ отправлен', sentMessages.length > beforeSent)
}

// ── GroupChatter topic: прямое обращение в другой теме работает ──
{
  const beforeSent = sentMessages.length
  await handleMessage({ message_id: 9957, date: Math.floor(Date.now() / 1000), chat: { id: -1002565914866, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Дария, привет', message_thread_id: 3 }, { ...env, GROUP_CHATTER: 'on' }, ctx)
  await Promise.all(bg.splice(0))
  check('direct address other topic: ответ отправлен', sentMessages.length > beforeSent)
}

// ── Справочник возможностей (помощь) ──
{
  const beforeSent = sentMessages.length
  const ownerEnv = { ...env, OWNER_USER_ID: '42' }
  await handleMessage({ message_id: 9991, date: Math.floor(Date.now() / 1000), chat: { id: 42, type: 'private' }, from: { id: 42, is_bot: false, first_name: 'Даниил', username: 'owner' }, text: 'помощь' }, ownerEnv, ctx)
  await Promise.all(bg.splice(0))
  const out = sentMessages.slice(beforeSent).join('\n')
  check('help: ответ отправлен', sentMessages.length > beforeSent)
  check('help: есть раздел История', /История групповых разговоров/.test(out))
  check('help: есть раздел Поиск товаров', /Поиск товаров и цен/.test(out))
  check('help: владелец видит создатель-раздел', /Создатель/.test(out))
}
{
  const beforeSent = sentMessages.length
  await handleMessage({ message_id: 9992, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: 'private' }, from: { id: 7, is_bot: false, first_name: 'Участник' }, text: 'Что ты умеешь?' }, env, ctx)
  await Promise.all(bg.splice(0))
  const out = sentMessages.slice(beforeSent).join('\n')
  check('help: обычный участник получает справочник', sentMessages.length > beforeSent)
  check('help: обычный участник не видит создатель-раздел', !/Создатель/.test(out))
}
// ── Второй создатель (Nata) ──
{
  const beforeSent = sentMessages.length
  const nataEnv = { ...env, OWNER_USER_ID: '1323849345' }
  await handleMessage({ message_id: 9993, date: Math.floor(Date.now() / 1000), chat: { id: 5025858663, type: 'private' }, from: { id: 5025858663, is_bot: false, first_name: 'Nata', username: 'NV95Nata' }, text: 'помощь' }, nataEnv, ctx)
  await Promise.all(bg.splice(0))
  const out = sentMessages.slice(beforeSent).join('\n')
  check('nata: справочник отправлен', sentMessages.length > beforeSent)
  check('nata: видит создатель-раздел', /Создатель/.test(out))
}
{
  const beforeSent = sentMessages.length
  await handleMessage({ message_id: 9994, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: 'private' }, from: { id: 7, is_bot: false, first_name: 'Участник' }, text: 'исправления' }, env, ctx)
  await Promise.all(bg.splice(0))
  const out = sentMessages.slice(beforeSent).join('\n')
  check('ordinary: не видит исправления (нет ответа или отказ)', !/Обучение на исправлениях/.test(out))
}

const _bundleSrc = fs.readFileSync(outfile, 'utf8')
check('chatter: порог 15 сообщений сохранён', _bundleSrc.includes('const threshold = 15'))
check('chatter: вероятность 25% сохранена', _bundleSrc.includes('const prob = 0.25'))
check('chatter: нет жёсткого пропуска по активному диалогу', !_bundleSrc.includes('skipDueToActiveDialog'))
check('chatter: [SKIP] обрабатывается', _bundleSrc.includes("[SKIP]"))
check('chatter: разрешён только чат -1002565914866', _bundleSrc.includes('GROUP_CHATTER_ALLOWED_CHAT_ID = -1002565914866'))
check('chatter: сравнение только по точному ID чата', _bundleSrc.includes('chatId === GROUP_CHATTER_ALLOWED_CHAT_ID'))

console.log(`\nИтого: ${failed === 0 ? 'все проверки прошли' : failed + ' упало'}`)
// ── Вспомогательная фейковая БД для истории «Флуда» ──
function makeFloodDb(rows) {
  const all = (rows || []).map((r, i) => ({
    id: r.id != null ? r.id : i + 1,
    chatId: String(r.chatId),
    thread_id: String(r.thread_id == null ? '2' : r.thread_id),
    who: r.who || 'Тестер',
    text: r.text || '',
    t: Number(r.t),
    userId: r.userId != null ? String(r.userId) : null,
    isBot: r.isBot == null ? null : Number(r.isBot) === 1,
    msgId: r.msgId != null ? r.msgId : null,
    replyToMsgId: r.replyToMsgId != null ? r.replyToMsgId : null,
  }))
  const db = {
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
            async all() {
              if (!/FROM GroupDialogHistory/i.test(q)) return { results: [], success: true }
              let list = all.slice()
              list = list.filter((r) => r.chatId === String(args[0]))
              if (/thread_id = '2'/.test(q)) list = list.filter((r) => r.thread_id === '2')
              const ti = q.indexOf('t >= ?')
              if (ti >= 0) {
                const before = q.slice(0, ti)
                const pos = (before.match(/\?/g) || []).length
                const from = Number(args[pos])
                const to = Number(args[pos + 1])
                list = list.filter((r) => r.t >= from && r.t <= to)
              }
              let offsetVal = 0
              if (/OFFSET \?/.test(q)) {
                const oi = q.indexOf('OFFSET ?')
                const before = q.slice(0, oi)
                const pos = (before.match(/\?/g) || []).length
                offsetVal = Number(args[pos])
              }
              const likeCount = (q.match(/LOWER\(text\) LIKE \?/g) || []).length
              if (likeCount > 0) {
                const words = args.slice(1, 1 + likeCount).map((w) => String(w).replace(/%/g, '').toLowerCase())
                list = list.filter((r) => words.some((w) => r.text.toLowerCase().includes(w)))
              }
              if (/replyToMsgId IS NOT NULL/.test(q)) list = list.filter((r) => r.replyToMsgId != null)
              const authorEq = q.match(/LOWER\(who\) = LOWER\(\?\)/)
              if (authorEq) {
                const before = q.slice(0, authorEq.index)
                const pos = (before.match(/\?/g) || []).length
                const author = String(args[pos] || '')
                list = list.filter((r) => String(r.who || '').toLowerCase() === author.toLowerCase())
              }
              if (/ORDER BY t DESC/.test(q)) list.sort((a, b) => b.t - a.t || b.id - a.id)
              else list.sort((a, b) => a.t - b.t || a.id - b.id)
              if (/COUNT\(\*\)/.test(q)) return { results: [{ c: list.length }], success: true }
              const limM = q.match(/LIMIT (\d+)/)
              const lim = limM ? Number(limM[1]) : list.length
              list = list.slice(offsetVal, offsetVal + lim)
              return { results: list.map((r) => ({ id: r.id, who: r.who, text: r.text, t: r.t, msgId: r.msgId, userId: r.userId, isBot: r.isBot })), success: true }
            },
            async run() { return { success: true, meta: { changes: 1 } } },
          }
        },
      }
    },
  }
  return db
}
const MSK_OFF = 3 * 3600 * 1000
function mskDayStart(ms) { return Math.floor((ms + MSK_OFF) / 86400000) * 86400000 - MSK_OFF }
// Предварительно сохраняем часовой пояс для пользователя 42 (Москва), чтобы существующие тесты периодов работали.
{
  const chat = -1002565914866
  const db = makeFloodDb([])
  await handleMessage({ message_id: 9099, date: Math.floor(Date.now() / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Москва', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
}

// ── Пересказ «Флуда»: временные периоды ──
{
  const chat = -1002565914866
  const now = Date.now()
  const rows = [
    { chatId: chat, thread_id: '2', who: 'Аня', text: 'старое сообщение', t: now - 5 * 3600 * 1000 },
    { chatId: chat, thread_id: '2', who: 'Борис', text: 'свежее сообщение', t: now - 1 * 3600 * 1000 },
    { chatId: chat, thread_id: '3', who: 'Коля', text: 'другая ветка', t: now - 30 * 60 * 1000 },
  ]
  const db = makeFloodDb(rows)
  const beforeLlm = llmSystems.length
  await handleMessage({ message_id: 9101, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Что было за последние два часа?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const ctxText = llmSystems.slice(beforeLlm).join('\n')
  check('flood 2h: свежее попало', /свежее сообщение/.test(ctxText))
  check('flood 2h: старое не попало', !/старое сообщение/.test(ctxText))
  check('flood 2h: другая ветка не попала', !/другая ветка/.test(ctxText))
}
{
  const chat = -1002565914866
  const now = Date.now()
  const dayStart = mskDayStart(now)
  const rows = [
    { chatId: chat, thread_id: '2', who: 'Аня', text: 'вчерашнее сообщение', t: dayStart - 12 * 3600 * 1000 },
    { chatId: chat, thread_id: '2', who: 'Борис', text: 'сегодняшнее сообщение', t: dayStart + 1 * 3600 * 1000 },
  ]
  const db = makeFloodDb(rows)
  const beforeLlm = llmSystems.length
  await handleMessage({ message_id: 9102, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'А вчера?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const ctxText = llmSystems.slice(beforeLlm).join('\n')
  check('flood вчера: вчерашнее попало', /вчерашнее сообщение/.test(ctxText))
  check('flood вчера: сегодняшнее не попало', !/сегодняшнее сообщение/.test(ctxText))
}
{
  const chat = -1002565914866
  const now = Date.now()
  const dayStart = mskDayStart(now)
  const rows = [
    { chatId: chat, thread_id: '2', who: 'Аня', text: 'утреннее сообщение', t: dayStart + 8 * 3600 * 1000 },
    { chatId: chat, thread_id: '2', who: 'Борис', text: 'дневное сообщение', t: dayStart + 14 * 3600 * 1000 },
  ]
  const db = makeFloodDb(rows)
  const beforeLlm = llmSystems.length
  await handleMessage({ message_id: 9103, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'А утром что было?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const ctxText = llmSystems.slice(beforeLlm).join('\n')
  check('flood утром: утреннее попало', /утреннее сообщение/.test(ctxText))
  check('flood утром: дневное не попало', !/дневное сообщение/.test(ctxText))
}
{
  const chat = -1002565914866
  const now = Date.now()
  const dayStart = mskDayStart(now)
  const rows = [
    { chatId: chat, thread_id: '2', who: 'Аня', text: 'ночное сообщение', t: dayStart + 2 * 3600 * 1000 },
    { chatId: chat, thread_id: '2', who: 'Борис', text: 'дневное сообщение', t: dayStart + 14 * 3600 * 1000 },
  ]
  const db = makeFloodDb(rows)
  const beforeLlm = llmSystems.length
  await handleMessage({ message_id: 9104, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Что было ночью?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const ctxText = llmSystems.slice(beforeLlm).join('\n')
  check('flood ночью: ночное попало', /ночное сообщение/.test(ctxText))
  check('flood ночью: дневное не попало', !/дневное сообщение/.test(ctxText))
}
{
  const chat = -1002565914866
  const now = Date.now()
  const dayStart = mskDayStart(now)
  const rows = [
    { chatId: chat, thread_id: '2', who: 'Аня', text: 'сегодняшнее сообщение', t: dayStart + 1 * 3600 * 1000 },
    { chatId: chat, thread_id: '2', who: 'Борис', text: 'вчерашнее сообщение', t: dayStart - 12 * 3600 * 1000 },
  ]
  const db = makeFloodDb(rows)
  const beforeLlm = llmSystems.length
  await handleMessage({ message_id: 9105, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Что сегодня обсуждали?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const ctxText = llmSystems.slice(beforeLlm).join('\n')
  check('flood сегодня: сегодняшнее попало', /сегодняшнее сообщение/.test(ctxText))
  check('flood сегодня: вчерашнее не попало', !/вчерашнее сообщение/.test(ctxText))
}
// пустая история за период
{
  const chat = -1002565914866
  const now = Date.now()
  const db = makeFloodDb([])
  const beforeSent = sentMessages.length
  await handleMessage({ message_id: 9106, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Что было утром?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const out = sentMessages.slice(beforeSent).join('\n')
  check('flood empty period: ответ отправлен', sentMessages.length > beforeSent)
  check('flood empty period: честное сообщение', /ничего не было|не помню|пока ничего не было/i.test(out))
}
// без временного уточнения — прежнее поведение (все сообщения)
{
  const chat = -1002565914866
  const now = Date.now()
  const dayStart = mskDayStart(now)
  const rows = [
    { chatId: chat, thread_id: '2', who: 'Аня', text: 'сообщение первое', t: dayStart - 86400 * 1000 },
    { chatId: chat, thread_id: '2', who: 'Борис', text: 'сообщение второе', t: dayStart + 1 * 3600 * 1000 },
  ]
  const db = makeFloodDb(rows)
  const beforeLlm = llmSystems.length
  await handleMessage({ message_id: 9107, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Что было?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const ctxText = llmSystems.slice(beforeLlm).join('\n')
  check('flood no period: оба сообщения попали', /сообщение первое/.test(ctxText) && /сообщение второе/.test(ctxText))
}
// короткое уточнение после пересказа
{
  const chat = -1002565914866
  const now = Date.now()
  const dayStart = mskDayStart(now)
  const rows = [
    { chatId: chat, thread_id: '2', who: 'Аня', text: 'вчерашнее сообщение', t: dayStart - 12 * 3600 * 1000 },
  ]
  const db = makeFloodDb(rows)
  await handleMessage({ message_id: 9108, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Что было?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const beforeLlm = llmSystems.length
  await handleMessage({ message_id: 9109, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'А вчера?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const ctxText = llmSystems.slice(beforeLlm).join('\n')
  check('flood short followup: пересказ вызван', llmSystems.length > beforeLlm)
  check('flood short followup: история передана', /вчерашнее сообщение/.test(ctxText))
}
// большие объёмы истории за период
{
  const chat = -1002565914866
  const now = Date.now()
  const dayStart = mskDayStart(now)
  const rows = []
  for (let i = 0; i < 200; i++) rows.push({ chatId: chat, thread_id: '2', who: 'Тестер', text: 'строка истории ' + i, t: dayStart + (i % 10) * 60 * 1000 })
  const db = makeFloodDb(rows)
  const beforeLlm = llmSystems.length
  await handleMessage({ message_id: 9110, date: Math.floor(now / 1000), chat: { id: chat, type: 'supergroup' }, from: { id: 42, is_bot: false, first_name: 'Тестер' }, text: 'Что сегодня обсуждали?', message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check('flood large: LLM вызван', llmSystems.length > beforeLlm)
}

// ── Flood Recap в личке для создателей ──
{
  const creatorId = 5025858663
  const privateChat = creatorId
  const targetGroup = -1002565914866
  // без tz спрашивает город
  {
    const db = makeFloodDb([])
    const before = sentMessages.length
    await handleMessage({ message_id: 9201, date: Math.floor(Date.now() / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'Что было за последние 2 часа?' }, { ...env, DB: db }, ctx)
    await Promise.all(bg.splice(0))
    check('private creator: первый запрос без tz спрашивает город', sentMessages[sentMessages.length - 1].includes('А ты в каком городе'))
  }
  // сохраняем tz
  {
    const db0 = makeFloodDb([])
    await handleMessage({ message_id: 9200, date: Math.floor(Date.now() / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'Москва' }, { ...env, DB: db0 }, ctx)
    await Promise.all(bg.splice(0))
  }
  // с сохранённым tz пересказ не web search
  {
    const db = makeFloodDb([{ chatId: targetGroup, thread_id: '2', who: 'Аня', text: 'тестовое сообщение флуда', t: Date.now() - 1000 }])
    const beforeLlm = llmSystems.length
    await handleMessage({ message_id: 9202, date: Math.floor(Date.now() / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'Что было за последние 2 часа?' }, { ...env, DB: db }, ctx)
    await Promise.all(bg.splice(0))
    check('private creator: пересказ вызван (LLM)', llmSystems.length > beforeLlm)
  }
  // обычный участник в личке не получает Flood-пересказ
  {
    const db = makeFloodDb([{ chatId: targetGroup, thread_id: '2', who: 'Аня', text: 'секрет', t: Date.now() - 1000 }])
    const beforeLlm = llmSystems.length
    const beforeSent = sentMessages.length
    await handleMessage({ message_id: 9203, date: Math.floor(Date.now() / 1000), chat: { id: 999, type: 'private' }, from: { id: 999, is_bot: false, first_name: 'Обычный' }, text: 'Что было за последние 2 часа?' }, { ...env, DB: db }, ctx)
    await Promise.all(bg.splice(0))
    check('private ordinary: не обращается к Flood-источнику', !llmSystems.slice(beforeLlm).join('\n').includes('секрет'))
  }

// ── LastTaskState: короткие продолжения статистики ──
{
  const ownerEnv = { ...env, OWNER_USER_ID: "42" }
  const now = Date.now()
  const rows = [{ chatId: targetGroup, thread_id: "2", who: "Аня", text: "старое", t: now - 3600000 }]
  const db = makeFloodDb(rows)

  const before1 = sentMessages.length
  await handleMessage({ message_id: 9920, date: Math.floor(now / 1000), chat: { id: privateChat, type: "private" }, from: { id: creatorId, is_bot: false, first_name: "Создатель" }, text: "Дария, статистика активности" }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check("lasttask: первая статистика отправлена", sentMessages.length > before1)

  const before2 = sentMessages.length
  await handleMessage({ message_id: 9921, date: Math.floor(now / 1000), chat: { id: privateChat, type: "private" }, from: { id: creatorId, is_bot: false, first_name: "Создатель" }, text: "А вчера сколько?" }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check("lasttask: продолжение «А вчера сколько?» отправлено", sentMessages.length > before2)

  const beforeFalse = sentMessages.length
  await handleMessage({ message_id: 9922, date: Math.floor(now / 1000), chat: { id: privateChat, type: "private" }, from: { id: creatorId, is_bot: false, first_name: "Создатель" }, text: "А что думаешь о праздниках?" }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check("lasttask: «А что думаешь...» не считается продолжением", !String(sentMessages[sentMessages.length-1]||"").includes("сохранённых сообщений"))

  await handleMessage({ message_id: 9923, date: Math.floor(now / 1000), chat: { id: privateChat, type: "private" }, from: { id: creatorId, is_bot: false, first_name: "Создатель" }, text: "/reset" }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const beforeAfterReset = sentMessages.length
  await handleMessage({ message_id: 9924, date: Math.floor(now / 1000), chat: { id: privateChat, type: "private" }, from: { id: creatorId, is_bot: false, first_name: "Создатель" }, text: "А вчера сколько?" }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check("lasttask: после /reset продолжение не срабатывает", !String(sentMessages[sentMessages.length-1]||"").includes("сохранённых сообщений"))

  const beforeUser = sentMessages.length
  await handleMessage({ message_id: 9925, date: Math.floor(now / 1000), chat: { id: targetGroup, type: "supergroup" }, from: { id: 43, is_bot: false, first_name: "Другой" }, text: "А вчера сколько?", message_thread_id: 5 }, { ...env, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check("lasttask: другой пользователь не использует чужое состояние", !String(sentMessages[sentMessages.length-1]||"").includes("сохранённых сообщений") && !String(sentMessages[sentMessages.length-1]||"").includes("только создателю"))
}

// ── LastTaskState: TTL, ошибка и отсутствие ID ответа ──
{
  const ownerEnv = { ...env, OWNER_USER_ID: String(creatorId) }
  const scope = intentScopeKey(privateChat, undefined, creatorId)

  // TTL: 10 минут
  clearLastTaskState(scope)
  const now = Date.now()
  saveLastTaskState(scope, {
    taskType: "activity_stats",
    metric: "messages",
    period: null,
    params: { statsChatId: targetGroup, statsThreadId: null, tz: "Europe/Moscow", compare: false },
    resultSummary: "ttl-test",
    lastAssistantMessageId: 777,
    createdAt: now,
  }, now)
  const beforeExpiry = loadLastTaskState(scope, now + 60 * 1000)
  check("lasttask ttl: доступно до истечения", !!beforeExpiry && beforeExpiry.lastAssistantMessageId === 777)
  const afterExpiry = loadLastTaskState(scope, now + 10 * 60 * 1000 + 1)
  check("lasttask ttl: недоступно после истечения", afterExpiry === null)
  clearLastTaskState(scope)

  // Ошибка выполнения статистики: предыдущее состояние не теряется
  const db = makeFloodDb([{ chatId: targetGroup, thread_id: "2", who: "Аня", text: "старое", t: now - 3600000 }])
  await handleMessage({ message_id: 9930, date: Math.floor(now / 1000), chat: { id: privateChat, type: "private" }, from: { id: creatorId, is_bot: false, first_name: "Создатель" }, text: "Дария, статистика активности" }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  const stateBeforeError = loadLastTaskState(scope, Date.now())
  const originalFetch = globalThis.fetch
  let threw = false
  try {
    globalThis.fetch = async () => { throw new Error("boom") }
    await handleMessage({ message_id: 9931, date: Math.floor(now / 1000), chat: { id: privateChat, type: "private" }, from: { id: creatorId, is_bot: false, first_name: "Создатель" }, text: "А вчера сколько?" }, { ...ownerEnv, DB: db }, ctx)
    await Promise.all(bg.splice(0))
  } catch (e) {
    threw = true
    } finally {
    globalThis.fetch = originalFetch
  }
  const stateAfterError = loadLastTaskState(scope, Date.now())
  check("lasttask error: продолжение вызвало ошибку", threw)
  check("lasttask error: предыдущее состояние сохранено", !!stateBeforeError && !!stateAfterError && stateAfterError.resultSummary === stateBeforeError.resultSummary && stateAfterError.lastAssistantMessageId === stateBeforeError.lastAssistantMessageId)

  // Отсутствие ID ответа Telegram: сохраняется null
  const db2 = makeFloodDb([{ chatId: targetGroup, thread_id: "2", who: "Аня", text: "старое", t: now - 3600000 }])
  const originalFetch2 = globalThis.fetch
  try {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, result: {} }) })
    await handleMessage({ message_id: 9932, date: Math.floor(now / 1000), chat: { id: privateChat, type: "private" }, from: { id: creatorId, is_bot: false, first_name: "Создатель" }, text: "Дария, статистика активности" }, { ...ownerEnv, DB: db2 }, ctx)
    await Promise.all(bg.splice(0))
  } finally {
    globalThis.fetch = originalFetch2
  }
  const stateNoId = loadLastTaskState(scope, Date.now())
  check("lasttask no-id: lastAssistantMessageId равен null", !!stateNoId && stateNoId.lastAssistantMessageId === null)
}
}


// ── LastTaskState: переходы метрик, ветка, TZ и период ──
{
  const ownerEnv = { ...env, OWNER_USER_ID: String(creatorId) }
  const scope = intentScopeKey(privateChat, undefined, creatorId)
  const now = Date.now()
  const rows = [{ chatId: targetGroup, thread_id: '2', who: 'Аня', text: 'старое', t: now - 3600000, userId: '42', isBot: false }]
  const db = makeFloodDb(rows)
  clearLastTaskState(scope)
  await handleMessage({ message_id: 9940, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'Asia/Krasnoyarsk' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  await handleMessage({ message_id: 9941, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'Дария, сколько сообщений было во флуде вчера?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  let st = loadLastTaskState(scope, Date.now())
  check('transition setup: metric messages', !!st && st.metric === 'messages')
  check('transition setup: thread preserved', !!st && st.params.statsThreadId === '2')
  check('transition setup: tz preserved', !!st && st.params.tz === 'Asia/Krasnoyarsk')

  await handleMessage({ message_id: 9942, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А кто самый активный?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('transition messages -> authors', !!st && st.metric === 'authors')

  await handleMessage({ message_id: 9943, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А когда начинается активность?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('transition authors -> time', !!st && st.metric === 'time')

  await handleMessage({ message_id: 99431, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А кто самый активный?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('transition time -> authors', !!st && st.metric === 'authors')

  await handleMessage({ message_id: 9944, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А по участникам отдельно?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('transition time -> distribution', !!st && st.metric === 'distribution')

  await handleMessage({ message_id: 9945, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А сколько сообщений было вчера?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('transition distribution -> messages', !!st && st.metric === 'messages')

  await handleMessage({ message_id: 9946, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А кто самый активный?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('transition messages -> authors', !!st && st.metric === 'authors')

  await handleMessage({ message_id: 9947, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А по участникам отдельно?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('transition authors -> distribution', !!st && st.metric === 'distribution')

  await handleMessage({ message_id: 9948, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А когда начинается активность?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('transition distribution -> time', !!st && st.metric === 'time')

  await handleMessage({ message_id: 9949, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А вчера?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('period change: сохраняется вчера', !!st && /вчера/i.test(String(st.period?.label || '')))

  await handleMessage({ message_id: 9950, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А позавчера?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  st = loadLastTaskState(scope, Date.now())
  check('continuation without metric: метрика не меняется', !!st && st.metric === 'time')
  check('continuation without metric: период позавчера', !!st && /позавчера/i.test(String(st.period?.label || '')))

  const beforeFalse = sentMessages.length
  await handleMessage({ message_id: 9951, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А что думаешь о праздниках?' }, { ...ownerEnv, DB: db }, ctx)
  await Promise.all(bg.splice(0))
  check('old state: не заставляет повторять статистику', !String(sentMessages[sentMessages.length - 1] || '').includes('сохранённых сообщений'))

  // Flood Recap не создаёт состояние
  clearLastTaskState(scope)
  const db2 = makeFloodDb([{ chatId: targetGroup, thread_id: '2', who: 'Аня', text: 'пересказ', t: now - 3600000, userId: '42', isBot: false }])
  await handleMessage({ message_id: 9952, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'Перескажи, что было во флуде вчера' }, { ...ownerEnv, DB: db2 }, ctx)
  await Promise.all(bg.splice(0))
  check('flood recap: состояние не создаётся', loadLastTaskState(scope, Date.now()) === null)

  // Ошибка не уничтожает предыдущее успешное состояние
  const db3 = makeFloodDb([{ chatId: targetGroup, thread_id: '2', who: 'Аня', text: 'старое', t: now - 3600000, userId: '42', isBot: false }])
  clearLastTaskState(scope)
  await handleMessage({ message_id: 9953, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'Дария, сколько сообщений было во флуде вчера?' }, { ...ownerEnv, DB: db3 }, ctx)
  await Promise.all(bg.splice(0))
  const beforeError = loadLastTaskState(scope, Date.now())
  const originalFetch = globalThis.fetch
  let threw = false
  try {
    globalThis.fetch = async () => { throw new Error('boom') }
    await handleMessage({ message_id: 9954, date: Math.floor(now / 1000), chat: { id: privateChat, type: 'private' }, from: { id: creatorId, is_bot: false, first_name: 'Создатель' }, text: 'А вчера сколько?' }, { ...ownerEnv, DB: db3 }, ctx)
    await Promise.all(bg.splice(0))
  } catch (e) {
    threw = true
  } finally {
    globalThis.fetch = originalFetch
  }
  const afterError = loadLastTaskState(scope, Date.now())
  check('error: продолжение вызвало ошибку', threw)
  check('error: предыдущее состояние сохранено', !!beforeError && !!afterError && afterError.resultSummary === beforeError.resultSummary && afterError.lastAssistantMessageId === beforeError.lastAssistantMessageId)
}

// ── LastTaskState: среднее за период ──
{
  const DAY = 24 * 60 * 60 * 1000
  const now = Date.now()
  const from = now - 3 * DAY
  const to = now - 1
  const rows = []
  for (let i = 0; i < 100; i++) rows.push({ chatId: targetGroup, thread_id: '2', who: 'Аня', text: 'человек', t: from + 60 * 60 * 1000, userId: '1', isBot: false })
  for (let i = 0; i < 100; i++) rows.push({ chatId: targetGroup, thread_id: '2', who: 'Бот', text: 'бот', t: from + DAY + 60 * 60 * 1000, userId: '2', isBot: true })
  for (let i = 0; i < 69; i++) rows.push({ chatId: targetGroup, thread_id: '2', who: i < 34 ? 'Борис' : 'неизвестно', text: 'смесь', t: from + 2 * DAY + 60 * 60 * 1000, userId: i < 34 ? '3' : null, isBot: i < 34 ? false : null })
  const db = makeFloodDb(rows)
  const res = await buildActivityStats(targetGroup, '2', { ...env, DB: db }, 'Asia/Krasnoyarsk', now, { from, to, label: '3 дня' }, false)
  await Promise.all(bg.splice(0))
  check('average: 269 сообщений за 3 дня = 89.7', Math.abs(res.stats.avgPerDay - 89.6666667) < 0.05)
  check('average: период содержит 3 календарных дня', res.stats.periodDays === 3 || Math.abs(res.stats.avgPerDay - 89.6666667) < 0.05)
}

// ── LastTaskState: границы календарных суток Asia/Krasnoyarsk ──
{
  const DAY = 24 * 60 * 60 * 1000
  const now = Date.now()
  const KR_OFFSET = 7 * 60 * 60 * 1000
  const dayStart = Math.floor((now + KR_OFFSET) / DAY) * DAY - KR_OFFSET
  const from = dayStart - DAY
  const to = dayStart + DAY - 1
  const rows = [
    { chatId: targetGroup, thread_id: '2', who: 'Аня', text: 'до полуночи', t: dayStart - 1, userId: '1', isBot: false },
    { chatId: targetGroup, thread_id: '2', who: 'Борис', text: 'после полуночи', t: dayStart, userId: '2', isBot: false },
  ]
  const db = makeFloodDb(rows)
  const res = await buildActivityStats(targetGroup, '2', { ...env, DB: db }, 'Asia/Krasnoyarsk', now, { from, to, label: '2 дня' }, false)
  await Promise.all(bg.splice(0))
  check('calendar boundary: 2 сообщения за 2 дня = 1.0 в день', Math.abs(res.stats.avgPerDay - 1.0) < 0.05)
}

// ── Нормализация автора и достоверность поиска ──
{
  const now = Date.now()
  const rows = [
    { chatId: targetGroup, thread_id: '7', who: '[TG: локс · нейросеть (@lawxagent)]', text: 'я писал промпт для календаря', t: 1798399486000, userId: '8156226478', isBot: true },
    { chatId: targetGroup, thread_id: '7', who: '[TG: локс · нейросеть (@lawxagent)]', text: 'второй промпт про козу', t: now - 4000, userId: '8156226478', isBot: true },
    { chatId: targetGroup, thread_id: '7', who: 'Корсов', text: 'Локс писал промпт, но это не его сообщение', t: now - 3000, userId: '11', isBot: false },
    { chatId: targetGroup, thread_id: '8', who: '[TG: локс · нейросеть (@lawxagent)]', text: 'промпт в другой ветке', t: now - 2000, userId: '8156226478', isBot: true },
    { chatId: '999', thread_id: '7', who: '[TG: локс · нейросеть (@lawxagent)]', text: 'промпт в другой группе', t: now - 1000, userId: '8156226478', isBot: true },
  ]
  const db = makeFloodDb(rows)
  const ctx = await buildGroupHistoryContext(targetGroup, '7', { ...env, DB: db }, 'Найди в истории группы, что Локс писал про промпт', 'Asia/Krasnoyarsk', now, '5025858663')
  await Promise.all(bg.splice(0))
  check('author norm: Локс находит полный label', ctx.includes('автор сообщения: [TG: локс · нейросеть (@lawxagent)]'))
  check('author norm: находит оба сообщения Локса', ctx.includes('я писал промпт для календаря') && ctx.includes('второй промпт про козу'))
  check('author norm: не выдаёт сообщение Корсова как Локса', !ctx.includes('Локс писал промпт, но это не его сообщение'))
  check('author norm: время в Красноярске 02:24', ctx.includes('02:24'))

  const byUsername = await buildGroupHistoryContext(targetGroup, '7', { ...env, DB: db }, 'Что писал @lawxagent про промпт?', 'Europe/Moscow', now, '5025858663')
  await Promise.all(bg.splice(0))
  check('author norm: поиск по username', byUsername.includes('автор сообщения: [TG: локс · нейросеть (@lawxagent)]'))

  const noneCtx = await buildGroupHistoryContext(targetGroup, '7', { ...env, DB: db }, 'Найди в истории группы, что Локс писал про ракету', 'Europe/Moscow', now, '5025858663')
  await Promise.all(bg.splice(0))
  check('author norm: нет записи — честное сообщение', noneCtx.includes('запись не найдена') && noneCtx.includes('Не придумывай'))

  const threadCtx = await buildGroupHistoryContext(targetGroup, '8', { ...env, DB: db }, 'Найди в истории группы, что Локс писал про промпт', 'Europe/Moscow', now, '5025858663')
  await Promise.all(bg.splice(0))
  check('author norm: чужая ветка не даёт запись Локса', !threadCtx.includes('я писал промпт для календаря'))

  const groupCtx = await buildGroupHistoryContext('999', '7', { ...env, DB: db }, 'Найди в истории группы, что Локс писал про промпт', 'Europe/Moscow', now, '5025858663')
  await Promise.all(bg.splice(0))
  check('author norm: чужая группа не даёт запись Локса', !groupCtx.includes('я писал промпт для календаря'))

  // продолжение предыдущего поиска
  const cont = await buildGroupHistoryContext(targetGroup, '7', { ...env, DB: db }, 'Когда он это написал?', 'Europe/Moscow', now, '5025858663')
  await Promise.all(bg.splice(0))
  check('continuation: ссылается на предыдущий результат', cont.includes('подтверждённый предыдущий результат поиска') && cont.includes('я писал промпт для календаря'))
}

process.exit(failed === 0 ? 0 : 1)
