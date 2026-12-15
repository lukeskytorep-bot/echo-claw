import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createEchoPluginDefinition } from '../src/openclaw/plugin-definition.mjs';

function makeMockApi(pluginConfig = {}, { runtimeConfig = null, workspaces = {} } = {}) {
  const dir = pluginConfig.dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'echo-stage-a1-'));
  const ownsDir = !pluginConfig.dataDir;
  const tools = new Map();
  const hooks = new Map();
  let runSeq = 0;
  let providerSends = 0;

  const api = {
    pluginConfig: { dataDir: dir, ...pluginConfig },
    logger: { info() {}, warn() {}, error() {} },
    registerCli() {},
    registerTool(factory, opts) {
      tools.set(opts.name, { factory, opts });
    },
    on(name, handler) {
      if (!hooks.has(name)) hooks.set(name, []);
      hooks.get(name).push({ handler });
    },
    runtime: {
      ...(runtimeConfig ? {
        config: { current: () => runtimeConfig },
        agent: { resolveAgentWorkspaceDir: (_cfg, id) => workspaces[id] ?? path.join(dir, `ws-${id}`) },
      } : {}),
      system: {
        async captureSessionGeneration() {
          return { sessionId: 'host-sess-1', lifecycleRevision: 1 };
        },
      },
      subagent: {
        async run({ sessionKey }) {
          runSeq += 1;
          const runId = `run-${runSeq}`;
          providerSends += 1;
          const before = hooks.get('before_model_request')?.[0]?.handler;
          const started = hooks.get('model_call_started')?.[0]?.handler;
          const ended = hooks.get('model_call_ended')?.[0]?.handler;
          if (before) await before({ payload: { sessionKey } }, { sessionKey, agentId: 'echo-viewer', runId, modelProviderId: 'mock', modelId: 'mock-v1' });
          if (started) started({ runId, callId: `call-${runSeq}` }, { sessionKey, runId });
          if (ended) ended({ runId, callId: `call-${runSeq}`, outcome: 'ok' }, { sessionKey, runId });
          return { runId };
        },
        async waitForRun() {
          return {
            status: 'ok',
            endedAt: Date.now(),
            terminalReply: {
              text: [
                '[[ECHO:RCP:TOUCH:1]]', '[[ECHO:ECHO_DOT]] dot1', '[[ECHO:CONTACT_CATEGORY]] cat1', '[[ECHO:PRIMITIVE_DESCRIPTOR]] prim1', '[[ECHO:ADVANCED_DESCRIPTOR]] adv1', '[[ECHO:FORMING]] form1',
                '[[ECHO:RCP:TOUCH:2]]', '[[ECHO:ECHO_DOT]] dot2', '[[ECHO:CONTACT_CATEGORY]] cat2', '[[ECHO:PRIMITIVE_DESCRIPTOR]] prim2', '[[ECHO:ADVANCED_DESCRIPTOR]] adv2', '[[ECHO:FORMING]] form2',
                '[[ECHO:RCP:TOUCH:3]]', '[[ECHO:ECHO_DOT]] dot3', '[[ECHO:CONTACT_CATEGORY]] cat3', '[[ECHO:PRIMITIVE_DESCRIPTOR]] prim3', '[[ECHO:ADVANCED_DESCRIPTOR]] adv3', '[[ECHO:FORMING]] form3',
                '[[ECHO:RCP:TOUCH:4]]', '[[ECHO:ECHO_DOT]] dot4', '[[ECHO:CONTACT_CATEGORY]] cat4', '[[ECHO:PRIMITIVE_DESCRIPTOR]] prim4', '[[ECHO:ADVANCED_DESCRIPTOR]] adv4', '[[ECHO:FORMING]] form4',
                '[[ECHO:RCP:TOUCH:5]]', '[[ECHO:ECHO_DOT]] dot5', '[[ECHO:CONTACT_CATEGORY]] cat5', '[[ECHO:PRIMITIVE_DESCRIPTOR]] prim5', '[[ECHO:ADVANCED_DESCRIPTOR]] adv5', '[[ECHO:FORMING]] form5',
                '[[ECHO:RCP:TOUCH:6]]', '[[ECHO:ECHO_DOT]] dot6', '[[ECHO:CONTACT_CATEGORY]] cat6', '[[ECHO:PRIMITIVE_DESCRIPTOR]] prim6', '[[ECHO:ADVANCED_DESCRIPTOR]] adv6', '[[ECHO:FORMING]] form6',
              ].join('\n'),
            },
          };
        },
      },
    },
    _tools: tools,
    _hooks: hooks,
    _dir: dir,
    _ownsDir: ownsDir,
    get providerSends() { return providerSends; },
  };
  return api;
}

function ownerCtx(principal = 'owner-A', chat = 'chat-1') {
  return {
    agentId: 'main',
    senderIsOwner: true,
    requesterSenderId: principal,
    sessionKey: `agent:main:${chat}:${principal}`,
    sessionId: chat,
    runId: 'turn-1',
    assertInvocationCurrent() {},
  };
}

function monitorCtx(principal = 'owner-A') {
  return {
    agentId: 'echo-monitor',
    senderIsOwner: false,
    requesterSenderId: principal,
    sessionKey: `agent:echo-monitor:chat:${principal}`,
    sessionId: 'mon-1',
    runId: 'mon-turn-1',
    assertInvocationCurrent() {},
  };
}

async function rawCall(tool, params) {
  return tool.execute('call-1', params);
}

async function call(tool, params) {
  return (await rawCall(tool, params)).details;
}

function setupPlugin(t, pluginConfig = {}, mockOpts = {}) {
  const api = makeMockApi(pluginConfig, mockOpts);
  const plugin = createEchoPluginDefinition();
  plugin.register(api);
  t.after(async () => {
    const stop = api._hooks.get('gateway_stop')?.[0]?.handler;
    if (stop) await stop();
    if (api._ownsDir) fs.rmSync(api._dir, { recursive: true, force: true });
  });
  return api;
}

test('A02 language separation, EN default on omitted language, explicit rejection, and stability on resume', async (t) => {
  const api = setupPlugin(t);
  const owner = api._tools.get('echo_owner_session').factory.create(ownerCtx());

  const helpDefault = await call(owner, { action: 'help' });
  assert.equal(helpDefault.language, 'en');
  assert.match(helpDefault.owner_intro, /AI Viewer/);
  assert.doesNotMatch(helpDefault.owner_intro, /osobny Viewer AI/);

  const defaultSession = await call(owner, { action: 'create', protocol_id: 'rcp', mode: 'manual', conductor_mode: 'human_user' });
  assert.equal(defaultSession.language, 'en');

  const helpPl = await call(owner, { action: 'help', language: 'pl' });
  assert.equal(helpPl.language, 'pl');
  assert.match(helpPl.owner_intro, /Viewer AI/);

  const plSession = await call(owner, { action: 'create', protocol_id: 'rcp', mode: 'manual', conductor_mode: 'human_user', language: 'pl' });
  assert.equal(plSession.language, 'pl');
  assert.equal((await call(owner, { action: 'start', session_id: plSession.session_id })).state, 'BLIND_RUNNING');
  assert.equal((await call(owner, { action: 'pause', session_id: plSession.session_id })).state, 'PAUSED');
  const resumed = await call(owner, { action: 'resume', session_id: plSession.session_id });
  assert.equal(resumed.state, 'BLIND_RUNNING');
  assert.equal(resumed.language, 'pl');

  for (const bad of ['de', 'fr', '']) {
    const createErr = await call(owner, { action: 'create', language: bad });
    assert.equal(createErr.error.code, 'INVALID_LANGUAGE');
    assert.match(createErr.error.message, /pl/i);
    assert.match(createErr.error.message, /en/i);

    const helpErr = await call(owner, { action: 'help', language: bad });
    assert.equal(helpErr.error.code, 'INVALID_LANGUAGE');
  }
});

test('A03 basic help stays <= 4 KiB UTF-8, shares generator with training_setup, and has zero side effects', async (t) => {
  for (const advisorAgentId of [undefined, 'echo-advisor']) {
    const api = setupPlugin(t, advisorAgentId ? { advisorAgentId } : {});
    const owner = api._tools.get('echo_owner_session').factory.create(ownerCtx());

    for (const language of ['en', 'pl']) {
      const env = await rawCall(owner, { action: 'help', language });
      const textBytes = Buffer.byteLength(env.content[0].text, 'utf8');
      assert.ok(textBytes <= 4096, `basic help (${language}, advisor=${Boolean(advisorAgentId)}) was ${textBytes} bytes, expected <= 4096`);
      assert.equal(api.providerSends, 0);
    }

    const helpRes = await call(owner, { action: 'help', language: 'en', purpose: 'diagnostic' });
    const setupRes = await call(owner, { action: 'training_setup', language: 'en', purpose: 'diagnostic' });
    assert.equal(helpRes.owner_intro, setupRes.owner_intro);
    assert.equal(helpRes.agent_guide, setupRes.agent_guide);
    assert.deepEqual(helpRes.protocols, setupRes.protocols);
    assert.deepEqual(helpRes.modes, setupRes.modes);
    assert.deepEqual(helpRes.roles, setupRes.roles);
    assert.equal(helpRes.full_training_available, Boolean(advisorAgentId));
    assert.equal(api.providerSends, 0);
  }
});

test('A1-01 conductor-aware instructions: PL/EN human_user training runs to ACCEPTED and ai_monitor never instructs owner start', async (t) => {
  const api = setupPlugin(t);
  const owner = api._tools.get('echo_owner_session').factory.create(ownerCtx());

  for (const language of ['pl', 'en']) {
    const help = await call(owner, { action: 'help', language, detail: 'extended' });
    assert.match(help.agent_guide, /ai_monitor: NEVER call start\/run_next as owner/u);
    assert.match(help.agent_guide, /handoff_monitor/u);
    assert.equal(help.examples.training.conductor_mode, 'human_user');
    assert.equal(help.examples.training_monitor.conductor_mode, 'ai_monitor');

    const sess = await call(owner, help.examples.training);
    assert.equal(sess.language, language);
    assert.equal(sess.conductor_mode, 'human_user');
    assert.equal((await call(owner, { action: 'start', session_id: sess.session_id })).state, 'BLIND_RUNNING');
    assert.equal((await call(owner, { action: 'run_next', session_id: sess.session_id })).status, 'ACCEPTED');
  }

  // Owner attempting direct start on ai_monitor still fails closed with WRONG_CONDUCTOR.
  const helpEn = await call(owner, { action: 'help', language: 'en', detail: 'extended' });
  const autoSess = await call(owner, helpEn.examples.automation);
  assert.equal(autoSess.conductor_mode, 'ai_monitor');
  assert.equal((await call(owner, { action: 'start', session_id: autoSess.session_id })).error.code, 'WRONG_CONDUCTOR');

  // before_prompt_build also reflects conductor separation.
  const hook = api._hooks.get('before_prompt_build')[0].handler;
  const ownerPrompt = hook({}, ownerCtx()).appendSystemContext;
  assert.match(ownerPrompt, /for ai_monitor NEVER call start or run_next as owner/u);
  assert.match(ownerPrompt, /handoff_monitor/u);
});

test('A1-02 diagnostic reads never consume first-use welcome; onboarding persists across DB reopen and stays isolated per owner', async (t) => {
  const sharedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-a1-02-'));
  t.after(() => fs.rmSync(sharedDir, { recursive: true, force: true }));

  const api1 = setupPlugin(t, { dataDir: sharedDir });
  const ownerA1 = api1._tools.get('echo_owner_session').factory.create(ownerCtx('owner-A', 'chat-1'));
  const ownerB1 = api1._tools.get('echo_owner_session').factory.create(ownerCtx('owner-B', 'chat-1'));

  // Two diagnostic reads do NOT consume onboarding.
  const diag1 = await call(ownerA1, { action: 'training_setup' });
  assert.equal(diag1.intro_state.purpose, 'diagnostic');
  assert.equal(diag1.intro_state.recommended, true);
  assert.equal(diag1.intro_state.presented_requested, false);
  assert.equal(diag1.intro_state.intro_action, 'diagnostic_only');

  const diag2 = await call(ownerA1, { action: 'help', purpose: 'diagnostic' });
  assert.equal(diag2.intro_state.recommended, true);
  assert.equal(diag2.intro_state.presented_requested, false);

  // Explicit onboarding records presentation while honestly keeping host_unconfirmed.
  const onboard1 = await call(ownerA1, { action: 'help', purpose: 'onboarding' });
  assert.equal(onboard1.intro_state.recommended, true);
  assert.equal(onboard1.intro_state.intro_action, 'present_intro');
  assert.equal(onboard1.intro_state.presented_requested, true);
  assert.equal(onboard1.intro_state.delivery_confirmation, 'host_unconfirmed');
  assert.match(onboard1.agent_guide, /intro_action=present_intro/u);

  // Stop plugin and reopen DB in a fresh plugin instance (simulating new chat + restart).
  await api1._hooks.get('gateway_stop')[0].handler();

  const api2 = setupPlugin(t, { dataDir: sharedDir });
  const ownerA2 = api2._tools.get('echo_owner_session').factory.create(ownerCtx('owner-A', 'chat-2'));
  const ownerB2 = api2._tools.get('echo_owner_session').factory.create(ownerCtx('owner-B', 'chat-2'));

  // Owner A does not repeat onboarding in new chat after reopen.
  const onboard2 = await call(ownerA2, { action: 'help', purpose: 'onboarding' });
  assert.equal(onboard2.intro_state.recommended, false);
  assert.equal(onboard2.intro_state.intro_action, 'skip_welcome');
  assert.match(onboard2.agent_guide, /intro_action=skip_welcome/u);

  // Explicit help after onboarding still answers help cleanly.
  const explicitHelp = await call(ownerA2, { action: 'help', purpose: 'explicit_help' });
  assert.equal(explicitHelp.intro_state.intro_action, 'answer_help');

  // Second owner B still receives first-time onboarding independently.
  const onboardB = await call(ownerB2, { action: 'help', purpose: 'onboarding' });
  assert.equal(onboardB.intro_state.recommended, true);
  assert.equal(onboardB.intro_state.intro_action, 'present_intro');

  // Owner C creating a direct session before onboarding skips welcome afterward.
  const ownerC = api2._tools.get('echo_owner_session').factory.create(ownerCtx('owner-C', 'chat-1'));
  assert.ok((await call(ownerC, { action: 'create', mode: 'manual' })).session_id);
  const afterDirect = await call(ownerC, { action: 'help', purpose: 'onboarding' });
  assert.equal(afterDirect.intro_state.prior_sessions, true);
  assert.equal(afterDirect.intro_state.recommended, false);
  assert.equal(afterDirect.intro_state.intro_action, 'skip_welcome');
});

test('A1-03 Advisor readiness distinguishes missing, unregistered, and locally configured Advisor before full_training create', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-a1-03-'));
  const advisorWs = path.join(dir, 'advisor-ws');
  fs.mkdirSync(advisorWs, { recursive: true });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // 1. Syntactically valid advisorAgentId NOT registered in runtime config -> ADVISOR_NOT_READY.
  const apiMissing = setupPlugin(t, { advisorAgentId: 'missing-advisor' }, {
    runtimeConfig: { agents: { entries: { main: {}, 'echo-viewer': {}, 'echo-monitor': {} } } },
  });
  const ownerMissing = apiMissing._tools.get('echo_owner_session').factory.create(ownerCtx());
  const helpMissing = await call(ownerMissing, { action: 'help', language: 'pl' });
  assert.equal(helpMissing.roles.advisor.readiness, 'not_registered');
  assert.equal(helpMissing.roles.advisor.registered, false);
  assert.equal(helpMissing.roles.advisor.full_training_ready, false);
  assert.equal((await call(ownerMissing, { action: 'create', mode: 'full_training' })).error.code, 'ADVISOR_NOT_READY');
  // Ordinary session is NOT blocked by missing Advisor.
  assert.ok((await call(ownerMissing, { action: 'create', mode: 'manual' })).session_id);

  // 2. Registered Advisor with existing workspace -> configured_provider_unverified (does not claim provider auth).
  const apiReady = setupPlugin(t, { advisorAgentId: 'echo-advisor' }, {
    runtimeConfig: {
      agents: {
        entries: {
          main: {},
          'echo-viewer': {},
          'echo-monitor': {},
          'echo-advisor': { model: { primary: 'openai/gpt-5' } },
        },
      },
    },
    workspaces: { 'echo-advisor': advisorWs },
  });
  const ownerReady = apiReady._tools.get('echo_owner_session').factory.create(ownerCtx());
  const helpReady = await call(ownerReady, { action: 'help', language: 'en' });
  assert.equal(helpReady.roles.advisor.readiness, 'configured_provider_unverified');
  assert.equal(helpReady.roles.advisor.registered, true);
  assert.equal(helpReady.roles.advisor.model, 'openai/gpt-5');
  assert.equal(helpReady.roles.advisor.provider_verified, 'not_checked');
  const ft = await call(ownerReady, { action: 'create', mode: 'full_training' });
  assert.equal(ft.training_mode, 'full_training');
  assert.equal(ft.consultation.status, 'AWAITING_REVEAL');

  // 3. Unconfigured Advisor -> full command shown in owner_intro.
  const apiNone = setupPlugin(t);
  const ownerNone = apiNone._tools.get('echo_owner_session').factory.create(ownerCtx());
  const helpNone = await call(ownerNone, { action: 'help', language: 'pl' });
  assert.match(helpNone.owner_intro, /openclaw echo-claw setup --advisor-agent <id> --accept-capabilities/u);
});

test('A04 and A08 access control, monitor exclusions, and invalid session/target code protection', async (t) => {
  const api = setupPlugin(t, { advisorAgentId: 'echo-advisor' });
  const monitor = api._tools.get('echo_monitor_session').factory.create(monitorCtx('owner-A'));
  const ownerA = api._tools.get('echo_owner_session').factory.create(ownerCtx('owner-A'));
  const ownerB = api._tools.get('echo_owner_session').factory.create(ownerCtx('owner-B'));

  for (const forbidden of ['help', 'training_setup', 'activity_log', 'handoff_monitor', 'collect_monitor']) {
    assert.equal(monitor.parameters.properties.action.enum.includes(forbidden), false);
  }
  assert.equal('purpose' in monitor.parameters.properties, false);
  assert.equal('detail' in monitor.parameters.properties, false);
  assert.equal((await call(monitor, { action: 'help' })).error.code, 'FORBIDDEN');

  assert.equal(api._tools.get('echo_owner_session').factory.create({ ...ownerCtx(), agentId: 'echo-viewer' }), null);
  assert.equal(api._tools.get('echo_owner_session').factory.create({ ...ownerCtx(), agentId: 'echo-advisor' }), null);
  assert.equal(api._tools.get('echo_owner_session').factory.create({ ...ownerCtx(), senderIsOwner: false }), null);

  assert.equal((await call(ownerA, { action: 'start' })).error.code, 'SESSION_ID_REQUIRED');
  assert.equal((await call(ownerA, { action: 'start', session_id: '4588 e848' })).error.code, 'SESSION_NOT_FOUND');
  assert.equal(api.providerSends, 0);

  const sessA = await call(ownerA, { action: 'create', mode: 'manual' });
  assert.equal((await call(ownerB, { action: 'status', session_id: sessA.session_id })).error.code, 'FORBIDDEN_SESSION_OWNER');
});
