import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-exec-host'

/** Mount-row configuration of the plugin. */
export interface Config {
  /** Which host platforms the plugin acts on: `auto` only Windows, `on` every platform, `off` none. */
  mode?: 'auto' | 'on' | 'off'
  /** Execution host handles the plugin may mount the bash tool for; empty admits every registered host. */
  hosts?: string[]
  /** Module specifier mounted as the bash tool provider. */
  toolBashModule?: string
  /** Configuration object passed to the mounted tool-bash plugin. */
  toolBashConfig?: Record<string, unknown>
}

/** Configuration after defaults are filled. */
export interface ResolvedConfig {
  mode: 'auto' | 'on' | 'off'
  hosts: string[]
  toolBashModule: string
  toolBashConfig: Record<string, unknown>
}

export declare const name: 'windows-remote-bash'
export declare const inject: readonly ['execHosts']
export declare const DEFAULT_TOOL_BASH_MODULE: string
export declare const LOCAL_BASH_DENIED: 'LOCAL_BASH_UNAVAILABLE'
export declare const LOCAL_BASH_DENIED_REASON: string
export declare const MODES: readonly ('auto' | 'on' | 'off')[]
export declare function resolveConfig(config?: Config): ResolvedConfig
export declare const Config: {
  '~standard': {
    version: 1
    vendor: string
    validate: (value: unknown) => { value: ResolvedConfig } | { issues: { message: string }[] }
  }
}
export declare function isActive(platform: string, mode: string): boolean
export declare function eligibleHosts(
  hosts: readonly { handle: string; displayName: string }[],
  allowlist?: readonly string[],
): { handle: string; displayName: string }[]
export declare function shouldDenyLocalBash(toolName: string, host: unknown, dialect: string | undefined): boolean
export declare function apply(ctx: Context, config?: Config): Promise<void>
