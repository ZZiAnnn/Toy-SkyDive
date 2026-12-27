// Sample AX independently while inference is in flight. Never interleave
// sampling with dispatch: every AX read renews the native snapshot handle.
export async function watchedPlan({ driver, baseline, signal, ask, onRead, interval = 350 }) {
  const plan = new AbortController()
  const combined = AbortSignal.any([signal, plan.signal])
  let timer, pending
  async function check() {
    try {
      const t = performance.now()
      const s = await driver.read()
      onRead(Math.round(performance.now() - t))
      if (s.text !== baseline) plan.abort(Error('Observation changed'))
    } catch (e) {
      plan.abort(e)
    }
  }
  function schedule() {
    timer = setTimeout(() => {
      pending = check().then(() => {
        if (!combined.aborted) schedule()
      })
    }, interval)
  }
  schedule()
  try {
    const result = await ask(combined)
    return result
  } finally {
    clearTimeout(timer)
    await pending
    clearTimeout(timer)
    combined.throwIfAborted()
  }
}

// Wait for a quiet interval, not just two arbitrarily close equal frames.
// The hard deadline bounds latency for continuously changing windows.
export async function settle(
  read,
  sleep,
  { quiet = 600, timeout = 3000, now = () => performance.now() } = {},
) {
  let changed = now(),
    last = await read()
  const deadline = changed + timeout
  while (now() < deadline && now() - changed < quiet) {
    await sleep(Math.min(180, deadline - now()))
    const next = await read()
    if (next.text !== last.text) changed = now()
    last = next
  }
  return last
}
