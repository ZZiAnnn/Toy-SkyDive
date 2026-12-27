// Only plain visible label values. Never evaluate text as a program or key chord.
export const slot = (v) => typeof v === 'string' && /^[a-zA-Z]\w{0,23}$/.test(v)
export function validCapture(v) {
  return (
    !!v &&
    typeof v === 'object' &&
    Object.keys(v).every((k) => ['name', 'role', 'contains', 'kind', 'index'].includes(k)) &&
    slot(v.name) &&
    ['AXStaticText', 'AXHeading', 'AXTextArea', 'AXTextField', 'AXLink'].includes(v.role) &&
    (v.contains === undefined || typeof v.contains === 'string') &&
    (v.kind === undefined || v.kind === 'number') &&
    (v.index === undefined || (Number.isInteger(v.index) && Math.abs(v.index) < 500))
  )
}
export function values(text, role) {
  const rows = []
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*- (?:\[\d+\] )?(AX\w+)\b(.*)$/)
    if (!match || (role && match[1] !== role) || /AXSecureTextField/.test(line)) continue
    const field = match[2].match(/ = "([^"]*)"/) ?? match[2].match(/"([^"]*)"/)
    if (field) rows.push(field[1].replace(/[\u200e\u200f\u2066-\u2069]/g, '').trim())
  }
  return rows
}
export function extract(text, config) {
  const matches = values(text, config.role).filter(
    (x) =>
      x &&
      x.length <= 500 &&
      (!config.contains || x.includes(config.contains)) &&
      (!config.kind || /^[+−-]?[\d,.]+$/.test(x)),
  )
  if (config.index === undefined && matches.length !== 1)
    throw Error('Capture requires a unique match or explicit index')
  const x = matches.at(config.index ?? 0)
  if (!x || /[\x00-\x1f]/.test(x)) throw Error('No matching visible value')
  return x
}
