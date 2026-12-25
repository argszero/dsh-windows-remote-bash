# @argszero/dsh-windows-remote-bash

Give a Windows host the `bash` tool while a remote execution host is
registered.

Answers [discussion #16578](https://github.com/deepseek-ai/deepseek-harness/discussions/16578).

## The problem this covers

The shipped presets disable `tool-bash` on Windows unconditionally and enable
`tool-pwsh` instead (`packages/bundle/web-app/presets/standard.patch.yml`
and its siblings):

```yaml
- id: tool-bash
  name: '@deepseek-ai/dsh-tool-bash'
  disabled: !!js process.platform === 'win32'
- id: tool-pwsh
  name: '@deepseek-ai/dsh-tool-pwsh'
  disabled: !!js process.platform !== 'win32'
```

A Windows host that targets a remote POSIX execution host by way of
`exec-host` / `exec-host-policy` therefore gets no `bash` tool at all, even
though `tool-bash` declares `host: 'bound'` and runs remote calls on the
selected host. The plugin mounts `@deepseek-ai/dsh-tool-bash` itself while at
least one eligible execution host is registered, so the model can call `bash`
against the remote host.

## What the plugin does

- On Windows (`mode: auto`, the default) it watches `ctx.execHosts.list()` and
  `exec-hosts/change`. While at least one eligible execution host is
  registered, it mounts `@deepseek-ai/dsh-tool-bash` with `ctx.plugin()`.
  When the last eligible host is unregistered, the child fiber is disposed
  and the tool disappears again.
- While running, it listens on the `tools/pre-execute` waterfall. A `bash`
  call whose execution target is the local host (`exec.host === undefined`)
  is refused with the code `LOCAL_BASH_UNAVAILABLE` when `ctx.shell`'s
  program dialect is `pwsh`, because that call would run a bash command
  through PowerShell. A call that targets a remote execution host passes
  through to `tool-bash`'s own remote path.
- On a non-Windows host with `mode: auto` it does nothing, so the shipped
  presets' own `tool-bash` row stays the only one.

Expected table (matches the discussion):

| Host | Remote execution host | `bash` |
|---|---|---|
| Windows | none registered | not mounted (the preset's `tool-pwsh` covers local commands) |
| Windows | POSIX host registered and selected | mounted; calls on that host run remotely |
| Windows | host registered, local selected | mounted, local calls refused with `LOCAL_BASH_UNAVAILABLE` |
| macOS / Linux | any | untouched (plugin inert on `mode: auto`) |

## Install

This package is distributed through GitHub only; there is no npm release.
From the profile that should carry it:

```sh
dsh plugin --profile <profile> add github:argszero/dsh-windows-remote-bash#v0.1.0
```

Then enable the bundle in the profile (the plugin manager enables a newly
installed bundle by default). The `dsh.bundle.patch` inserts one row:

```yaml
- insert:
    - id: windows-remote-bash
      name: '@argszero/dsh-windows-remote-bash'
```

## Configuration

```yaml
- id: windows-remote-bash
  config:
    mode: auto          # auto | on | off
    hosts: []           # optional allowlist of execution host handles
    toolBashModule: '@deepseek-ai/dsh-tool-bash'
    toolBashConfig: {}  # passed to the mounted tool-bash plugin
```

- `mode: auto` — act only when `process.platform === 'win32'`.
- `mode: on` — act on any platform; use for tests or a profile whose shipped
  `tool-bash` row is disabled.
- `mode: off` — do nothing.
- `hosts` — when non-empty, only the listed execution host handles count as
  eligible. `ExecHostRegistry.list()` exposes only `handle` and
  `displayName`; it does not report a host's platform, so an allowlist is how
  a deployment can restrict the gate to the hosts it knows are POSIX.
- `toolBashConfig` — configuration handed to the mounted `tool-bash` plugin
  (for example `enableRunInBackground: false`).

## What this plugin does not do

- It does not change the shipped presets. Making the presets enable
  `tool-bash` on Windows when a remote POSIX host is registered is a core
  change; this plugin keeps the shipped presets untouched.
- It cannot tell a remote Windows execution host from a POSIX one before a
  call is dispatched: `ExecHostRegistry.list()` carries no platform, and
  `capabilities()` needs a live connection. A call targeting a remote Windows
  host is refused by `tool-bash` itself with `REMOTE_SHELL_UNSUPPORTED`.
- It is not active on macOS or Linux in the default `mode: auto`, where the
  shipped presets already provide `bash`.
- Not measured on a real Windows host by the author: the host predicates and
  the local-bash refusal are unit-tested, and the Cordis wiring is tested
  against a fake execution host registry with a stand-in tool-bash module.

## Tests

```sh
npm test
```

The suite covers config validation, the platform predicate, the host
allowlist, the local-bash refusal predicate, real Cordis wiring (mount on
host registration, dispose on removal, allowlist filtering, `toolBashConfig`
forwarding, pre-execute decisions) and packaging receipts.
