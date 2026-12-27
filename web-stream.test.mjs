import { test } from 'node:test'
import assert from 'node:assert/strict'
import { page, eligibleLinks, readTurn } from './web-stream.mjs'
const sourceURL = 'https://example.org/intro',
  dest = 'https://example.org/next'
const body = 'This is a simple public example with enough text to read.'
const note = '{"seq":2,"note":"示例正文","quote":"simple public example"}'
const first = '{"seq":1,"press":7}\n'
function snap(url = sourceURL, label = 'Next') {
  return {
    pid: 1,
    windowId: 2,
    focusedWindowId: 2,
    tree:
      '- AXWindow "Page"\n  - [1] AXWebArea "' +
      (url === dest ? 'Next page' : 'Intro') +
      '" url="' +
      url +
      '"\n    - [5] AXStaticText = "' +
      body +
      '"\n    - [7] AXLink "' +
      label +
      '" url="' +
      dest +
      '"\n  - [9] AXTextField = "private metadata"',
  }
}
function setup() {
  const events = []
  let url = sourceURL
  const driver = {
    read: async () => snap(url),
    act: async (step) => {
      assert.deepEqual(step, { press: 7 })
      events.push('click')
      url = dest
      return { dispatched: true }
    },
  }
  const model = async function* () {
    yield { delta: first.slice(0, 9) }
    assert.ok(!events.length)
    yield { delta: first.slice(9) }
    await new Promise((r) => setImmediate(r))
    events.push('note')
    yield { delta: note }
  }
  return {
    events,
    opts: {
      driver,
      sourceURL,
      allowed: [dest],
      task: 'read',
      signal: new AbortController().signal,
      model,
    },
  }
}
test('streaming releases a complete authorized line before the source note, serial waits', async () => {
  for (const incremental of [true, false]) {
    const { events, opts } = setup()
    const r = await readTurn({ ...opts, incremental })
    assert.equal(r.destination, dest)
    assert.deepEqual(events, incremental ? ['click', 'note'] : ['note', 'click'])
  }
})
test('page input is scoped to content and exact allowed origins', () => {
  const p = page(snap())
  assert.equal(p.text, body)
  assert.deepEqual(eligibleLinks(p, []), [])
  const url = 'https://outside.test/next'
  assert.deepEqual(eligibleLinks({ ...p, links: [{ url }] }, [url]), [])
})
test('changed link never dispatched', async () => {
  const { events, opts } = setup()
  let reads = 0
  opts.driver.read = async () => snap(sourceURL, reads++ ? 'Changed' : 'Next')
  await assert.rejects(readTurn({ ...opts, incremental: true }), /Stale/)
  assert.ok(!events.includes('click'))
})
test('malformed trailing command stops without replay', async () => {
  const { events, opts } = setup()
  opts.model = async function* () {
    yield { delta: first }
    await new Promise((r) => setImmediate(r))
    yield { delta: first }
  }
  await assert.rejects(readTurn({ ...opts, incremental: true }), /sequence/)
  assert.deepEqual(events, ['click'])
})
test('unsupported source quote prevents buffered dispatch', async () => {
  const { events, opts } = setup()
  opts.model = async function* () {
    yield { delta: first + note.replace('simple public example', 'nonexistent text') }
  }
  await assert.rejects(readTurn(opts), /evidence/)
  assert.deepEqual(events, [])
})
