// The speculative worker owns no desktop handles. It receives a frozen
// message, and can only return a proposal to the ordinary interpreter.
const buttonTitle = /AXButton\b[^"]*"([^"]+)"/
function namedButtons(state) {
  return state.text.split('\n').flatMap((line) => {
    const m = line.match(buttonTitle)
    return m && !/subrole=AX(Close|Minimize|Zoom)Button/.test(line) ? [m[1]] : []
  })
}
function sameTarget(a, b) {
  return (
    a.pid === b.pid &&
    a.windowId === b.windowId &&
    a.bundle === b.bundle &&
    b.windowId === b.focusedWindowId &&
    !b.truncated &&
    !/AX(?:Sheet|Dialog|Alert|SecureTextField|WebArea|Popover|MenuItem)\b/.test(b.text)
  )
}
function layout(state) {
  // Keep titles, structural rows and input fields. Status labels, enabled
  // flags and AX indices may change when the batch advances.
  return state.text
    .split('\n')
    .map((line) => {
      if (line.includes('AXStaticText')) return 'AXStaticText'
      return line.replace(/\[\d+\] /g, '').replace(/\bdisabled /g, '')
    })
    .join('\n')
}
function operations(steps, labels) {
  let n = 0
  for (const s of steps) {
    if (s.click && labels.filter((x) => x === s.click).length === 1) n++
    else if (s.repeat) n += s.repeat * operations(s.do, labels)
    else if (s.if) n += Math.max(operations(s.then, labels), operations(s.else ?? [], labels))
    else if (!(s.assert || s.wait || s.done)) return Infinity
  }
  return n
}
export function allowedDraft(steps, state) {
  const last = steps.at(-1)
  if (!(last?.done || last?.assert || last?.wait)) return false
  const n = operations(steps, namedButtons(state))
  return n > 0 && n <= 48
}
function firstClick(steps, text) {
  for (const s of steps) {
    if (s.click) return s.click
    if (s.repeat || s.if) {
      const branch = s.do ?? (text.includes(s.if) ? s.then : (s.else ?? []))
      const first = firstClick(branch, text)
      if (first) return first
    }
  }
}
export function applicable(steps, state, expected) {
  if (!allowedDraft(steps, state)) return false
  const last = steps.at(-1)
  if ((last.assert ?? last.wait ?? last.done) === expected) return false
  const first = firstClick(steps, state.text)
  return (
    Boolean(first) &&
    state.text
      .split('\n')
      .some((line) => !line.includes('disabled') && line.match(buttonTitle)?.[1] === first)
  )
}
export function checkpoint(steps, state, goal) {
  const last = steps.at(-1)
  const expected = last?.assert || last?.wait
  // A terminal assertion should not start another paid request.
  if (expected && goal && (goal.includes(expected) || expected.includes(goal))) return null
  if (
    !expected ||
    !state.pid ||
    !state.windowId ||
    !sameTarget(state, state) ||
    state.text.includes(expected) ||
    !allowedDraft(steps, state)
  )
    return null
  return expected
}
export function compatible(before, after) {
  return sameTarget(before, after) && layout(before) === layout(after)
}
export function reached(before, after, expected) {
  return (
    compatible(before, after) &&
    after.text
      .split('\n')
      .some((line) => line.includes('AXStaticText') && line.split('"')[1]?.includes(expected))
  )
}

export function anticipate({
  planner,
  system,
  context,
  steps,
  expected,
  signal,
  clock = () => performance.now(),
}) {
  const controller = new AbortController()
  const token = AbortSignal.any([signal, controller.signal])
  // Do not send old values as if they were the next observation.
  const { window, feedback, previousChecks, ...rest } = context
  const messages = [
    {
      role: 'system',
      content:
        system +
        ' Only plan the remaining batch AFTER the checkpoint. The next screen is predicted, so use named buttons only. Complete the remaining task and end with done (or assert for another intermediate checkpoint). If uncertain return {"steps":[]}. Never repeat the completed batch.',
    },
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            ...rest,
            inFlight: steps,
            availableButtonNames: namedButtons({ text: window }),
            expected,
            window: 'Predicted current status: ' + expected,
            previousChecks: [...previousChecks, { test: expected, matched: true, assumed: true }],
            feedback:
              'The inFlight batch is already accounted for. Start from ' +
              expected +
              '. Return only the steps AFTER this point.',
          }),
        },
      ],
    },
  ]
  const start = clock()
  let end, result, error
  const ready = (async () => {
    try {
      result = await planner(messages, token)
    } catch (e) {
      error = e
    } finally {
      end = clock()
    }
  })()
  return {
    start,
    ready,
    cancel() {
      controller.abort(Error('Discarded speculative plan'))
    },
    async take(monitorSignal) {
      const abort = () => controller.abort(monitorSignal.reason)
      monitorSignal.throwIfAborted()
      monitorSignal.addEventListener('abort', abort, { once: true })
      try {
        await ready
      } finally {
        monitorSignal.removeEventListener('abort', abort)
      }
      token.throwIfAborted()
      if (error) throw error
      return result
    },
    metrics(executionEnd) {
      return {
        latency: Math.round((end ?? clock()) - start),
        overlap: Math.max(0, Math.round(Math.min(executionEnd, end ?? clock()) - start)),
        tokens: result?.usage?.total_tokens ?? 0,
      }
    },
  }
}
