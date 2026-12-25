/**
 * Packaging receipts: what the published artifact needs, asserted at test time.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

function bareSpecifiers(source) {
  const specifiers = new Set()
  const patterns = [
    /(?:^|[\s;{])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]/g,
    /(?:^|[\s;(=])(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /(?:^|[\s;{])import\s*['"]([^'"]+)['"]/g,
  ]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specifiers.add(match[1])
  }
  return [...specifiers].filter((s) => !s.startsWith('.') && !s.startsWith('/') && !s.startsWith('node:'))
}

const built = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')

test('the package identifies the plugin and ships a built entry', () => {
  assert.equal(manifest.name, '@argszero/dsh-windows-remote-bash')
  assert.equal(manifest.main, 'lib/index.js')
  assert.ok(existsSync(join(ROOT, 'lib', 'index.js')), 'lib/index.js must exist')
  assert.ok(existsSync(join(ROOT, 'lib', 'index.d.ts')), 'lib/index.d.ts must exist')
  assert.ok(manifest.files.includes('lib/index.js'))
  assert.ok(manifest.files.includes('lib/index.d.ts'))
})

test('the shipped entry has no runtime dependency and imports nothing statically', () => {
  assert.deepEqual(bareSpecifiers(built), [], 'the tool-bash module is loaded by dynamic import only')
  assert.doesNotMatch(built, /^import\s/m)
})

test('the shipped entry exports named declarations, not a default export', () => {
  assert.match(built, /\bexport\s+(?:async\s+)?function\s+apply\b/)
  assert.match(built, /\bexport\s+const\s+name\b/)
  assert.match(built, /\bexport\s+const\s+inject\b/)
  assert.match(built, /\bexport\s+const\s+Config\b/)
  assert.doesNotMatch(built, /\bexport\s+default\b/)
  assert.match(built, /exec-hosts\/change/)
  assert.match(built, /tools\/pre-execute/)
})

test('the in-box tool-bash package is a peer, never a dependency', () => {
  assert.equal(manifest.dependencies, undefined)
  assert.match(manifest.peerDependencies['@deepseek-ai/dsh-tool-bash'], /0\.4\.0-alpha\.1/)
})

test('the dsh bundle patch exists and mounts this package by name and id', () => {
  assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml')
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id:\s*windows-remote-bash/)
  assert.match(patch, /name:\s*'@argszero\/dsh-windows-remote-bash'/)
})

test('the engines range covers the measured line', () => {
  assert.equal(manifest.engines?.dsh, '>=0.4.0-alpha.1 <0.4.1-0')
})

test('the README names the discussion it answers and the install channel that exists', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
  assert.match(readme, /discussions\/16578/)
  assert.match(readme, /dsh plugin --profile <profile> add github:argszero\/dsh-windows-remote-bash#v0\.1\.0/)
  assert.doesNotMatch(readme, /npm install @argszero\/dsh-windows-remote-bash/)
})
