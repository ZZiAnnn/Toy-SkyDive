import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'

const defaultBase = 'https://llmapi.paratera.com/v1/'
export const model = process.env.OPENSKY_MODEL || 'DeepSeek-V4.1-Flash-1214'

function localKey() {
  const raw = readFileSync(homedir() + '/.dsh/.credentials.yaml', 'utf8')
  return raw.match(/^\s*TSINGHUA_API_KEY:\s*['"]?([^'"\s]+)/m)?.[1]
}

// Never forward a workstation credential to a user-configured endpoint.
export function configuration(env = process.env, loadKey = localKey) {
  const custom = Boolean(env.OPENSKY_BASE_URL)
  const base = new URL(custom ? env.OPENSKY_BASE_URL : defaultBase)
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    (base.protocol !== 'https:' &&
      !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))
  )
    throw Error('Use an HTTPS API base URL or local loopback HTTP')
  const max = Number(env.OPENSKY_MAX_TOKENS || 2400)
  if (!Number.isInteger(max) || max < 1 || max > 131072) throw Error('Invalid OPENSKY_MAX_TOKENS')
  let key = env.OPENSKY_API_KEY
  if (!custom && !key) {
    try {
      key = env.TSINGHUA_API_KEY || loadKey()
    } catch {
      throw Error('Configure OPENSKY_API_KEY or DSH credentials')
    }
  }
  if (!key) throw Error('Set OPENSKY_API_KEY for this endpoint')
  const body = { model: env.OPENSKY_MODEL || 'DeepSeek-V4.1-Flash-1214', max_tokens: max }
  if (!custom) body.reasoning_effort = 'low'
  if (env.OPENSKY_JSON === '1') {
    body.response_format = { type: 'json_object' }
    if (!custom) body.thinking = { type: 'disabled' }
  }
  if (env.OPENSKY_THINKING) {
    if (custom) throw Error('OPENSKY_THINKING is only supported for the default provider')
    if (!['off', 'low'].includes(env.OPENSKY_THINKING)) throw Error('Choose off or low')
    if (env.OPENSKY_THINKING === 'off') {
      body.thinking = { type: 'disabled' }
      delete body.reasoning_effort
    } else {
      body.thinking = { type: 'enabled' }
      body.reasoning_effort = 'low'
    }
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/'
  return { url: new URL('chat/completions', base), key, body }
}

// Per-call overrides, never mutate the shared process environment.
export function requestConfig(thinking, env = process.env) {
  if (!thinking || env.OPENSKY_BASE_URL || env.OPENSKY_THINKING) return configuration(env)
  return configuration({ ...env, OPENSKY_THINKING: thinking })
}

export async function infer(messages, signal, thinking) {
  const { url, key, body } = requestConfig(thinking)
  const timeout = AbortSignal.timeout(60000)
  const r = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: JSON.stringify({ ...body, messages }),
  })
  if (!r.ok) throw Error('Model HTTP ' + r.status)
  const data = await r.json()
  const first = data.choices?.[0]
  if (typeof first?.message?.content !== 'string') throw Error('Missing model response content')
  return {
    content: first.message.content,
    usage: data.usage,
    model: data.model ?? body.model,
    finish: first.finish_reason,
  }
}
