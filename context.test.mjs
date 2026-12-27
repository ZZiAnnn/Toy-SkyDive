import assert from 'node:assert/strict'
import test from 'node:test'
import { excerpt } from './context.mjs'
import { run } from './engine.mjs'
test('search after preview boundary keeps nearby AX indices', () => {
  const s = 'x'.repeat(100000) + '\n- [1234] AXLink "Delta"\n- [1235] AXStaticText = "Target"'
  assert.equal(excerpt(s).length, 14000)
  assert.match(excerpt(s, 'target'), /1234.*Delta/)
  assert.match(excerpt(s, 'absent'), /No match/)
})
test('notes survive a new inference round without native input', async () => {
  let rounds = 0
  const planner = async (messages) => {
    const data = JSON.parse(messages[1].content[0].text)
    if (rounds++) assert.deepEqual(data.notes, ['Example'])
    return {
      content: JSON.stringify({
        steps: [rounds === 1 ? { note: 'Example' } : { done: 'visible' }],
      }),
    }
  }
  const r = await run({
    driver: { read: async () => ({ text: 'visible' }) },
    rounds: 2,
    planner,
    signal: new AbortController().signal,
    log: () => {},
  })
  assert.equal(r.actions, 0)
  assert.equal(r.calls, 2)
  assert.equal(r.verified, true)
})
