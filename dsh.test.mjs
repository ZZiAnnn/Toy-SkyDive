import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { run } from './engine.mjs'
import { checkTarget } from './desktop.mjs'

const base = { signal: new AbortController().signal, log: () => {} }

test('checkTarget rejects reused indices and cross-window pointer events', () => {
  const a = { windowId: 11, pid: 17, text: '- [4] AXButton "Continue"' }
  assert.doesNotThrow(() => checkTarget({ press: 4 }, a, { ...a }))
  assert.throws(
    () => checkTarget({ press: 4 }, a, { ...a, text: '- [4] AXButton "Cancel"' }),
    /index changed/,
  )
  assert.throws(() => checkTarget({ press: 9 }, a, a), /index changed/)
  assert.throws(() => checkTarget({ point: [2, 3] }, a, { ...a, pid: 19 }), /window changed/)
  assert.throws(
    () => checkTarget({ drag: [1, 2, 3, 4] }, a, { ...a, windowId: 12 }),
    /window changed/,
  )
})

test('DSH snapshot after a click feeds both branch and next input', async () => {
  let n = 0,
    reads = 0
  const driver = {
    adaptive: true,
    read: async () => ({ text: 'count ' + n, snapshotId: ++reads }),
    act: async (step, s) => {
      assert.equal(s.snapshotId, reads)
      assert.equal(s.text, 'count ' + n++)
      return { dispatched: true }
    },
  }
  const result = await run({
    ...base,
    driver,
    offline: [{ click: 'start' }, { if: 'count 1', then: [{ click: 'continue' }] }],
    goal: 'count 2',
  })
  assert.equal(result.verified, true)
  assert.equal(reads, 3)
})

test('adaptive mode rechecks delayed updates before a conditional', async () => {
  let text = 'Ready'
  const driver = {
    adaptive: true,
    read: async () => ({ text }),
    act: async (step) => {
      if (step.click === 'start') {
        await wait(80)
        setTimeout(() => {
          text = 'Paused'
        }, 40)
      } else text = 'Done'
      return { dispatched: true }
    },
  }
  const r = await run({
    ...base,
    driver,
    offline: [{ click: 'start' }, { if: 'Paused', then: [{ click: 'continue' }] }],
    goal: 'Done',
  })
  assert.equal(r.verified, true)
  assert.equal(r.actions, 2)
})

test('new observation right after inference supersedes stale plans', async () => {
  let text = 'Old'
  const driver = {
    read: async () => ({ text }),
    act: async () => assert.fail('Must not dispatch stale input'),
  }
  const r = await run({
    ...base,
    driver,
    rounds: 1,
    planner: async () => {
      text = 'New'
      return { content: '{"steps":[{"click":"old"}]}' }
    },
  })
  assert.equal(r.actions, 0)
  assert.equal(r.verified, false)
  assert.equal(r.replans, 1)
})

import { provenance } from './grounding.mjs'
test('bare domains require visible numeric path IDs too', () => {
  const p = provenance('Find a paper')
  for (const path of [
    'arxiv.org/abs/2405.05254',
    'host.example:8080/item/2405%2E05254',
    'www.example.net/record/123456',
  ])
    assert.throws(() => p.check(path), /Unobserved/)
  p.check('example.org/query?q=123456')
  p.observe('- [5] AXLink "Item 2405.05254"')
  p.check('论文（arxiv.org/abs/2405.05254，版本 20261228）')
})
test('guessed URL never reaches DSH and a search can be replanned', async () => {
  const events = []
  let turns = 0
  const driver = {
    validate: () => {},
    read: async () => ({ text: events.length ? 'Loaded' : 'Page' }),
    act: async (step) => {
      events.push(step.type)
      return { dispatched: true }
    },
  }
  const r = await run({
    ...base,
    driver,
    task: 'Look it up',
    goal: 'Loaded',
    grounded: true,
    planner: async () => ({
      content: JSON.stringify({
        steps: [{ type: turns++ ? 'keyword search' : 'example.org/record/123456' }],
      }),
    }),
  })
  assert.deepEqual(events, ['keyword search'])
  assert.equal(r.replans, 1)
  assert.ok(r.verified)
})

import { describeAX } from './desktop.mjs'
test('truncated native snapshots and model-side excerpts are distinct', () => {
  assert.match(describeAX({ text: 'one', truncated: true }), /PARTIAL AX/)
  assert.match(describeAX({ text: 'something '.repeat(1700) }), /Ranked excerpts/)
  assert.equal(describeAX({ text: 'one' }), 'one')
})
test('grounded plan fails before moving focus to type an unseen URL', async () => {
  let dispatched = 0
  const driver = {
    read: async () => ({ text: 'No evidence yet' }),
    validate: () => {},
    act: async () => {
      dispatched++
      return { dispatched: true }
    },
  }
  const planner = async () => ({
    content: JSON.stringify({
      steps: [{ key: 'command+l' }, { type: 'example.org/record/123456' }],
    }),
  })
  const r = await run({ ...base, driver, planner, task: 'Look it up', grounded: true, rounds: 1 })
  assert.equal(dispatched, 0)
  assert.equal(r.replans, 1)
})

test('planner receives successful wait receipts instead of a no-change error', async () => {
  const driver = { read: async () => ({ text: 'First loaded' }) }
  let calls = 0
  const planner = async (messages) => {
    const data = JSON.parse(messages[1].content[0].text)
    if (!calls++) return { content: '{"steps":[{"wait":"First"}]}' }
    assert.deepEqual(data.previousChecks, [{ test: 'First', matched: true }])
    assert.match(data.feedback, /checks succeeded/)
    return { content: '{"steps":[{"done":"loaded"}]}' }
  }
  const r = await run({ ...base, driver, planner, rounds: 2 })
  assert.ok(r.verified)
})

import { validateDesktop } from './desktop.mjs'
test('mistyped key chords require replanning, never conversion to an action', () => {
  assert.throws(() => validateDesktop({ type: 'command+l' }, 'search'), /Shortcut/)
  assert.doesNotThrow(() => validateDesktop({ type: 'command+l' }, 'type command+l literally'))
  assert.doesNotThrow(() => validateDesktop({ key: 'command+l' }))
})

import { checkpoints, readNotes } from './checkpoints.mjs'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('notes persist without overwriting earlier sessions or replaying actions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'open-sky-')),
    file = join(root, 'test.jsonl')
  const out = checkpoints(file)
  try {
    const driver = { read: async () => ({ text: 'ok' }) }
    await run({ ...base, driver, offline: [{ note: 'one' }, { note: 'two' }], onNotes: out.save })
    out.close()
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.throws(() => checkpoints(file).save(['overwrite']), /EEXIST/)
    const result = await run({
      ...base,
      driver,
      initialNotes: readNotes(file),
      rounds: 1,
      planner: async (messages) => {
        const q = JSON.parse(messages[1].content[0].text)
        assert.deepEqual(q.notes, ['one', 'two'])
        assert.equal(q.budget.plansIncludingThis, 1)
        assert.equal(q.previousActions.length, 0)
        return { content: '{"steps":[{"done":"ok"}]}' }
      },
    })
    assert.ok(result.verified)
  } finally {
    out.close()
    rmSync(root, { recursive: true, force: true })
  }
})
