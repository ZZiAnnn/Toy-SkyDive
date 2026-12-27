import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { run } from './engine.mjs'
import { checkpoint, allowedDraft, reached } from './pipeline.mjs'

const first = [{ click: 'Advance' }, { assert: 'Halfway' }]
const second = [{ click: 'Complete' }, { done: 'Success' }]
const reply = (steps) => ({ content: JSON.stringify({ steps }), usage: { total_tokens: 12 } })
function screen(label) {
  return {
    pid: 1,
    windowId: 22,
    focusedWindowId: 22,
    text:
      '- AXWindow "Lab"\n- AXStaticText = "' +
      label +
      '"\n- [2] AXButton "Advance"\n- [3] AXButton "Complete"',
  }
}
function fixture() {
  let phase = 0
  const actions = [],
    phases = [],
    events = []
  const driver = {
    read: async () => screen(['Start', 'Halfway', 'Success'][phase]),
    act: async (s) => {
      actions.push(s.click)
      phase++
      return { dispatched: true }
    },
  }
  async function planner(messages, signal) {
    const input = JSON.parse(messages[1].content[0].text)
    phases.push({ phase, input })
    if (input.inFlight) await sleep(30, undefined, { signal })
    return reply(phases.length === 1 ? first : second)
  }
  const options = {
    driver,
    planner,
    rounds: 3,
    task: 'Two phases',
    pipeline: true,
    goal: 'Success',
    signal: new AbortController().signal,
    log: (e) => events.push(e),
  }
  return { options, actions, phases, events }
}

test('real execution can overlap a model promise, never dispatch before validation', async () => {
  const { options, phases, actions, events } = fixture()
  const result = await run(options)
  assert.equal(result.verified, true)
  assert.equal(result.calls, 2)
  assert.equal(result.tokens, 24)
  assert.equal(result.accepted, 1)
  assert.ok(result.overlapMs > 0)
  assert.equal(phases[1].phase, 0)
  assert.deepEqual(phases[1].input.inFlight, first)
  assert.deepEqual(actions, ['Advance', 'Complete'])
  const order = events.filter((e) => ['dispatch', 'prefetch', 'accept'].includes(e.event))
  assert.deepEqual(
    order.map((e) => e.event),
    ['prefetch', 'dispatch', 'accept', 'dispatch'],
  )
})
test('serial mode starts the second request after the first input', async () => {
  const { options, phases } = fixture()
  const r = await run({ ...options, pipeline: false })
  assert.equal(r.prefetches, 0)
  assert.equal(phases[1].phase, 1)
  assert.ok(r.verified)
})
test('stale target, changed control or modal never pass the checkpoint', () => {
  const a = screen('Start'),
    b = screen('Halfway')
  for (const patch of [
    { pid: 7 },
    { windowId: 23 },
    { focusedWindowId: 33 },
    { truncated: true },
    { text: b.text + '\n- AXSheet' },
    { text: b.text.replace('Complete', 'Different') },
  ])
    assert.ok(!reached(a, { ...b, ...patch }, 'Halfway'))
  assert.ok(!reached(a, a, 'Halfway'))
  assert.ok(!checkpoint(first, b))
  assert.ok(!checkpoint(first, { ...a, text: a.text + '\n- AXWebArea' }))
  assert.ok(!allowedDraft([{ type: 'hello' }], a))
  assert.ok(!allowedDraft([{ repeat: 2, do: [{ press: 3 }] }], a))
})
test('the executor discards a valid-looking plan on unexpected UI', async () => {
  const { options, actions } = fixture()
  const read = options.driver.read
  options.driver.read = async () => {
    const s = await read()
    if (actions.length) s.text += '\n- AXAlert'
    return s
  }
  const r = await run({
    ...options,
    rounds: 2,
    planner: async (messages) => {
      const input = JSON.parse(messages[1].content[0].text)
      if (input.inFlight) return reply(second)
      return reply(actions.length ? [] : first)
    },
  })
  assert.equal(r.discarded, 1)
  assert.equal(r.verified, false)
  assert.deepEqual(actions, ['Advance'])
})
test('reject unsafe speculation, fall back to a fresh serial response', async () => {
  const { options, actions } = fixture()
  const p = options.planner
  const r = await run({
    ...options,
    planner: async (messages, s) => {
      if (JSON.parse(messages[1].content[0].text).inFlight) return reply([{ key: 'Return' }])
      return p(messages, s)
    },
  })
  assert.equal(r.discarded, 1)
  assert.equal(r.calls, 3)
  assert.equal(r.accepted, 0)
  assert.deepEqual(actions, ['Advance', 'Complete'])
})
test('end of task cancels in-flight request even if a checkpoint was planned', async () => {
  const { options, actions } = fixture()
  let cancelled = false
  const r = await run({
    ...options,
    goal: 'Other test',
    driver: { ...options.driver, meets: (s) => s.text.includes('Halfway') },
    planner: async (messages, s) => {
      if (!JSON.parse(messages[1].content[0].text).inFlight) return reply(first)
      s.addEventListener('abort', () => {
        cancelled = true
      })
      await sleep(5000, undefined, { signal: s })
      return reply(second)
    },
  })
  assert.ok(cancelled)
  assert.equal(r.discarded, 1)
  assert.deepEqual(actions, ['Advance'])
})
test('no speculation for private, vision, preview or last-round modes', async () => {
  for (const settings of [
    { privateView: true },
    { vision: true },
    { preview: true },
    { rounds: 1 },
  ]) {
    const { options } = fixture()
    options.driver.privateView = settings.privateView
    options.driver.shot = async () => null
    const r = await run({ ...options, ...settings })
    assert.equal(r.prefetches, 0)
  }
})

import { applicable } from './pipeline.mjs'
test('partial plans, repeated checkpoints and disabled initial targets are rejected', () => {
  const state = screen('Halfway')
  assert.ok(applicable(second, state, 'Halfway'))
  assert.ok(!applicable(first, state, 'Halfway'))
  assert.ok(!applicable([{ click: 'Complete' }], state, 'Halfway'))
  assert.ok(
    !applicable(
      second,
      { ...state, text: state.text.replace('AXButton "Complete"', 'AXButton disabled "Complete"') },
      'Halfway',
    ),
  )
})
test('stale observation while waiting cancels proposal without replaying the prefix', async () => {
  const { options, actions } = fixture()
  let changed = false,
    aborted = false
  const read = options.driver.read
  options.driver.read = async () => (changed ? screen('External change') : read())
  const r = await run({
    ...options,
    rounds: 2,
    planner: async (messages, s) => {
      if (!JSON.parse(messages[1].content[0].text).inFlight)
        return reply(actions.length ? [] : first)
      setTimeout(() => (changed = true), 200)
      s.addEventListener('abort', () => (aborted = true))
      await sleep(2000, undefined, { signal: s })
      return reply(second)
    },
  })
  assert.equal(r.discarded, 1)
  assert.ok(aborted)
  assert.deepEqual(actions, ['Advance'])
})
test('failure in the prefix cancels the pending proposal and counts the wasted request', async () => {
  const { options } = fixture()
  let aborted = false
  options.driver.act = async () => {
    throw Error('Control disabled')
  }
  const r = await run({
    ...options,
    rounds: 2,
    planner: async (messages, s) => {
      const input = JSON.parse(messages[1].content[0].text)
      if (!input.inFlight) return reply(input.feedback ? [] : first)
      s.addEventListener('abort', () => (aborted = true))
      await sleep(2000, undefined, { signal: s })
      return reply(second)
    },
  })
  assert.ok(aborted)
  assert.equal(r.discarded, 1)
  assert.equal(r.calls, 3)
  assert.equal(r.actions, 0)
})

test('terminal assertion never incurs a second request', async () => {
  const { options } = fixture()
  const r = await run({ ...options, goal: 'Halfway' })
  assert.ok(r.verified)
  assert.equal(r.prefetches, 0)
  assert.equal(r.calls, 1)
})
