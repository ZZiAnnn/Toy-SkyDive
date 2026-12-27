import { native, lab, attach } from './native.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
const io = native(new AbortController().signal)
try {
  const d = await attach(io, lab)
  await d.act({ click: 'Reset' }, await d.read())
  await delay(150)
  await d.shot()
  await d.act({ point: [135, 800] }, await d.read())
  await delay(200)
  assert.match((await d.read()).text, /Ready • Count 1/)
  console.log('Verified native coordinate click')
  await d.act({ click: 'Reset' }, await d.read())
} finally {
  io.close()
}
