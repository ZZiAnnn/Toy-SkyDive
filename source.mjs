// Stage only reviewed source paths. No recursive copy from the project root.
import { copyFileSync, mkdirSync, mkdtempSync, lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('.', import.meta.url))
const files = [
  'package.json',
  '.gitignore',
  'source.mjs',
  'docs/quickstart.md',
  'docs/experiments.md',
  'README.md',
  'Lab.swift',
  'build.sh',
  'run.command',
  'mac.command',
  ...'adaptive bench browser-compare checkpoints cli compare context demo desktop engine grounding mac model monitor native pipeline read recovery scheduler smoke stream stream-bench summarize telemetry values web-stream web-stats'
    .split(' ')
    .map((n) => n + '.mjs'),
  ...'adaptive config context desktop dsh engine pipeline recovery stream web-stream'
    .split(' ')
    .map((n) => n + '.test.mjs'),
]
const build = join(root, 'dist')
mkdirSync(build, { recursive: true })
const target = mkdtempSync(join(build, 'openskydive-'))
mkdirSync(join(target, 'docs'))
for (const name of files) {
  const src = join(root, name)
  if (!lstatSync(src).isFile()) throw Error('Not a regular source file: ' + name)
  copyFileSync(src, join(target, name))
}

console.log(target)
