// A user-selected window and explicit navigation allowlist. No arbitrary
// action dispatch, browsing history, cross-window controls or automatic retry.
import { parseArgs } from 'node:util'
import { desktop } from './desktop.mjs'
import { native } from './native.mjs'
import { page, eligibleLinks, readTurn, verifySurface } from './web-stream.mjs'
const { values: o } = parseArgs({
  options: {
    app: { type: 'string' },
    source: { type: 'string' },
    window: { type: 'string' },
    'allow-link': { type: 'string', multiple: true },
    task: { type: 'string' },
    execute: { type: 'boolean' },
    stream: { type: 'boolean' },
    help: { type: 'boolean' },
  },
})
if (o.help || !o.app || !o.source || !o.task || !o['allow-link']?.length) {
  console.log(
    'node read.mjs --app bundle.id --source https://... --allow-link https://... [--allow-link ...] --task "..." [--window id] [--stream] [--execute]',
  )
  process.exit(o.help ? 0 : 2)
}
const from = new URL(o.source)
if (from.protocol !== 'https:' || from.username || from.password)
  throw Error('Expected public HTTPS source')
const allowed = o['allow-link'].map((raw) => {
  const to = new URL(raw)
  if (to.origin !== from.origin || to.username || to.password)
    throw Error('Only same-origin HTTPS links')
  return to.href
})
const controller = new AbortController()
process.once('SIGINT', () => controller.abort())
process.once('SIGTERM', () => controller.abort())
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(65000)])
const io = native(signal)
try {
  const target = (await io.rpc('listApps')).find((x) => x.bundleId === o.app)
  if (!target) throw Error('Open the source page in the selected app first')
  const driver = desktop(io, { allowed: [o.app], current: true, signal })
  await driver.act({ open: o.app })
  if (o.window) await driver.act({ window: Number(o.window) })
  const state = await driver.read()
  if (!state.windowId)
    throw Error(
      'Select one window with --window. Visible IDs: ' +
        state.text
          .split('| windows ')[1]
          ?.split('|')[0]
          .split(', ')
          .map((x) => x.split(' ')[0])
          .join(', '),
    )
  verifySurface(state, state)
  const source = page(state)
  if (source?.url !== from.href) throw Error('Source URL mismatch; focus the intended tab')
  if (!o.execute) {
    console.log(
      JSON.stringify({ preview: true, eligible: eligibleLinks(source, allowed) }, null, 2),
    )
  } else {
    const result = await readTurn({
      driver,
      sourceURL: from.href,
      allowed,
      task: o.task,
      signal,
      incremental: o.stream,
    })
    console.log(JSON.stringify(result, null, 2))
  }
} catch (e) {
  console.error('Stopped:', e.message)
  if (e.metrics?.actions || e.metrics?.inputAt !== undefined)
    console.error('A link may already have been followed. Check the page before trying again.')
  process.exitCode = 1
} finally {
  io.close()
}
