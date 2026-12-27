import { logger } from './telemetry.mjs'
import { parseArgs } from 'node:util'
import { native, attach, lab } from './native.mjs'
import { run } from './engine.mjs'
import { setTimeout as delay } from 'node:timers/promises'
const { values: o } = parseArgs({
  options: Object.fromEntries(
    [
      'app',
      'window',
      'task',
      'goal',
      'vision',
      'execute',
      'single',
      'offline',
      'doctor',
      'reset',
      'verbose',
      'pipeline',
    ].map((k, i) => [k, { type: i < 4 ? 'string' : 'boolean' }]),
  ),
})
const ctrl = new AbortController()
const stop = () => ctrl.abort(Error('Stopped'))
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
const timer = setTimeout(stop, 180000)
const io = native(ctrl.signal)
const demo = !o.app
const task =
  o.task ??
  'From the current counter, reach exactly 7 by clicking Add. After each Add, if the status contains Paused, click Resume before continuing. Then click Finish. Success evidence is Verified.'
try {
  if (o.doctor) console.log(await io.rpc('getCapabilities'))
  else {
    if (!demo && (!o.task || !o.goal || o.offline || o.reset))
      throw Error('Use --app --task --goal. Reset and offline are lab-only.')
    const driver = await attach(io, o.app || lab, o.window)
    if (o.reset) {
      await driver.act({ click: 'Reset' }, await driver.read())
      await delay(180)
    }
    const offline = o.offline
      ? [
          { repeat: 7, do: [{ click: 'Add' }, { if: 'Paused', then: [{ click: 'Resume' }] }] },
          { click: 'Finish' },
          { done: 'Verified' },
        ]
      : undefined
    const result = await run({
      driver,
      pipeline: o.pipeline,
      task,
      signal: ctrl.signal,
      offline,
      vision: o.vision,
      single: o.single,
      rounds: o.single ? 15 : 5,
      goal: o.goal ?? 'Verified • 07',
      preview: !demo && !o.execute,
      log: logger(o.verbose || (!demo && !o.execute)),
    })
    if (!result.preview && !result.verified) process.exitCode = 1
  }
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
} finally {
  clearTimeout(timer)
  io.close()
}
