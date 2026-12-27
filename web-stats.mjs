// Summarize paired runs. Never silently drop failed or incomplete pairs.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const median = (a) => {
  const b = [...a].sort((x, y) => x - y)
  return (b[Math.floor(b.length / 2)] + b[Math.floor((b.length - 1) / 2)]) / 2
}
for (const file of process.argv.slice(2)) {
  const data = readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse)
  const ids = new Set(data.map((r) => r.pair))
  const groups = {}
  for (const mode of ['buffer', 'stream']) {
    const rows = data.filter((r) => r.mode === mode)
    assert.equal(rows.length, ids.size)
    assert.equal(new Set(rows.map((r) => r.pair)).size, ids.size)
    const ok = rows.filter((r) => r.success)
    const info = (groups[mode] = { runs: rows.length, success: ok.length })
    if (!ok.length) continue
    for (const key of ['elapsedMs', 'firstLine', 'streamEnd', 'inputAt', 'overlapMs'])
      info[key] = median(ok.map((r) => r[key]))
    info.afterFirstLineMs = median(ok.map((r) => r.elapsedMs - r.firstLine))
  }
  const diffs = []
  for (const id of ids) {
    const [serial, stream] = ['buffer', 'stream'].map((mode) =>
      data.find((r) => r.pair === id && r.mode === mode),
    )
    if (serial.success && stream.success) diffs.push(serial.elapsedMs - stream.elapsedMs)
  }
  console.log(
    JSON.stringify({
      file,
      ...groups,
      pairedDiffsMs: diffs,
      pairedMedianSavingMs: diffs.length ? median(diffs) : null,
    }),
  )
}
