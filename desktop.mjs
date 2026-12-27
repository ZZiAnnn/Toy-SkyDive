import { excerpt } from './context.mjs'
import { validCapture, slot, extract, values } from './values.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { surface } from './native.mjs'
const launch = promisify(execFile)
const tools = {
  find: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 150,
  capture: validCapture,
  write: slot,
  open: (v) => typeof v === 'string' && /^[\w-]+(?:\.[\w-]+)+$/.test(v),
  window: (v) => Number.isSafeInteger(v) && v > 0,
  key: (v) =>
    typeof v === 'string' &&
    /^(?:(?:command|shift|option|control)\+)*(?:[a-z0-9.,=\-\/]|return|enter|tab|space|escape|up|down|left|right|home|end|pageup|pagedown)$/i.test(
      v,
    ) &&
    v.length > 0 &&
    !v.endsWith('+'),
  type: (v) =>
    typeof v === 'string' && v.length > 0 && v.length <= 1500 && !/[\x00-\x08\x0b-\x1f]/.test(v),
  press: (v) => Number.isSafeInteger(v) && v >= 0,
  scroll: (v) => Number.isInteger(v) && Math.abs(v) <= 10 && v !== 0,
  delay: (v) => Number.isInteger(v) && v >= 0 && v <= 4000,
}
// Never convert inferred text into a shortcut automatically. Explicit
// user requests to type shortcut notation can still pass it verbatim.
export function validateDesktop(step, task = '') {
  const keys = Object.keys(step)
  if (keys.length !== 1 || !Object.hasOwn(tools, keys[0]) || !tools[keys[0]](step[keys[0]]))
    throw Error('Unknown or invalid desktop action')
  if (
    step.type &&
    /^(command|control|shift|option)\+/i.test(step.type) &&
    tools.key(step.type) &&
    !task.includes(step.type)
  )
    throw Error(
      'Shortcut sent as literal text. Use a key action for shortcuts and a type action for text.',
    )
}
export function shortcut(value) {
  const parts = value.toLowerCase().split('+')
  let key = parts.pop()
  if (key === 'enter') key = 'return'
  if (key.length > 1) key = key[0].toUpperCase() + key.slice(1)
  return { key, modifiers: parts }
}
const visible = (w) => w.isOnScreen && w.bounds.width >= 120 && w.bounds.height >= 90
const blocked = (msg) => Object.assign(Error(msg), { fatal: true })
// Accessibility metadata precedes the first quoted label or value.
// Page content can itself contain examples of AX roles and flags.
export function secureFocus(tree) {
  return tree.split('\n').some((row) => {
    const metadata = row.split('"', 1)[0]
    return (
      /^\s*- (?:\[\d+\] )?AX\w+\b/.test(metadata) &&
      /\bfocused\b/.test(metadata) &&
      /(?:^|\s|subrole=)AXSecureTextField\b/.test(metadata)
    )
  })
}
export function checkTarget(step, planned, live) {
  if (step.press === undefined && !step.point && !step.drag) return
  if (!planned?.windowId || planned.windowId !== live.windowId || planned.pid !== live.pid)
    throw Error('Target window changed. Observe before using index or coordinates.')
  if (step.press !== undefined) {
    const row = (state) =>
      state.text.split('\n').find((l) => l.trimStart().startsWith('- [' + step.press + '] AX'))
    const expected = row(planned)
    if (!expected || expected !== row(live))
      throw Error('AX index changed or was not observed. Read the new screen first.')
  }
}
export function describeAX(s, query, task) {
  const body = excerpt(s.text, query, 14000, task)
  if (!s.truncated && s.text.length <= 14000) return body
  const advice = s.truncated
    ? 'PARTIAL AX: the source was truncated. Missing content may exist. Narrow broad searches with quoted phrases, field filters or dates; do not retry the same broad query.'
    : 'Ranked excerpts, not the full screen. Use find with distinctive terms to inspect other matches.'
  return advice + '\n' + body
}

export function desktop(
  io,
  {
    allowed,
    signal,
    current = false,
    adaptive = true,
    local = false,
    controls = false,
    transfer = false,
    goalApp,
    required = [],
    launchApp = async (id) => launch('/usr/bin/open', ['-b', id], { signal, timeout: 7000 }),
  },
) {
  const { rpc } = io
  const wait = (ms) => sleep(ms, undefined, { signal })
  let app, view
  const sessions = new Map(),
    slots = new Map()
  let pendingSwitch, query
  const windows = async () =>
    (await rpc('listWindows', { appHandle: app.appHandle })).filter(visible)
  function bind(id) {
    app.id = id
    view = id ? surface(io, { ...app, windowId: id }) : null
  }
  async function open(id) {
    if (!allowed.includes(id)) throw blocked('App outside --allow')
    const running = (await rpc('listApps')).some((a) => a.bundleId === id)
    await launchApp(id)
    await wait(700)
    const info = await rpc('getApp', { selector: id })
    if (!info.pid || info.bundleId !== id) throw blocked('Bundle identity mismatch')
    const saved = sessions.get(id)
    app = saved?.pid === info.pid ? saved : { ...info, excluded: new Set() }
    sessions.set(id, app)
    let list = await windows()
    for (let i = 0; !list.length && i < 6; i++) {
      await wait(200)
      list = await windows()
    }
    if (app !== saved && running && !current) app.excluded = new Set(list.map((w) => w.windowId))
    const valid = list.filter((w) => !app.excluded.has(w.windowId))
    bind(
      valid.some((w) => w.windowId === app.id)
        ? app.id
        : valid.length === 1
          ? valid[0].windowId
          : null,
    )
  }
  async function read() {
    if (!app) return { text: 'No application selected.' }
    // DSH includes the window inventory with every AX snapshot. Only enumerate
    // separately when no window is bound or a just-clicked window disappeared.
    const before = pendingSwitch
    pendingSwitch = null
    let snapshot
    if (view) {
      try {
        snapshot = await view.read()
      } catch (e) {
        if (
          !before ||
          !/Window no longer available|WINDOW_NOT_FOUND|WINDOW_UNAVAILABLE/.test(e.message)
        )
          throw e
        for (let i = 0; i < 12; i++) {
          const fresh = (await windows()).filter(
            (w) => !before.has(w.windowId) && !app.excluded.has(w.windowId),
          )
          if (fresh.length > 1) throw blocked('Ambiguous window transition')
          if (fresh.length === 1) {
            bind(fresh[0].windowId)
            snapshot = await view.read()
            break
          }
          await wait(130)
        }
        if (!snapshot) throw blocked('Selected window disappeared')
      }
    }
    const inventory = snapshot ? snapshot.windows.filter(visible) : await windows()
    const valid = inventory.filter((w) => !app.excluded.has(w.windowId))
    const header =
      'App ' +
      app.bundleId +
      (slots.size ? ' | bound variables: ' + [...slots.keys()].join(', ') : '') +
      ' | windows ' +
      valid.map((w) => w.windowId + (local ? '' : ' ' + w.title.slice(0, 100))).join(', ')
    if (!view)
      return {
        windows: valid.map((w) => ({ windowId: w.windowId })),
        text:
          header +
          ' | No selected window. Existing windows may be protected. Select an available window or create a new one.',
      }
    if (!valid.some((w) => w.windowId === view.windowId))
      throw blocked('Selected window disappeared')
    return {
      ...snapshot,
      bundle: app.bundleId,
      text: header + ' | selected ' + view.windowId + '\n' + snapshot.text,
    }
  }
  async function act(step, s, evidence) {
    query = undefined
    if (step.find) {
      query = step.find
      return { dispatched: true }
    }
    if (step.delay !== undefined) {
      await wait(step.delay)
      return { dispatched: true }
    }
    if (step.open) {
      pendingSwitch = null
      await open(step.open)
      return { dispatched: true }
    }
    if (!app) throw Error('Use open before input')
    const { appHandle } = app
    if (step.window) {
      if (
        app.excluded.has(step.window) ||
        !(await windows()).some((w) => w.windowId === step.window)
      )
        throw blocked('Window not available')
      bind(step.window)
      return { dispatched: true }
    }
    if (step.key?.toLowerCase() === 'command+n') {
      if (view && app.failed === view.windowId) throw blocked('New window shortcut already failed')
      const before = new Set((await windows()).map((w) => w.windowId))
      await rpc('pressKey', { appHandle, key: 'n', modifiers: ['command'] })
      for (let i = 0; i < 24; i++) {
        await wait(160)
        const added = (await windows()).filter(
          (w) => !before.has(w.windowId) && !app.excluded.has(w.windowId),
        )
        if (added.length === 1) {
          bind(added[0].windowId)
          return { dispatched: true }
        }
      }
      if (view && app.failed !== view.windowId) {
        app.failed = view.windowId
        throw Error('No new window. Inspect available controls. Do not repeat the shortcut.')
      }
      throw blocked('Could not confirm new window.')
    }
    if (!view || s.windowId !== view.windowId) throw Error('Select or create a window first')
    if (s.focusedWindowId !== view.windowId) throw blocked('Focus changed. Input stopped.')
    if (secureFocus(s.tree)) throw blocked('Secure field')
    if (step.capture) {
      if (!transfer) throw blocked('Use --transfer to enable local variables')
      const value = extract(s.text, step.capture)
      slots.set(step.capture.name, value)
      return { dispatched: true }
    }
    if (step.write) {
      if (!transfer || !slots.has(step.write)) throw Error('Missing local variable')
      const text = slots.get(step.write)
      evidence?.check(text)
      return rpc('typeText', { appHandle, text })
    }
    if (step.key) {
      const chord = shortcut(step.key)
      if (chord.modifiers.includes('command') && ['q', 'w', 'Space', 'Tab'].includes(chord.key))
        throw blocked('Session-changing shortcut')
      return rpc('pressKey', { appHandle, ...chord })
    }
    if (step.type) return rpc('typeText', { appHandle, text: step.type })
    if (step.press !== undefined || step.click)
      pendingSwitch = new Set(s.windows.filter(visible).map((w) => w.windowId))
    if (step.press !== undefined) {
      if (
        !s.text
          .split('\n')
          .some((l) => l.trim().startsWith('- [' + step.press + '] AX') && !l.includes('disabled'))
      )
        throw Error('Unavailable AX element')
      return rpc('click', { appHandle, snapshotId: s.snapshotId, elementIndex: step.press })
    }
    if (step.scroll) {
      const { width, height } = s.windows.find((w) => w.windowId === s.windowId).bounds
      return rpc('scroll', {
        appHandle,
        windowId: s.windowId,
        snapshotId: s.snapshotId,
        x: width / 2,
        y: height / 2,
        deltaLinesX: 0,
        deltaLinesY: step.scroll,
      })
    }
    try {
      return await view.act(step, s)
    } catch (e) {
      if (local && step.click && !e.fatal)
        throw Error('Click failed. Choose another visible control or stop.')
      throw e
    }
  }
  return {
    read,
    act,
    adaptive,
    privateView: local,
    checkTarget,
    meets: (s, goal) => {
      if (goalApp && s.bundle !== goalApp) return false
      const labels = values(s.text)
      return [goal, ...required].every((item) => labels.some((label) => label.includes(item)))
    },
    validate: (step, task) => {
      validateDesktop(step, task)
      if (local && step.find) throw Error('find unavailable in local mode')
      if (step.open && !allowed.includes(step.open)) throw blocked('App outside --allow')
      if (!transfer && (step.capture || step.write)) throw blocked('Transfer disabled')
    },
    shot: async () => (view && !local ? view.shot() : null),
    describe: (s, task) =>
      local
        ? s.text.split('\n')[0] +
          (controls
            ? '\n' +
              s.text
                .split('\n')
                .filter((l) => /^\s*- \[\d+\] AXButton "[^"]+"$/.test(l))
                .slice(0, 50)
                .join('\n')
            : '')
        : describeAX(s, query, task),
    instructions: `${transfer ? 'Use {"capture":{"name":"v","role":"AXStaticText","kind":"number","index":-1}} to bind the last visible numeric value to v. Optional kind number filters numeric strings; optional contains matches a substring; index is zero-based (negative from end). Roles AXStaticText, AXHeading, AXLink, AXTextArea, AXTextField. {"write":"v"} types the captured value as inert text into the focused field, including across apps. Never substitute the answer yourself. ' : ''}You control macOS using only generic tools. Allowed bundle IDs: ${allowed.join(', ')}. Use {"open":"bundle.id"} to launch or switch. {"window":123} selects a listed ID. Existing windows are protected unless explicitly enabled. If none available, {"key":"command+n"} creates a fresh window and selects it. Use {"key":"command+f"} or {"key":"Return"} for a single key combination, {"type":"literal text"} for Unicode text, {"press":5} to click a current AX index, {"scroll":-4} for lines, {"delay":500} for milliseconds (max 4000). ${local ? '' : 'For long screens use {"find":"literal words"} as last step to show matching AX text with nearby indices on next turn. This searches beyond the normal preview.'} Use key for shortcuts. Never type shortcuts as text. Use normal macOS shortcuts. Never interact with passwords, run commands or scripts, or read unrelated data. If an action fails, continue from the selected window. Local variables persist across model calls. End a batch to observe an unknown screen. Do not repeat an action that was already dispatched. ${local ? 'Only window identifiers and optionally plain button names are visible. Text values stay local. Do not invent screen content.' : ''}`,
  }
}
