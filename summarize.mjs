// Run with one or more JSONL files from compare.mjs. Counts all timed runs,
// including failures. Refuse partial pairs rather than removing slow runs.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const med = (xs) => {
  const sorted = [...xs].sort((a, b) => a - b)
  return (sorted[Math.floor((xs.length - 1) / 2)] + sorted[Math.floor(xs.length / 2)]) / 2
}
for (const file of process.argv.slice(2)) {
  const data = readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse)
  const results = data.filter((e) => e.event === 'result')
  const pairs = new Set(data.map((e) => e.pair))
  assert.equal(results.length, pairs.size * 2, 'Incomplete pairs')
  const groups = {}
  for (const mode of ['serial', 'pipeline']) {
    const rows = results.filter((e) => e.mode === mode)
    const key = (k) => rows.map((e) => e[k])
    const sum = (k) => key(k).reduce((s, x) => s + x, 0)
    const average = (k) => +(sum(k) / rows.length).toFixed(2)
    const good = rows.filter((e) =>
      data.some((c) => c.event === 'check' && c.mode === mode && c.pair === e.pair && c.success),
    )
    assert.equal(new Set(key('pair')).size, pairs.size)
    assert.equal(data.filter((e) => e.event === 'check' && e.mode === mode).length, pairs.size)
    groups[mode] = {
      runs: rows.length,
      success: good.length,
      verified: rows.filter((r) => r.verified).length,
      medianMs: med(key('elapsedMs')),
      meanMs: average('elapsedMs'),
      meanCalls: average('calls'),
      meanTokens: average('tokens'),
      attempted: sum('prefetches'),
      accepted: sum('accepted'),
      discarded: sum('discarded'),
      medianOverlapMs: med(key('overlapMs')),
      totalMsPerSuccess: good.length ? Math.round(sum('elapsedMs') / good.length) : null,
    }
  }
  const wins = Array.from(pairs).filter((i) => {
    const ms = (mode) => results.find((r) => r.mode === mode && r.pair === i).elapsedMs
    return ms('pipeline') < ms('serial')
  }).length
  console.log(
    JSON.stringify({
      file,
      ...groups,
      fasterPairs: wins,
      medianReductionPct: +(100 * (1 - groups.pipeline.medianMs / groups.serial.medianMs)).toFixed(
        1,
      ),
    }),
  )
}
