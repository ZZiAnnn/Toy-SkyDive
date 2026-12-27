import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from './engine.mjs'
import { resolveControl, excerpt } from './context.mjs'
import { desktop } from './desktop.mjs'
import { setTimeout as delay } from 'node:timers/promises'

const signal = new AbortController().signal
const log = () => {}
const answer = (steps) => ({ content: JSON.stringify({ steps }) })
const rows = '- [13] AXLink expanded=false "Search"\n- [29] AXButton subrole=AXSearchField "Search"'
test('ambiguous click reports candidates without dispatching; model uses alternate index', async () => {
  let text = rows,
    seen = 0
  const driver = {
    read: async () => ({ text }),
    validate: (s) => assert.equal(s.press, 13),
    act: async (step) => {
      if (step.click) resolveControl(text, step.click)
      assert.equal(step.press, 13)
      text = 'Target loaded'
      return { dispatched: true }
    },
  }
  const planner = async (messages) => {
    if (seen++ === 0) return answer([{ click: 'Search' }])
    const { feedback } = JSON.parse(messages[1].content[0].text)
    assert.match(feedback, /\[13\] Link.*\[29\] Button/)
    return answer([{ press: 13 }])
  }
  const r = await run({ planner, driver, signal, log, goal: 'Target loaded' })
  assert.ok(r.verified)
  assert.equal(r.actions, 1)
})
test('a repeated failed click only reaches the driver once', async () => {
  let calls = 0
  const driver = {
    read: async () => ({ text: rows }),
    act: async () => {
      calls++
      resolveControl(rows, 'Search')
    },
  }
  const r = await run({ driver, signal, log, planner: async () => answer([{ click: 'Search' }]) })
  assert.equal(calls, 1)
  assert.equal(r.blocked, 2)
  assert.equal(r.reason, 'no-progress')
})
test('UI change releases a failed control; nested deliberate repeats still work', async () => {
  let text = 'A',
    n = 0
  const driver = {
    read: async () => ({ text }),
    act: async () => {
      if (!n++) {
        text = 'B'
        throw Error('Old snapshot')
      }
      text = 'finished'
      return { dispatched: true }
    },
  }
  const r = await run({
    driver,
    signal,
    log,
    goal: 'finished',
    planner: async () => answer([{ click: 'Next' }]),
  })
  assert.equal(n, 2)
  assert.ok(r.verified)
})
test('task terms retrieve the end of a long snapshot without a special query', () => {
  const text =
    'AXGroup repeated text\n'.repeat(5000) +
    '- [932] AXLink "Item 73"\n- AXStaticText = "Interleaved transport networks"'
  const out = excerpt(text, null, 14000, 'Compare papers on interleaved transport networks')
  assert.match(out, /\[932\]/)
  assert.ok(out.length <= 14000)
})
test('one stale observation does not consume the final planning round', async () => {
  let n = 0
  const driver = { read: async () => ({ text: n ? 'Ready' : 'Loading' }) }
  const planner = async (_, s) => {
    if (n++ === 0) await delay(1000, null, { signal: s })
    return answer([{ done: 'Ready' }])
  }
  const result = await run({ driver, signal, log, planner, rounds: 1 })
  assert.ok(result.verified)
  assert.equal(result.stale, 1)
  assert.equal(result.calls, 2)
})
test('all evidence has to coexist in the target application', () => {
  const d = desktop(
    {},
    { allowed: ['test.app'], goalApp: 'test.app', required: ['Alpha', 'Beta'], signal },
  )
  const s = { text: '- AXStaticText = "Alpha Done"', bundle: 'test.app' }
  assert.ok(!d.meets(s, 'Done'))
  s.text += '\n- AXStaticText = "Beta"'
  assert.ok(d.meets(s, 'Done'))
})
