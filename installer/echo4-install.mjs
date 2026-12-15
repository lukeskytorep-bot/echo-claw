#!/usr/bin/env node
const firstUse = {
  en: 'After reload and Doctor READY, open a new owner chat and ask for ECHO help (or training_setup). A separate AI Viewer performs RV Lite (Core or default Extended), RCP, or Telepathy. You or AI Monitor conduct (automation handoff requires verification). Full training adds a separate Advisor after Reveal.',
  pl: 'Po przeładowaniu i wyniku READY w Doctor otwórz nowy czat właściciela i poproś o ECHO help (lub training_setup). Osobny Viewer AI wykonuje sesję RV Lite (Core lub domyślny Extended), RCP albo Telepatii. Prowadzisz Ty lub Monitor AI (przekazanie automatyzacji wymaga sprawdzenia). Pełny trening dodaje osobnego Doradcę po Reveal.'
};
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  ECHO4_PLUGIN_ID, ECHO4_OPENCLAW_MIN, ECHO4_OPENCLAW_MAX_EXCLUSIVE,
  ADVISOR_LIBRARY_DIRECTORY, ADVISOR_LIBRARY_INDEX, MONITOR_REFERENCE_FILES, MONITOR_DESCRIPTOR_FILE, advisorWorkspacePolicy,
  parseVersion, supportedOpenClawVersion, supportedNodeVersion, expandHome,
  runOpenClaw, parseJsonOutput, readConfigPath, setConfigPath, unsetConfigPath,
  assertRuntimeRegistration, ownerToolPolicy, checkLocalSdk, prepareLocalSdk, resolveLocalSdkPackage, ensureDir, writeJson, stamp,
} from './host-ops.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_DIR = process.env.OPENCLAW_STATE_DIR;
const statePath = (name) => STATE_DIR ? path.join(expandHome(STATE_DIR), name) : `~/.openclaw/${name}`;
const DEFAULT_MONITOR_WORKSPACE = statePath('workspace-echo-monitor');
const DEFAULT_VIEWER_WORKSPACE = statePath('workspace-echo-viewer');
const DEFAULT_DATA_DIR = statePath('echo-claw');
const roleWorkspaceFiles = ['AGENTS.md', 'SOUL.md'];
const monitorWorkspaceFiles = [...roleWorkspaceFiles, ...MONITOR_REFERENCE_FILES, MONITOR_DESCRIPTOR_FILE];
const CONFIG_PATHS = [
  'plugins.entries.echo-claw',
  'plugins.allow',
  'plugins.deny',
  'agents.entries.echo-monitor',
  'agents.entries.echo-viewer',
  'agents.entries.main.tools',
];

function argValue(args, flag, fallback = undefined) { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : fallback; }
function has(args, flag) { return args.includes(flag); }
function jsonPrint(value) { process.stdout.write(`${JSON.stringify(value, null, 2)}\n`); }
function stable(v) { return JSON.stringify(v); }
function sameValue(a, b) { return stable(a) === stable(b); }
function sha256Buffer(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
// lstat also detects dangling links. Reject every multiply-linked file, not
// just aliases among the four known paths: an external file may share it.
function workspaceFileStat(file) {
  let stat;
  try { stat = fs.lstatSync(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    throw Object.assign(new Error(`Unsafe workspace file (expected an independent regular file): ${file}`), { code: 'UNSAFE_WORKSPACE_FILE', file });
  }
  return stat;
}
function fileSha256(file) { return workspaceFileStat(file) ? sha256Buffer(fs.readFileSync(file)) : null; }
function checkWorkspaceFiles(monitor, viewer) {
  const conflicts = [];
  for (const [dir, names] of [[monitor, monitorWorkspaceFiles], [viewer, roleWorkspaceFiles]]) for (const name of names) {
    const file = path.join(physicalWorkspace(dir), name);
    try { workspaceFileStat(file); }
    catch (error) { conflicts.push({ path: file, code: error.code ?? 'WORKSPACE_FILE_CHECK_FAILED', message: error.message }); }
  }
  return conflicts;
}
function assertWorkspaceFiles(...dirs) {
  const conflicts = checkWorkspaceFiles(...dirs);
  if (conflicts.length) throw Object.assign(new Error('Unsafe workspace files; resolve links or invalid file types before installation'), { code: 'UNSAFE_WORKSPACE_FILE', details: conflicts });
}

function pluginEntryFromList(value) {
  const items = Array.isArray(value) ? value : value?.plugins;
  if (!Array.isArray(items)) throw Object.assign(new Error('Unrecognized plugin inventory JSON'), { code: 'INVALID_PLUGIN_INVENTORY' });
  const matches = items.filter(x => x?.id === ECHO4_PLUGIN_ID);
  if (matches.length > 1) throw Object.assign(new Error('Ambiguous echo-claw entries in OpenClaw plugin inventory; inspect duplicate sources before installing'), { code: 'AMBIGUOUS_PLUGIN_INVENTORY' });
  return matches[0] ?? null;
}

function listPlugins(command) {
  const result = runOpenClaw(['plugins', 'list', '--json'], { command, allowFailure: true });
  if (result.status !== 0) {
    const e = new Error(`cannot read OpenClaw plugin inventory: ${result.stderr || result.stdout || result.error || `exit ${result.status}`}`);
    e.code = 'PLUGIN_LIST_FAILED'; e.result = result; throw e;
  }
  return { report: parseJsonOutput(result, 'plugin list'), result };
}

function installedPlugin(command) { return pluginEntryFromList(listPlugins(command).report); }

function validateLocalPlugin() {
  const entry = './dist/index.js';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'openclaw.plugin.json'), 'utf8'));
    if (manifest.id !== ECHO4_PLUGIN_ID || manifest.version !== pkg.version || manifest.configSchema?.type !== 'object') {
      throw new Error('Plugin ID, version or config schema is invalid');
    }
    if (!pkg.openclaw?.extensions?.includes(entry) || !pkg.openclaw?.runtimeExtensions?.includes(entry) ||
        !fs.statSync(path.join(ROOT, entry), { throwIfNoEntry: false })?.isFile()) {
      throw new Error('The declared OpenClaw entry is missing');
    }
    return { id: 'plugin-validate', ok: true, root: ROOT, entry };
  } catch (error) {
    return { id: 'plugin-validate', ok: false, root: ROOT, entry, error: error.message };
  }
}

function findUnmanagedPackageCopies(packageRoot) {
  if (!packageRoot) return { passive: [], shadowing: [] };
  const passive = [path.join(packageRoot, 'plugins', ECHO4_PLUGIN_ID)].filter((p) => fs.existsSync(p));
  const shadowing = [
    path.join(packageRoot, 'dist', 'extensions', ECHO4_PLUGIN_ID),
    path.join(packageRoot, 'dist-runtime', 'extensions', ECHO4_PLUGIN_ID),
    path.join(packageRoot, 'extensions', ECHO4_PLUGIN_ID),
  ].filter((p) => fs.existsSync(p));
  return { passive, shadowing };
}

export function preflight({ command, requireGateway = false, source = 'local-link', nodeVersion = process.versions.node } = {}) {
  const result = { ok: true, node: { version: nodeVersion, supported: supportedNodeVersion(nodeVersion) }, openclaw: {}, checks: [] };
  if (!result.node.supported) {
    result.ok = false;
    result.checks.push({ id: 'node', ok: false, message: 'ECHO-4 validates Node 24.16+ on 24.x or Node 26.1+ on 26.x; other OpenClaw-accepted lines require a separate ECHO compatibility audit.' });
  } else result.checks.push({ id: 'node', ok: true });
  const vr = runOpenClaw(['--version'], { command, allowFailure: true });
  const version = vr.status === 0 && !vr.error ? parseVersion(`${vr.stdout}\n${vr.stderr}`) : null;
  result.openclaw = { version, supported: supportedOpenClawVersion(version), raw: vr.stdout.trim() || vr.stderr.trim(), launch: vr.launch, error: vr.error, errorCode: vr.errorCode, exitStatus: vr.status };
  result.environment = { platform: process.platform, wsl: process.platform === 'linux' && !!(process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) };
  const unmanaged = findUnmanagedPackageCopies(vr.launch?.packageRoot);
  const warnings = [
    ...unmanaged.passive.map((p) => ({ code: 'UNMANAGED_PLUGIN_COPY', path: p, message: 'A possible unmanaged copy exists inside the OpenClaw npm package. Do not delete it automatically; check inventory and use official plugin installation.' })),
    ...unmanaged.shadowing.map((p) => ({ code: 'SHADOWED_BUNDLED_EXTENSIONS_COPY', path: p, message: 'An unmanaged echo-claw directory exists inside OpenClaw bundled extensions and shadows official plugin loading. Remove this rogue directory manually before installing or starting Gateway.' })),
  ];
  if (warnings.length) result.warnings = warnings;
  if (unmanaged.shadowing.length) {
    result.ok = false;
    result.checks.push({ id: 'unmanaged-bundled-copy', ok: false, paths: unmanaged.shadowing, message: `Remove unmanaged echo-claw directory from OpenClaw bundled extensions (${unmanaged.shadowing.join(', ')}) before installation.` });
  }
  if (!result.openclaw.supported) {
    result.ok = false;
    result.checks.push({ id: 'openclaw-version', ok: false, message: version ? `Expected >=${ECHO4_OPENCLAW_MIN} <${ECHO4_OPENCLAW_MAX_EXCLUSIVE}; got ${version}` : `OpenClaw version command failed: ${vr.error || vr.stderr.trim() || vr.stdout.trim() || `exit ${vr.status}`}` });
  } else result.checks.push({ id: 'openclaw-version', ok: true });
  const finish = () => ({ ...result, status: result.ok ? 'READY_TO_INSTALL' : 'BLOCKED' });
  if (!version) return finish();
  const sdkRoot = source === 'local-link' && result.openclaw.supported ? resolveLocalSdkPackage(vr.launch, version) : null;
  if (sdkRoot) {
    result.localSdk = checkLocalSdk(ROOT, sdkRoot);
    if (result.localSdk.status === 'LOCAL_SDK_LINK_REQUIRED') {
      result.checks.push({ id: 'local-sdk', ok: true, message: 'A checkout-local SDK link will be created during local-link installation.' });
    } else if (!result.localSdk.ok) { result.ok = false; result.checks.push({ id: 'local-sdk', ok: false, message: `${result.localSdk.status}: ${result.localSdk.error ?? result.localSdk.peer}. Resolve the checkout SDK conflict before local-link installation.` }); }
    else result.checks.push({ id: 'local-sdk', ok: true });
  }
  const cv = runOpenClaw(['config', 'validate', '--json'], { command, allowFailure: true });
  result.checks.push({ id: 'config-validate', ok: cv.status === 0, stdout: cv.stdout.trim(), stderr: cv.stderr.trim() });
  if (cv.status !== 0) result.ok = false;
  const plugin = validateLocalPlugin();
  result.checks.push(plugin);
  if (!plugin.ok) result.ok = false;
  if (requireGateway) {
    const gw = runOpenClaw(['gateway', 'status', '--deep', '--require-rpc'], { command, allowFailure: true });
    result.checks.push({ id: 'gateway-rpc', ok: gw.status === 0, stdout: gw.stdout.trim(), stderr: gw.stderr.trim() });
    if (gw.status !== 0) result.ok = false;
  }
  return finish();
}

// Resolve existing ancestors too: new directories below a junction must not
// evade the overlap check. A dangling link or unreadable path fails closed.
function normalizedWorkspace(p) { return path.resolve(expandHome(p)); }
function physicalWorkspace(p) {
  const full = normalizedWorkspace(p);
  const suffix = [];
  let current = full;
  while (true) {
    try {
      fs.lstatSync(current);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      suffix.unshift(path.basename(current)); current = parent; continue;
    }
    const resolved = fs.realpathSync.native(current);
    if (!fs.statSync(resolved).isDirectory()) throw Object.assign(new Error(`Workspace ancestor is not a directory: ${current}`), { code: 'INVALID_WORKSPACE' });
    return path.join(resolved, ...suffix);
  }
}
function pathsOverlap(a, b) {
  const inside = (parent, child) => {
    const rel = path.relative(parent, child);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
  };
  return inside(a,b) || inside(b,a);
}
function workspaceOverlap(a, b) {
  return pathsOverlap(normalizedWorkspace(a), normalizedWorkspace(b)) || pathsOverlap(physicalWorkspace(a), physicalWorkspace(b));
}

const ADVISOR_INSTRUCTIONS = 'ECHO-ADVISOR.md';
const ADVISOR_SOURCE = path.join(ROOT, 'agents', 'advisor');
const advisorIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const managedRoles = { owner: 'main', monitor: 'echo-monitor', viewer: 'echo-viewer' };
const advisorSetupHint = 'Create or choose a separate OpenClaw agent, then run openclaw echo-claw setup --advisor-agent <id> --accept-capabilities.';

function listAgents(command) {
  const result = runOpenClaw(['agents', 'list', '--json'], { command, allowFailure: true });
  const inventory = result.status === 0 ? parseJsonOutput(result, 'agent list') : null;
  if (!Array.isArray(inventory) || inventory.some(agent => !agent || typeof agent.id !== 'string')) {
    throw Object.assign(new Error('Cannot verify the OpenClaw agent inventory'), { code: 'AGENT_INVENTORY_UNVERIFIED' });
  }
  const agents = new Map(inventory.map(agent => [agent.id, agent]));
  if (agents.size !== inventory.length) throw Object.assign(new Error('OpenClaw returned duplicate agent IDs'), { code: 'AGENT_INVENTORY_UNVERIFIED' });
  return agents;
}

function checkAdvisor(agentId, agents, { monitorWorkspace, viewerWorkspace, dataDir }) {
  if (agentId === undefined) return null;
  if (typeof agentId !== 'string' || !advisorIdPattern.test(agentId) || Object.values(managedRoles).includes(agentId)) {
    throw Object.assign(new Error('Choose a valid Advisor agent ID distinct from Owner, Monitor and Viewer.'), { code: 'ADVISOR_ID_INVALID' });
  }
  const advisor = agents.get(agentId);
  if (!advisor) throw Object.assign(new Error('Create the Advisor in OpenClaw before binding it to ECHO.'), { code: 'ADVISOR_NOT_FOUND' });
  const verifyPath = (value) => {
    if (typeof value !== 'string' || !value.trim() || !path.isAbsolute(expandHome(value))) {
      throw Object.assign(new Error('OpenClaw did not report an absolute role directory.'), { code: 'ADVISOR_PATH_UNVERIFIED' });
    }
    return value;
  };
  const workspace = verifyPath(advisor.workspace);
  const agentDir = verifyPath(advisor.agentDir);
  const owner = agents.get(managedRoles.owner);
  const reserved = [monitorWorkspace, viewerWorkspace, dataDir];
  if (owner) reserved.push(verifyPath(owner.workspace));
  for (const id of Object.values(managedRoles)) reserved.push(verifyPath(agents.get(id)?.agentDir ?? statePath(`agents/${id}/agent`)));
  if (workspaceOverlap(workspace, agentDir) || reserved.some(dir => workspaceOverlap(workspace, dir) || workspaceOverlap(agentDir, dir))) {
    throw Object.assign(new Error('Advisor workspace and state directory must be physically separate from each other, other roles and ECHO data.'), { code: 'ADVISOR_PATH_OVERLAP' });
  }
  const dest = physicalWorkspace(workspace);
  workspaceFileStat(path.join(dest, ADVISOR_INSTRUCTIONS));
  return { agentId, workspace: dest, agentDir: physicalWorkspace(agentDir) };
}

function assertAdvisorLibraryDirectory(directory) {
  if (physicalWorkspace(directory) !== directory) {
    throw Object.assign(new Error(`Unsafe Advisor library directory: ${directory}`), { code: 'UNSAFE_WORKSPACE_FILE' });
  }
}

function advisorLibrarySource() {
  return path.join(physicalWorkspace(ADVISOR_SOURCE), ADVISOR_LIBRARY_DIRECTORY);
}
const previousAdvisorLibraryHashes = new Map([
  ['INDEX.md', '0fb715847fd5853444b14a2bc62b0aa8e2a0eda06d4dafcca2a27ae8269db9cb'],
  ['manifest.json', '75cf2a8ab17f6f04c00755db5dd9c747f83977dc0bfbbf052e91d50c2bbdc4f7'],
]);

function inspectAdvisorLibrary(directory, required = []) {
  try {
    let dir;
    try { dir = fs.lstatSync(directory); }
    catch (error) {
      if (error.code === 'ENOENT') return { status: 'NOT_INSTALLED' };
      throw error;
    }
    if (!dir.isDirectory() || dir.isSymbolicLink()) return { status: 'INVALID_DIRECTORY' };
    assertAdvisorLibraryDirectory(directory);
    const manifestPath = path.join(directory, 'manifest.json');
    const manifestStat = workspaceFileStat(manifestPath);
    if (!manifestStat || manifestStat.size > 64 * 1024) return { status: 'INVALID_MANIFEST' };
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const files = manifest?.files;
    if (manifest?.version !== 1 || !Array.isArray(files) || files.length > 100 || !files.every(entry =>
      typeof entry?.file === 'string' && /^[a-z0-9][a-z0-9._-]{0,127}\.(?:md|pdf|txt)$/iu.test(entry.file)
        && typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/u.test(entry.sha256))) {
      return { status: 'INVALID_MANIFEST' };
    }
    const names = new Set(files.map(entry => entry.file.toLowerCase()));
    if (names.size !== files.length || !files.some(entry => entry.file === ADVISOR_LIBRARY_INDEX)) {
      return { status: 'INVALID_MANIFEST' };
    }
    const entries = new Map(files.map(entry => [entry.file, entry.sha256]));
    for (const { file, sha256 } of required) {
      if (!entries.has(file)) return { status: 'INCOMPLETE_LIBRARY', file };
      if (entries.get(file) !== sha256) return { status: 'FILE_MISMATCH', file };
    }
    for (const { file, sha256 } of files) {
      const filePath = path.join(directory, file);
      const stat = workspaceFileStat(filePath);
      if (!stat || stat.size === 0 || stat.size > 32 * 1024 * 1024 || fileSha256(filePath) !== sha256) {
        return { status: 'FILE_MISMATCH', file };
      }
    }
    return { status: 'FILES_VERIFIED', files };
  } catch (error) {
    return { status: 'INVALID_LIBRARY', errorCode: error.code ?? 'INVALID_MANIFEST' };
  }
}

function advisorLibraryStatus(workspace) {
  const relativeIndex = `${ADVISOR_LIBRARY_DIRECTORY}/${ADVISOR_LIBRARY_INDEX}`;
  const source = inspectAdvisorLibrary(advisorLibrarySource());
  if (source.status !== 'FILES_VERIFIED') return { workspace, relativeIndex, status: 'BUNDLED_LIBRARY_INVALID' };
  const { files, ...status } = inspectAdvisorLibrary(path.join(workspace, ADVISOR_LIBRARY_DIRECTORY), source.files);
  return {
    workspace, relativeIndex, ...status,
    ...(files ? { fileCount: files.length, nativeRead: 'NOT_TESTED' } : {}),
  };
}

function planAdvisorLibrary(workspace, txDir) {
  const source = advisorLibrarySource();
  const library = inspectAdvisorLibrary(source);
  if (library.status !== 'FILES_VERIFIED') {
    throw Object.assign(new Error(`Bundled Advisor library failed verification: ${library.status}`), { code: 'ADVISOR_LIBRARY_INVALID' });
  }
  const dest = path.join(workspace, ADVISOR_LIBRARY_DIRECTORY);
  assertAdvisorLibraryDirectory(dest);
  return planWorkspace(source, dest, txDir, 'advisor-library', false,
    [...library.files.map(entry => entry.file), 'manifest.json'], previousAdvisorLibraryHashes);
}

function assertWorkspaceChangeDestination(change) {
  if (change.role === 'advisor-library') assertAdvisorLibraryDirectory(path.dirname(change.file));
}

function roleSummary({ command, advisorAgentId, monitorWorkspace, viewerWorkspace, dataDir, checkAuth = false }) {
  let agents;
  let inventoryError;
  try { agents = listAgents(command); }
  catch (error) { inventoryError = error.code ?? 'AGENT_INVENTORY_UNVERIFIED'; }
  const roles = {};
  for (const [role, id] of Object.entries({ ...managedRoles, advisor: advisorAgentId })) {
    const agent = agents?.get(id);
    const model = typeof agent?.model === 'string' ? agent.model : null;
    roles[role] = { agentId: typeof id === 'string' ? id : null, registered: id && agents ? !!agent : null, model };
    if (checkAuth && role !== 'owner' && agent) {
      // Only expose the structured provider names. Never return the host auth payload.
      try {
        const result = runOpenClaw(['models', 'status', '--agent', id, '--json'], { command, allowFailure: true });
        const status = result.status === 0 ? parseJsonOutput(result, 'agent model status') : null;
        const missing = status?.auth?.missingProvidersInUse;
        roles[role].missingProviders = Array.isArray(missing) && missing.every(value => typeof value === 'string') ? missing : null;
      } catch {
        roles[role].missingProviders = null;
      }
    }
  }
  let advisorStatus = 'ADVISOR_NOT_CONFIGURED';
  let advisorLibrary = { status: 'ADVISOR_NOT_CONFIGURED' };
  if (advisorAgentId !== undefined) {
    try {
      if (!agents) throw Object.assign(new Error('Agent inventory unavailable'), { code: inventoryError });
      const advisor = checkAdvisor(advisorAgentId, agents, { monitorWorkspace, viewerWorkspace, dataDir });
      advisorLibrary = advisorLibraryStatus(advisor.workspace);
      try {
        const read = key => readConfigPath(key, { command }).value;
        const workspaceOnly = read('tools.fs.workspaceOnly');
        advisorLibrary.workspacePolicy = advisorWorkspacePolicy({
          tools: { fs: { workspaceOnly } },
          agents: workspaceOnly === true ? read('agents') : undefined,
        });
      } catch {
        advisorLibrary.workspacePolicy = 'WORKSPACE_ONLY_UNVERIFIED';
      }
      const installed = fileSha256(path.join(advisor.workspace, ADVISOR_INSTRUCTIONS))
        === fileSha256(path.join(ADVISOR_SOURCE, ADVISOR_INSTRUCTIONS));
      advisorStatus = !installed ? 'ADVISOR_SETUP_REQUIRED'
        : !roles.advisor.model ? 'ADVISOR_MODEL_UNVERIFIED'
        : roles.advisor.missingProviders?.length ? 'ADVISOR_AUTH_REQUIRED'
        : checkAuth && !Array.isArray(roles.advisor.missingProviders) ? 'ADVISOR_AUTH_UNVERIFIED'
        : 'ADVISOR_CONFIGURED';
    } catch (error) {
      advisorStatus = error.code ?? 'ADVISOR_CHECK_FAILED';
      advisorLibrary = { status: 'ADVISOR_UNVERIFIED' };
    }
  }
  const hint = roles.advisor.model && roles.advisor.model === roles.viewer.model
    ? 'Advisor and Viewer report the same model. Credential independence is unverified. Prefer a different model when sharing a key.'
    : 'Prefer a different Advisor model when sharing the Viewer key; the same model is supported with separate access.';
  return { roles, inventoryError, advisorStatus, advisorLibrary, fullTrainingAvailable: advisorStatus === 'ADVISOR_CONFIGURED' && advisorLibrary.status === 'FILES_VERIFIED', providerConnectivity: 'NOT_TESTED',
    advisorSetup: advisorSetupHint, advisorModelHint: hint,
    monitorSetup: 'Monitor inherits the OpenClaw default unless a model is set for its agent. Change it in the native agent configuration.',
    nextStage: 'Choose full_training to run the post-Reveal consultation with the configured Advisor.',
  };
}

export function buildPlan({ command, advisorAgentId, monitorWorkspace = DEFAULT_MONITOR_WORKSPACE, viewerWorkspace = DEFAULT_VIEWER_WORKSPACE, dataDir = DEFAULT_DATA_DIR } = {}) {
  const plugin = pluginEntryFromList(listPlugins(command).report);
  const read = (p) => readConfigPath(p, { command });
  const monitor = read('agents.entries.echo-monitor');
  const viewer = read('agents.entries.echo-viewer');
  const pluginConfig = read('plugins.entries.echo-claw');
  const advisorId = advisorAgentId ?? pluginConfig.value?.config?.advisorAgentId;
  const advisor = advisorId === undefined ? null
    : checkAdvisor(advisorId, listAgents(command), { monitorWorkspace, viewerWorkspace, dataDir });
  const pluginsEnabled = read('plugins.enabled');
  const pluginsDeny = read('plugins.deny');
  const ownerTools = read('agents.entries.main.tools');
  const conflicts = [];
  const policyBlocks = [];
  if (ownerToolPolicy(ownerTools.value).blocked) policyBlocks.push('agents.entries.main.tools blocks echo_owner_session or has an invalid policy');
  if (pluginsEnabled.value === false) policyBlocks.push('plugins.enabled=false');
  if (Array.isArray(pluginsDeny.value) && pluginsDeny.value.includes(ECHO4_PLUGIN_ID)) policyBlocks.push('plugins.deny contains echo-claw');
  if (pluginConfig.value?.enabled === false) policyBlocks.push('plugins.entries.echo-claw.enabled=false');
  const expectedMonitor = expandHome(monitorWorkspace), expectedViewer = expandHome(viewerWorkspace);
  const workspaceFileBlocks = checkWorkspaceFiles(expectedMonitor, expectedViewer);
  if (workspaceOverlap(expectedMonitor, expectedViewer)) conflicts.push({ path: 'agents.entries.echo-monitor/viewer.workspace', existing: [monitorWorkspace, viewerWorkspace], expected: 'distinct non-overlapping workspaces' });
  if (monitor.exists && monitor.value?.workspace && expandHome(monitor.value.workspace) !== expectedMonitor) conflicts.push({ path: 'agents.entries.echo-monitor.workspace', existing: monitor.value.workspace, expected: monitorWorkspace });
  if (monitor.exists && monitor.value?.skills !== undefined && stable(monitor.value.skills) !== stable([])) conflicts.push({ path: 'agents.entries.echo-monitor.skills', existing: monitor.value.skills, expected: [] });
  if (monitor.exists && monitor.value?.tools?.allow !== undefined && stable(monitor.value.tools.allow) !== stable(['echo_monitor_session'])) conflicts.push({ path: 'agents.entries.echo-monitor.tools.allow', existing: monitor.value.tools.allow, expected: ['echo_monitor_session'] });
  if (viewer.exists && viewer.value?.workspace && expandHome(viewer.value.workspace) !== expectedViewer) conflicts.push({ path: 'agents.entries.echo-viewer.workspace', existing: viewer.value.workspace, expected: viewerWorkspace });
  if (viewer.exists && viewer.value?.skills !== undefined && stable(viewer.value.skills) !== stable([])) conflicts.push({ path: 'agents.entries.echo-viewer.skills', existing: viewer.value.skills, expected: [] });
  if (viewer.exists && viewer.value?.tools?.deny !== undefined && !(Array.isArray(viewer.value.tools.deny) && viewer.value.tools.deny.includes('*'))) conflicts.push({ path: 'agents.entries.echo-viewer.tools.deny', existing: viewer.value.tools.deny, expected: ['*'] });
  if (pluginConfig.exists && pluginConfig.value?.config?.dataDir && expandHome(pluginConfig.value.config.dataDir) !== expandHome(dataDir)) conflicts.push({ path: 'plugins.entries.echo-claw.config.dataDir', existing: pluginConfig.value.config.dataDir, expected: dataDir });
  for (const [key, expected] of Object.entries({ ownerAgentId: 'main', monitorAgentId: 'echo-monitor', viewerAgentId: 'echo-viewer' })) {
    const existing = pluginConfig.value?.config?.[key];
    if (existing !== undefined && existing !== expected) conflicts.push({ path: `plugins.entries.echo-claw.config.${key}`, existing, expected });
  }
  for (const key of ['allowModelRequest', 'allowConversationAccess', 'allowPromptModification']) {
    const existing = pluginConfig.value?.hooks?.[key];
    if (existing !== undefined && existing !== true) conflicts.push({ path: `plugins.entries.echo-claw.hooks.${key}`, existing, expected: true });
  }
  return {
    ok: conflicts.length === 0 && policyBlocks.length === 0 && workspaceFileBlocks.length === 0,
    workspaceFileBlocks,
    policyBlocks,
    pluginInstalled: !!plugin,
    plugin,
    monitorExists: monitor.exists,
    viewerExists: viewer.exists,
    pluginConfigExists: pluginConfig.exists,
    conflicts,
    advisor,
    desired: { dataDir, monitorWorkspace, viewerWorkspace, ownerAgentId: 'main', monitorAgentId: 'echo-monitor', viewerAgentId: 'echo-viewer' },
  };
}

function snapshotConfig(command) {
  const read = createCachedConfigReader({ command });
  const out = {};
  for (const p of CONFIG_PATHS) out[p] = read(p);
  return out;
}

function configStateComparable(item) { return item?.exists ? { exists: true, value: item.value } : { exists: false }; }
function verifyConfigSnapshot(snapshot, command) {
  const errors = [];
  for (const [p, expected] of Object.entries(snapshot ?? {})) {
    try {
      const actual = readConfigPath(p, { command });
      if (!sameValue(configStateComparable(actual), configStateComparable(expected))) errors.push({ phase: 'config-verify', path: p, expected: configStateComparable(expected), actual: configStateComparable(actual) });
    } catch (error) { errors.push({ phase: 'config-verify', path: p, error: String(error.message ?? error) }); }
  }
  return errors;
}

function restoreConfig(snapshot, command) {
  const errors = [];
  for (const [p, item] of Object.entries(snapshot ?? {})) {
    try {
      const current = readConfigPath(p, { command });
      if (sameValue(configStateComparable(current), configStateComparable(item))) continue;
      if (item.exists) setConfigPath(p, item.value, { command });
      else unsetConfigPath(p, { command });
    } catch (error) { errors.push({ phase: 'config-restore', path: p, error: String(error.message ?? error), result: error.result ?? null }); }
  }
  errors.push(...verifyConfigSnapshot(snapshot, command));
  return errors;
}

function backupFolderFor(txDir, role, destDir) {
  const id = crypto.createHash('sha256').update(path.resolve(destDir)).digest('hex').slice(0, 16);
  return path.join(txDir, 'workspace-backup', role, id);
}

function planWorkspace(srcDir, destDir, txDir, role, force = false, names = roleWorkspaceFiles, previousHashes = new Map()) {
  const changes = [];
  for (const name of names) {
    const source = path.join(srcDir, name), dest = path.join(destDir, name);
    const content = fs.readFileSync(source);
    const installedSha256 = sha256Buffer(content);
    if (workspaceFileStat(dest)) {
      const existing = fs.readFileSync(dest);
      if (Buffer.compare(existing, content) === 0) { changes.push({ role, file: dest, source, action: 'unchanged', installedSha256 }); continue; }
      const originalSha256 = sha256Buffer(existing);
      if (!force && previousHashes.get(name) !== originalSha256) { const e = new Error(`workspace conflict: ${dest}`); e.code = 'WORKSPACE_CONFLICT'; throw e; }
      const backup = path.join(backupFolderFor(txDir, role, destDir), name); ensureDir(path.dirname(backup)); fs.copyFileSync(dest, backup);
      changes.push({ role, file: dest, source, action: 'overwritten', backup, originalSha256, installedSha256 });
    } else changes.push({ role, file: dest, source, action: 'created', installedSha256 });
  }
  return changes;
}
function applyWorkspacePlan(changes = []) {
  // Check all destinations before writing any file; repeat immediately before each copy.
  for (const c of changes) {
    assertWorkspaceChangeDestination(c);
    workspaceFileStat(c.file);
  }
  for (const c of changes) if (c.action !== 'unchanged') {
    ensureDir(path.dirname(c.file));
    assertWorkspaceChangeDestination(c);
    const current = fileSha256(c.file);
    if (current !== (c.originalSha256 ?? null)) throw Object.assign(new Error(`Workspace changed after planning: ${c.file}`), { code: 'WORKSPACE_CONFLICT' });
    fs.copyFileSync(c.source, c.file, c.action === 'created' ? fs.constants.COPYFILE_EXCL : 0);
  }
}
function verifyWorkspaceInstalled(changes = []) {
  const conflicts = [];
  for (const c of changes) {
    if (c.action === 'unchanged') continue;
    let current;
    try {
      assertWorkspaceChangeDestination(c);
      current = fileSha256(c.file);
    }
    catch (error) { conflicts.push({ phase: 'workspace-user-change', role: c.role, file: c.file, error: error.message }); continue; }
    const safe = c.action === 'created'
      ? (current === c.installedSha256 || current === null)
      : c.action === 'overwritten'
        ? (current === c.installedSha256 || current === c.originalSha256)
        : true;
    if (!safe) conflicts.push({ phase: 'workspace-user-change', role: c.role, file: c.file, expectedInstalledSha256: c.installedSha256, originalSha256: c.originalSha256 ?? null, currentSha256: current });
  }
  return conflicts;
}
function restoreWorkspace(changes = [], { forceUserChanges = false } = {}) {
  const errors = [];
  if (!forceUserChanges) {
    const conflicts = verifyWorkspaceInstalled(changes);
    if (conflicts.length) return { errors, conflicts };
  }
  for (const c of [...changes].reverse()) {
    if (c.action === 'unchanged') continue;
    try {
      assertWorkspaceChangeDestination(c);
      const current = fileSha256(c.file);
      if (c.action === 'created') {
        if (forceUserChanges || current === c.installedSha256) fs.rmSync(c.file, { force: true });
      }
      if (c.action === 'overwritten' && c.backup) {
        if (forceUserChanges || current === c.installedSha256) fs.copyFileSync(c.backup, c.file);
      }
      if (c.action === 'created' && workspaceFileStat(c.file)) errors.push({ phase: 'workspace-verify', file: c.file, error: 'created file still exists after rollback' });
      if (c.action === 'overwritten' && c.originalSha256 && fileSha256(c.file) !== c.originalSha256) errors.push({ phase: 'workspace-verify', file: c.file, error: 'restored file hash mismatch' });
    } catch (error) { errors.push({ phase: 'workspace-restore', file: c.file, error: String(error.message ?? error) }); }
  }
  return { errors, conflicts: [] };
}

function addOwnerTool(command, write, read = (p) => readConfigPath(p, { command })) {
  const policy = ownerToolPolicy(read('agents.entries.main.tools').value);
  if (policy.blocked) throw Object.assign(new Error('Owner tool policy blocks echo_owner_session'), { code: 'OWNER_TOOL_POLICY_BLOCKED' });
  const allow = read('agents.entries.main.tools.allow');
  if (allow.exists && Array.isArray(allow.value)) {
    if (!allow.value.includes('echo_owner_session')) write('agents.entries.main.tools.allow', [...allow.value, 'echo_owner_session']);
    return { path: 'agents.entries.main.tools.allow', mode: 'allow' };
  }
  const also = read('agents.entries.main.tools.alsoAllow');
  const next = Array.isArray(also.value) ? [...also.value] : [];
  if (!next.includes('echo_owner_session')) write('agents.entries.main.tools.alsoAllow', [...next, 'echo_owner_session']);
  return { path: 'agents.entries.main.tools.alsoAllow', mode: 'alsoAllow' };
}

function pluginMatchesIntent(plugin, tx) {
  if (!plugin || plugin.id !== ECHO4_PLUGIN_ID) return false;
  const text = stable(plugin).toLowerCase();
  if (tx.source === 'git') return text.includes('git') || (tx.gitRef && text.includes(String(tx.gitRef).toLowerCase()));
  return text.includes('local') || text.includes('link') || text.includes(ROOT.toLowerCase());
}

function detectConfigPostInstallChanges(tx, command) {
  if (!tx.configAfter) return [];
  const conflicts = [];
  for (const [p, expected] of Object.entries(tx.configAfter)) {
    try {
      const actual = readConfigPath(p, { command });
      if (!sameValue(configStateComparable(actual), configStateComparable(expected))) conflicts.push({ phase: 'config-user-change', path: p, expected: configStateComparable(expected), actual: configStateComparable(actual) });
    } catch (error) { conflicts.push({ phase: 'config-user-change', path: p, error: String(error.message ?? error) }); }
  }
  return conflicts;
}

function reconcileInstallOwnership(tx, command) {
  let plugin;
  try { plugin = installedPlugin(command); } catch (error) { return { installed: null, owned: false, error }; }
  if (!plugin) return { installed: false, owned: false, plugin: null };
  if (tx.installedByTransaction || tx.installIntent?.status === 'APPLIED') return { installed: true, owned: true, plugin };
  if (tx.installIntent?.status === 'PENDING' && !tx.pluginWasInstalled && pluginMatchesIntent(plugin, tx)) return { installed: true, owned: true, plugin, reconciledFromPending: true };
  return { installed: true, owned: false, plugin };
}

function rollbackCore({ tx, command, forceUserChanges = false, transactionDir, automatic = false }) {
  const result = { ok: true, status: 'ROLLBACK_IN_PROGRESS', transactionDir, automatic, startedAt: new Date().toISOString(), conflicts: [], errors: [] };
  if (!forceUserChanges && tx.configAfter) {
    result.conflicts.push(...detectConfigPostInstallChanges(tx, command));
    result.conflicts.push(...verifyWorkspaceInstalled(tx.workspaceChanges ?? []));
    if (result.conflicts.length) {
      result.ok = false; result.status = 'ROLLBACK_BLOCKED_USER_CHANGES'; result.completedAt = new Date().toISOString();
      writeJson(path.join(transactionDir, automatic ? 'rollback.json' : 'manual-rollback.json'), result);
      return result;
    }
  }

  const ownership = tx.source === 'setup' ? { owned: false } : reconcileInstallOwnership(tx, command);
  if (ownership.error) result.errors.push({ phase: 'plugin-reconcile', error: String(ownership.error.message ?? ownership.error) });
  if (ownership.installed && !ownership.owned) result.errors.push({ phase: 'plugin-reconcile', error: 'echo-claw is installed but cannot be proven to belong to this transaction' });
  if (ownership.owned) {
    const u = runOpenClaw(['plugins', 'uninstall', ECHO4_PLUGIN_ID, '--force'], { command, allowFailure: true, timeoutMs: 660_000 });
    if (u.status !== 0) result.errors.push({ phase: 'plugin-uninstall', stdout: u.stdout, stderr: u.stderr, error: u.error });
  }

  try { result.errors.push(...restoreConfig(tx.configBefore ?? {}, command)); }
  catch (e) { result.errors.push({ phase: 'config', error: String(e.message ?? e) }); }
  try {
    const wr = restoreWorkspace(tx.workspaceChanges ?? [], { forceUserChanges: forceUserChanges || automatic });
    result.errors.push(...wr.errors); result.conflicts.push(...wr.conflicts);
  } catch (e) { result.errors.push({ phase: 'workspace', error: String(e.message ?? e) }); }

  try {
    const pluginNow = installedPlugin(command);
    if (ownership.owned && pluginNow) result.errors.push({ phase: 'plugin-verify', error: 'echo-claw remains installed after rollback' });
  } catch (error) { result.errors.push({ phase: 'plugin-verify', error: String(error.message ?? error) }); }

  result.ok = result.errors.length === 0 && result.conflicts.length === 0;
  result.status = result.ok ? 'ROLLED_BACK' : (result.conflicts.length ? 'ROLLBACK_BLOCKED_USER_CHANGES' : 'ROLLBACK_INCOMPLETE');
  result.completedAt = new Date().toISOString();
  writeJson(path.join(transactionDir, automatic ? 'rollback.json' : 'manual-rollback.json'), result);
  return result;
}

export function install({ command, advisorAgentId, viewerMode = undefined, source = 'local-link', gitRef = null, singleLocalOwner = false, deferReload = false, forceConflicts = false, acceptCapabilities = false, transactionRoot = null, dataDir = DEFAULT_DATA_DIR, monitorWorkspace = DEFAULT_MONITOR_WORKSPACE, viewerWorkspace = DEFAULT_VIEWER_WORKSPACE, nodeVersion = process.versions.node } = {}) {
  if (viewerMode !== undefined && !['self', 'dedicated'].includes(viewerMode)) {
    const err = new Error('viewerMode must be self or dedicated');
    err.code = 'INVALID_VIEWER_MODE';
    throw err;
  }
  if (!['local-link', 'git', 'setup'].includes(source)) { const e = new Error(`unsupported install source: ${source}`); e.code = 'UNSUPPORTED_INSTALL_SOURCE'; throw e; }
  if (source === 'git' && !gitRef) { const e = new Error('git installation requires an explicit --git-ref (prefer a commit SHA)'); e.code = 'GIT_REF_REQUIRED'; throw e; }
  if (!acceptCapabilities) { const e = new Error('ECHO-CLAW declares plugin capabilities. Review openclaw.plugin.json and rerun with --accept-capabilities.'); e.code = 'CAPABILITY_CONSENT_REQUIRED'; e.details = { contracts: JSON.parse(fs.readFileSync(path.join(ROOT, 'openclaw.plugin.json'), 'utf8')).contracts ?? {} }; throw e; }
  if (workspaceOverlap(monitorWorkspace, viewerWorkspace)) { const e = new Error('Monitor and Viewer workspaces must be distinct and non-overlapping'); e.code = 'WORKSPACE_OVERLAP'; throw e; }
  assertWorkspaceFiles(monitorWorkspace, viewerWorkspace);
  // Capability consent and host-version checks precede local dependency prep.
  // This is checkout-only preparation; no OpenClaw config has been changed.
  let localSdk = null;
  if (source === 'local-link' && supportedNodeVersion(nodeVersion)) {
    const v = runOpenClaw(['--version'], { command, allowFailure: true });
    const version = v.status === 0 && !v.error ? parseVersion(`${v.stdout}\n${v.stderr}`) : null;
    const sdkRoot = supportedOpenClawVersion(version) ? resolveLocalSdkPackage(v.launch, version) : null;
    if (sdkRoot) localSdk = prepareLocalSdk(ROOT, sdkRoot, version);
  }
  const pf = preflight({ command, requireGateway: false, source, nodeVersion });
  if (!pf.ok) { const e = new Error('ECHO-4 preflight failed'); e.code = 'PREFLIGHT_FAILED'; e.details = pf; throw e; }
  const plan = buildPlan({ command, advisorAgentId, dataDir, monitorWorkspace, viewerWorkspace });
  if (plan.workspaceFileBlocks.length) throw Object.assign(new Error('Unsafe workspace files'), { code: 'UNSAFE_WORKSPACE_FILE', details: plan.workspaceFileBlocks });
  if (plan.policyBlocks.length) { const e = new Error('Existing OpenClaw policy blocks ECHO-CLAW; installer will not change this policy automatically'); e.code = 'PLUGIN_POLICY_BLOCKED'; e.details = plan; throw e; }
  if (plan.conflicts.length && !forceConflicts) { const e = new Error('ECHO-4 install conflicts detected'); e.code = 'INSTALL_CONFLICT'; e.details = plan; throw e; }
  if (source === 'setup' && !plan.pluginInstalled) throw Object.assign(new Error('Install ECHO-CLAW through OpenClaw before running setup.'), { code: 'PLUGIN_NOT_REGISTERED' });
  if (source === 'setup' && plan.plugin?.version !== JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version) {
    throw Object.assign(new Error('Run setup from the same ECHO-CLAW version that OpenClaw has registered.'), { code: 'PLUGIN_VERSION_MISMATCH', details: plan.plugin });
  }
  if (source !== 'setup' && plan.pluginInstalled) { const e = new Error('echo-claw is already installed; ECHO-4 installer refuses to replace an existing tracked plugin automatically'); e.code = 'PLUGIN_ALREADY_INSTALLED'; e.details = plan; throw e; }

  const txBase = expandHome(transactionRoot ?? statePath('echo-claw-install-transactions'));
  const txDir = fs.mkdtempSync(path.join(ensureDir(txBase), `${stamp()}-`));
  const txFile = path.join(txDir, 'transaction.json');
  const tx = { version: 2, startedAt: new Date().toISOString(), root: ROOT, source, gitRef, plan, host: { openclaw: pf.openclaw.version, node: nodeVersion, launch: pf.openclaw.launch, localSdk }, configBefore: snapshotConfig(command), configAfter: null, workspaceChanges: [], pluginWasInstalled: plan.pluginInstalled, installedByTransaction: false, installIntent: null, status: 'IN_PROGRESS', phase: 'SNAPSHOT_COMPLETE', commands: [] };
  writeJson(txFile, tx);
  try {
    const backup = runOpenClaw(['backup', 'create', '--only-config', '--verify', '--json'], { command });
    fs.writeFileSync(path.join(txDir, 'openclaw-config-backup-output.json'), backup.stdout || '{}', 'utf8');

    if (source !== 'setup') {
      const installArgs = source === 'git'
        ? ['plugins', 'install', `git:github.com/lukeskytorep-bot/echo-claw${gitRef ? `@${gitRef}` : ''}`, '--force', '--accept-capabilities']
        : ['plugins', 'install', '--link', ROOT, '--force', '--accept-capabilities'];
      tx.installIntent = { status: 'PENDING', command: installArgs, source, gitRef, recordedAt: new Date().toISOString() };
      tx.phase = 'PLUGIN_INSTALL_PENDING'; writeJson(txFile, tx);
      runOpenClaw(installArgs, { command, timeoutMs: 660_000 });
      tx.installedByTransaction = true; tx.installIntent.status = 'APPLIED'; tx.installIntent.appliedAt = new Date().toISOString(); tx.phase = 'PLUGIN_INSTALLED'; writeJson(txFile, tx);
      if (!installedPlugin(command)) { const e = new Error('OpenClaw install command returned success but echo-claw is missing from its plugin inventory'); e.code = 'PLUGIN_NOT_REGISTERED'; throw e; }
    }

    const monitorDest = physicalWorkspace(monitorWorkspace), viewerDest = physicalWorkspace(viewerWorkspace);
    if (workspaceOverlap(monitorDest, viewerDest)) { const e = new Error('Monitor and Viewer workspaces must be distinct and non-overlapping'); e.code = 'WORKSPACE_OVERLAP'; throw e; }
    assertWorkspaceFiles(monitorDest, viewerDest);
    const monitorPlan = planWorkspace(path.join(ROOT, 'agents', 'monitor'), monitorDest, txDir, 'monitor', forceConflicts, monitorWorkspaceFiles);
    const viewerPlan = planWorkspace(path.join(ROOT, 'agents', 'viewer'), viewerDest, txDir, 'viewer', forceConflicts);
    if (plan.advisor) {
      const current = checkAdvisor(plan.advisor.agentId, listAgents(command), { monitorWorkspace, viewerWorkspace, dataDir });
      if (!sameValue(current, plan.advisor)) throw Object.assign(new Error('Advisor directories changed during setup.'), { code: 'ADVISOR_CHANGED' });
      tx.workspaceChanges.push(
        ...planWorkspace(ADVISOR_SOURCE, current.workspace, txDir, 'advisor', false, [ADVISOR_INSTRUCTIONS]),
        ...planAdvisorLibrary(current.workspace, txDir),
      );
    }
    tx.workspaceChanges.push(...monitorPlan, ...viewerPlan); tx.phase = 'WORKSPACE_PLANNED'; writeJson(txFile, tx);
    const readBeforePatch = createCachedConfigReader({ command });
    const patch = {};
    let changed = false;
    const setIfChanged = (key, value) => {
      const current = readBeforePatch(key);
      if (current.exists && sameValue(current.value, value)) return;
      const segments = key.split('.');
      const parent = segments.slice(0, -1).reduce((object, segment) => object[segment] ??= {}, patch);
      parent[segments.at(-1)] = value;
      changed = true;
    };
    setIfChanged('plugins.entries.echo-claw.config.dataDir', dataDir);
    setIfChanged('plugins.entries.echo-claw.config.ownerAgentId', 'main');
    if (singleLocalOwner === true) setIfChanged('plugins.entries.echo-claw.config.singleLocalOwner', true);
    setIfChanged('plugins.entries.echo-claw.config.monitorAgentId', 'echo-monitor');
    setIfChanged('plugins.entries.echo-claw.config.viewerAgentId', 'echo-viewer');
    if (viewerMode) setIfChanged('plugins.entries.echo-claw.config.viewerMode', viewerMode);
    setIfChanged('plugins.entries.echo-claw.hooks.allowModelRequest', true);
    setIfChanged('plugins.entries.echo-claw.hooks.allowConversationAccess', true);
    setIfChanged('plugins.entries.echo-claw.hooks.allowPromptModification', true);

    applyWorkspacePlan(tx.workspaceChanges); tx.phase = 'WORKSPACE_APPLIED'; writeJson(txFile, tx);
    if (plan.advisor) {
      const library = advisorLibraryStatus(plan.advisor.workspace);
      if (library.status !== 'FILES_VERIFIED') {
        throw Object.assign(new Error(`Installed Advisor library failed verification: ${library.status}`), { code: 'ADVISOR_LIBRARY_INVALID' });
      }
      setIfChanged('plugins.entries.echo-claw.config.advisorAgentId', plan.advisor.agentId);
    }
    setIfChanged('agents.entries.echo-monitor.workspace', monitorWorkspace);
    setIfChanged('agents.entries.echo-monitor.skills', []);
    setIfChanged('agents.entries.echo-monitor.tools.allow', ['echo_monitor_session']);
    setIfChanged('agents.entries.echo-viewer.workspace', viewerWorkspace);
    setIfChanged('agents.entries.echo-viewer.skills', []);
    setIfChanged('agents.entries.echo-viewer.tools.deny', ['*']);
    tx.ownerToolPolicy = addOwnerTool(command, setIfChanged, readBeforePatch);
    if (changed) {
      const patchFile = path.join(txDir, 'setup-patch.json');
      writeJson(patchFile, patch);
      tx.phase = 'CONFIG_PENDING'; writeJson(txFile, tx);
      runOpenClaw(['config', 'patch', '--file', patchFile], { command });
    }
    tx.phase = 'CONFIG_APPLIED'; tx.configAfter = snapshotConfig(command); writeJson(txFile, tx);
    if (!ownerToolPolicy(tx.configAfter['agents.entries.main.tools'].value).ok) throw Object.assign(new Error('Owner tool policy is not ready after configuration'), { code: 'OWNER_TOOL_POLICY_BLOCKED' });

    runOpenClaw(['config', 'validate', '--json'], { command });
    const gateway = runOpenClaw(['gateway', 'status', '--deep', '--require-rpc'], { command, allowFailure: true });
    tx.gatewayReachable = gateway.status === 0;
    const training = roleSummary({ command, advisorAgentId: plan.advisor?.agentId, monitorWorkspace, viewerWorkspace, dataDir });
    if (deferReload) {
      tx.status = 'COMPLETE'; tx.phase = 'RELOAD_PENDING';
      tx.completedAt = new Date().toISOString();
      writeJson(txFile, tx);
      return {
        ok: true,
        status: 'RELOAD_PENDING',
        transactionDir: txDir,
        gatewayReachable: tx.gatewayReachable,
        nextSteps: [
          'Gateway reload is still pending; ECHO is not ready until reload completes.',
          'Run openclaw plugins reload echo-claw --wait --json outside active chat, then openclaw echo-claw doctor --json.',
        ],
        plan,
        training,
        firstUse,
      };
    }
    if (tx.gatewayReachable) {
      const reload = runOpenClaw(['plugins', 'reload', ECHO4_PLUGIN_ID, '--wait', '--json'], { command, allowFailure: true, timeoutMs: 660_000 });
      if (reload.status !== 0) { const e = new Error(`OpenClaw Gateway plugin reload failed: ${reload.stderr || reload.stdout}`); e.code = 'PLUGIN_RELOAD_FAILED'; e.result = reload; throw e; }
      tx.gatewayReload = parseJsonOutput(reload, 'plugin reload');
    }
    const inspect = parseJsonOutput(runOpenClaw(['plugins', 'inspect', ECHO4_PLUGIN_ID, '--runtime', '--json'], { command }), 'runtime inspect');
    assertRuntimeRegistration(inspect, { requireGatewayRuntime: tx.gatewayReachable });
    tx.configAfter = snapshotConfig(command);
    if (!ownerToolPolicy(tx.configAfter['agents.entries.main.tools'].value).ok) throw Object.assign(new Error('Owner tool policy is not ready after runtime inspection'), { code: 'OWNER_TOOL_POLICY_BLOCKED' });
    tx.pluginAfter = installedPlugin(command);
    tx.completedAt = new Date().toISOString(); tx.status = 'COMPLETE'; tx.phase = 'COMPLETE';
    writeJson(txFile, tx);
    return { ok: true, localSdk, warnings: pf.warnings ?? [], readiness: tx.gatewayReachable ? 'GATEWAY_LOADED_SELF_TEST_REQUIRED' : 'INSTALLED_GATEWAY_NOT_VERIFIED', transactionDir: txDir, gatewayReachable: tx.gatewayReachable, runtimeInspection: inspect, plan, training, firstUse };
  } catch (error) {
    const rollback = rollbackCore({ tx, command, forceUserChanges: false, transactionDir: txDir, automatic: true });
    tx.status = rollback.status; tx.failure = { code: error.code ?? 'ERROR', message: String(error.message ?? error) }; tx.rollbackStatus = rollback.status;
    writeJson(txFile, tx);
    if (/config.patch persisted but was not applied/i.test(error.message)) {
      error.message += ' ECHO rollback ' + rollback.status + '. Inspect transaction ' + txDir + ' and current configuration before retrying. After resolving conflicts restart Gateway outside chat and run openclaw echo-claw doctor --json.';
    }
    error.transactionDir = txDir; error.rollback = rollback; throw error;
  }
}

export function setup(options = {}) {
  return install({ ...options, source: 'setup' });
}

export function rollbackTransaction({ command, transactionDir, forceUserChanges = false } = {}) {
  if (!transactionDir) throw new Error('transactionDir required');
  const file = path.join(transactionDir, 'transaction.json');
  if (!fs.existsSync(file)) throw new Error(`transaction not found: ${file}`);
  const tx = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = rollbackCore({ tx, command, forceUserChanges, transactionDir, automatic: false });
  tx.lastRollbackStatus = result.status; tx.lastRollbackAt = result.completedAt;
  if (result.ok) { tx.status = 'ROLLED_BACK'; tx.rollbackStatus = result.status; tx.rolledBackAt = result.completedAt; }
  writeJson(file, tx);
  return result;
}

function createCachedConfigReader(opts = {}) {
  const roots = new Map();
  return (configPath) => {
    const [top, ...rest] = configPath.split('.');
    if (!roots.has(top)) roots.set(top, readConfigPath(top, opts));
    const rootEntry = roots.get(top);
    if (!rootEntry.exists) return { exists: false, value: undefined };
    let cur = rootEntry.value;
    for (const part of rest) {
      if (!cur || typeof cur !== 'object' || !(part in cur)) return { exists: false, value: undefined };
      cur = cur[part];
    }
    return { exists: true, value: cur };
  };
}

export function diagnose({ command, nodeVersion = process.versions.node, _readCached } = {}) {
  const readCached = _readCached ?? createCachedConfigReader({ command });
  const report = { ok: false, candidate: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version,
    environment: { platform: process.platform, wsl: process.platform === 'linux' && !!(process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) },
    node: { version: nodeVersion, supported: supportedNodeVersion(nodeVersion) }, checks: [], warnings: [],
    note: 'Read-only host checks; does not reload, change configuration or call a model. Review local diagnostic output before sharing. Runtime registration is not proof of an authorized owner invocation.' };
  const probe = (id, args) => {
    const r = runOpenClaw(args, { command, allowFailure: true });
    report.checks.push({ id, ok: r.status === 0 && !r.error, exitStatus: r.status, errorCode: r.errorCode });
    return r;
  };
  const v = probe('version-command', ['--version']);
  const version = v.status === 0 && !v.error ? parseVersion(`${v.stdout}\n${v.stderr}`) : null;
  report.openclaw = { version, supported: supportedOpenClawVersion(version), launch: v.launch };
  if (!version) { report.status = 'CLI_UNAVAILABLE'; report.next = 'Run the installer from the host environment; set ECHO_OPENCLAW_BIN to the actual CLI path if needed. Run preflight for the original local error.'; return report; }
  if (v.launch?.packageRoot) {
    const unmanaged = findUnmanagedPackageCopies(v.launch.packageRoot);
    for (const p of unmanaged.passive) report.warnings.push({ code: 'UNMANAGED_PLUGIN_COPY', path: p });
    for (const p of unmanaged.shadowing) report.warnings.push({ code: 'SHADOWED_BUNDLED_EXTENSIONS_COPY', path: p });
    if (unmanaged.shadowing.length) {
      report.checks.push({ id: 'unmanaged-bundled-copy', ok: false, paths: unmanaged.shadowing, message: `Remove unmanaged echo-claw directory from OpenClaw bundled extensions (${unmanaged.shadowing.join(', ')})` });
    }
    if (/[\\/]plugin-captures[\\/]/u.test(ROOT)) {
      report.localSdk = { status: 'HOST_CAPTURED_RUNTIME', ok: true, peer: null };
    } else {
      const sdk = checkLocalSdk(ROOT, v.launch.packageRoot);
      report.localSdk = { status: sdk.status, ok: sdk.ok, peer: sdk.peer };
    }
  }
  const cfg = probe('config-file', ['config', 'file']);
  if (cfg.status === 0) report.configFile = cfg.stdout.trim();
  const cv = probe('config-validate', ['config', 'validate', '--json']);
  const gw = probe('gateway-rpc', ['gateway', 'status', '--deep', '--require-rpc']);
  let inventoryKnown = false;
  try { const p = installedPlugin(command); inventoryKnown = true; report.plugin = { registered: !!p, status: p?.status ?? null, enabled: p?.enabled ?? null, version: p?.version ?? null }; }
  catch (e) { report.plugin = { registered: null, errorCode: e.code ?? 'INVENTORY_ERROR' }; }
  report.checks.push({ id: 'plugin-inventory', ok: inventoryKnown });
  const inspect = probe('runtime-inspect', ['plugins', 'inspect', ECHO4_PLUGIN_ID, '--runtime', '--json']);
  let runtime = null;
  if (inspect.status === 0) {
    try {
      const inspection = parseJsonOutput(inspect, 'runtime inspect');
      report.gatewayRuntime = inspection.gatewayRuntime?.state ?? inspection.gatewayRuntime?.status ?? null;
      if (report.gatewayRuntime === null) report.cliRuntimeVerified = assertRuntimeRegistration(inspection).ok;
      runtime = assertRuntimeRegistration(inspection, { requireGatewayRuntime: true });
    }
    catch (e) {
      report.runtimeError = { code: e.code ?? 'RUNTIME_INSPECT_ERROR', message: e.message, missing: e.missing ?? [] };
    }
  }
  report.runtime = runtime;
  try {
    const localOwnerMode = readCached('plugins.entries.echo-claw.config.singleLocalOwner');
    report.singleLocalOwner = !localOwnerMode.exists || localOwnerMode.value === true;
  } catch {
    report.singleLocalOwner = null;
  }
  const checks = [
    ['plugins.entries.echo-claw.config.ownerAgentId', v => v === 'main'],
    ['plugins.entries.echo-claw.config.monitorAgentId', v => v === 'echo-monitor'],
    ['plugins.entries.echo-claw.config.viewerAgentId', v => v === 'echo-viewer'],
    ...['allowModelRequest','allowConversationAccess','allowPromptModification'].map(k => [`plugins.entries.echo-claw.hooks.${k}`, v => v === true]),
    ['agents.entries.echo-monitor.tools.allow', v => Array.isArray(v) && v.length === 1 && v[0] === 'echo_monitor_session'],
    ['agents.entries.echo-viewer.tools.deny', v => Array.isArray(v) && v.includes('*')],
    ['agents.entries.main.tools', v => ownerToolPolicy(v).ok],
  ];
  for (const [p, verify] of checks) {
    try { const got = readCached(p); report.checks.push({ id: `policy:${p}`, ok: got.exists && !!verify(got.value) }); }
    catch (e) { report.checks.push({ id: `policy:${p}`, ok: false, errorCode: e.code ?? 'CONFIG_ERROR' }); }
  }
  report.ok = report.node.supported && report.openclaw.supported && cv.status === 0 && gw.status === 0 && !!report.plugin.registered && !!runtime?.ok && report.checks.every(c => c.ok);
  report.status = report.ok ? 'RUNTIME_REPORTED_LOADED_OWNER_INVOCATION_NOT_TESTED' : !inventoryKnown ? 'INVENTORY_UNVERIFIED' : !report.plugin.registered ? 'PLUGIN_NOT_REGISTERED' : 'HOST_NOT_READY';
  return report;
}

export function doctor(options = {}) {
  const readCached = createCachedConfigReader(options);
  const report = diagnose({ ...options, _readCached: readCached });
  const passed = (id) => report.checks.find((check) => check.id === id)?.ok;
  let status = 'BLOCKED';
  let training;
  if (!report.node.supported || !report.openclaw.supported || !passed('config-validate') || report.plugin?.registered == null || passed('unmanaged-bundled-copy') === false) {
    return { ...report, status, diagnosticStatus: report.status };
  }
  if (!report.plugin.registered) status = 'READY_TO_INSTALL';
  else if (report.plugin.enabled !== false && !['disabled', 'blocked', 'error', 'failed'].includes(report.plugin.status)) {
    const workspaces = {};
    for (const role of ['monitor', 'viewer']) {
      const prefix = `agents.entries.echo-${role}`;
      const check = { id: `workspace:${role}`, ok: false };
      try {
        const workspace = readCached(`${prefix}.workspace`).value;
        const skills = readCached(`${prefix}.skills`).value;
        if (typeof workspace === 'string' && workspace.trim()) {
          const dir = physicalWorkspace(workspace);
          workspaces[role] = dir;
          check.ok = Array.isArray(skills) && skills.length === 0 && (role === 'monitor' ? monitorWorkspaceFiles : roleWorkspaceFiles).every((name) =>
            fileSha256(path.join(dir, name)) === fileSha256(path.join(ROOT, 'agents', role, name)));
        }
      } catch (error) {
        check.errorCode = error.code ?? 'WORKSPACE_CHECK_FAILED';
      }
      report.checks.push(check);
    }
    try {
      training = roleSummary({ command: options.command, checkAuth: true,
        advisorAgentId: readCached('plugins.entries.echo-claw.config.advisorAgentId').value,
        dataDir: readCached('plugins.entries.echo-claw.config.dataDir').value ?? DEFAULT_DATA_DIR,
        monitorWorkspace: workspaces.monitor ?? DEFAULT_MONITOR_WORKSPACE,
        viewerWorkspace: workspaces.viewer ?? DEFAULT_VIEWER_WORKSPACE,
      });
    } catch (error) {
      training = { advisorStatus: error.code ?? 'ADVISOR_CHECK_FAILED', fullTrainingAvailable: false };
    }
    const overlap = workspaces.monitor && workspaces.viewer && pathsOverlap(workspaces.monitor, workspaces.viewer);
    const setupMissing = report.checks.some((check) => /^(?:policy|workspace):/u.test(check.id) && !check.ok);
    if (overlap || report.checks.some((check) => check.errorCode === 'UNSAFE_WORKSPACE_FILE')) status = 'BLOCKED';
    else if (setupMissing) status = 'SETUP_REQUIRED';
    else if (!passed('gateway-rpc')) status = 'RESTART_REQUIRED';
    else if (report.ok) status = 'READY';
    else if (passed('runtime-inspect') && report.gatewayRuntime === null && report.cliRuntimeVerified) status = 'RELOAD_PENDING';
  }
  const nextSteps = [];
  if (status === 'SETUP_REQUIRED') nextSteps.push('Review capabilities and run openclaw echo-claw setup --accept-capabilities --json in the Gateway profile.');
  if (status === 'RELOAD_PENDING') nextSteps.push('Gateway reload is pending. Run openclaw plugins reload echo-claw --wait --json outside active chat, then repeat Doctor.');
  if (status === 'RESTART_REQUIRED') nextSteps.push('Gateway RPC is unreachable. Check openclaw gateway status --deep --require-rpc and restart Gateway outside chat if needed, then repeat Doctor.');
  if (report.runtimeError?.missing?.includes('before_model_request')) nextSteps.push('Blind transport unverified. Check plugin hook policy and reload after setup, then repeat Doctor before starting.');
  if (status === 'READY') nextSteps.push('Test echo_owner_session action help (or training_setup) in a fresh authenticated main chat. If absent check Agents > Available tools and effective allow/deny rules. Doctor cannot test chat visibility.');
  return { ...report, nextSteps, ok: status === 'READY', diagnosticStatus: report.status, status, training };
}

function usage() {
  return `ECHO-4 installer\n\nCommands:\n  preflight [--source local-link|managed] [--require-gateway] [--json]\n  plan [--json]\n  diagnose [--json]\n  doctor | status [--json]\n  setup --accept-capabilities [--advisor-agent <id>] [--single-local-owner] [--defer-reload] [--json]\n  install [--source local-link|git] [--git-ref <ref>] [--advisor-agent <id>] [--single-local-owner] --accept-capabilities [--force-conflicts] [--json]\n  rollback --transaction <dir> [--force-user-changes] [--json]\n\nEnvironment:\n  ECHO_OPENCLAW_BIN  override OpenClaw executable (used by tests too)\n`;
}

async function main() {
  const args = process.argv.slice(2), action = args[0]; const command = process.env.ECHO_OPENCLAW_BIN || 'openclaw';
  if (!action || has(args, '--help')) { process.stdout.write(usage()); return; }
  const advisorAgentId = argValue(args, '--advisor-agent');
  if (has(args, '--advisor-agent') && (!advisorAgentId || advisorAgentId.startsWith('--'))) throw new Error('--advisor-agent requires an agent ID');
  const viewerMode = argValue(args, '--viewer-mode');
  if (has(args, '--viewer-mode') && (!viewerMode || viewerMode.startsWith('--'))) throw new Error('--viewer-mode requires self or dedicated');
  let result;
  if (action === 'preflight') result = preflight({ command, requireGateway: has(args, '--require-gateway'), source: argValue(args, '--source', 'managed') });
  else if (action === 'plan') result = buildPlan({ command });
  else if (action === 'diagnose') result = diagnose({ command });
  else if (action === 'doctor' || action === 'status') result = doctor({ command });
  else if (action === 'setup') {
    result = setup({ command, advisorAgentId, viewerMode, singleLocalOwner: has(args, '--single-local-owner'), deferReload: has(args, '--defer-reload'), acceptCapabilities: has(args, '--accept-capabilities'), forceConflicts: has(args, '--force-conflicts') });
  } else if (action === 'install') result = install({ command, advisorAgentId, viewerMode, source: argValue(args, '--source', 'local-link'), gitRef: argValue(args, '--git-ref', null), singleLocalOwner: has(args, '--single-local-owner'), deferReload: has(args, '--defer-reload'), forceConflicts: has(args, '--force-conflicts'), acceptCapabilities: has(args, '--accept-capabilities') });
  else if (action === 'rollback') result = rollbackTransaction({ command, transactionDir: argValue(args, '--transaction'), forceUserChanges: has(args, '--force-user-changes') });
  else throw new Error(`unknown action ${action}`);
  if (has(args, '--json')) jsonPrint(result); else process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result?.ok === false) process.exitCode = 1;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error?.stack ?? error); if (error.details) console.error(JSON.stringify(error.details, null, 2)); if (error.transactionDir) console.error(`ECHO transaction: ${error.transactionDir}`); process.exitCode = 1; });
