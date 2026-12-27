import test from 'node:test'
import assert from 'node:assert/strict'
import { desktop, validateDesktop, shortcut } from './desktop.mjs'
import { validate } from './engine.mjs'
import { extract } from './values.mjs'

const signal = new AbortController().signal
const allowed = ['demo.app']
const input = { name: 'v', role: 'AXStaticText', kind: 'number', index: -1 }
test('desktop profile validates nested programs and denies unknown commands before dispatch', () => {
  const driver = desktop({}, { signal, allowed })
  const check = (s) => validate(s, false, 0, driver.validate)
  check([{ open: 'demo.app' }, { if: 'A', then: [{ key: 'command+l' }, { type: 'OK' }] }])
  for (const s of [
    { open: 'wrong.id' },
    { key: 'command+shell' },
    { press: -1 },
    { type: 'a\x00' },
    { scroll: 11 },
    { delay: 5000 },
    { capture: input },
    { write: 'v' },
    { eval: 'evil' },
  ])
    assert.throws(() => check([{ repeat: 2, do: [s] }]))
  assert.deepEqual(shortcut('command+shift+n'), { key: 'n', modifiers: ['command', 'shift'] })
})
test('numeric binding ignores AX indices, protected fields and direction marks', () => {
  const text =
    '- [24] AXStaticText = "17 × 24"\n- AXStaticText = "‎408"\n- AXSecureTextField = "42"'
  assert.equal(extract(text, input), '408')
  assert.throws(() => extract('- AXStaticText = "hello"', input))
})
test('control-only mode does not include document content, goal is scoped', () => {
  const d = desktop({}, { signal, allowed, local: true, controls: true, goalApp: 'demo.app' })
  const s = { text: 'App demo.app\n - [1] AXButton "New"\n - AXStaticText = "confidential"' }
  assert.match(d.describe(s), /New/)
  assert.doesNotMatch(d.describe(s), /confidential/)
  assert.equal(d.meets(s, 'confidential'), false)
  assert.equal(d.meets({ ...s, bundle: 'demo.app' }, 'confidential'), true)
  assert.equal(d.meets({ ...s, bundle: 'demo.app' }, 'demo.app'), false)
})
test('same-process replacement waits for delayed new window and stops on focus loss', async () => {
  const win = (id) => ({
    windowId: id,
    isOnScreen: true,
    title: 'demo',
    bounds: { width: 500, height: 500 },
  })
  let visible = [win(1)],
    checks = 0,
    clicked = false
  const rpc = async (method, args) => {
    if (method === 'listApps') return []
    if (method === 'getApp') return { pid: 10, appHandle: 'handle', bundleId: 'demo.app' }
    if (method === 'listWindows') {
      if (clicked && ++checks === 2) visible = [win(2)]
      return visible
    }
    if (method === 'getState')
      return {
        pid: 10,
        windowId: args.windowId,
        focusedWindowId: 1,
        windows: visible,
        tree: '- [1] AXButton "New"',
      }
    if (method === 'click') {
      clicked = true
      visible = []
      return { dispatched: true }
    }
    throw Error('unexpected ' + method)
  }
  const d = desktop({ rpc }, { signal, allowed, launchApp: async () => {} })
  await d.act({ open: 'demo.app' }, await d.read())
  await d.act({ click: 'New' }, await d.read())
  const s = await d.read()
  assert.equal(s.windowId, 2)
  await assert.rejects(d.act({ type: 'hello' }, s), /Focus changed/)
})

import { secureFocus } from './desktop.mjs'
test('secure fields are recognized by AX metadata, not rendered code', () => {
  assert.ok(secureFocus('- [4] AXTextField focused subrole=AXSecureTextField "Password"'))
  assert.ok(secureFocus('    - AXSecureTextField focused'))
  assert.ok(!secureFocus('- [32] AXTextArea "file content" = "AXSecureTextField focused"'))
  assert.ok(!secureFocus('- AXTextArea focused = "var role = AXSecureTextField"'))
  assert.ok(!secureFocus('- AXSecureTextField "focused"'))
})
