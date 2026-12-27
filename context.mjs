// AX indices are tied to one observation. Keep original lines in excerpts.
const clean = (text) =>
  text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const terms = (text) => {
  const words = clean(text).match(/[\p{Script=Han}]{2,}|[a-z0-9]{3,}/gu) ?? []
  return [
    ...new Set(
      words.flatMap((w) =>
        /\p{Script=Han}/u.test(w)
          ? Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2))
          : [w],
      ),
    ),
  ].slice(0, 48)
}

// Select diverse high-coverage neighborhoods, retaining enough context
// around each text hit to include related controls.
function rank(text, query) {
  const keys = terms(query)
  if (!keys.length) return []
  const candidates = []
  const counts = new Map()
  for (const m of text.matchAll(/[^\n]{1,900}/g)) {
    const row = clean(m[0].replace(/^\s*- (?:\[\d+\] )?AX\w+\b/, ''))
    const hits = keys.filter((k) => row.includes(k))
    if (!hits.length) continue
    for (const k of hits) counts.set(k, (counts.get(k) ?? 0) + 1)
    candidates.push({ offset: m.index, hits })
  }
  for (const c of candidates)
    c.score = c.hits.reduce((sum, k) => sum + 1 / Math.sqrt(counts.get(k)), 0)
  return candidates.sort((a, b) => b.score - a.score).map((c) => c.offset)
}

export function excerpt(text, query, limit = 14000, task = '') {
  if (!query && text.length <= limit) return text
  if (!query && !task) return text.slice(0, limit)
  let hits = []
  if (query) {
    const needle = query.toLowerCase(),
      hay = text.toLowerCase()
    if (!needle.length) return text.slice(0, limit)
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) {
      hits.push(i)
      if (hits.length === 500) break
    }
    if (!hits.length) {
      const fallback = rank(text, query)
      return (
        'No match for ' +
        query +
        '. Related context:\n' +
        snippets(text, fallback, limit, 350)
      ).slice(0, limit)
    }
  } else hits = rank(text, task)
  return snippets(text, hits, limit, query ? 300 : Math.floor(limit * 0.33))
}
function snippets(text, hits, limit, head) {
  let out = text.slice(0, head)
  const regions = [[0, head]]
  for (const i of hits) {
    if (out.length >= limit - 1000 || regions.some(([a, b]) => i >= a && i < b - 100)) continue
    const start = Math.max(0, i - 950),
      end = Math.min(text.length, i + 1800)
    regions.push([start, end])
    out += '\n…\n' + text.slice(start, end)
  }
  if (out.length < limit) out += '\n…\n' + text.slice(head, head + limit - out.length)
  return out.slice(0, limit)
}

export function resolveControl(text, title) {
  const controls = []
  for (const line of text.split('\n')) {
    const m = line.match(
      /^\s*- \[(\d+)\] AX(Button|CheckBox|RadioButton|Link|PopUpButton|TextField|TextArea|ComboBox)\b([^"]*)"([^"]+)"/,
    )
    if (!m || /\bdisabled\b/.test(m[3]) || /AX(Close|Minimize|Zoom)Button/.test(m[3])) continue
    controls.push({ index: Number(m[1]), role: m[2], label: m[4] })
  }
  const exact = controls.filter((c) => c.label === title)
  if (exact.length === 1) return exact[0].index
  const key = clean(title)
  const near = exact.length ? exact : controls.filter((c) => key && clean(c.label).includes(key))
  const options = near
    .slice(0, 6)
    .map((c) => '[' + c.index + '] ' + c.role + ' ' + c.label.slice(0, 70))
  const reason = exact.length ? 'Ambiguous control' : 'No exact enabled match'
  throw Error(
    reason +
      '. Do not repeat this click. ' +
      (options.length
        ? 'Inspect candidates and use press with the correct index: ' + options.join(' | ')
        : 'Inspect the current screen or use find.'),
  )
}
