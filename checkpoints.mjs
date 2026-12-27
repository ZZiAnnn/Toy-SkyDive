// Host-selected paths only. Each new checkpoint is append-only. Neither
// screenshots nor application handles are needed to restore session notes.
import { openSync, writeSync, closeSync, readFileSync, statSync } from 'node:fs'
export function readNotes(path) {
  if (!path) return []
  const stat = statSync(path)
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw Error('Invalid checkpoint file')
  const row = readFileSync(path, 'utf8').trim().split('\n').at(-1)
  const data = JSON.parse(row)
  if (data.version !== 1 || !Array.isArray(data.notes)) throw Error('Unknown checkpoint format')
  return data.notes
}
export function checkpoints(path) {
  let fd
  return {
    save(notes) {
      if (!path) return
      fd ??= openSync(path, 'wx', 0o600)
      writeSync(fd, JSON.stringify({ version: 1, notes }) + '\n')
    },
    close() {
      if (fd !== undefined) {
        closeSync(fd)
        fd = undefined
      }
    },
  }
}
