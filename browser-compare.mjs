import { native } from './native.mjs'
import { desktop } from './desktop.mjs'
import { page, readTurn } from './web-stream.mjs'
import { adaptiveSession } from './adaptive.mjs'
import { createScheduler } from './scheduler.mjs'
import { setTimeout as pause } from 'node:timers/promises'
const pairs = Number(process.argv[2] ?? 1)
if (!process.argv.includes('--execute')) {
  console.log('Usage: OPENSKY_JSON=1 node browser-compare.mjs 3 --execute')
  console.log('Opens a new Safari window. Public documentation only. 10 model requests per round.')
  process.exit(0)
}
if (!Number.isInteger(pairs) || pairs < 1 || pairs > 5) throw Error('Choose 1 to 5 rounds')
const controller = new AbortController()
process.once('SIGINT', () => controller.abort())
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600000)])
const io = native(signal)
const app = 'com.apple.Safari'
const driver = desktop(io, { signal, allowed: [app], current: false })
async function setup() {
  await driver.act({ open: app })
  await driver.act({ key: 'command+n' })
  await pause(400)
  return (await driver.read()).windowId
}
async function visit(url) {
  const before = await driver.read()
  if (before.focusedWindowId !== before.windowId) throw Error('Focus lost')
  await driver.act({ key: 'command+l' }, before)
  await pause(220)
  const shallow = async () => {
    const s = await io.rpc('getState', {
      appHandle: before.appHandle,
      windowId: before.windowId,
      maxDepth: 6,
      maxElements: 450,
    })
    if (s.pid !== before.pid || s.focusedWindowId !== before.windowId) throw Error('Focus lost')
    return s
  }
  const field = (s) =>
    s.tree.split('\n').find((x) => x.includes('AXTextField') && x.includes(' focused '))
  const s = await shallow()
  if (!field(s)) throw Error('No address field')
  await driver.act({ type: url }, s)
  await pause(250)
  const typed = await shallow()
  if (!field(typed)?.includes(url)) throw Error('URL missing')
  await driver.act({ key: 'Return' }, typed)
  for (let i = 0; i < 36; i++) {
    await pause(250)
    const now = await driver.read()
    const p = page(now)
    if (p?.url === url && p.text && p.links.length) {
      await pause(350)
      return page(await driver.read())
    }
  }
  throw Error('not loaded ' + url)
}
const cases = [
  [
    'python',
    'https://docs.python.org/3/tutorial/index.html',
    ['classes', 'datastructures', 'controlflow'],
    1,
    '5. Data Structures',
    '打开“5. Data Structures”章节，并用约100字中文概括当前教程首页写给谁、如何使用教程。',
  ],
  [
    'rust',
    'https://doc.rust-lang.org/book/',
    ['ch04-02-references-and-borrowing', 'ch04-01-what-is-ownership', 'ch04-03-slices'],
    0,
    'References and Borrowing',
    '打开 “References and Borrowing”，并用约100字中文说明当前页面介绍的书及其学习主题。',
  ],
  [
    'sqlite',
    'https://www.sqlite.org/docs.html',
    ['quickstart', 'lang', 'whentouse'],
    2,
    null,
    '要判断什么场景适合采用 SQLite，选择最相关的指南；用一句中文说明当前文档目录中可见的技术或兼容性主题。',
  ],
  [
    'errors',
    'https://docs.python.org/3/tutorial/index.html',
    ['errors', 'classes', 'modules'],
    0,
    null,
    '要学习如何处理 Python 运行时异常，请选择最匹配的章节。用约80字概括当前教程首页介绍的 Python 特性。',
  ],
]
const session = adaptiveSession()
const modes = [
  ['baseline', 'auto', 'matched'],
  ['auto', 'matched', 'baseline'],
  ['matched', 'baseline', 'auto'],
]
try {
  const windowId = await setup()
  let prev
  for (let i = 0; i < pairs; i++)
    for (const [j, [id, sourceURL, paths, index, follow, task]] of cases.entries()) {
      const allowed = paths.map((x) => new URL(x + '.html', sourceURL).href)
      const target = allowed[index]
      for (const mode of modes[(i + j) % 3]) {
        if (mode === 'matched' && !follow) continue
        const meta = { pair: i + 1, id, mode }
        try {
          const state = await driver.read()
          if (state.windowId !== windowId || state.focusedWindowId !== windowId)
            throw Error('Lost window')
          if (prev && !prev.includes(page(state)?.url)) throw Error('Unexpected page')
          const src = await visit(sourceURL)
          if (!allowed.every((u) => src.links.some((l) => l.url === u)))
            throw Error('Missing candidate')
          prev = [sourceURL, ...allowed]
          const options = { driver, sourceURL, allowed, task, signal }
          let r
          if (mode === 'baseline') r = await readTurn({ ...options, incremental: true })
          if (mode === 'auto')
            r = await session.run({ driver, task, signal, web: { sourceURL, allowed, follow } })
          if (mode === 'matched') {
            const policy = createScheduler()
            policy.record('parallel', false)
            r = await readTurn({ ...options, policy, follow })
          }
          const actual = page(await driver.read())
          const success =
            r.actions === 1 &&
            r.destination === target &&
            actual?.url === target &&
            src.text.includes(r.quote) &&
            !!r.note.trim()
          console.log(JSON.stringify({ ...r, route: r.mode, ...meta, success }))
        } catch (e) {
          const actual = page(await driver.read())
          console.log(
            JSON.stringify({
              ...meta,
              success: false,
              error: e.message.slice(0, 120),
              navigation: actual?.url === target,
              spent: e.metrics,
            }),
          )
          if (!e.metrics) throw e
        }
        await pause(250, undefined, { signal })
      }
    }
} finally {
  io.close()
}
