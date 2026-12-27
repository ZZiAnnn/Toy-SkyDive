// Optional provenance check, not a URL security policy. Only take evidence
// from the task and rendered content, never from editable fields or notes.
function identifiers(text) {
  return [...text.matchAll(/\d+(?:[.\-_/]\d+)*/g)]
    .map((m) => m[0])
    .filter((s) => s.replace(/\D/g, '').length >= 6)
}
export function provenance(task) {
  const seen = new Set(identifiers(task))
  return {
    observe(text) {
      for (const row of text.split('\n')) {
        if (!/^\s*- (?:\[\d+\] )?AX(?:Heading|StaticText|Link)\b/.test(row)) continue
        const label = row.match(/"([^"]+)"/)?.[1]
        if (label) for (const id of identifiers(label)) seen.add(id)
      }
    },
    check(text) {
      // Address bars also accept host/path without a scheme. Stop at
      // punctuation in surrounding prose so unrelated IDs are not included.
      const candidates =
        /(?:https?:\/\/|\b(?:[a-z0-9-]+\.)+[a-z]{2,63}(?::\d+)?\/)[^\s"'<>），。；]+/gi
      for (const match of text.matchAll(candidates)) {
        const raw = match[0]
        const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw)
        const path = decodeURIComponent(url.pathname)
        const missing = identifiers(path).filter((id) => !seen.has(id))
        if (missing.length)
          throw Error(
            'Unobserved numeric identifier in URL path. Use a keyword search, read the result titles, and click the observed link. Do not invent IDs.',
          )
      }
    },
  }
}
