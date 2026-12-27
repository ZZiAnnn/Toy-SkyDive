import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adaptiveSession } from './adaptive.mjs'
import { createScheduler } from './scheduler.mjs'

const signal = new AbortController().signal
const log = () => {}
const sourceURL = 'https://example.org/a',
  url = 'https://example.org/b'
const web = { sourceURL, allowed: [url] }
function sample() {
  let landed = false
  const events = []
  const driver = {
    read: async () => ({
      windowId: 8,
      pid: 3,
      focusedWindowId: 8,
      tree:
        '- AXWindow "test"\n  - [2] AXWebArea "' +
        (landed ? 'B' : 'A') +
        '" url="' +
        (landed ? url : sourceURL) +
        '"\n    - [3] AXStaticText = "Here is a test document with data about spiders."\n    - [4] AXLink "Next" url="' +
        url +
        '"',
    }),
    act: async (s) => {
      assert.equal(s.press, 4)
      events.push('click')
      landed = true
      return { dispatched: true }
    },
  }
  const model = async function* (messages) {
    if (JSON.parse(messages[1].content).links) {
      events.push('choose')
      yield { delta: '{"seq":1,"press":4}\n' }
    }
    await new Promise((r) => setImmediate(r))
    events.push('note')
    yield { delta: '{"seq":2,"note":"说明","quote":"document with data"}' }
  }
  return { opts: { signal, driver, web, model, task: 'Read a public article' }, events }
}
test('single scheduler uses program execution, guarded anticipation and streaming', async () => {
  const session = adaptiveSession()
  let phase = 0
  const driver = {
    read: async () => ({
      windowId: 8,
      focusedWindowId: 8,
      pid: 3,
      text:
        '- [1] AXButton "Go"\n- [2] AXButton "End"\n- AXStaticText = "' +
        ['Begin', 'Middle', 'Complete'][phase] +
        '"',
    }),
    act: async () => {
      phase++
      return { dispatched: true }
    },
  }
  const planner = async (messages) => ({
    content: JSON.stringify({
      steps: JSON.parse(messages[1].content[0].text).inFlight
        ? [{ click: 'End' }, { done: 'Complete' }]
        : [{ click: 'Go' }, { assert: 'Middle' }],
    }),
  })
  const r = await session.run({ driver, signal, log, planner, goal: 'Complete', task: 'Proceed' })
  assert.ok(r.verified)
  assert.equal(r.accepted, 1)
  assert.deepEqual(
    r.decisions.map((x) => x.mode),
    ['pipeline', 'program'],
  )
  const { opts, events } = sample()
  assert.equal((await session.run(opts)).mode, 'stream')
  assert.deepEqual(events, ['choose', 'click', 'note'])
})
test('explicit target can overlap with inference; an allowlist alone cannot authorize pre-click', async () => {
  const { opts, events } = sample()
  const result = await adaptiveSession().run({ ...opts, web: { ...web, follow: 'Next' } })
  assert.equal(result.mode, 'parallel')
  assert.deepEqual(events, ['click', 'note'])
})
test('target mismatch is fatal before any input, privacy modes fail closed', async () => {
  const { opts, events } = sample()
  await assert.rejects(
    adaptiveSession().run({ ...opts, web: { ...web, follow: 'Wrong' } }),
    /exactly one/,
  )
  opts.driver.privateView = true
  await assert.rejects(adaptiveSession().run(opts), /explicit online/)
  assert.deepEqual(events, [])
})
test('failure makes two turns conservative, no re-click on malformed tail', async () => {
  const session = adaptiveSession(),
    bad = sample()
  await assert.rejects(
    session.run({
      ...bad.opts,
      model: async function* () {
        yield { delta: '{"seq":1,"press":4}\n' }
        await new Promise((r) => setImmediate(r))
        yield { delta: 'not json' }
      },
    }),
  )
  assert.deepEqual(bad.events, ['click'])
  for (const mode of ['program', 'program', 'stream']) {
    const { opts, events } = sample()
    assert.equal((await session.run(opts)).mode, mode)
    assert.equal(events.at(-1), mode === 'program' ? 'click' : 'note')
  }
})
test('truncation defers navigation and repeated target names fail closed', () => {
  const policy = createScheduler()
  const links = [{ label: 'Go', url }]
  assert.equal(policy.select({ state: { truncated: true }, web: { links } }).mode, 'program')
  assert.throws(() =>
    policy.select({ state: {}, web: { links: [...links, ...links], follow: 'Go' } }),
  )
})
test('no overlapping input controllers inside a session', async () => {
  const session = adaptiveSession()
  const { opts } = sample()
  const one = session.run(opts)
  await assert.rejects(session.run(opts), /already executing/)
  await one
})
test('two planning misses upgrade only one subsequent call', () => {
  const s = createScheduler()
  assert.equal(s.effort(), 'off')
  s.outcome(false)
  assert.equal(s.effort(), 'off')
  s.outcome(false)
  assert.equal(s.effort(), 'low')
  assert.equal(s.effort(), 'off')
  s.outcome(false)
  s.outcome(true)
  assert.equal(s.effort(), 'off')
})
