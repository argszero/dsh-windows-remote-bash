/**
 * Stand-in for `@deepseek-ai/dsh-tool-bash` used by the wiring tests: it
 * records each mount and dispose so the test can read whether the plugin
 * mounted the bash tool and when it took it away.
 */
export const name = 'tool-bash'
export const inject = []

export function apply(ctx, config) {
  const log = globalThis.__windowsRemoteBash ??= { mounts: [], disposes: [] }
  const id = log.mounts.length + 1
  log.mounts.push({ id, config })
  ctx.effect(() => () => { log.disposes.push(id) })
}
