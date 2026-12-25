/**
 * Wiring tests against a real Cordis context: the plugin mounts the tool-bash
 * module while an eligible execution host is registered, takes it away when
 * the last one goes, and refuses a bash call that would run on the local
 * PowerShell host.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import * as plugin from '../lib/index.js'

const FAKE_TOOL_BASH = pathToFileURL(fileURLToPath(new URL('./fixtures/fake-tool-bash.mjs', import.meta.url))).href

function resetLog() {
  globalThis.__windowsRemoteBash = { mounts: [], disposes: [] }
  return globalThis.__windowsRemoteBash
}

function fakeHosts(initial = []) {
  let hosts = initial
  return {
    list: () => hosts,
    set(next) { hosts = next },
  }
}

async function mount(overrides = {}) {
  const log = resetLog()
  const ctx = new Context()
  const execHosts = fakeHosts()
  ctx.provide('execHosts', execHosts)
  const warnings = []
  ctx.logger.exporter({
    levels: { default: 3 },
    export: (message) => {
      if (message.type === 'warn') warnings.push(message.args.map(String).join(' '))
    },
  })
  const config = { mode: 'on', toolBashModule: FAKE_TOOL_BASH, ...overrides }
  const fiber = ctx.plugin(
    { name: plugin.name, inject: plugin.inject, apply: plugin.apply, Config: plugin.Config },
    config,
  )
  await fiber
  return { ctx, fiber, execHosts, log, warnings }
}

/** Settle the asynchronous reconcile triggered by an event. */
async function settle() {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve))
}

test('no execution host registered means the bash tool is not mounted', async () => {
  const { log, warnings } = await mount()
  assert.equal(log.mounts.length, 0)
  assert.deepEqual(warnings, [])
})

test('registering a host mounts the bash tool once and removing it takes the tool away', async () => {
  const { ctx, execHosts, log } = await mount()
  execHosts.set([{ handle: 'build', displayName: 'build' }])
  ctx.emit('exec-hosts/change')
  await settle()
  assert.equal(log.mounts.length, 1)
  assert.deepEqual(log.mounts[0].config, {})

  ctx.emit('exec-hosts/change')
  await settle()
  assert.equal(log.mounts.length, 1, 'another change with the host still registered does not mount a second copy')

  execHosts.set([])
  ctx.emit('exec-hosts/change')
  await settle()
  assert.deepEqual(log.disposes, [1])
  assert.equal(log.mounts.length, 1)
})

test('a host already registered at load mounts the bash tool without an event', async () => {
  const log = resetLog()
  const ctx = new Context()
  ctx.provide('execHosts', fakeHosts([{ handle: 'build', displayName: 'build' }]))
  await ctx.plugin(
    { name: plugin.name, inject: plugin.inject, apply: plugin.apply, Config: plugin.Config },
    { mode: 'on', toolBashModule: FAKE_TOOL_BASH },
  )
  assert.equal(log.mounts.length, 1)
})

test('a host allowlist filters which registered host mounts the bash tool', async () => {
  const { ctx, execHosts, log } = await mount({ hosts: ['posix'] })
  execHosts.set([{ handle: 'other', displayName: 'Other' }])
  ctx.emit('exec-hosts/change')
  await settle()
  assert.equal(log.mounts.length, 0)

  execHosts.set([{ handle: 'other', displayName: 'Other' }, { handle: 'posix', displayName: 'POSIX' }])
  ctx.emit('exec-hosts/change')
  await settle()
  assert.equal(log.mounts.length, 1)

  execHosts.set([{ handle: 'other', displayName: 'Other' }])
  ctx.emit('exec-hosts/change')
  await settle()
  assert.deepEqual(log.disposes, [1])
})

test('toolBashConfig is forwarded to the mounted bash tool plugin', async () => {
  const { ctx, execHosts, log } = await mount({ toolBashConfig: { enableRunInBackground: false } })
  execHosts.set([{ handle: 'build', displayName: 'build' }])
  ctx.emit('exec-hosts/change')
  await settle()
  assert.deepEqual(log.mounts[0].config, { enableRunInBackground: false })
})

test('mode off never mounts and never refuses a call', async () => {
  const { ctx, execHosts, log } = await mount({ mode: 'off' })
  ctx.provide('shell', { program: { dialect: 'pwsh', executable: 'pwsh' } })
  execHosts.set([{ handle: 'build', displayName: 'build' }])
  ctx.emit('exec-hosts/change')
  await settle()
  assert.equal(log.mounts.length, 0)
  const exec = { name: 'bash', host: undefined }
  const decision = await ctx.waterfall('tools/pre-execute', exec, () => Promise.resolve({ kind: 'allow' }))
  assert.deepEqual(decision, { kind: 'allow' })
})

test('the auto mode on this non-Windows host is inert', async () => {
  if (process.platform === 'win32') return
  const log = resetLog()
  const ctx = new Context()
  ctx.provide('execHosts', fakeHosts([{ handle: 'build', displayName: 'build' }]))
  await ctx.plugin(
    { name: plugin.name, inject: plugin.inject, apply: plugin.apply, Config: plugin.Config },
    { mode: 'auto', toolBashModule: FAKE_TOOL_BASH },
  )
  assert.equal(log.mounts.length, 0)
})

test('a bash call targeting the local PowerShell host is denied with the structured code', async () => {
  const { ctx } = await mount()
  ctx.provide('shell', { program: { dialect: 'pwsh', executable: 'pwsh' } })
  const exec = { name: 'bash', host: undefined }
  const decision = await ctx.waterfall('tools/pre-execute', exec, () => Promise.resolve({ kind: 'allow' }))
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.info.code, plugin.LOCAL_BASH_DENIED)
  assert.match(decision.reason, /remote POSIX execution host/)
})

test('a bash call targeting a remote execution host is allowed through', async () => {
  const { ctx } = await mount()
  ctx.provide('shell', { program: { dialect: 'pwsh', executable: 'pwsh' } })
  const exec = { name: 'bash', host: { id: 'build', cwd: '/workspace' } }
  const decision = await ctx.waterfall('tools/pre-execute', exec, () => Promise.resolve({ kind: 'allow' }))
  assert.deepEqual(decision, { kind: 'allow' })
})

test('a local pwsh call and a local bash call on a bash shell are allowed through', async () => {
  const { ctx } = await mount()
  ctx.provide('shell', { program: { dialect: 'pwsh', executable: 'pwsh' } })
  const pwsh = await ctx.waterfall('tools/pre-execute', { name: 'pwsh', host: undefined }, () => Promise.resolve({ kind: 'allow' }))
  assert.deepEqual(pwsh, { kind: 'allow' })

  const bashDialect = new Context()
  bashDialect.provide('execHosts', fakeHosts())
  bashDialect.provide('shell', { program: { dialect: 'bash', executable: 'bash' } })
  await bashDialect.plugin(
    { name: plugin.name, inject: plugin.inject, apply: plugin.apply, Config: plugin.Config },
    { mode: 'on', toolBashModule: FAKE_TOOL_BASH },
  )
  const bash = await bashDialect.waterfall('tools/pre-execute', { name: 'bash', host: undefined }, () => Promise.resolve({ kind: 'allow' }))
  assert.deepEqual(bash, { kind: 'allow' })
})

test('a missing shell service lets the call through instead of throwing', async () => {
  const { ctx } = await mount()
  const decision = await ctx.waterfall('tools/pre-execute', { name: 'bash', host: undefined }, () => Promise.resolve({ kind: 'allow' }))
  assert.deepEqual(decision, { kind: 'allow' })
})

test('a module that cannot be loaded logs a warning and leaves the plugin running', async () => {
  const { ctx, execHosts, log, warnings } = await mount({ toolBashModule: 'file:///nonexistent/tool-bash.mjs' })
  execHosts.set([{ handle: 'build', displayName: 'build' }])
  ctx.emit('exec-hosts/change')
  await settle()
  assert.equal(log.mounts.length, 0)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /cannot load/)
})

test('disposing the plugin fiber takes the mounted bash tool away', async () => {
  const { fiber, execHosts, log } = await mount()
  execHosts.set([{ handle: 'build', displayName: 'build' }])
  fiber.ctx.emit('exec-hosts/change')
  await settle()
  assert.equal(log.mounts.length, 1)
  await fiber.dispose()
  await settle()
  assert.deepEqual(log.disposes, [1])
})
