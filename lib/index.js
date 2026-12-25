/**
 * Give a Windows host the bash tool while a remote execution host is registered.
 *
 * The shipped presets disable `tool-bash` on Windows
 * (`disabled: !!js process.platform === 'win32'`) and enable `tool-pwsh`
 * instead, so a Windows Session cannot call bash even when it targets a remote
 * POSIX execution host, although `tool-bash`'s remote path runs there. This
 * plugin mounts `@deepseek-ai/dsh-tool-bash` itself while at least one eligible
 * execution host is registered, and refuses a bash call that would still run on
 * the local PowerShell host.
 */

/** Plugin name used by dsh's plugin loader. */
export const name = 'windows-remote-bash'

/** Registry of remote execution hosts; the bash tool is present while an eligible host is registered. */
export const inject = ['execHosts']

/** Default module mounted as the bash tool provider. */
export const DEFAULT_TOOL_BASH_MODULE = '@deepseek-ai/dsh-tool-bash'

/** Structured code carried by the local-bash refusal. */
export const LOCAL_BASH_DENIED = 'LOCAL_BASH_UNAVAILABLE'

/** Reason said for a bash call that targets the local PowerShell host. */
export const LOCAL_BASH_DENIED_REASON = 'bash runs only on a POSIX host; this host runs local commands through PowerShell. Select a remote POSIX execution host and call bash again, or use the pwsh tool for local commands.'

/** Modes that decide which host platforms this plugin acts on. */
export const MODES = Object.freeze(['auto', 'on', 'off'])

const KNOWN_KEYS = new Set(['mode', 'hosts', 'toolBashModule', 'toolBashConfig'])

/** Fill every default so the behaviour can be driven without Cordis. */
export function resolveConfig(config = {}) {
  return {
    mode: config.mode ?? 'auto',
    hosts: config.hosts === undefined ? [] : [...config.hosts],
    toolBashModule: config.toolBashModule ?? DEFAULT_TOOL_BASH_MODULE,
    toolBashConfig: config.toolBashConfig === undefined ? {} : { ...config.toolBashConfig },
  }
}

function validate(value) {
  if (value === undefined || value === null) return { value: resolveConfig() }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { issues: [{ message: 'windows-remote-bash config must be an object' }] }
  }
  for (const key of Object.keys(value)) {
    if (!KNOWN_KEYS.has(key)) return { issues: [{ message: `unknown config key "${key}"` }] }
  }
  const row = value
  if (row.mode !== undefined && !MODES.includes(row.mode)) {
    return { issues: [{ message: `config key "mode" must be one of ${MODES.join(', ')}` }] }
  }
  if (row.hosts !== undefined && (!Array.isArray(row.hosts) || row.hosts.some(host => typeof host !== 'string' || host.length === 0))) {
    return { issues: [{ message: 'config key "hosts" must be an array of non-empty host handles' }] }
  }
  if (row.toolBashModule !== undefined && (typeof row.toolBashModule !== 'string' || row.toolBashModule.length === 0)) {
    return { issues: [{ message: 'config key "toolBashModule" must be a non-empty module specifier' }] }
  }
  if (row.toolBashConfig !== undefined && (row.toolBashConfig === null || typeof row.toolBashConfig !== 'object' || Array.isArray(row.toolBashConfig))) {
    return { issues: [{ message: 'config key "toolBashConfig" must be an object' }] }
  }
  return { value: resolveConfig(row) }
}

/** Standard Schema descriptor so dsh validates a mount row before `apply`. */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'dsh-windows-remote-bash',
    validate,
  },
}

/** Whether the plugin acts on this host platform under the mode. */
export function isActive(platform, mode) {
  if (mode === 'off') return false
  if (mode === 'on') return true
  return platform === 'win32'
}

/** Registered hosts the plugin may use; an empty allowlist admits every registered host. */
export function eligibleHosts(hosts, allowlist = []) {
  return hosts.filter(host => allowlist.length === 0 || allowlist.includes(host.handle))
}

/** Whether a tool call is a local bash call on a PowerShell host and must be refused. */
export function shouldDenyLocalBash(toolName, host, dialect) {
  return toolName === 'bash' && host === undefined && dialect === 'pwsh'
}

/** Mount the bash tool while an eligible execution host is registered; refuse local PowerShell bash calls. */
export async function apply(ctx, config = {}) {
  const resolved = resolveConfig(config)
  if (!isActive(process.platform, resolved.mode)) return

  let child
  let disposed = false
  let queue = Promise.resolve()

  const reconcile = async () => {
    if (disposed) return
    const eligible = eligibleHosts(ctx.execHosts.list(), resolved.hosts)
    if (eligible.length > 0 && child === undefined) {
      let mod
      try {
        mod = await import(resolved.toolBashModule)
      } catch (error) {
        ctx.logger.warn(`windows-remote-bash: cannot load "${resolved.toolBashModule}": ${String(error)}`)
        return
      }
      if (disposed) return
      try {
        const fiber = ctx.plugin(mod, resolved.toolBashConfig)
        child = fiber
        await fiber
      } catch (error) {
        child = undefined
        ctx.logger.warn(`windows-remote-bash: tool-bash did not start: ${String(error)}`)
      }
      return
    }
    if (eligible.length === 0 && child !== undefined) {
      const previous = child
      child = undefined
      await previous.dispose()
    }
  }

  const schedule = () => {
    queue = queue.then(reconcile, reconcile)
    return queue
  }

  ctx.effect(() => () => { disposed = true })

  ctx.on('exec-hosts/change', () => {
    void schedule().catch((error) => { ctx.logger.warn(`windows-remote-bash: reconcile failed: ${String(error)}`) })
  })

  ctx.on('tools/pre-execute', async (exec, next) => {
    const dialect = ctx.get('shell')?.program?.dialect
    if (!shouldDenyLocalBash(exec.name, exec.host, dialect)) return next()
    return {
      kind: 'deny',
      reason: LOCAL_BASH_DENIED_REASON,
      info: { name: 'windows-remote-bash', code: LOCAL_BASH_DENIED },
    }
  }, { prepend: true })

  await schedule()
}
