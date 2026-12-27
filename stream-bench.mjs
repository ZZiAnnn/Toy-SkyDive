// Intentionally lab-only. Both arms request the same SSE response. Only
// the time when completed lines are released to the executor differs.
import { native, lab } from './native.mjs'
import { desktop } from './desktop.mjs'
import { streamModel, decoder } from './stream.mjs'
import { setTimeout as pause } from 'node:timers/promises'
import assert from 'node:assert/strict'

const pairs = Number(process.argv[2] ?? 4)
assert.ok(Number.isInteger(pairs) && pairs > 0 && pairs <= 20)
const stop = new AbortController()
process.once('SIGINT', () => stop.abort())
const io = native(stop.signal)
const driver = desktop(io, { allowed: [lab], current: true, signal: stop.signal })
const policy =
  'Output only JSON Lines. One complete JSON object per physical line, with two keys: seq (integer starting at 1, increasing by 1) and click (one exact button name). No arrays, markdown or explanations. Repeated clicks require separate lines. Plan every action needed to finish. Allowed names: Add, Resume, Finish.'
const task =
  'Reach count 7 from 0. Add increments by one. Immediately after reaching 3 a mandatory pause occurs. Click Resume once at 3 before adding the remaining increments. Click Finish once at count 7. Return the full sequence.'
async function trial(pair, mode) {
  await driver.act({ click: 'Reset' }, await driver.read())
  await pause(200)
  let state = await driver.read()
  assert.match(state.text, /Ready • Count 0/)
  const messages = [
    { role: 'system', content: policy },
    { role: 'user', content: task + '\n' + state.text },
  ]
  const ctrl = new AbortController()
  const signal = AbortSignal.any([stop.signal, ctrl.signal, AbortSignal.timeout(30000)])
  const start = performance.now()
  const now = () => Math.round(performance.now() - start)
  const events = { pair, mode, clicks: [], tokens: null, success: false }
  const parse = decoder(['Add', 'Resume', 'Finish'], 9)
  let chain = Promise.resolve(),
    failure
  function queue(command) {
    chain = chain
      .then(async () => {
        signal.throwIfAborted()
        const live = await driver.read()
        if (live.windowId !== state.windowId || live.pid !== state.pid || live.text !== state.text)
          throw Error('Window changed')
        signal.throwIfAborted()
        const at = now()
        const r = await driver.act({ click: command.click }, live)
        if (!r.dispatched) throw Error('Input failed')
        events.clicks.push({ name: command.click, start: at, end: now() })
        await pause(20, undefined, { signal })
        state = await driver.read()
        if (state.text === live.text) {
          await pause(80, undefined, { signal })
          state = await driver.read()
        }
        if (state.text === live.text) throw Error('Unconfirmed action')
      })
      .catch((e) => {
        failure ??= e
        ctrl.abort()
      })
  }
  const backlog = []
  const release = (commands) => {
    for (const item of commands) {
      events.firstLine ??= now()
      if (mode === 'stream') queue(item)
      else backlog.push(item)
    }
  }
  try {
    for await (const part of streamModel(messages, signal)) {
      if (part.delta) {
        events.firstToken ??= now()
        release(parse(part.delta))
      }
      if (part.usage) events.tokens = part.usage.total_tokens
    }
    events.streamEnd = now()
    release(parse('', true))
    for (const item of backlog) queue(item)
  } catch (e) {
    failure ??= e
    ctrl.abort()
  }
  await chain
  events.elapsedMs = now()
  if (failure) events.error = failure.message.slice(0, 80)
  events.success =
    !failure &&
    events.clicks.map((c) => c.name).join(',') === 'Add,Add,Add,Resume,Add,Add,Add,Add,Finish' &&
    (await driver.read()).text.includes('Verified • 07')
  console.log(JSON.stringify(events))
}
try {
  await driver.act({ open: lab })
  for (let i = 0; i < pairs; i++)
    for (const m of i % 2 ? ['stream', 'buffer'] : ['buffer', 'stream']) await trial(i + 1, m)
} finally {
  io.close()
}
