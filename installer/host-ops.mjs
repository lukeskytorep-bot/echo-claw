import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const ECHO4_OPENCLAW_MIN = '2026.11.7';
export const ECHO4_OPENCLAW_MAX_EXCLUSIVE = '2026.12.0';
export const ECHO4_PLUGIN_ID = 'echo-claw';

export function parseVersion(text) {
  const m = String(text ?? '').match(/(\d{4}\.\d{1,2}\.\d+(?:-[0-9A-Za-z.-]+)?)/u);
  return m?.[1] ?? null;
}

function numeric(v) {
  const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)/u);
  if (!m) return null;
  return m.slice(1, 4).map(Number);
}
export function compareVersions(a, b) {
  const aa = numeric(a), bb = numeric(b);
  if (!aa || !bb) throw new Error(`cannot compare versions: ${a} vs ${b}`);
  for (let i = 0; i < 3; i += 1) if (aa[i] !== bb[i]) return aa[i] < bb[i] ? -1 : 1;
  return 0;
}
export function supportedOpenClawVersion(v) {
  if (!v || String(v).includes('-')) return false;
  return compareVersions(v, ECHO4_OPENCLAW_MIN) >= 0 && compareVersions(v, ECHO4_OPENCLAW_MAX_EXCLUSIVE) < 0;
}

export function supportedNodeVersion(v = process.versions.node) {
  const n = numeric(v);
  if (!n) return false;
  const [major, minor] = n;
  return (major === 24 && minor >= 16) || (major === 26 && minor >= 1);
}

export function expandHome(input) {
  if (!input) return input;
  if (input === '~') return os.homedir();
  if (input.startsWith('~/') || input.startsWith('~\\')) return path.join(os.homedir(), input.slice(2));
  return path.resolve(input);
}

// Resolve npm's Windows shims to the package's declared JS entry instead of
// passing JSON/config arguments through cmd.exe or PowerShell shell parsing.
function npmPackageEntry(packageRoot) {
  const manifest = path.join(packageRoot, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.openclaw;
  if (pkg.name !== 'openclaw' || typeof bin !== 'string' || path.isAbsolute(bin)) throw new Error(`Invalid OpenClaw npm bin metadata: ${manifest}`);
  const entry = fs.realpathSync(path.resolve(packageRoot, bin));
  const relative = path.relative(fs.realpathSync(packageRoot), entry);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) || !/\.(?:mjs|cjs|js)$/iu.test(entry) || !fs.statSync(entry).isFile()) throw new Error(`Invalid OpenClaw npm entry: ${entry}`);
  return { entry, version: pkg.version ?? null };
}
function packageForEntry(entry) {
  // Recognize a real npm bin (including POSIX symlink); never infer a package
  // just because an arbitrary wrapper has the name openclaw.
  let real;
  try { real = fs.realpathSync(entry); } catch { return null; }
  for (let dir = path.dirname(real); ; dir = path.dirname(dir)) {
    try {
      const p = npmPackageEntry(dir);
      if (p.entry === real) return { root: dir, ...p };
    } catch {}
    if (path.dirname(dir) === dir) break;
  }
  return null;
}
export function resolveOpenClawLaunch(command, { platform = process.platform, env = process.env, node = process.execPath } = {}) {
  const direct = (file, prefix = [], kind = 'native', packageRoot = null) => ({ file, prefix, kind, packageRoot });
  if (/\.(?:mjs|cjs|js)$/iu.test(command)) {
    const pkg = packageForEntry(command);
    return direct(node, [path.resolve(command)], 'node-script', pkg?.root ?? null);
  }
  const explicit = /[\\/]/u.test(command) || path.isAbsolute(command);
  const pathValue = Object.entries(env).find(([key]) => key.toLowerCase() === 'path')?.[1] ?? '';
  const dirs = explicit ? [path.dirname(command)] : String(pathValue).split(platform === 'win32' ? ';' : ':').filter(Boolean).map(x => x.replace(/^"|"$/gu, ''));
  const name = explicit ? path.basename(command) : command;
  if (platform === 'win32' && !explicit && name.toLowerCase() === 'openclaw') {
    const appData = Object.entries(env).find(([key]) => key.toLowerCase() === 'appdata')?.[1];
    if (appData) dirs.push(path.join(appData, 'npm'));
  }
  if (platform !== 'win32') {
    // POSIX shell and executable shims are supported unchanged; npm's real
    // JavaScript bin uses the installer Node, not another runtime on PATH.
    for (const dir of dirs) {
      const candidate = path.resolve(dir, name);
      try { fs.accessSync(candidate, fs.constants.X_OK); } catch { continue; }
      const pkg = packageForEntry(candidate);
      if (pkg) return direct(node, [pkg.entry], 'posix-npm', pkg.root);
      break;
    }
    return direct(command);
  }
  const suffix = path.extname(name).toLowerCase();
  const candidates = suffix ? [name] : [name + '.exe', name + '.cmd', name + '.bat', name + '.ps1'];
  for (const dir of dirs) for (const candidate of candidates) {
    const full = path.resolve(dir, candidate);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
    if (/\.exe$/iu.test(full)) return direct(full);
    if (!/\.(?:cmd|bat|ps1)$/iu.test(full)) continue;
    const packageRoot = path.join(dir, 'node_modules', 'openclaw');
    const manifest = path.join(packageRoot, 'package.json');
    if (!/^openclaw\.(?:cmd|bat|ps1)$/iu.test(candidate) || !fs.existsSync(manifest)) {
      throw Object.assign(new Error(`Unsupported Windows CLI shim: ${full}. Specify the OpenClaw JavaScript entry or native executable via ECHO_OPENCLAW_BIN.`), { code: 'UNSUPPORTED_CLI_SHIM' });
    }
    const { entry } = npmPackageEntry(packageRoot);
    return direct(node, [entry], 'windows-npm', fs.realpathSync(packageRoot));
  }
  throw Object.assign(new Error(`OpenClaw CLI not found: ${command}. Run the installer in the same Windows or WSL environment as the Gateway; set ECHO_OPENCLAW_BIN to the actual CLI path if needed.`), { code: 'CLI_NOT_FOUND' });
}

// Read-only check of the peer resolution from the actual source directory.
// Local installs are not npm dependency installs. Reuse the exact host SDK;
// do not download another OpenClaw, and never modify its global package tree.
export function checkLocalSdk(root, packageRoot) {
  if (!packageRoot) return { status: 'HOST_PACKAGE_UNKNOWN', ok: null };
  const peer = path.join(root, 'node_modules', 'openclaw');
  let existing = null;
  try { existing = fs.lstatSync(peer); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (!existing) return { status: 'LOCAL_SDK_LINK_REQUIRED', ok: false, peer };
  let same = false;
  try { same = fs.realpathSync(peer) === fs.realpathSync(packageRoot); } catch {}
  if (!same) return { status: 'LOCAL_SDK_CONFLICT', ok: false, peer };
  const probe = spawnSync(process.execPath, ['--input-type=module','-e', 'const m = await import("openclaw/plugin-sdk/plugin-entry"); if(typeof m.definePluginEntry!=="function") process.exit(2);'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  return { status: !probe.error && probe.status === 0 ? 'LOCAL_SDK_VERIFIED' : 'LOCAL_SDK_IMPORT_FAILED', ok: !probe.error && probe.status === 0, peer, error: probe.error?.message ?? (probe.status !== 0 ? probe.stderr : null) };
}
export function prepareLocalSdk(root, packageRoot, version) {
  if (!packageRoot) return { status: 'HOST_PACKAGE_UNKNOWN', ok: null };
  const relativeRoot = path.relative(fs.realpathSync(packageRoot), fs.realpathSync(root));
  if (!relativeRoot || (relativeRoot !== '..' && !relativeRoot.startsWith('..' + path.sep) && !path.isAbsolute(relativeRoot))) throw Object.assign(new Error('Use an independent ECHO-CLAW checkout, not a directory inside the installed OpenClaw npm package.'), { code: 'UNSAFE_SOURCE_LOCATION' });
  const { version: hostVersion } = npmPackageEntry(packageRoot);
  if (hostVersion !== version || !supportedOpenClawVersion(hostVersion)) throw Object.assign(new Error('Resolved npm package version does not match the supported OpenClaw CLI version'), { code: 'HOST_PACKAGE_VERSION_MISMATCH' });
  const modules = path.join(root, 'node_modules');
  // Reject symlinked node_modules parents; otherwise preparation could change
  // unrelated directories. An existing peer is never replaced.
  let modulesStat;
  try { modulesStat = fs.lstatSync(modules); } catch(e) { if(e.code !== 'ENOENT') throw e; }
  if (modulesStat && (!modulesStat.isDirectory() || modulesStat.isSymbolicLink())) throw Object.assign(new Error(`Unsafe local node_modules: ${modules}`), { code: 'LOCAL_SDK_CONFLICT' });
  const before = checkLocalSdk(root, packageRoot);
  if (before.ok) return before;
  if (before.status !== 'LOCAL_SDK_LINK_REQUIRED') throw Object.assign(new Error(`${before.status}: ${before.peer} ${before.error ?? ''}. Existing dependencies were not modified.`), { code: before.status });
  fs.mkdirSync(modules, { recursive: true });
  const peer = path.join(modules, 'openclaw');
  fs.symlinkSync(fs.realpathSync(packageRoot), peer, process.platform === 'win32' ? 'junction' : 'dir');
  const after = checkLocalSdk(root, packageRoot);
  if (!after.ok) throw Object.assign(new Error(`${after.status}: ${after.error ?? ''}. The checkout-local SDK link was created at ${peer}; no global host files were changed.`), { code: after.status });
  return { ...after, created: true };
}

export function runOpenClaw(args, { command = process.env.ECHO_OPENCLAW_BIN || 'openclaw', cwd, env, timeoutMs = 120_000, allowFailure = false, platform = process.platform } = {}) {
  let launch, r;
  try {
    const mergedEnv = { ...process.env, ...env };
    launch = resolveOpenClawLaunch(command, { env: mergedEnv, platform });
    r = spawnSync(launch.file, [...launch.prefix, ...args], { cwd, env: mergedEnv, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  } catch (error) { r = { error, status: null, signal: null }; }
  const result = {
    command, launch: launch ?? null,
    args: [...args], status: r.status, signal: r.signal,
    stdout: r.stdout ?? '', stderr: r.stderr ?? '',
    error: r.error ? String(r.error.message ?? r.error) : null,
    errorCode: r.error?.code ?? null,
  };
  if (!allowFailure && (r.error || r.status !== 0)) {
    const err = new Error(`OpenClaw command failed: ${command} ${args.join(' ')}\n${result.stderr || result.stdout || result.error}`);
    err.code = 'OPENCLAW_COMMAND_FAILED'; err.result = result; throw err;
  }
  return result;
}

export function parseJsonOutput(result, label = 'OpenClaw JSON') {
  try { return JSON.parse(result.stdout); }
  catch (error) {
    const e = new Error(`${label} was not valid JSON: ${error.message}`);
    e.code = 'INVALID_OPENCLAW_JSON';
    e.result = result;
    throw e;
  }
}

function looksLikeMissingConfig(result) {
  const text = `${result?.stdout ?? ''}
${result?.stderr ?? ''}`.trim();
  return result?.status === 1 && /(?:\b(?:path|key|config|configuration)\b[^\n]{0,120}\bnot\s+found\b|\bnot\s+found\b[^\n]{0,80}\b(?:path|key|config|configuration)\b)/iu.test(text);
}

export function readConfigPath(configPath, opts = {}) {
  const r = runOpenClaw(['config', 'get', configPath, '--json'], { ...opts, allowFailure: true });
  if (r.status === 0) return { exists: true, value: parseJsonOutput(r, `config ${configPath}`), result: r };
  if (looksLikeMissingConfig(r)) return { exists: false, value: undefined, result: r, confirmedMissing: true };
  const e = new Error(`cannot determine OpenClaw config state for ${configPath}: ${r.stderr || r.stdout || r.error || `exit ${r.status}`}`);
  e.code = 'CONFIG_READ_FAILED';
  e.configPath = configPath;
  e.result = r;
  throw e;
}

export function setConfigPath(configPath, value, opts = {}) {
  return runOpenClaw(['config', 'set', configPath, JSON.stringify(value), '--strict-json'], opts);
}
export function unsetConfigPath(configPath, opts = {}) {
  return runOpenClaw(['config', 'unset', configPath], opts);
}

function registrationNames(items, candidates) {
  if (!Array.isArray(items)) return [];
  const out = [];
  for (const item of items) {
    if (typeof item === 'string') { out.push(item); continue; }
    if (!item || typeof item !== 'object') continue;
    for (const key of candidates) {
      if (typeof item[key] === 'string') { out.push(item[key]); break; }
    }
  }
  return out;
}

function hasFatalRuntimeDiagnostic(report) {
  if (['failed','error','blocked','disabled','configured-unavailable'].includes(String(report?.status ?? '').toLowerCase())) return true;
  if (['failed','error','blocked','disabled','configured-unavailable'].includes(String(report?.loadStatus ?? report?.load_status ?? '').toLowerCase())) return true;
  const diagnostics = Array.isArray(report?.diagnostics) ? report.diagnostics : [];
  return diagnostics.some((d) => {
    if (typeof d === 'string') return /(^|\b)(error|failed|blocked|missing dependency)(\b|:)/iu.test(d);
    const severity = String(d?.severity ?? d?.level ?? d?.status ?? '').toLowerCase();
    return ['error','fatal','failed','blocked'].includes(severity);
  });
}

export function assertRuntimeRegistration(report, { requireGatewayRuntime = false } = {}) {
  const requiredTools = ['echo_owner_session', 'echo_monitor_session'];
  const requiredHooks = ['before_model_request', 'model_call_started', 'model_call_ended'];
  if (!report || typeof report !== 'object') {
    const e = new Error('runtime inspection did not return an object');
    e.code = 'RUNTIME_REGISTRATION_INCOMPLETE';
    e.report = report;
    throw e;
  }

  // OpenClaw 2026.11.x keeps the cold registry status under `plugin.status`,
  // reports the CLI runtime import separately as top-level `imported`, labels
  // runtime registrations with `inspectionScope: "cli"`, and (when reachable)
  // reports the active Gateway independently under `gatewayRuntime`.
  const plugin = report.plugin;
  if (!plugin || typeof plugin !== 'object' || plugin.id !== ECHO4_PLUGIN_ID) {
    const e = new Error('runtime inspection did not identify the echo-claw plugin');
    e.code = 'RUNTIME_REGISTRATION_INCOMPLETE'; e.report = report; throw e;
  }
  const registryStatus = String(plugin.status ?? '').toLowerCase();
  if (!['enabled', 'loaded'].includes(registryStatus)) {
    const e = new Error(`runtime inspection reports unusable plugin registry status: ${plugin.status ?? 'missing'}`);
    e.code = 'RUNTIME_REGISTRATION_INCOMPLETE'; e.report = report; throw e;
  }
  const imported = report.imported === true;
  if (!imported || report.inspectionScope !== 'cli' || hasFatalRuntimeDiagnostic(report)) {
    const e = new Error('runtime inspection did not report a healthy CLI runtime import for echo-claw');
    e.code = 'RUNTIME_REGISTRATION_INCOMPLETE'; e.report = report; throw e;
  }

  const tools = new Set(Array.isArray(plugin.toolNames) ? plugin.toolNames.filter((x) => typeof x === 'string') : []);
  const typedHooks = Array.isArray(report.typedHooks) ? report.typedHooks : [];
  const hooks = new Set(registrationNames(typedHooks, ['name','hookName','id','hook','event']));
  const missing = [
    ...requiredTools.filter((name) => !tools.has(name)),
    ...requiredHooks.filter((name) => !hooks.has(name)),
  ];
  if (missing.length) {
    const e = new Error(`runtime inspection missing required registrations: ${missing.join(', ')}`);
    e.code = 'RUNTIME_REGISTRATION_INCOMPLETE';
    e.missing = missing;
    e.report = report;
    throw e;
  }

  const gateway = report.gatewayRuntime;
  const gatewayLoaded = gateway != null && String(gateway.status ?? '').toLowerCase() === 'loaded';
  if (gateway != null && !gatewayLoaded) {
    const e = new Error(`Gateway runtime reports echo-claw as ${gateway.status ?? 'unknown'}, not loaded`);
    e.code = 'RUNTIME_REGISTRATION_INCOMPLETE'; e.report = report; throw e;
  }
  if (requireGatewayRuntime && !gatewayLoaded) {
    const e = new Error('active Gateway runtime did not confirm echo-claw as loaded');
    e.code = 'RUNTIME_REGISTRATION_INCOMPLETE'; e.report = report; throw e;
  }

  return {
    ok: true,
    required: [...requiredTools, ...requiredHooks],
    tools: [...tools],
    hooks: [...hooks],
    cliImported: true,
    gatewayRuntime: gatewayLoaded ? 'loaded' : 'unavailable',
  };
}

export function ensureDir(dir) { fs.mkdirSync(dir, { recursive: true }); return dir; }
export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  const data = `${JSON.stringify(value, null, 2)}\n`;
  let fd;
  try {
    fd = fs.openSync(tmp, 'w', 0o600);
    fs.writeFileSync(fd, data, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(tmp, file);
    try {
      const dirfd = fs.openSync(path.dirname(file), 'r');
      try { fs.fsyncSync(dirfd); } finally { fs.closeSync(dirfd); }
    } catch {}
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
    if (fs.existsSync(tmp)) try { fs.rmSync(tmp, { force: true }); } catch {}
  }
}
export function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
export function stamp() { return new Date().toISOString().replace(/[:.]/gu, '-'); }

// Shared local owner-tool policy. Explicit deny takes precedence over grants.
export function ownerToolPolicy(tools) {
  const name = 'echo_owner_session';
  const valid = tools === undefined || (tools !== null && typeof tools === 'object' && !Array.isArray(tools) && ['allow', 'alsoAllow', 'deny'].every(k => tools[k] === undefined || (Array.isArray(tools[k]) && tools[k].every(x => typeof x === 'string'))));
  const denied = valid && (tools?.deny ?? []).some(x => x.toLowerCase() === name || x === '*');
  const grants = Array.isArray(tools?.allow) ? tools.allow : tools?.alsoAllow;
  const granted = valid && Array.isArray(grants) && grants.includes(name);
  return { ok: valid && !denied && granted, blocked: !valid || denied, valid, denied, granted };
}
