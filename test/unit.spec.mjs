/**
 * Pure behaviour: config validation and defaults, the platform predicate, the
 * host allowlist and the local-bash refusal predicate.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  Config,
  DEFAULT_TOOL_BASH_MODULE,
  eligibleHosts,
  inject,
  isActive,
  LOCAL_BASH_DENIED,
  MODES,
  name,
  resolveConfig,
  shouldDenyLocalBash,
} from '../lib/index.js'

test('the plugin identifies itself and injects the execution host registry', () => {
  assert.equal(name, 'windows-remote-bash')
  assert.deepEqual([...inject], ['execHosts'])
  assert.equal(LOCAL_BASH_DENIED, 'LOCAL_BASH_UNAVAILABLE')
})

test('resolveConfig fills every default', () => {
  assert.deepEqual(resolveConfig(), {
    mode: 'auto',
    hosts: [],
    toolBashModule: DEFAULT_TOOL_BASH_MODULE,
    toolBashConfig: {},
  })
})

test('resolveConfig copies array and object values instead of keeping the input', () => {
  const hosts = ['build']
  const toolBashConfig = { enableRunInBackground: false }
  const resolved = resolveConfig({ hosts, toolBashConfig })
  hosts.push('other')
  toolBashConfig.enableRunInBackground = true
  assert.deepEqual(resolved.hosts, ['build'])
  assert.deepEqual(resolved.toolBashConfig, { enableRunInBackground: false })
})

test('Config accepts an absent config and a complete row', () => {
  assert.deepEqual(Config['~standard'].validate(undefined), { value: resolveConfig() })
  const row = { mode: 'on', hosts: ['build'], toolBashModule: 'x', toolBashConfig: { enableRunInBackground: false } }
  assert.deepEqual(Config['~standard'].validate(row), { value: resolveConfig(row) })
})

test('Config rejects unknown keys and wrong shapes', () => {
  const invalid = [
    'auto',
    [],
    { unknown: 1 },
    { mode: 'sometimes' },
    { hosts: 'build' },
    { hosts: [''] },
    { hosts: [1] },
    { toolBashModule: '' },
    { toolBashModule: 5 },
    { toolBashConfig: null },
    { toolBashConfig: [] },
  ]
  for (const row of invalid) {
    const result = Config['~standard'].validate(row)
    assert.equal(result.issues?.length > 0, true, `expected a rejection for ${JSON.stringify(row)}`)
  }
})

test('the modes are auto, on and off', () => {
  assert.deepEqual([...MODES], ['auto', 'on', 'off'])
})

test('auto acts only on win32, on acts everywhere, off never acts', () => {
  assert.equal(isActive('win32', 'auto'), true)
  assert.equal(isActive('darwin', 'auto'), false)
  assert.equal(isActive('linux', 'auto'), false)
  assert.equal(isActive('darwin', 'on'), true)
  assert.equal(isActive('win32', 'on'), true)
  assert.equal(isActive('win32', 'off'), false)
  assert.equal(isActive('darwin', 'off'), false)
})

test('an empty allowlist admits every host and a named allowlist filters by handle', () => {
  const hosts = [{ handle: 'build', displayName: 'build' }, { handle: 'other', displayName: 'Other' }]
  assert.deepEqual(eligibleHosts(hosts).map(host => host.handle), ['build', 'other'])
  assert.deepEqual(eligibleHosts(hosts, []).map(host => host.handle), ['build', 'other'])
  assert.deepEqual(eligibleHosts(hosts, ['build']).map(host => host.handle), ['build'])
  assert.deepEqual(eligibleHosts(hosts, ['missing']), [])
  assert.deepEqual(eligibleHosts([], []), [])
})

test('only a local bash call on a PowerShell host is refused', () => {
  const remote = { id: 'build', cwd: '/workspace' }
  assert.equal(shouldDenyLocalBash('bash', undefined, 'pwsh'), true)
  assert.equal(shouldDenyLocalBash('bash', remote, 'pwsh'), false)
  assert.equal(shouldDenyLocalBash('pwsh', undefined, 'pwsh'), false)
  assert.equal(shouldDenyLocalBash('bash', undefined, 'bash'), false)
  assert.equal(shouldDenyLocalBash('bash', undefined, undefined), false)
  assert.equal(shouldDenyLocalBash('bash', remote, 'bash'), false)
})
