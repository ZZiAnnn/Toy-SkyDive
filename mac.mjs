import { adaptiveSession } from './adaptive.mjs'
import { verifySurface, page, eligibleLinks } from './web-stream.mjs'
import { checkpoints, readNotes } from './checkpoints.mjs'
import { logger } from './telemetry.mjs'
import { parseArgs } from 'node:util'
import { native } from './native.mjs'
import { desktop } from './desktop.mjs'
import { run } from './engine.mjs'
const { values: o } = parseArgs({
  options: {
    auto: { type: 'boolean' },
    source: { type: 'string' },
    window: { type: 'string' },
    follow: { type: 'string' },
    'allow-link': { type: 'string', multiple: true },
    pipeline: { type: 'boolean' },
    'notes-in': { type: 'string' },
    'notes-out': { type: 'string' },
    conservative: { type: 'boolean' },
    verbose: { type: 'boolean' },
    grounded: { type: 'boolean' },
    rounds: { type: 'string' },
    require: { type: 'string', multiple: true },
    list: { type: 'boolean' },
    allow: { type: 'string' },
    task: { type: 'string' },
    goal: { type: 'string' },
    execute: { type: 'boolean' },
    controls: { type: 'boolean' },
    transfer: { type: 'boolean' },
    'goal-app': { type: 'string' },
    current: { type: 'boolean' },
    vision: { type: 'boolean' },
    local: { type: 'boolean' },
    help: { type: 'boolean' },
  },
})
if (o.list) {
  const io = native(new AbortController().signal)
  try {
    for (const a of await io.rpc('listApps'))
      if (a.bundleId) console.log(a.bundleId + '  ' + a.name)
  } finally {
    io.close()
  }
  process.exit(0)
}
const webInput =
  o.source !== undefined ||
  o.follow !== undefined ||
  o['allow-link'] !== undefined ||
  o.window !== undefined
if (o.help || !o.allow || !o.task || (!webInput && !o.goal)) {
  console.log(
    'mac.command --auto --allow bundle.id --source URL --allow-link URL [--allow-link URL] [--follow "exact visible label"] [--window id] --task "read source" [--execute]',
  )
  console.log(
    'mac.command --allow bundle.id[,other.id] --task "task" --goal "visible evidence" [--require text] [--rounds 1-30] [--grounded] [--auto | --pipeline] [--verbose] [--conservative] [--execute] [--notes-in file] [--notes-out new-file] [--current] [--transfer] [--goal-app bundle.id] [--vision | --local | --controls]',
  )
  process.exit(o.help ? 0 : 2)
}
if (o.vision && (o.local || o.controls)) throw Error('Choose either vision or local')
const allowed = o.allow.split(',').map((s) => s.trim())
if (o['goal-app'] && !allowed.includes(o['goal-app']))
  throw Error('Goal application must be allowed')
const rounds = Number(o.rounds ?? 8)
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 30)
  throw Error('--rounds must be an integer from 1 to 30')
const initialNotes = readNotes(o['notes-in'])
const checkpoint = checkpoints(o['notes-out'])
if (o.auto && o.pipeline) throw Error('Choose either --auto or --pipeline')
const auto = o.auto ? adaptiveSession() : null
let web
if (webInput) {
  if (!auto || allowed.length !== 1 || !o.source || !o['allow-link']?.length)
    throw Error('Web reading needs --auto, one --allow, --source and --allow-link')
  if (
    o.vision ||
    o.local ||
    o.controls ||
    o.transfer ||
    o.goal ||
    o.require ||
    o['notes-in'] ||
    o['notes-out'] ||
    o['goal-app'] ||
    o.grounded ||
    o.current ||
    o.rounds ||
    o.conservative
  )
    throw Error('Do not combine web-reading and desktop options')
  if (o.follow !== undefined && !o.follow.trim()) throw Error('Empty link label')
  const from = new URL(o.source)
  if (from.protocol !== 'https:' || from.username || from.password)
    throw Error('Expected public HTTPS source')
  const links = o['allow-link'].map((raw) => {
    const to = new URL(raw)
    if (to.origin !== from.origin || to.username || to.password)
      throw Error('Only same-origin HTTPS links')
    return to.href
  })
  web = { sourceURL: from.href, allowed: links, follow: o.follow }
}
const ctrl = new AbortController()
const stop = () => ctrl.abort(Error('Stopped'))
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
const timer = setTimeout(stop, 180000)
const io = native(ctrl.signal)
const log = logger(o.verbose || !o.execute)
try {
  const caps = await io.rpc('getCapabilities')
  if (!caps.permissions.accessibility || caps.sessionLocked)
    throw Error('Accessibility unavailable or session locked')
  const driver = desktop(io, {
    allowed,
    adaptive: !o.conservative,
    current: web ? true : o.current,
    local: o.local || o.controls,
    controls: o.controls,
    transfer: o.transfer,
    goalApp: o['goal-app'],
    required: o.require,
    signal: ctrl.signal,
  })
  if (web) {
    if (!(await io.rpc('listApps')).some((a) => a.bundleId === allowed[0]))
      throw Error('Open the selected browser first')
    await driver.act({ open: allowed[0] })
    if (o.window) await driver.act({ window: Number(o.window) })
    const state = await driver.read()
    if (!state.windowId)
      throw Error('Use --window. Visible IDs: ' + state.windows?.map((w) => w.windowId).join(', '))
    verifySurface(state, state)
    const source = page(state)
    if (source?.url !== web.sourceURL) throw Error('Focus the tab matching --source')
    const links = eligibleLinks(source, web.allowed)
    if (!o.execute) {
      console.log(
        JSON.stringify({ preview: true, window: state.windowId, eligible: links }, null, 2),
      )
    } else {
      const result = await auto.run({ driver, web, signal: ctrl.signal, task: o.task })
      console.log(JSON.stringify(result, null, 2))
    }
  } else {
    const execute = auto ? auto.run : run
    const result = await execute({
      driver,
      pipeline: o.pipeline,
      initialNotes,
      onNotes: checkpoint.save,
      task: o.task,
      signal: ctrl.signal,
      goal: o.goal,
      vision: o.vision,
      rounds,
      preview: !o.execute,
      grounded: o.grounded,
      log,
    })
    if (result.verified) {
      await new Promise((r) => setTimeout(r, 500))
      if (!driver.meets(await driver.read(), o.goal)) throw Error('Goal did not persist')
      log({ event: 'confirmed', goal: o.goal })
    } else if (!result.preview) process.exitCode = 1
  }
} catch (e) {
  if (e.metrics?.inputAt !== undefined)
    console.error('Navigation may already have occurred. No retry was sent.')
  console.error(e.message)
  process.exitCode = 1
} finally {
  clearTimeout(timer)
  io.close()
  checkpoint.close()
}
