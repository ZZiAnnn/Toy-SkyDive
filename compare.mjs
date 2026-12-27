// Compare real model calls while keeping the target, reset and success
// checks identical. No scripted model responses or simulated delays.
import { native, lab } from './native.mjs'
import { desktop } from './desktop.mjs'
import { run } from './engine.mjs'
import { infer } from './model.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
const pairs = Number(process.argv[2] ?? 3)
assert.ok(Number.isInteger(pairs) && pairs >= 1 && pairs <= 20)
const scenario = process.argv[3] ?? 'split'
assert.ok(['split', 'free', 'default'].includes(scenario))
const task =
  scenario === 'default'
    ? 'From the current counter, reach exactly 7 by clicking Add. After each Add, if the status contains Paused, click Resume before continuing. Then click Finish. Success evidence is Verified.'
    : scenario === 'free'
      ? 'From 0 reach 7 by clicking Add, handle the pause by clicking Resume, then Finish. Verify the result. Choose your own batch size. Do not reset.'
      : 'Calibrate the counter to exactly 7 and Finish. Two separate batches are required. Batch 1: starting at 0, click Add until the mandatory pause at 3. End this batch with {"assert":"Paused"} and stop the JSON steps there. Batch 2: starting at the pause at 3, click Resume, continue adding to 7, then click Finish and end with {"done":"Verified"}. Only click, repeat, assert and done steps are allowed. If Paused is already shown proceed directly to Batch 2. Use repeat for repeated clicks. If recovering, use the current screen to continue without resetting. No other actions.'
const controller = new AbortController()
process.once('SIGINT', () => controller.abort())
const signal = controller.signal
const io = native(signal)
const driver = desktop(io, { allowed: [lab], current: true, signal })
const emit = (e) => console.log(JSON.stringify({ scenario, ...e }))
try {
  await driver.act({ open: lab })
  for (let i = 0; i < pairs; i++) {
    for (const pipeline of i % 2 ? [true, false] : [false, true]) {
      const pair = i + 1,
        mode = pipeline ? 'pipeline' : 'serial'
      await driver.act({ click: 'Reset' }, await driver.read())
      await sleep(200, undefined, { signal })
      assert.match((await driver.read()).text, /Ready • Count 0/)
      const started = performance.now(),
        actions = []
      let requests = 0
      const clock = () => Math.round(performance.now() - started)
      const planner = async (messages, s) => {
        const call = ++requests
        const t = clock()
        try {
          const result = await infer(messages, s)
          emit({
            pair,
            mode,
            model: result.model,
            call,
            start: t,
            end: clock(),
            tokens: result.usage?.total_tokens,
          })
          return result
        } catch (e) {
          emit({ pair, mode, call, start: t, end: clock(), aborted: s.aborted })
          throw e
        }
      }
      const log = (e) => {
        if (e.event === 'dispatch' && e.step.delay === undefined && e.step.find === undefined)
          actions.push(e.step.click)
        if (e.event !== 'state') emit({ pair, mode, ...e })
      }
      const r = await run({
        driver,
        signal: AbortSignal.any([signal, AbortSignal.timeout(70000)]),
        pipeline,
        pipelineHint: false,
        task,
        goal: 'Verified • 07',
        planner,
        log,
        rounds: 5,
      })
      const actual = await driver.read()
      const correct = actions.join(',') === 'Add,Add,Add,Resume,Add,Add,Add,Add,Finish'
      emit({
        pair,
        mode,
        event: 'check',
        correct,
        success: r.verified && actual.text.includes('Verified • 07') && correct,
      })
    }
  }
} finally {
  io.close()
}
