// One policy instance per session. It owns no input handles and cannot
// grant capabilities. A failed strategy is cooled down, never replayed.
import { checkpoint } from './pipeline.mjs'

export function createScheduler() {
  const cooldown = new Map()
  const decisions = []
  let misses = 0
  // Escalate only the next already-budgeted request. A failed navigation
  // must never itself trigger a repeat click.
  function effort() {
    if (misses < 2) return 'off'
    misses = 0
    return 'low'
  }
  function outcome(ok) {
    misses = ok ? 0 : Math.min(2, misses + 1)
  }
  const choose = (mode, reason, extra = {}) => {
    decisions.push({ mode, reason })
    return { mode, reason, ...extra }
  }
  function cooling(mode) {
    const n = cooldown.get(mode) ?? 0
    if (n > 0) cooldown.set(mode, n - 1)
    return n > 0
  }
  function select({ state, steps, goal, canPredict = false, web, restricted = false }) {
    if (restricted) return choose('program', 'restricted')
    if (web) {
      // A list of permitted links is not an instruction to select one.
      // Only an explicit destination binding can authorize early navigation.
      const { links, follow } = web
      if (follow) {
        const exact = links.filter((l) => l.label === follow)
        if (exact.length !== 1) throw Error('Explicit link must have exactly one eligible match')
        if (!state.truncated && !cooling('parallel'))
          return choose('parallel', 'explicit-public-link', { target: exact[0] })
        return choose('program', 'defer-bound-link', { target: exact[0] })
      }
      if (state.truncated || cooling('stream')) return choose('program', 'defer-until-complete')
      return choose('stream', 'model-selects-link')
    }
    if (!canPredict) return choose('program', 'no-prediction-budget')
    const expected = checkpoint(steps, state, goal)
    if (!expected) return choose('program', 'no-stable-checkpoint')
    if (cooling('pipeline')) return choose('program', 'prediction-cooldown')
    return choose('pipeline', 'new-status', { expected })
  }
  function record(mode, ok) {
    if (!ok && mode !== 'program') cooldown.set(mode, 2)
  }
  return { select, record, decisions, effort, outcome }
}
