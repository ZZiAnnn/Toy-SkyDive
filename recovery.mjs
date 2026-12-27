// Repetition inside an explicit repeat block is intentional. Only compare
// across model turns, and only while the observed UI has stayed the same.
export function recovery() {
  let previous,
    failed,
    count = 0
  const signature = (step) => JSON.stringify(step)
  return {
    before(step, state) {
      if (!failed || failed.state !== state || failed.key !== signature(step)) return
      const error = Error('Blocked repeated failed action. ' + failed.reason)
      error.repeated = true
      throw error
    },
    remember(step, state, reason) {
      failed = { key: signature(step), state, reason }
    },
    stalled(steps, start, end) {
      if (start !== end || !steps) {
        previous = undefined
        count = 0
        return false
      }
      const key = signature(steps)
      count = previous?.key === key && previous.state === end ? count + 1 : 1
      previous = { key, state: end }
      return count >= 3
    },
  }
}
