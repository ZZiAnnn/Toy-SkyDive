import { resolveControl } from './context.mjs'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
const helper =
  process.env.DSH_CUA_HELPER ||
  homedir() +
    '/.dsh/profiles/desktop/node_modules/@deepseek-ai/dsh-experimental-cua-macos/native/bin/darwin-' +
    process.arch +
    '/dsh-cua-native'
export const lab = 'local.openskydive.lab'
export function native(signal) {
  const child = spawn(helper, [], {
    stdio: ['pipe', 'pipe', 'ignore'],
    signal,
    env: { HOME: homedir(), PATH: '/usr/bin:/bin' },
  })
  let seq = 0,
    active,
    chain = Promise.resolve()
  const fail = (e) => active?.reject(e)
  child.on('error', fail)
  child.stdin.on('error', fail)
  child.on('exit', () => fail(Error('Helper exited')))
  createInterface({ input: child.stdout }).on('line', (line) => {
    const v = JSON.parse(line)
    if (v.id !== active?.id) return
    if (v.error) fail(Error(v.error.code + ' ' + v.error.message))
    else active.resolve(v.result)
  })
  function rpc(method, params = {}) {
    const perform = async () => {
      signal.throwIfAborted()
      if (child.exitCode !== null) throw Error('Helper stopped')
      let timer
      try {
        return await new Promise((resolve, reject) => {
          const id = String(++seq)
          active = { id, resolve, reject }
          timer = setTimeout(() => {
            child.kill()
            reject(Error('Helper timeout'))
          }, 10000)
          child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
        })
      } finally {
        clearTimeout(timer)
        active = null
      }
    }
    chain = chain.then(perform, perform)
    return chain
  }
  return { rpc, close: () => child.stdin.end() }
}

export async function attach(io, selector, title) {
  const { rpc } = io
  const caps = await rpc('getCapabilities')
  if (!caps.permissions.accessibility || caps.sessionLocked)
    throw Error('Accessibility unavailable or locked')
  const { pid, appHandle } = await rpc('getApp', { selector })
  if (!pid) throw Error('Open target app first')
  const windows = (await rpc('listWindows', { appHandle })).filter(
    (w) => w.isOnScreen && w.title && (!title || w.title === title),
  )
  if (windows.length !== 1) throw Error('Specify one visible --window title')
  return surface(io, { appHandle, pid, windowId: windows[0].windowId })
}

export function surface({ rpc }, { appHandle, pid, windowId }) {
  const target = { appHandle, windowId }
  async function read() {
    let s
    for (let retry = 0; !s; retry++) {
      try {
        s = await rpc('getState', { ...target, maxElements: 1800, maxDepth: 32 })
      } catch (e) {
        if (retry >= 3 || !e.message.startsWith('STALE_SNAPSHOT')) throw e
        await new Promise((resolve) => setTimeout(resolve, 150 * (retry + 1)))
      }
    }
    if (
      s.pid !== pid ||
      s.windowId !== windowId ||
      !s.windows.some((w) => w.windowId === windowId && w.isOnScreen)
    )
      throw Error('Window no longer available')
    const text = s.tree
      .split(/\n- \[\d+\] AXMenuBar/)[0]
      .replace(/ url="[^"]*"/g, '')
      .slice(0, 450000)
    return { ...s, text, truncated: s.truncated || text.length === 450000 }
  }
  let geometry
  async function shot() {
    const frame = await rpc('screenshot', target)
    if (frame.windowId !== windowId) throw Error('Window changed')
    geometry = frame.bounds
    return 'data:' + frame.mimeType + ';base64,' + frame.data
  }
  async function act(step, s) {
    const snapshotId = s.snapshotId
    if (step.click !== undefined) {
      const elementIndex = resolveControl(s.text, step.click)
      return rpc('click', { appHandle, snapshotId, elementIndex })
    }
    const bounds = s.windows.find((w) => w.windowId === windowId).bounds
    if (!geometry || geometry.width !== bounds.width || geometry.height !== bounds.height)
      throw Error('WINDOW_CHANGED: capture again')
    const convert = (v, i) => {
      const size = i % 2 ? bounds.height : bounds.width
      return Math.min(size - 1, (size * v) / 1000)
    }
    if (step.point) {
      const [x, y] = step.point.map(convert)
      return rpc('click', { ...target, snapshotId, x, y, mouseButton: 'left', clickCount: 1 })
    }
    const [fromX, fromY, toX, toY] = step.drag.map(convert)
    return rpc('drag', {
      ...target,
      snapshotId,
      fromX,
      fromY,
      toX,
      toY,
      durationMs: 240,
      steps: 16,
    })
  }
  return { read, shot, act, windowId, pid }
}
