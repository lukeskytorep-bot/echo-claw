import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildPlan, doctor, preflight, rollbackTransaction, setup } from '../installer/echo4-install.mjs';
import { assertRuntimeRegistration, MONITOR_REFERENCE_FILES, resolveOpenClawLaunch } from '../installer/host-ops.mjs';
import { createEchoPluginDefinition } from '../src/openclaw/plugin-definition.mjs';

const fake = fileURLToPath(new URL('./fixtures/fake-openclaw.mjs', import.meta.url));

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-rc8-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function hostPackage(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'openclaw', version: '2026.12.1', bin: 'openclaw.mjs' }));
  fs.copyFileSync(fake, path.join(dir, 'openclaw.mjs'));
}

test('host CLI discovery skips temporary agent shims and accepts a package directory', (t) => {
  const dir = temp(t);
  const shim = path.join(dir, 'tmp', 'agent-cli');
  const bin = path.join(dir, 'real');
  const pkg = path.join(bin, 'node_modules', 'openclaw');
  hostPackage(path.join(shim, 'node_modules', 'openclaw'));
  hostPackage(pkg);
  const name = process.platform === 'win32' ? 'openclaw.cmd' : 'openclaw';
  for (const dir of [shim, bin]) {
    fs.writeFileSync(path.join(dir, name), 'mock OpenClaw wrapper', { mode: 0o755 });
  }
  const launch = resolveOpenClawLaunch('openclaw', { env: { PATH: [shim, bin].join(path.delimiter) } });
  assert.equal(launch.kind, process.platform === 'win32' ? 'windows-npm' : 'posix-npm');
  assert.equal(launch.packageRoot, fs.realpathSync(pkg));
  assert.equal(resolveOpenClawLaunch(pkg).kind, 'package-directory');
});

test('CLI metadata mode registers descriptors without touching runtime or agent tools', () => {
  const plugin = createEchoPluginDefinition();
  const calls = [];
  plugin.register({
    registrationMode: 'cli-metadata',
    get runtime() { assert.fail('CLI metadata needs no runtime'); },
    registerTool() { assert.fail('CLI metadata needs no tools'); },
    registerCli(_registrar, opts) { calls.push(opts); },
  });
  assert.equal(calls[0].descriptors[0].name, 'echo-claw');
});

test('tool-discovery and discovery modes register CLI, tools, and typed hooks without initializing runtime DBs', () => {
  for (const registrationMode of ['tool-discovery', 'discovery']) {
    const plugin = createEchoPluginDefinition();
    const cli = [], tools = [], hooks = [];
    plugin.register({
      registrationMode,
      get runtime() { assert.fail(`${registrationMode} inspection must not touch runtime`); },
      registerCli(_registrar, opts) { cli.push(opts); },
      registerTool(_def, opts) { tools.push(opts.name); },
      on(hookName) { hooks.push({ name: hookName }); },
    });
    assert.equal(cli[0].descriptors[0].name, 'echo-claw');
    assert.deepEqual(tools, ['echo_owner_session', 'echo_monitor_session']);
    const verified = assertRuntimeRegistration({
      inspectionScope: 'cli',
      diagnostics: [],
      typedHooks: hooks,
      plugin: { id: 'echo-claw', status: 'loaded', imported: true, toolNames: tools },
    });
    assert.equal(verified.ok, true);
  }
});

test('managed setup is repeatable, defers reload and rolls back without uninstalling the plugin', (t) => {
  const dir = temp(t);
  const file = path.join(dir, 'state.json');
  fs.writeFileSync(file, JSON.stringify({
    installed: true, pluginVersion: '0.4.0-rc.8', gatewayRuntimeMissing: true, config: {},
  }));
  const saved = process.env.FAKE_OPENCLAW_STATE;
  process.env.FAKE_OPENCLAW_STATE = file;
  t.after(() => {
    if (saved === undefined) delete process.env.FAKE_OPENCLAW_STATE;
    else process.env.FAKE_OPENCLAW_STATE = saved;
  });
  const state = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const opts = {
    command: fake, nodeVersion: '24.22.1', deferReload: true, transactionRoot: path.join(dir, 'transactions'),
    acceptCapabilities: true, monitorWorkspace: path.join(dir, 'm'), viewerWorkspace: path.join(dir, 'v'),
    dataDir: path.join(dir, 'data'),
  };
  assert.equal(preflight({ ...opts, source: 'managed' }).status, 'READY_TO_INSTALL');
  assert.equal(doctor(opts).status, 'SETUP_REQUIRED');
  fs.mkdirSync(path.join(dir, 'm', 'memory'), { recursive: true });
  const personalNote = path.join(dir, 'm', 'memory', 'example.md');
  fs.writeFileSync(personalNote, 'Monitor notebook');
  const first = setup(opts);
  for (const name of MONITOR_REFERENCE_FILES) {
    assert.equal(fs.readFileSync(path.join(dir, 'm', name), 'utf8'),
      fs.readFileSync(new URL(`../agents/monitor/${name}`, import.meta.url), 'utf8'));
    assert.equal(fs.existsSync(path.join(dir, 'v', name)), false);
  }
  assert.equal(first.status, 'RELOAD_PENDING');
  assert.equal(first.training.advisorStatus, 'ADVISOR_NOT_CONFIGURED');
  assert.equal(doctor(opts).status, 'RELOAD_PENDING');
  const writes = state().commands.filter((command) => command[1] === 'patch').length;
  assert.equal(writes, 1);
  assert.equal(setup(opts).status, 'RELOAD_PENDING');
  assert.equal(state().commands.filter((command) => command[1] === 'patch').length, writes);
  assert.ok(state().commands.every((command) => !['install', 'reload'].includes(command[1])));

  fs.writeFileSync(file, JSON.stringify({ ...state(), gatewayRuntimeMissing: false }));
  assert.equal(doctor(opts).status, 'READY');
  assert.equal(rollbackTransaction({ command: fake, transactionDir: first.transactionDir }).ok, true);
  assert.equal(state().installed, true);
  assert.equal(fs.existsSync(path.join(dir, 'm', 'AGENTS.md')), false);
  for (const name of MONITOR_REFERENCE_FILES) assert.equal(fs.existsSync(path.join(dir, 'm', name)), false);
  assert.equal(fs.readFileSync(personalNote, 'utf8'), 'Monitor notebook');
});

test('OpenClaw 2026.12.1 reports plugin import inside its runtime record and active gateway state', (t) => {
  const report = {
    plugin: {
      id: 'echo-claw', status: 'loaded', imported: true,
      toolNames: ['echo_owner_session', 'echo_monitor_session'],
    },
    inspectionScope: 'cli',
    typedHooks: ['before_model_request', 'model_call_started', 'model_call_ended'].map((name) => ({ name })),
    gatewayRuntime: { status: 'loaded' },
    diagnostics: [],
  };
  assert.equal(assertRuntimeRegistration(report, { requireGatewayRuntime: true }).ok, true);
  assert.equal(assertRuntimeRegistration({ ...report, gatewayRuntime: { state: 'active' } }, { requireGatewayRuntime: true }).ok, true);
  assert.throws(() => assertRuntimeRegistration({ ...report, gatewayRuntime: { state: 'service-failed' } }, { requireGatewayRuntime: true }),
    { code: 'RUNTIME_REGISTRATION_INCOMPLETE', message: /service-failed/ });
  assert.throws(() => assertRuntimeRegistration({ ...report, gatewayRuntime: { state: 'unloaded' } }, { requireGatewayRuntime: true }),
    { code: 'RUNTIME_REGISTRATION_INCOMPLETE' });
  assert.throws(() => assertRuntimeRegistration({ ...report, gatewayRuntime: { state: 'active', error: 'init boom' } }, { requireGatewayRuntime: true }),
    { code: 'RUNTIME_REGISTRATION_INCOMPLETE' });
  assert.throws(() => assertRuntimeRegistration({ ...report, plugin: { ...report.plugin, status: 'error' } }),
    { code: 'RUNTIME_REGISTRATION_INCOMPLETE' });
  assert.throws(() => assertRuntimeRegistration({ ...report, gatewayRuntime: null }, { requireGatewayRuntime: true }),
    { code: 'RUNTIME_REGISTRATION_INCOMPLETE' });

  const dir = temp(t);
  const stateFile = path.join(dir, 'active-gateway-state.json');
  fs.writeFileSync(stateFile, JSON.stringify({ installed: true, pluginVersion: '0.4.0-rc.8', config: {} }));
  const saved = process.env.FAKE_OPENCLAW_STATE;
  process.env.FAKE_OPENCLAW_STATE = stateFile;
  t.after(() => {
    if (saved === undefined) delete process.env.FAKE_OPENCLAW_STATE;
    else process.env.FAKE_OPENCLAW_STATE = saved;
  });
  const opts = {
    command: fake, nodeVersion: '24.22.1', acceptCapabilities: true,
    transactionRoot: path.join(dir, 'tx'), monitorWorkspace: path.join(dir, 'm'),
    viewerWorkspace: path.join(dir, 'v'), dataDir: path.join(dir, 'data'),
  };
  assert.equal(setup(opts).readiness, 'GATEWAY_LOADED_SELF_TEST_REQUIRED');
  const beforeDoctor = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(beforeDoctor.config.plugins.entries['echo-claw'].config.singleLocalOwner, undefined);
  beforeDoctor.commands = [];
  fs.writeFileSync(stateFile, JSON.stringify(beforeDoctor));
  const doc = doctor(opts);
  assert.equal(doc.ok, true);
  assert.equal(doc.status, 'READY');
  assert.equal(doc.gatewayRuntime, 'active');
  assert.equal(doc.singleLocalOwner, true);
  const configGets = JSON.parse(fs.readFileSync(stateFile, 'utf8')).commands
    .filter((cmd) => cmd[0] === 'config' && cmd[1] === 'get')
    .map((cmd) => cmd[2]);
  assert.deepEqual(configGets.sort(), ['agents', 'plugins']);
});

test('E5-2 provisions the bound Advisor library, repairs missing files and preserves personal memory', (t) => {
  const dir = temp(t);
  const stateFile = path.join(dir, 'host.json');
  const advisorWorkspace = path.join(dir, 'advisor');
  const advisorFile = path.join(advisorWorkspace, 'ECHO-ADVISOR.md');
  fs.mkdirSync(advisorWorkspace);
  fs.writeFileSync(path.join(advisorWorkspace, 'AGENTS.md'), 'Existing agent instructions');
  fs.writeFileSync(path.join(advisorWorkspace, 'MEMORY.md'), 'Existing memory');
  const advisor = { workspace: advisorWorkspace, model: 'openai/test-model' };
  const host = { installed: true, pluginVersion: '0.4.0-rc.8', missingProviders: { advisor: ['openai'] },
    config: { agents: { defaults: { model: { primary: 'openai/test-model' } }, entries: {
      advisor, 'echo-monitor': { model: { primary: 'other/monitor' } },
    } } } };
  fs.writeFileSync(stateFile, JSON.stringify(host));
  const saved = process.env.FAKE_OPENCLAW_STATE;
  process.env.FAKE_OPENCLAW_STATE = stateFile;
  t.after(() => {
    if (saved === undefined) delete process.env.FAKE_OPENCLAW_STATE;
    else process.env.FAKE_OPENCLAW_STATE = saved;
  });
  const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const opts = { command: fake, nodeVersion: '24.22.1', deferReload: true, acceptCapabilities: true,
    transactionRoot: path.join(dir, 'transactions'), monitorWorkspace: path.join(dir, 'm'),
    viewerWorkspace: path.join(dir, 'v'), dataDir: path.join(dir, 'data') };
  assert.throws(() => buildPlan({ ...opts, advisorAgentId: 'echo-monitor' }), { code: 'ADVISOR_ID_INVALID' });
  assert.throws(() => buildPlan({ ...opts, advisorAgentId: 'missing' }), { code: 'ADVISOR_NOT_FOUND' });
  fs.writeFileSync(stateFile, JSON.stringify({ ...host, config: { agents: { entries: {
    advisor: { ...advisor, agentDir: path.join(dir, 'm', 'overlap') },
  } } } }));
  assert.throws(() => buildPlan({ ...opts, advisorAgentId: 'advisor' }), { code: 'ADVISOR_PATH_OVERLAP' });
  fs.writeFileSync(stateFile, JSON.stringify(host));
  fs.mkdirSync(opts.viewerWorkspace);
  const alias = path.join(dir, 'alias');
  fs.symlinkSync(opts.viewerWorkspace, alias, 'junction');
  const aliasHost = structuredClone(host);
  aliasHost.config.agents.entries.advisor.workspace = alias;
  fs.writeFileSync(stateFile, JSON.stringify(aliasHost));
  assert.throws(() => buildPlan({ ...opts, advisorAgentId: 'advisor' }), { code: 'ADVISOR_PATH_OVERLAP' });
  fs.writeFileSync(stateFile, JSON.stringify(host));
  const library = path.join(advisorWorkspace, 'echo-advisor-library');
  const bundled = new URL('../agents/advisor/echo-advisor-library/', import.meta.url);
  const index = path.join(library, 'INDEX.md');
  const libraryNames = fs.readdirSync(bundled);
  const foreign = path.join(dir, 'foreign-library');
  fs.mkdirSync(foreign);
  fs.symlinkSync(foreign, library, 'junction');
  assert.throws(() => setup({ ...opts, advisorAgentId: 'advisor' }), { code: 'UNSAFE_WORKSPACE_FILE' });
  assert.deepEqual(fs.readdirSync(foreign), []);
  fs.unlinkSync(library);

  const install = setup({ ...opts, advisorAgentId: 'advisor' });
  assert.equal(install.training.advisorStatus, 'ADVISOR_CONFIGURED');
  assert.equal(install.training.roles.monitor.model, 'other/monitor');
  assert.equal(install.training.roles.viewer.model, 'openai/test-model');
  assert.match(install.training.advisorModelHint, /Credential independence is unverified/u);
  assert.equal(install.training.fullTrainingAvailable, true);
  assert.match(fs.readFileSync(advisorFile, 'utf8'), /independent mentor/u);
  const diag = doctor(opts);
  assert.equal(diag.status, 'READY');
  assert.equal(diag.training.advisorStatus, 'ADVISOR_AUTH_REQUIRED');
  assert.equal(diag.training.fullTrainingAvailable, false);
  assert.deepEqual(diag.training.roles.advisor.missingProviders, ['openai']);
  assert.equal(install.training.advisorLibrary.status, 'FILES_VERIFIED');
  assert.equal(install.training.advisorLibrary.fileCount, 15);
  for (const name of libraryNames) {
    assert.deepEqual(fs.readFileSync(path.join(library, name)), fs.readFileSync(new URL(name, bundled)));
  }
  for (const workspace of [opts.viewerWorkspace, opts.monitorWorkspace, opts.dataDir]) {
    assert.equal(fs.existsSync(path.join(workspace, 'echo-advisor-library')), false);
  }
  assert.equal(diag.training.advisorLibrary.workspacePolicy, 'WORKSPACE_ONLY_REQUIRED');
  const restricted = state();
  restricted.config.tools = { fs: { workspaceOnly: true } };
  fs.writeFileSync(stateFile, JSON.stringify(restricted));
  assert.equal(diag.training.advisorLibrary.workspace, fs.realpathSync.native(advisorWorkspace));
  const personal = path.join(library, 'my-exercises.md');
  fs.writeFileSync(personal, 'Personal exercises');
  fs.rmSync(index);
  assert.equal(doctor(opts).training.advisorLibrary.status, 'FILE_MISMATCH');
  const patches = state().commands.filter((command) => command[1] === 'patch').length;
  const verified = setup(opts).training;
  assert.equal(verified.advisorStatus, 'ADVISOR_CONFIGURED');
  assert.equal(verified.advisorLibrary.status, 'FILES_VERIFIED');
  assert.equal(verified.advisorLibrary.nativeRead, 'NOT_TESTED');
  assert.equal(verified.advisorLibrary.workspacePolicy, 'WORKSPACE_ONLY_CONFIGURED');
  assert.equal(state().commands.filter((command) => command[1] === 'patch').length, patches);
  const manifestPath = path.join(library, 'manifest.json');
  const completeManifest = fs.readFileSync(manifestPath, 'utf8');
  const incompleteManifest = JSON.parse(completeManifest);
  incompleteManifest.files = incompleteManifest.files.filter(entry => entry.file === 'INDEX.md');
  fs.writeFileSync(manifestPath, JSON.stringify(incompleteManifest));
  assert.equal(doctor(opts).training.advisorLibrary.status, 'INCOMPLETE_LIBRARY');
  fs.writeFileSync(manifestPath, completeManifest);
  const indexText = fs.readFileSync(index, 'utf8');
  assert.equal(indexText, fs.readFileSync(new URL('INDEX.md', bundled), 'utf8'));
  fs.appendFileSync(index, '\nchanged');
  assert.equal(doctor(opts).training.advisorLibrary.status, 'FILE_MISMATCH');
  assert.throws(() => setup(opts), { code: 'WORKSPACE_CONFLICT' });
  assert.equal(fs.readFileSync(index, 'utf8'), indexText + '\nchanged');
  assert.equal(rollbackTransaction({ command: fake, transactionDir: install.transactionDir }).status, 'ROLLBACK_BLOCKED_USER_CHANGES');
  fs.writeFileSync(index, indexText);
  assert.equal(rollbackTransaction({ command: fake, transactionDir: install.transactionDir }).ok, true);
  assert.deepEqual(fs.readdirSync(library), ['my-exercises.md']);
  assert.equal(fs.readFileSync(personal, 'utf8'), 'Personal exercises');
  assert.equal(fs.existsSync(advisorFile), false);
  assert.equal(fs.readFileSync(path.join(advisorWorkspace, 'AGENTS.md'), 'utf8'), 'Existing agent instructions');
  assert.equal(fs.readFileSync(path.join(advisorWorkspace, 'MEMORY.md'), 'utf8'), 'Existing memory');
  assert.deepEqual(state().config.agents.entries.advisor, advisor);
  assert.equal(state().config.plugins?.entries?.['echo-claw']?.config?.advisorAgentId, undefined);
});
