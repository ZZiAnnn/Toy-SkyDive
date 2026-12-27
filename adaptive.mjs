import { createScheduler } from './scheduler.mjs'
import { run } from './engine.mjs'
import { readTurn } from './web-stream.mjs'

// Reuse a session to carry failure feedback across multiple operations.
export function adaptiveSession() {
  const policy = createScheduler()
  let busy = false
  return {
    get decisions() {
      return policy.decisions.slice()
    },
    async run(options) {
      if (busy) throw Error('Session already executing')
      busy = true
      const start = policy.decisions.length
      try {
        const { web, ...opts } = options
        let result
        if (web) {
          if (opts.preview || opts.vision || opts.driver.privateView || opts.offline)
            throw Error('Web reading needs explicit online AX execution')
          result = await readTurn({
            ...opts,
            sourceURL: web.sourceURL,
            allowed: web.allowed,
            follow: web.follow,
            policy,
          })
        } else {
          result = await run({ ...opts, pipeline: true, policy })
        }
        return { ...result, decisions: policy.decisions.slice(start) }
      } finally {
        busy = false
      }
    },
  }
}
