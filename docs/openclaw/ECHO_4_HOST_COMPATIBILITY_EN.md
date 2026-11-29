# ECHO-4 RC5 host installation and troubleshooting

RC5 is a release candidate, not a certified production build. Supported ECHO Node profiles are 24.16+ within 24.x or 26.1+ within 26.x; OpenClaw range is `>=2026.11.7 <2026.12.0` (original build/SDK target: 2026.11.7). The first reported real Windows trial used Node 26.13.1 and OpenClaw 2026.11.12; it failed before plugin registration. RC5 addresses that reported path but still requires real-host acceptance.

## Install on Windows

Use an independent, permanent checkout, outside the installed OpenClaw npm package. Run these commands from a separate PowerShell terminal in the same OS/user/profile as the Gateway. Review the manifest and capabilities first.

```powershell
node .\installer\echo4-install.mjs install --source local-link --accept-capabilities --json
node .\installer\echo4-install.mjs diagnose --json
```

Alternatively run `./installer/install-echo4.ps1 -AcceptCapabilities`. If necessary specify `$env:ECHO_OPENCLAW_BIN = "$env:APPDATA\npm\openclaw.cmd"` or pass `-OpenClawBin` to the wrapper. No shell is used to pass configuration JSON to npm's Windows CLI shim. The installer uses the declared JavaScript bin from the actual OpenClaw npm package and its own checked Node version. It searches PATH and the standard APPDATA npm prefix. Nonstandard shell wrappers require an explicit native executable or actual JavaScript entry.

On POSIX/WSL use `./installer/echo4-install.mjs`. Do not automatically cross between Windows and WSL or operate on a different Gateway profile. Run maintenance outside a conversation holding the plugin.

## SDK and unmanaged copies

Local linked plugins are not dependency installs. After consent, when an npm host is identified, RC5 creates a checkout-local `node_modules/openclaw` junction/symlink to that exact host package and probes `definePluginEntry`. It never downloads another OpenClaw or replaces an existing dependency. The link remains as checkout preparation after host rollback; it is ignored by Git. The read-only `preflight` on a fresh checkout may report `LOCAL_SDK_LINK_REQUIRED`; `install` prepares the link and then requires full validation. A conflicting local dependency must be reviewed manually. For unrecognized/native CLI distributions the official host validator is still required; automatic SDK preparation is not claimed for arbitrary wrappers.

Do not put the plugin inside the host's internal `node_modules/openclaw/plugins` directory. A possible old manual copy there is reported as `UNMANAGED_PLUGIN_COPY`, never removed by the installer. If it creates an actual inventory conflict, identify and preserve/move only the confirmed manual copy outside the host package before retrying. Do not remove a tracked or active installation by guessing. Explicit global/plugin disable or deny remains authoritative, even with `--force-conflicts`.

## Verification

The installer requires official registration and, if the Gateway is reachable, confirmed loaded runtime. `INSTALLED_GATEWAY_NOT_VERIFIED` is not readiness. The diagnostic command checks reported registration, hooks and configuration without reloads or model traffic; `RUNTIME_REPORTED_LOADED_OWNER_INVOCATION_NOT_TESTED` is not proof of an authorized owner call. Check the report before sharing, and never share full configuration or credentials.

Run the real H1-H6 gate documented in `ECHO_4_REAL_HOST_GATE_PL.md`. Only explicitly confirmed live smoke calls send traffic to a model. H6 is for a separate test installation. Installation failure/rollback evidence remains under the transaction directory. No automatic Gateway restart or destructive cleanup of an unmanaged copy is performed.

## RC6 audit follow-up

The installer rejects overlapping physical Monitor/Viewer directories (including links and existing ancestors of not-yet-created directories). Explicit local `main.tools.deny` for `echo_owner_session` or `*` blocks installation even with `--force-conflicts`. Self-test and diagnose use the same local policy evaluator. This does not substitute for testing effective runtime permissions, authorized owner invocation or H1–H6.

## RC7 audit and CI follow-up

Workspace instruction files must be independent regular files; symlinks, dangling symlinks, hardlinks and non-regular files are rejected even with force. If upgrading a checkout containing the obsolete `TELEPATHY MODULE ÔÇô PROTOCOL FOR AI VIEWER v1.1.pdf`, remove only that file and retain the correctly named PDF with `–`. The manifest intentionally rejects extra files. E2-T61 uses native file URL conversion. Native Windows CI and real host acceptance remain pending.
