// SSE transport shared by the lab and link-reading experiments. The consumer sees only
// complete, numbered JSON lines. No reconnect and no automatic replay.
import { requestConfig } from './model.mjs'

export async function* sse(body) {
  let buffer = '',
    finished = false
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    if (buffer.length > 256000) throw Error('Oversize event')
    let match
    while ((match = /\r?\n\r?\n/.exec(buffer))) {
      const event = buffer.slice(0, match.index)
      buffer = buffer.slice(match.index + match[0].length)
      const line = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n')
      if (!line) continue
      if (line === '[DONE]') {
        if (!finished) throw Error('Stream ended without normal completion')
        return
      }
      const frame = JSON.parse(line)
      const choice = frame.choices?.[0]
      if (choice?.finish_reason && choice.finish_reason !== 'stop')
        throw Error('Truncated model response')
      if (finished && choice?.delta?.content) throw Error('Content after stop')
      if (choice?.finish_reason === 'stop') finished = true
      if (choice?.delta?.content) yield { delta: choice.delta.content }
      if (frame.usage) yield { usage: frame.usage }
    }
  }
  throw Error('Missing end marker')
}

export async function* streamModel(messages, signal, thinking) {
  const { url, key, body } = requestConfig(thinking)
  delete body.response_format
  const r = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify({
      ...body,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    }),
  })
  if (!r.ok) throw Error('HTTP ' + r.status)
  yield* sse(r.body)
}

export function decoder(allowed, limit = 32) {
  const seen = new Map()
  let pending = ''
  return function feed(chunk, final = false) {
    pending += chunk
    if (pending.length > 16000) throw Error('Oversize response')
    const lines = pending.split('\n')
    pending = final ? '' : lines.pop()
    const out = []
    for (const line of lines) {
      if (!line.trim()) continue
      const command = JSON.parse(line)
      const { seq, click } = command
      if (
        Object.keys(command).length !== 2 ||
        !Number.isSafeInteger(seq) ||
        seq < 1 ||
        seq > limit ||
        !allowed.includes(click)
      )
        throw Error('Invalid streamed action')
      if (seen.has(seq)) {
        if (seen.get(seq) !== click) throw Error('Divergent command')
        continue
      }
      if (seq !== seen.size + 1) throw Error('Sequence gap')
      seen.set(seq, click)
      out.push(command)
    }
    return out
  }
}
