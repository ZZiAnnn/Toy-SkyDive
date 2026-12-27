// Raw plans may include user data. Summary output uses a positive field list.
export function summary(event) {
  const safe = {}
  for (const k of [
    'ms',
    'event',
    'read',
    'count',
    'round',
    'latency',
    'verified',
    'calls',
    'actions',
    'prefetches',
    'accepted',
    'discarded',
    'overlapMs',
    'overlap',
    'reads',
    'readMs',
    'inputMs',
    'postWaitMs',
    'branches',
    'replans',
    'stale',
    'blocked',
    'settleMs',
    'tokens',
    'inferenceMs',
    'elapsedMs',
  ]) {
    if (Object.hasOwn(event, k)) safe[k] = event[k]
  }
  if (event.event === 'result' || event.event === 'schedule') safe.reason = event.reason
  if (event.event === 'schedule') safe.mode = event.mode
  if (event.steps) safe.steps = event.steps.map((s) => Object.keys(s)[0])
  if (event.step) safe.action = Object.keys(event.step)[0]
  return safe
}
export const logger =
  (full = false) =>
  (event) =>
    console.log(JSON.stringify(full ? event : summary(event)))
