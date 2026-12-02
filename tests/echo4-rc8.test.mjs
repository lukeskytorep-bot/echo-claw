import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { doctor, preflight, rollbackTransaction, setup } from '../installer/echo4-install.mjs';
import { assertRuntimeRegistration, resolveOpenClawLaunch } from '../installer/host-ops.mjs';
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

test('Windows and POSIX discovery skip temporary agent shims and accept a package directory', (t) => {
  const dir = temp(t);
  const shim = path.join(dir, 'tmp', 'agent-cli');
  const bin = path.join(dir, 'real');
  const pkg = path.join(bin, 'node_modules', 'openclaw');
  hostPackage(pkg);
  fs.mkdirSync(shim, { recursive: true });
  for (const name of ['openclaw.cmd', 'openclaw']) {
    fs.writeFileSync(path.join(shim, name), 'temporary wrapper', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, name), 'npm shim', { mode: 0o755 });
  }
  for (const [platform, separator] of [['win32', ';'], ['linux', ':'], ['darwin', ':']]) {
    const launch = resolveOpenClawLaunch('openclaw', { platform, env: { PATH: [shim, bin].join(separator) } });
    assert.equal(launch.packageRoot, fs.realpathSync(pkg));
  }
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
  const first = setup(opts);
  assert.equal(first.status, 'RELOAD_PENDING');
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
});

test('OpenClaw 2026.12.1 reports plugin import inside its runtime record', () => {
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
  assert.throws(() => assertRuntimeRegistration({ ...report, plugin: { ...report.plugin, status: 'error' } }),
    { code: 'RUNTIME_REGISTRATION_INCOMPLETE' });
  assert.throws(() => assertRuntimeRegistration({ ...report, gatewayRuntime: null }, { requireGatewayRuntime: true }),
    { code: 'RUNTIME_REGISTRATION_INCOMPLETE' });
});
