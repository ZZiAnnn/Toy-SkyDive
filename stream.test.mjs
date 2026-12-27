import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sse, decoder } from './stream.mjs'
test('only complete JSON lines, duplicate sequence ignored, same action new number allowed', () => {
  const feed = decoder(['Add'])
  assert.deepEqual(feed('{"seq":1,"click":"Ad'), [])
  assert.equal(feed('d"}\n{"seq":1,"click":"Add"}\n').length, 1)
  assert.deepEqual(feed('{"seq":2,"click":"Add"}', true), [{ seq: 2, click: 'Add' }])
})
test('deny divergence, missing sequence, unknown action and malformed tail', () => {
  const feed = decoder(['A', 'B'])
  feed('{"seq":1,"click":"A"}\n')
  assert.throws(() => feed('{"seq":1,"click":"B"}\n'), /Divergent/)
  assert.throws(() => feed('{"seq":3,"click":"A"}\n'), /gap/)
  assert.throws(() => feed('{"seq":2,"click":"C"}\n'), /Invalid/)
  assert.throws(() => feed('{"seq":2', true))
})
test('SSE handles fragmented UTF-8, usage, CRLF and premature end', async () => {
  const data =
    'data: {"choices":[{"delta":{"content":"点"}}]}\r\n\r\ndata: {"choices":[{"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"total_tokens":9}}\n\n'
  const parse = async (text) => {
    const body = new ReadableStream({
      start(c) {
        for (const b of new TextEncoder().encode(text)) c.enqueue(Uint8Array.of(b))
        c.close()
      },
    })
    return Array.fromAsync(sse(body))
  }
  assert.deepEqual(await parse(data + 'data: [DONE]\n\n'), [
    { delta: '点' },
    { usage: { total_tokens: 9 } },
  ])
  await assert.rejects(parse(data), /end marker/)
  await assert.rejects(parse('data: [DONE]\n\n'), /normal completion/)
})
