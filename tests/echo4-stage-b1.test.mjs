import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createEchoPluginDefinition } from '../src/openclaw/plugin-definition.mjs';

const VALID_RVL_PREP = 'Grounded and ready for the blind session.';

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function makeB1MockApi({
  pluginConfig = {},
  workspaces = {},
  modelForRun = () => ({ provider: 'mock', model: 'main-v1' }),
  payloadForRun = ({ sessionKey, message }) => ({ sessionKey, messages: [{ role: 'user', content: message }] }),
  replyForRun = () => VALID_RVL_PREP,
} = {}) {
  const dir = pluginConfig.dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'echo-stage-b1-'));
  const ownsDir = !pluginConfig.dataDir;
  const tools = new Map();
  const hooks = new Map();
  const runCalls = [];
  let runSeq = 0;
  let providerSends = 0;

  const entries = {
    main: { model: { primary: 'mock/main-v1' } },
    'echo-viewer': { model: { primary: 'mock/viewer-v1' } },
    'echo-monitor': { model: { primary: 'mock/monitor-v1' } },
    ...(pluginConfig.advisorAgentId ? { [pluginConfig.advisorAgentId]: { model: { primary: 'mock/advisor-v1' } } } : {}),
  };

  const api = {
    pluginConfig: { dataDir: dir, ...pluginConfig },
    logger: { info() {}, warn() {}, error() {} },
    registerCli() {},
    registerTool(factory, opts) { tools.set(opts.name, { factory, opts }); },
    on(name, handler) {
      if (!hooks.has(name)) hooks.set(name, []);
      hooks.get(name).push({ handler });
    },
    runtime: {
      config: { current: () => ({ agents: { entries } }) },
      agent: {
        resolveAgentWorkspaceDir: (_cfg, id) => workspaces[id] ?? path.join(dir, `ws-${id}`),
      },
      system: {
        async captureSessionGeneration({ sessionKey }) {
          return { sessionId: `gen:${sessionKey}`, lifecycleRevision: 1 };
        },
      },
      subagent: {
        async run(params) {
          runSeq += 1;
          const runId = `b1-run-${runSeq}`;
          runCalls.push({ runId, ...params });
          const agentMatch = /^agent:([^:]+):/u.exec(params.sessionKey);
          const agentId = agentMatch?.[1] ?? 'unknown';
          const before = hooks.get('before_model_request')?.[0]?.handler;
          const started = hooks.get('model_call_started')?.[0]?.handler;
          const ended = hooks.get('model_call_ended')?.[0]?.handler;
          const { provider, model } = modelForRun(runSeq, params);
          const payload = payloadForRun(params, runSeq);
          if (before) {
            await before({ payload, provider, model }, { sessionKey: params.sessionKey, agentId, runId, modelProviderId: provider, modelId: model });
          }
          // Only reaches provider dispatch if before_model_request did NOT throw!
          providerSends += 1;
          if (started) started({ runId, callId: `call-${runSeq}` }, { sessionKey: params.sessionKey, runId });
          if (ended) ended({ runId, callId: `call-${runSeq}`, outcome: 'ok' }, { sessionKey: params.sessionKey, runId });
          return { runId };
        },
        async waitForRun({ runId }) {
          const callInfo = runCalls.find((c) => c.runId === runId);
          return {
            status: 'ok',
            endedAt: Date.now(),
            terminalReply: { text: replyForRun(callInfo) },
          };
        },
      },
    },
    _tools: tools,
    _hooks: hooks,
    _dir: dir,
    _ownsDir: ownsDir,
    _runCalls: runCalls,
    get providerSends() { return providerSends; },
  };
  return api;
}

function ownerCtx(principal = 'owner-A') {
  return {
    agentId: 'main',
    senderIsOwner: true,
    requesterSenderId: principal,
    sessionKey: `agent:main:chat:${principal}`,
    sessionId: 'chat-1',
    runId: 'turn-1',
    assertInvocationCurrent() {},
  };
}

async function call(tool, params) {
  return (await tool.execute('call-1', params)).details;
}

function setupPlugin(t, opts = {}) {
  const api = makeB1MockApi(opts);
  const plugin = createEchoPluginDefinition();
  plugin.register(api);
  t.after(async () => {
    const stop = api._hooks.get('gateway_stop')?.[0]?.handler;
    if (stop) await stop();
    if (api._ownsDir) fs.rmSync(api._dir, { recursive: true, force: true });
  });
  return api;
}

function fullRvlReply(info) {
  if (info.sessionKey.includes('echo-reveal-')) {
    if (info.message.includes('learning note') || info.message.includes('NO_CHANGE')) {
      return JSON.stringify({ lesson: 'Pause and separate analytical overlay before sketching.', effect: 'preliminary_positive' });
    }
    if (info.message.includes('JSON array')) return JSON.stringify([]);
    return 'Post-reveal reflection complete. END_DISCUSSION';
  }
  if (info.message.includes('rv-lite-core.prepare')) return VALID_RVL_PREP;
  if (info.message.includes('rv-lite-core.steps1-2')) {
    const lines = [];
    for (let n = 1; n <= 6; n += 1) {
      lines.push(`[[ECHO:RVL:TOUCH:${n}]]`, '[[ECHO:RVL:ECHO_DOT]] d', '[[ECHO:RVL:PRIMITIVE_DESCRIPTOR]] p', '[[ECHO:RVL:ADVANCED_DESCRIPTOR]] a', '[[ECHO:RVL:CONTACT_CATEGORY]] c', '[[ECHO:RVL:FORMING]] f');
    }
    lines.push('[[ECHO:RVL:VECTOR:1]] v1', '[[ECHO:RVL:VECTOR:2]] v2', '[[ECHO:RVL:VECTOR:3]] v3', '[[ECHO:RVL:SKETCH:1]] /\\', '[[ECHO:RVL:SKETCH:2]] []', '[[ECHO:RVL:SKETCH:3]] ()');
    return lines.join('\n');
  }
  if (info.message.includes('rv-lite-core.step3')) return '[[ECHO:RVL:STEP3]] deep data\n[[ECHO:RVL:STEP3:EXHAUSTED]]';
  return '[[ECHO:RVL:FUNCTIONAL_SKETCH:1]] +--+\n|  |\n+--+';
}

test('B01 self-Viewer executes blind turns as main in isolated :subagent:echo-blind-, saves notes only in proven private workspace, and skips when learning_memory=off', async (t) => {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-b01-'));
  const workspaces = {
    main: path.join(baseDir, 'ws-main'),
    'echo-viewer': path.join(baseDir, 'ws-viewer'),
    'echo-monitor': path.join(baseDir, 'ws-monitor'),
    'echo-advisor': path.join(baseDir, 'ws-advisor'),
  };
  for (const ws of Object.values(workspaces)) fs.mkdirSync(ws, { recursive: true });
  t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));

  const api = setupPlugin(t, {
    pluginConfig: {
      dataDir: path.join(baseDir, 'data'),
      viewerMode: 'self',
      selfViewerPrivateWorkspace: true,
      advisorAgentId: 'echo-advisor',
    },
    workspaces,
    replyForRun: fullRvlReply,
  });

  const owner = api._tools.get('echo_owner_session').factory.create(ownerCtx());
  const help = await call(owner, { action: 'help', language: 'en' });
  assert.equal(help.roles.viewer.mode, 'self');
  assert.equal(help.roles.viewer.id, 'main');

  // Inside a blind subagent turn for main, echo_owner_session is strictly unavailable and before_prompt_build returns undefined.
  assert.equal(api._tools.get('echo_owner_session').factory.create({ ...ownerCtx(), sessionKey: 'agent:main:subagent:echo-blind-test' }), null);
  const promptHook = api._hooks.get('before_prompt_build')[0].handler;
  assert.equal(promptHook({}, { agentId: 'main', sessionKey: 'agent:main:subagent:echo-blind-test' }), undefined);

  // Full RV Lite Core full_training session with self-Viewer in proven private workspace.
  const sess = await call(owner, { action: 'create', protocol_id: 'rv-lite-core', mode: 'full_training', conductor_mode: 'human_user', language: 'en' });
  assert.equal(sess.viewer_agent_id, 'main');
  const sid = sess.session_id;
  assert.equal((await call(owner, { action: 'start', session_id: sid })).state, 'BLIND_RUNNING');

  let state = 'BLIND_RUNNING';
  for (let i = 0; i < 10 && state !== 'BLIND_COMPLETE'; i += 1) {
    const step = await call(owner, { action: 'run_next', session_id: sid });
    state = step.status === 'CHECKPOINT_PENDING' ? (await call(owner, { action: 'continue', session_id: sid })).state : step.session.state;
  }
  assert.equal(state, 'BLIND_COMPLETE');
  await call(owner, { action: 'reveal', session_id: sid });
  const pr = await call(owner, { action: 'post_reveal', session_id: sid });
  assert.equal(pr.session.consultation.status, 'COMPLETE');
  const mainNotes = walkFiles(workspaces.main).filter((f) => path.basename(f).startsWith('echo-viewer-'));
  assert.ok(mainNotes.length >= 1, 'expected self-Viewer learning note saved in proven private main workspace');
  assert.equal(walkFiles(workspaces['echo-viewer']).length, 0);

  // learning_memory=off writes zero new notes.
  const beforeCount = mainNotes.length;
  const offSess = await call(owner, { action: 'create', protocol_id: 'rv-lite-core', mode: 'full_training', conductor_mode: 'human_user', learning_memory: 'off', language: 'en' });
  await call(owner, { action: 'start', session_id: offSess.session_id });
  let offState = 'BLIND_RUNNING';
  for (let i = 0; i < 10 && offState !== 'BLIND_COMPLETE'; i += 1) {
    const step = await call(owner, { action: 'run_next', session_id: offSess.session_id });
    offState = step.status === 'CHECKPOINT_PENDING' ? (await call(owner, { action: 'continue', session_id: offSess.session_id })).state : step.session.state;
  }
  await call(owner, { action: 'reveal', session_id: offSess.session_id });
  const prOff = await call(owner, { action: 'post_reveal', session_id: offSess.session_id });
  assert.equal(prOff.session.consultation.learning_memory.status, 'OFF');
  assert.equal(walkFiles(workspaces.main).filter((f) => path.basename(f).startsWith('echo-viewer-')).length, beforeCount);
});

test('B02 switching between self and dedicated Viewer preserves exposure history and active session bindings', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-b02-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

  const apiSelf1 = setupPlugin(t, { pluginConfig: { dataDir, viewerMode: 'self' } });
  const owner1 = apiSelf1._tools.get('echo_owner_session').factory.create(ownerCtx());
  const s1 = await call(owner1, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user', human_blindness: 'USER_KNOWN', target_id: 'long-0001' });
  assert.equal(s1.viewer_agent_id, 'main');
  assert.equal((await call(owner1, { action: 'start', session_id: s1.session_id })).state, 'BLIND_RUNNING');
  assert.equal((await call(owner1, { action: 'run_next', session_id: s1.session_id })).status, 'ACCEPTED');
  await apiSelf1._hooks.get('gateway_stop')[0].handler();

  const apiDed = setupPlugin(t, { pluginConfig: { dataDir, viewerMode: 'dedicated' } });
  const owner2 = apiDed._tools.get('echo_owner_session').factory.create(ownerCtx());
  const s2 = await call(owner2, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
  assert.equal(s2.viewer_agent_id, 'echo-viewer');
  const s1Status = await call(owner2, { action: 'status', session_id: s1.session_id });
  assert.equal(s1Status.viewer_agent_id, 'main');
  await apiDed._hooks.get('gateway_stop')[0].handler();

  const apiSelf2 = setupPlugin(t, { pluginConfig: { dataDir, viewerMode: 'self' } });
  const owner3 = apiSelf2._tools.get('echo_owner_session').factory.create(ownerCtx());
  const dup = await call(owner3, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user', human_blindness: 'USER_KNOWN', target_id: 'long-0001' });
  assert.equal(dup.error.code, 'NO_ELIGIBLE_TARGET');
});

test('P1-02 / B03 default singleLocalOwner (omitted, true, false) never writes self-Viewer notes to shared main workspace; second owner also blocks even if selfViewerPrivateWorkspace=true', async (t) => {
  for (const singleLocalOwner of [undefined, true, false]) {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-p102-'));
    const workspaces = {
      main: path.join(baseDir, 'ws-main'),
      'echo-viewer': path.join(baseDir, 'ws-viewer'),
      'echo-monitor': path.join(baseDir, 'ws-monitor'),
      'echo-advisor': path.join(baseDir, 'ws-advisor'),
    };
    for (const ws of Object.values(workspaces)) fs.mkdirSync(ws, { recursive: true });
    t.after(() => fs.rmSync(baseDir, { recursive: true, force: true }));

    const cfg = { dataDir: path.join(baseDir, 'data'), viewerMode: 'self', advisorAgentId: 'echo-advisor' };
    if (singleLocalOwner !== undefined) cfg.singleLocalOwner = singleLocalOwner;
    const api = setupPlugin(t, { pluginConfig: cfg, workspaces, replyForRun: fullRvlReply });

    const ownerA = api._tools.get('echo_owner_session').factory.create(ownerCtx('owner-A'));
    const ownerB = api._tools.get('echo_owner_session').factory.create(ownerCtx('owner-B'));
    const sess = await call(ownerA, { action: 'create', protocol_id: 'rv-lite-core', mode: 'full_training', conductor_mode: 'human_user', language: 'en' });
    assert.equal((await call(ownerB, { action: 'status', session_id: sess.session_id })).error.code, 'FORBIDDEN_SESSION_OWNER');

    await call(ownerA, { action: 'start', session_id: sess.session_id });
    let state = 'BLIND_RUNNING';
    for (let i = 0; i < 10 && state !== 'BLIND_COMPLETE'; i += 1) {
      const step = await call(ownerA, { action: 'run_next', session_id: sess.session_id });
      state = step.status === 'CHECKPOINT_PENDING' ? (await call(ownerA, { action: 'continue', session_id: sess.session_id })).state : step.session.state;
    }
    await call(ownerA, { action: 'reveal', session_id: sess.session_id });
    const pr = await call(ownerA, { action: 'post_reveal', session_id: sess.session_id });
    assert.equal(pr.session.consultation.learning_memory.viewer_workspace_policy.status, 'SHARED_WORKSPACE_BLOCKED');
    assert.deepEqual(walkFiles(workspaces.main), [], `expected 0 files in workspaces.main when singleLocalOwner=${String(singleLocalOwner)}`);
  }

  // Even if selfViewerPrivateWorkspace=true, once a second distinct owner exists in the DB, writes to main are blocked fail-closed.
  const baseDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-p102-two-'));
  const workspaces2 = {
    main: path.join(baseDir2, 'ws-main'),
    'echo-viewer': path.join(baseDir2, 'ws-viewer'),
    'echo-monitor': path.join(baseDir2, 'ws-monitor'),
    'echo-advisor': path.join(baseDir2, 'ws-advisor'),
  };
  for (const ws of Object.values(workspaces2)) fs.mkdirSync(ws, { recursive: true });
  t.after(() => fs.rmSync(baseDir2, { recursive: true, force: true }));

  const api2 = setupPlugin(t, {
    pluginConfig: { dataDir: path.join(baseDir2, 'data'), viewerMode: 'self', selfViewerPrivateWorkspace: true, advisorAgentId: 'echo-advisor' },
    workspaces: workspaces2,
    replyForRun: fullRvlReply,
  });
  const oA = api2._tools.get('echo_owner_session').factory.create(ownerCtx('owner-A'));
  const oB = api2._tools.get('echo_owner_session').factory.create(ownerCtx('owner-B'));
  await call(oB, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
  const sA = await call(oA, { action: 'create', protocol_id: 'rv-lite-core', mode: 'full_training', conductor_mode: 'human_user', language: 'en' });
  await call(oA, { action: 'start', session_id: sA.session_id });
  let st = 'BLIND_RUNNING';
  for (let i = 0; i < 10 && st !== 'BLIND_COMPLETE'; i += 1) {
    const step = await call(oA, { action: 'run_next', session_id: sA.session_id });
    st = step.status === 'CHECKPOINT_PENDING' ? (await call(oA, { action: 'continue', session_id: sA.session_id })).state : step.session.state;
  }
  await call(oA, { action: 'reveal', session_id: sA.session_id });
  const pr2 = await call(oA, { action: 'post_reveal', session_id: sA.session_id });
  assert.equal(pr2.session.consultation.learning_memory.viewer_workspace_policy.status, 'SHARED_WORKSPACE_BLOCKED');
  assert.deepEqual(walkFiles(workspaces2.main), []);
});

test('P1-01 / B04 positive structural isolation blocks empty payload, foreign user/system messages without flags, tools, Vault leak, and model change, while allowing legal prior blind step', async (t) => {
  // 1. Empty payload {} in self mode -> BLIND_ISOLATION_UNVERIFIED, 0 provider sends.
  const apiEmpty = setupPlugin(t, {
    pluginConfig: { viewerMode: 'self' },
    payloadForRun: () => ({}),
  });
  const oEmpty = apiEmpty._tools.get('echo_owner_session').factory.create(ownerCtx());
  const sEmpty = await call(oEmpty, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
  await call(oEmpty, { action: 'start', session_id: sEmpty.session_id });
  assert.equal((await call(oEmpty, { action: 'run_next', session_id: sEmpty.session_id })).error.code, 'BLIND_ISOLATION_UNVERIFIED');
  assert.equal(apiEmpty.providerSends, 0);

  // 2. Foreign user message before ECHO prompt (NO historyIncluded flag!) -> BLIND_ISOLATION_VIOLATION, 0 provider sends.
  const apiForeignUser = setupPlugin(t, {
    pluginConfig: { viewerMode: 'self' },
    payloadForRun: ({ sessionKey, message }) => ({
      sessionKey,
      messages: [
        { role: 'user', content: 'SYNTHETIC_PRIOR_CHAT_SECRET_XYZ_991' },
        { role: 'user', content: message },
      ],
    }),
  });
  const oUser = apiForeignUser._tools.get('echo_owner_session').factory.create(ownerCtx());
  const sUser = await call(oUser, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
  await call(oUser, { action: 'start', session_id: sUser.session_id });
  assert.equal((await call(oUser, { action: 'run_next', session_id: sUser.session_id })).error.code, 'BLIND_ISOLATION_VIOLATION');
  assert.equal(apiForeignUser.providerSends, 0);

  // 3. System message with synthetic memory marker (NO memoryInjected flag!) -> BLIND_ISOLATION_VIOLATION, 0 provider sends.
  const apiSysMem = setupPlugin(t, {
    pluginConfig: { viewerMode: 'self' },
    payloadForRun: ({ sessionKey, message }) => ({
      sessionKey,
      messages: [
        { role: 'system', content: 'SYNTHETIC_MEMORY_MARKER_ABC_772' },
        { role: 'user', content: message },
      ],
    }),
  });
  const oSys = apiSysMem._tools.get('echo_owner_session').factory.create(ownerCtx());
  const sSys = await call(oSys, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
  await call(oSys, { action: 'start', session_id: sSys.session_id });
  assert.equal((await call(oSys, { action: 'run_next', session_id: sSys.session_id })).error.code, 'BLIND_ISOLATION_VIOLATION');
  assert.equal(apiSysMem.providerSends, 0);

  // 4. Positive multi-step run with legal prior blind step prompt + accepted assistant output -> ACCEPTED!
  const sentMessages = [];
  const apiLegalMulti = setupPlugin(t, {
    pluginConfig: { viewerMode: 'self' },
    replyForRun: fullRvlReply,
    payloadForRun({ sessionKey, message }, seq) {
      if (seq === 1) {
        sentMessages.push({ role: 'user', content: message });
        return { sessionKey, messages: [...sentMessages] };
      }
      const msgs = [
        ...sentMessages,
        { role: 'assistant', content: VALID_RVL_PREP },
        { role: 'user', content: message },
      ];
      return { sessionKey, messages: msgs };
    },
  });
  const oMulti = apiLegalMulti._tools.get('echo_owner_session').factory.create(ownerCtx());
  const sMulti = await call(oMulti, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
  await call(oMulti, { action: 'start', session_id: sMulti.session_id });
  assert.equal((await call(oMulti, { action: 'run_next', session_id: sMulti.session_id })).status, 'ACCEPTED');
  assert.equal((await call(oMulti, { action: 'run_next', session_id: sMulti.session_id })).status, 'ACCEPTED');
  assert.equal(apiLegalMulti.providerSends, 2);

  // 5. Active tools attached -> BLIND_ISOLATION_VIOLATION, 0 provider sends.
  const apiTools = setupPlugin(t, {
    pluginConfig: { viewerMode: 'self' },
    payloadForRun: ({ sessionKey, message }) => ({ sessionKey, messages: [{ role: 'user', content: message }], tools: [{ name: 'echo_owner_session' }] }),
  });
  const o1 = apiTools._tools.get('echo_owner_session').factory.create(ownerCtx());
  const s1 = await call(o1, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
  await call(o1, { action: 'start', session_id: s1.session_id });
  assert.equal((await call(o1, { action: 'run_next', session_id: s1.session_id })).error.code, 'BLIND_ISOLATION_VIOLATION');
  assert.equal(apiTools.providerSends, 0);

  // 6. B1.1 regression: top-level system, instructions, or unverified extra context field outside messages -> blocked with 0 sends.
  for (const [field, value, expectedCode] of [
    ['system', 'SYNTHETIC_TOP_LEVEL_SYSTEM_SECRET_441', 'BLIND_ISOLATION_VIOLATION'],
    ['instructions', 'SYNTHETIC_INSTRUCTIONS_SECRET_442', 'BLIND_ISOLATION_VIOLATION'],
    ['systemPrompt', 'SYNTHETIC_SYSTEM_PROMPT_SECRET_443', 'BLIND_ISOLATION_VIOLATION'],
    ['unverifiedExtraContext', 'SYNTHETIC_UNKNOWN_FIELD_444', 'BLIND_ISOLATION_UNVERIFIED'],
  ]) {
    const apiTop = setupPlugin(t, {
      pluginConfig: { viewerMode: 'self' },
      payloadForRun: ({ sessionKey, message }) => ({
        sessionKey,
        [field]: value,
        messages: [{ role: 'user', content: message }],
      }),
    });
    const oTop = apiTop._tools.get('echo_owner_session').factory.create(ownerCtx());
    const sTop = await call(oTop, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
    await call(oTop, { action: 'start', session_id: sTop.session_id });
    assert.equal((await call(oTop, { action: 'run_next', session_id: sTop.session_id })).error.code, expectedCode);
    assert.equal(apiTop.providerSends, 0, `top-level field ${field} must block before provider send`);
  }

  // 7. Mid-session model change -> VIEWER_MODEL_CHANGED.
  const apiModel = setupPlugin(t, {
    pluginConfig: { viewerMode: 'self' },
    modelForRun: (seq) => (seq === 1 ? { provider: 'mock', model: 'main-v1' } : { provider: 'mock', model: 'other-v2' }),
  });
  const o4 = apiModel._tools.get('echo_owner_session').factory.create(ownerCtx());
  const s4 = await call(o4, { action: 'create', protocol_id: 'rv-lite-core', mode: 'manual', conductor_mode: 'human_user' });
  await call(o4, { action: 'start', session_id: s4.session_id });
  assert.equal((await call(o4, { action: 'run_next', session_id: s4.session_id })).status, 'ACCEPTED');
  assert.equal((await call(o4, { action: 'run_next', session_id: s4.session_id })).error.code, 'VIEWER_MODEL_CHANGED');
});
