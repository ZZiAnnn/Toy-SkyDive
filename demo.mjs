// Offline walkthrough. No model, network, credentials or desktop session.
import { run } from './engine.mjs'
import { resolveControl } from './context.mjs'
import { logger } from './telemetry.mjs'
const signal = new AbortController().signal
let value = 0
let paused = false
const driver = {
  async read() {
    const label = paused ? 'Continue' : 'Add'
    return { text: '- [1] AXButton "' + label + '"\n- AXStaticText = "Count ' + value + '"' }
  },
  async act(step, s) {
    resolveControl(s.text, step.click)
    if (paused) paused = false
    else paused = ++value === 2
    return { dispatched: true }
  },
}
const offline = [
  { repeat: 4, do: [{ click: 'Add' }, { if: 'Continue', then: [{ click: 'Continue' }] }] },
  { done: 'Count 4' },
]
const result = await run({ driver, signal, offline, log: logger(true) })
if (!result.verified || value !== 4 || paused || result.calls !== 0) process.exitCode = 1
