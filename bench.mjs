// Live DSH benchmark. Only the isolated Lab is targeted. No model calls.
import { native, lab } from './native.mjs'
import { desktop } from './desktop.mjs'
import { run } from './engine.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const count = Number(process.argv[2] ?? 3)
assert.ok(Number.isInteger(count) && count > 0 && count <= 20)
const ctrl = new AbortController()
process.once('SIGINT', () => ctrl.abort())
const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(120000)])
const io = native(signal)
let metrics = {}
const driver = desktop(
  {
    rpc(method, params) {
      metrics[method] = (metrics[method] ?? 0) + 1
      return io.rpc(method, params)
    },
  },
  { allowed: [lab], current: true, signal },
)
const program = [
  { repeat: 7, do: [{ click: 'Add' }, { if: 'Paused', then: [{ click: 'Resume' }] }] },
  { click: 'Finish' },
  { done: 'Verified' },
]
try {
  await driver.act({ open: lab })
  for (let i = 0; i < count; i++) {
    await driver.act({ click: 'Reset' }, await driver.read())
    await sleep(180, undefined, { signal })
    assert.match((await driver.read()).text, /Ready • Count 0/)
    metrics = {}
    const r = await run({ driver, signal, offline: program, goal: 'Verified • 07', log: () => {} })
    assert.ok(r.verified)
    assert.equal(r.actions, 9)
    assert.equal(r.branches, 7)
    assert.equal(r.calls, 0)
    const measured = { ...metrics }
    assert.match((await driver.read()).text, /Verified • 07/)
    console.log(
      JSON.stringify({
        run: i + 1,
        ms: r.elapsedMs,
        reads: r.reads,
        rpc: measured,
        actions: r.actions,
      }),
    )
  }
} finally {
  io.close()
}
