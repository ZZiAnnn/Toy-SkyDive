import test from 'node:test'
import assert from 'node:assert/strict'
import { run, validate } from './engine.mjs'
import { watchedPlan } from './monitor.mjs'
import { setTimeout as delay } from 'node:timers/promises'
const signal = new AbortController().signal
const mock = () => {
  let n = 0
  return {
    read: async () => ({ text: 'Count ' + n }),
    act: async () => {
      n++
      return { dispatched: true }
    },
  }
}
const log = () => {}
test('bounded program and coordinate admission', () => {
  for (const s of [
    [{ repeat: 26, do: [] }],
    [{ point: [1, 2] }],
    [{ click: 'A', shell: 'ls' }],
    [{ if: '', then: [] }],
    [{ repeat: 20, do: [{ repeat: 20, do: [{ click: 'A' }] }] }],
  ])
    assert.throws(() => validate(s))
  assert.throws(() => validate([{ drag: [0, 1, 2, 1001] }], true))
  validate([{ point: [100, 300] }], true)
})
test('fresh reads and conditional dispatch', async () => {
  const result = await run({
    driver: mock(),
    signal,
    log,
    goal: 'Count 3',
    offline: [{ repeat: 2, do: [{ click: 'A' }, { if: 'Count 1', then: [{ click: 'B' }] }] }],
  })
  assert.equal(result.actions, 3)
  assert.equal(result.verified, true)
})
test('external criterion overrides false completion', async () => {
  const result = await run({
    driver: mock(),
    signal,
    log,
    goal: 'Count 7',
    offline: [{ done: 'Count' }],
  })
  assert.equal(result.verified, false)
})
test('observation change aborts pending inference', async () => {
  await assert.rejects(
    watchedPlan({
      driver: mock(),
      baseline: 'old',
      signal,
      interval: 5,
      onRead: () => {},
      ask: (s) => delay(200, 1, { signal: s }),
    }),
    /Observation changed/,
  )
})
test('stop prevents remaining clicks', async () => {
  const c = new AbortController(),
    driver = mock()
  setTimeout(() => c.abort(), 20)
  await assert.rejects(
    run({ driver, log, signal: c.signal, offline: [{ repeat: 5, do: [{ click: 'x' }] }] }),
  )
  assert.equal((await driver.read()).text, 'Count 1')
})
test('plan only does not dispatch', async () => {
  const driver = mock()
  await run({ driver, signal, log, preview: true, offline: [{ click: 'A' }] })
  assert.equal((await driver.read()).text, 'Count 0')
})
