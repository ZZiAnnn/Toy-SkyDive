import test from 'node:test'
import assert from 'node:assert/strict'
import { configuration } from './model.mjs'
import { summary } from './telemetry.mjs'
import { settle } from './monitor.mjs'

test('custom origins never inherit DSH credentials', () => {
  let reads = 0
  const env = { OPENSKY_BASE_URL: 'https://example.invalid/api/v1', TSINGHUA_API_KEY: 'private' }
  assert.throws(
    () =>
      configuration(env, () => {
        reads++
        return 'private'
      }),
    /OPENSKY_API_KEY/,
  )
  assert.equal(reads, 0)
  const cfg = configuration({ ...env, OPENSKY_API_KEY: 'custom', OPENSKY_MODEL: 'demo' })
  assert.equal(cfg.key, 'custom')
  assert.equal(cfg.url.href, 'https://example.invalid/api/v1/chat/completions')
  assert.equal(cfg.body.model, 'demo')
  assert.ok(!('reasoning_effort' in cfg.body))
})
test('local endpoint and default profile keep separate credentials', () => {
  assert.throws(() =>
    configuration({ OPENSKY_BASE_URL: 'http://example.invalid', OPENSKY_API_KEY: 'x' }),
  )
  const cfg = configuration({
    OPENSKY_BASE_URL: 'http://localhost:8080/v1/',
    OPENSKY_API_KEY: 'test',
  })
  assert.equal(cfg.url.port, '8080')
  assert.equal(configuration({}, () => 'local').body.reasoning_effort, 'low')
})
test('summaries omit entered text, delivery targets, errors and branches', () => {
  for (const e of [
    { event: 'dispatch', step: { type: 'secret' } },
    { event: 'plan', steps: [{ note: 'secret' }] },
    { event: 'replan', reason: 'secret' },
    { event: 'confirmed', goal: 'secret' },
    { event: 'branch', test: 'secret' },
  ]) {
    assert.ok(!JSON.stringify(summary(e)).includes('secret'))
  }
})
test('settle waits through progressive loads and has a hard upper bound', async () => {
  let clock = 0
  const sleep = async (n) => {
    clock += n
  }
  const opts = { quiet: 400, timeout: 1800, now: () => clock }
  await settle(async () => ({ text: clock < 360 ? 'a' : 'b' }), sleep, opts)
  assert.ok(clock >= 760 && clock < 1800)
  clock = 0
  await settle(async () => ({ text: String(clock) }), sleep, opts)
  assert.equal(clock, 1800)
})

import { provenance } from './grounding.mjs'
test('an ID must be in the task or visible labels, not in fields or headers', () => {
  const p = provenance('Read 2026-1122')
  const url = 'https://example.org/items/9876.54321'
  p.check('https://example.org/a/2026-1122')
  p.observe('App demo.test | 9876.54321\n- AXTextField = "9876.54321"')
  assert.throws(() => p.check(url), /Unobserved/)
  assert.throws(() => p.check('Read ' + url.replace('.54321', '%2E54321')), /Unobserved/)
  p.observe('- [17] AXLink "Record 9876.54321"')
  p.check(url)
})
import { requestConfig } from './model.mjs'
test('pin the mode per request without sending provider flags to third parties', () => {
  const env = { OPENSKY_API_KEY: 'mock', OPENSKY_JSON: '1' }
  const fast = requestConfig('off', env).body
  assert.deepEqual(fast.thinking, { type: 'disabled' })
  assert.equal(fast.reasoning_effort, undefined)
  const deliberate = requestConfig('low', env).body
  assert.deepEqual(deliberate.thinking, { type: 'enabled' })
  assert.equal(deliberate.reasoning_effort, 'low')
  assert.deepEqual(requestConfig('low', { ...env, OPENSKY_THINKING: 'off' }).body, fast)
  assert.equal(
    requestConfig('low', { ...env, OPENSKY_BASE_URL: 'https://example.invalid/' }).body.thinking,
    undefined,
  )
})
