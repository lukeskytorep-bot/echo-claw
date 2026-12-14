import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createEchoPluginDefinition } from '../src/openclaw/plugin-definition.mjs';
import { EchoOpenClawAdapter, resolveHostRequesterPrincipal } from '../src/openclaw/adapter.mjs';
import { EchoOpenClawStore } from '../src/openclaw/integration-store.mjs';
import { renderViewerPrompt, strictT10SupportVerifier } from '../src/openclaw/prompt-renderer.mjs';
import { validateResponse } from '../src/response-validator.mjs';
import { resolveProtocol } from '../src/protocol-runtime.mjs';
import { searchAdvisorMemory, workspaceNote } from '../src/openclaw/learning-workspace.mjs';

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'echo3-')); }

function viewerReplyFor(message) {
  if (/Step: (rv-lite-extended|rv-lite-core)\.prepare/u.test(message) || /Step: rcp\.prepare/u.test(message) || /Step: telepathy\.t0/u.test(message)) return 'READY';
  if (/steps1-2/u.test(message)) {
    const out=[];
    for(let n=1;n<=6;n+=1) out.push(`[[ECHO:RVL:TOUCH:${n}]]`,`[[ECHO:RVL:ECHO_DOT]] dot${n}`,`[[ECHO:RVL:PRIMITIVE_DESCRIPTOR]] primitive${n}`,`[[ECHO:RVL:ADVANCED_DESCRIPTOR]] advanced${n}`,`[[ECHO:RVL:CONTACT_CATEGORY]] category${n}`,`[[ECHO:RVL:FORMING]] form${n}`);
    for(let n=1;n<=3;n+=1) out.push(`[[ECHO:RVL:VECTOR:${n}]] vector${n}`);
    for(let n=1;n<=3;n+=1) out.push(`[[ECHO:RVL:SKETCH:${n}]] +-${n}-+`);
    return out.join('\n');
  }
  if (/Step: rv-lite-extended\.step3/u.test(message)) return ['[[ECHO:RVL:STEP3]] deeper','[[ECHO:RVL:STEP3:EXHAUSTED]]','[[ECHO:RVL:DEEPEN:MAIN_ASPECT]] mass','[[ECHO:RVL:DEEPEN:MAIN_ACTIVITY]] still','[[ECHO:RVL:DEEPEN:CENTER]] dense','[[ECHO:RVL:DEEPEN:SURROUNDINGS]] open','[[ECHO:RVL:DEEPEN:MAP]] [x]'].join('\n');
  if (/Step: rv-lite-core\.step3/u.test(message)) return '[[ECHO:RVL:STEP3]] deeper\n[[ECHO:RVL:STEP3:EXHAUSTED]]';
  if (/\.step4/u.test(message)) return '[[ECHO:RVL:FUNCTIONAL_SKETCH:1]]\n /\\\n/__\\';
  if (/Step: rcp\.phase1/u.test(message)) {
    const out=[]; for(let n=1;n<=6;n+=1) out.push(`[[ECHO:RCP:TOUCH:${n}]]`,`[[ECHO:ECHO_DOT]] calm${n}`,`[[ECHO:CONTACT_CATEGORY]] structure${n}`,`[[ECHO:PRIMITIVE_DESCRIPTOR]] hard${n}`,`[[ECHO:ADVANCED_DESCRIPTOR]] natural${n}`,`[[ECHO:FORMING]] form${n}`); return out.join('\n');
  }
  if (/Step: rcp\.phase[234]/u.test(message)) return '[[ECHO:RCP:RAPID_CONTACT]] mass\n[[ECHO:RCP:VECTOR_ORBIT]] still\n[[ECHO:RCP:FUNCTIONAL_SKETCH]] [x]';
  if (/Step: rcp\.phase5/u.test(message)) return '[[ECHO:RCP:5.1]] movement\n[[ECHO:RCP:5.2:T1]] before\n[[ECHO:RCP:5.2:T2]] now\n[[ECHO:RCP:5.2:T3]] after\n[[ECHO:RCP:5.3]] anomaly';
  if (/Step: rcp\.phase6/u.test(message)) return '[[ECHO:RCP:6:NO_NEW_SIGNAL]]';
  if (/Step: telepathy\.t1\b/u.test(message)) {
    const out=[]; for(let n=1;n<=3;n+=1) out.push(`[[ECHO:TEL:T1:TOUCH:${n}]]`,`[[ECHO:TEL:ECHO_DOT]] calm`,`[[ECHO:TEL:CONTACT_CATEGORY]] subject`,`[[ECHO:TEL:PRIMITIVE_DESCRIPTOR]] soft`,`[[ECHO:TEL:ADVANCED_DESCRIPTOR]] natural`,`[[ECHO:TEL:FORMING]] calm`); return out.join('\n');
  }
  if (/Step: telepathy\.t2/u.test(message)) return '[[ECHO:TEL:T2:RAPID_CONTACT]] still\n[[ECHO:TEL:T2:VECTOR_ORBIT]] still\n[[ECHO:TEL:T2:FUNCTIONAL_SKETCH]] [x]';
  for (let n=3;n<=6;n+=1) if (new RegExp(`Step: telepathy\\.t${n}\\b`,'u').test(message)) return `[[ECHO:TEL:T${n}:RAW]] ${n===3?'quiet':'calm'}`;
  if (/Step: telepathy\.t7/u.test(message)) return Array.from({length:6},(_,i)=>`[[ECHO:TEL:T7:Q${i+1}]] calm`).join('\n');
  if (/Step: telepathy\.t8/u.test(message)) return '[[ECHO:TEL:T8A]] calm\n[[ECHO:TEL:T8B]] calm';
  if (/Step: telepathy\.t9/u.test(message)) {
    const markers=[...message.matchAll(/\[\[ECHO:TEL:T9:Q(\d+):RAW\]\]/gu)].map((m)=>Number(m[1]));
    return [...new Set(markers)].map((n)=>`[[ECHO:TEL:T9:Q${n}:RAW]] calm`).join('\n');
  }
  if (/Step: telepathy\.t10/u.test(message)) return 'calm. [SRC:T1]\nstill. [SRC:T2]\nquiet. [SRC:T3]';
  return 'READY';
}
function makeMockApi({ dataDir=tmp(), singleLocalOwner, retryFirstRun=false, doubleSuccessFirstRun=false, skipModelHooks=false, mismatchedEndCallId=false, pendingRuns=false, viewerReply=(message) => viewerReplyFor(message) }={}) {
  const tools=[]; const hooks=new Map(); const runs=new Map(); const generations=new Map(); const runCalls=[]; let runSeq=0; let providerSends=0;
  const api={
    registrationMode:'full',
    pluginConfig:{ dataDir, ...(singleLocalOwner === undefined ? {} : { singleLocalOwner }), ownerAgentId:'main', monitorAgentId:'echo-monitor', viewerAgentId:'echo-viewer' },
    logger:{ info() {}, warn() {}, error() {} },
    registerTool(desc,opts){ tools.push({desc,opts}); },
    on(name,handler,opts){ if(!hooks.has(name)) hooks.set(name,[]); hooks.get(name).push({handler,opts}); },
    runtime:{
      capabilities:['test-runtime'],
      system:{
        async captureSessionGeneration({agentId,sessionKey}) { const g=generations.get(sessionKey); return g ? {agentId,sessionKey,...g} : undefined; },
      },
      subagent:{
        async run(opts) {
          runCalls.push(opts); const runId=`run-${++runSeq}`; if(!generations.has(opts.sessionKey)) generations.set(opts.sessionKey,{sessionId:`host-${runSeq}`,lifecycleRevision:1});
          const hookCtx={agentId:'echo-viewer',sessionKey:opts.sessionKey,sessionId:generations.get(opts.sessionKey).sessionId,runId,modelProviderId:'openai',modelId:'mock-model'};
          const invoke=async(name,event)=>{ for(const h of hooks.get(name)??[]) await h.handler(event,hookCtx); };
          if(!skipModelHooks){
            if(retryFirstRun && runSeq===1){
              await invoke('before_model_request',{payload:{messages:[opts.message],attempt:1}}); providerSends+=1;
              await invoke('model_call_started',{runId,callId:`${runId}-c1`,provider:'openai',model:'mock-model'});
              await invoke('model_call_ended',{runId,callId:`${runId}-c1`,outcome:'error'});
              await invoke('before_model_request',{payload:{messages:[opts.message],attempt:2}}); providerSends+=1;
              await invoke('model_call_started',{runId,callId:`${runId}-c2`,provider:'openai',model:'mock-model'});
              await invoke('model_call_ended',{runId,callId:`${runId}-c2`,outcome:'ok',upstreamRequestIdHash:'hash-2'});
            } else if(doubleSuccessFirstRun && runSeq===1){
              await invoke('before_model_request',{payload:{messages:[opts.message],attempt:1}}); providerSends+=1;
              await invoke('model_call_started',{runId,callId:`${runId}-c1`,provider:'openai',model:'mock-model'});
              await invoke('model_call_ended',{runId,callId:`${runId}-c1`,outcome:'ok',upstreamRequestIdHash:'hash-1'});
              // A second provider request after a completed call must fail closed under ECHO-2 T65.
              await invoke('before_model_request',{payload:{messages:[opts.message],attempt:2}}); providerSends+=1;
            } else {
              await invoke('before_model_request',{payload:{messages:[opts.message]}}); providerSends+=1;
              await invoke('model_call_started',{runId,callId:`${runId}-c1`,provider:'openai',model:'mock-model'});
              await invoke('model_call_ended',{runId,callId:mismatchedEndCallId ? `${runId}-unrelated` : `${runId}-c1`,outcome:'ok',upstreamRequestIdHash:`hash-${runSeq}`});
            }
          } else providerSends+=1;
          runs.set(runId,pendingRuns ? {status:'pending'} : {status:'ok',terminalReply:{text:viewerReply(opts.message, runSeq)}});
          return {runId,sessionKey:opts.sessionKey};
        },
        async waitForRun({runId}) { return runs.get(runId) ?? {status:'error',error:'missing run'}; },
        async getSessionMessages(){ return {messages:[]}; },
        async deleteSession(){},
      },
    },
    _tools:tools,_hooks:hooks,_runs:runs,_generations:generations,_runCalls:runCalls,
    get providerSends(){return providerSends;},
  };
  return api;
}

function register(api){ const def=createEchoPluginDefinition(); def.register(api); return def; }
function toolFor(api,name,ctx){ const r=api._tools.find((x)=>(x.opts?.name??x.opts?.names?.[0])===name); assert.ok(r,`missing ${name}`); return r.desc.create(ctx); }
function ownerCtx(principal='user-A', extra={}){ return {senderIsOwner:true,requesterSenderId:principal,agentId:'main',sessionKey:`agent:echo-monitor:${principal}`,sessionId:`chat-${principal}`,runId:'parent-run',assertInvocationCurrent(){ extra.assertCount && (extra.assertCount.value+=1); }}; }
function monitorCtx(principal='user-A', agentId='echo-monitor'){ return {senderIsOwner:false,requesterSenderId:principal,agentId,sessionKey:`agent:${agentId}:${principal}`,sessionId:`chat-${principal}`,runId:'parent-run',assertInvocationCurrent(){}}; }
async function call(tool,params){ const r=await tool.execute('tc-1',params); return r.details; }

function createParams(overrides={}){ return { action:'create', protocol_id:'rv-lite-extended', protocol_version:'1.1.0', conductor_mode:'human_user', tasking_mode:'neutral_code', mode:'manual', language:'pl', human_blindness:'BLIND', viewer_blindness:'BLIND', target_exposure_class:'public', ...overrides }; }

// Static and authority surface
test('E3-T01 plugin declares exactly owner and monitor tools',()=>{ const m=JSON.parse(fs.readFileSync(new URL('../openclaw.plugin.json',import.meta.url))); assert.deepEqual(m.contracts.tools.sort(),['echo_monitor_session','echo_owner_session']); });
test('E3-T02 owner tool unavailable without host owner proof',()=>{ const api=makeMockApi(); register(api); assert.equal(toolFor(api,'echo_owner_session',monitorCtx()),null); });
test('E3-T03 monitor tool unavailable to unconfigured agent',()=>{ const api=makeMockApi(); register(api); assert.equal(toolFor(api,'echo_monitor_session',monitorCtx('user-A','other-agent')),null); });
test('E3-T04 model parameters contain no authority identity fields',()=>{ const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const keys=Object.keys(t.parameters.properties); for(const k of ['caller_role','principalId','requesterPrincipalId','agentId','viewerSessionId','senderIsOwner','transportAttemptId']) assert.equal(keys.includes(k),false,k); });

test('E3-T05 created session is owner-bound and target identity redacted',async()=>{ const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx('user-A')); const s=await call(t,createParams()); assert.equal(s.state,'VIEWER_READY'); assert.equal(s.target_id,null); assert.equal('owner_principal_id' in s,false); });
test('E3-T06 blind Viewer prompt contains no target identity/content',async()=>{ const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); await call(t,{action:'run_next',session_id:s.session_id}); const prompt=api._runCalls[0].message; assert.equal(/target_\d+|long-\d+|location-\d+|activity-\d+/iu.test(prompt),false); assert.equal(prompt.includes('TARGET_RESERVED'),false); });
test('E3-T07 every normal Viewer provider request gets durable transport proof and accepted response',async()=>{ const dir=tmp(); const api=makeMockApi({dataDir:dir}); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); const r=await call(t,{action:'run_next',session_id:s.session_id}); assert.equal(r.status,'ACCEPTED'); assert.equal(api.providerSends,1); });
test('a rejected Viewer format receives a fixed hint only on retry of the same step', async () => {
  const unrelatedText = 'Do not echo this rejected response';
  const api = makeMockApi({
    viewerReply: (message, run) => (run === 2 ? unrelatedText + '\n```text\n' : '') + viewerReplyFor(message),
  });
  register(api);
  const tool = toolFor(api, 'echo_owner_session', ownerCtx());
  const { session_id } = await call(tool, createParams());
  await call(tool, { action: 'start', session_id });

  assert.equal((await call(tool, { action: 'run_next', session_id })).status, 'ACCEPTED');
  const rejection = await call(tool, { action: 'run_next', session_id });
  assert.equal(rejection.status, 'REJECTED');
  assert.deepEqual(rejection.formatIssue, { code: 'TEXT_BEFORE_MARKER', expected: 'RVL:TOUCH:1' });
  assert.equal(api.providerSends, 2);

  const reopened = new EchoOpenClawAdapter({ api, config: api.pluginConfig });
  try {
    const saved = reopened.core.getLastRejectedAttemptForCurrentStep(reopened.coreContext('user-A'), session_id);
    assert.deepEqual(saved.formatIssue, rejection.formatIssue);
  } finally {
    reopened.close();
  }
  assert.doesNotMatch(api._runCalls[1].message, /FORMAT RETRY/u);

  assert.equal((await call(tool, { action: 'run_next', session_id })).status, 'ACCEPTED');
  assert.match(api._runCalls[2].message, /FORMAT RETRY.*\nText appeared before the first marker\. Start directly with \[\[ECHO:RVL:TOUCH:1\]\]/u);
  assert.ok(!api._runCalls[2].message.includes(unrelatedText));
  assert.equal((await call(tool, { action: 'continue', session_id })).checkpoint_pending, false);
  assert.equal((await call(tool, { action: 'run_next', session_id })).status, 'ACCEPTED');
  assert.equal(api.providerSends, 4);
  assert.doesNotMatch(api._runCalls[3].message, /FORMAT RETRY/u);
});

test('format guidance does not bypass the Viewer attempt limit', async () => {
  const api = makeMockApi({
    viewerReply: (message, run) => (run > 1 ? 'Unexpected introduction\n' : '') + viewerReplyFor(message),
  });
  register(api);
  const tool = toolFor(api, 'echo_owner_session', ownerCtx());
  const { session_id } = await call(tool, createParams());
  await call(tool, { action: 'start', session_id });
  assert.equal((await call(tool, { action: 'run_next', session_id })).status, 'ACCEPTED');
  assert.equal((await call(tool, { action: 'run_next', session_id })).status, 'REJECTED');
  assert.equal((await call(tool, { action: 'run_next', session_id })).status, 'REJECTED');
  assert.equal((await call(tool, { action: 'run_next', session_id })).error.code, 'LOGICAL_ATTEMPT_LIMIT');
  assert.equal(api.providerSends, 3);
});

test('format diagnostics name the expected marker without echoing unknown marker text', () => {
  const valid = '[[ECHO:RCP:RAPID_CONTACT]] mass\n[[ECHO:RCP:VECTOR_ORBIT]] still\n[[ECHO:RCP:FUNCTIONAL_SKETCH]] [x]';
  const validate = (text) => validateResponse('rcp.phase2to4.v1', text);
  const known = validate(valid.replace('RCP:VECTOR_ORBIT', 'RCP:FUNCTIONAL_SKETCH'));
  assert.deepEqual(known.formatIssue, {
    code: 'MARKER_SEQUENCE', position: 2, expected: 'RCP:VECTOR_ORBIT', actual: 'RCP:FUNCTIONAL_SKETCH', missing: false,
  });
  const unknown = validate(valid.replace('RCP:VECTOR_ORBIT', 'DO NOT REPEAT THIS'));
  assert.deepEqual(unknown.formatIssue, {
    code: 'MARKER_SEQUENCE', position: 2, expected: 'RCP:VECTOR_ORBIT', actual: null, missing: false,
  });
  const empty = validate(valid.replace('still', ''));
  assert.deepEqual(empty.formatIssue, { code: 'EMPTY_PAYLOAD', expected: 'RCP:VECTOR_ORBIT' });
  const oldValidation = { errors: ['marker sequence mismatch'] };
  const render = (previousValidation) => renderViewerPrompt({
    session: { protocol_id: 'rcp', protocol_version: '1.5a', current_step_id: 'rcp.phase2', language: 'pl' },
    tasking: { tasking_mode: 'no_code' },
    previousValidation,
  });
  assert.match(render(known), /Found \[\[ECHO:RCP:FUNCTIONAL_SKETCH\]\] at position 2\. Put \[\[ECHO:RCP:VECTOR_ORBIT\]\]/u);
  assert.doesNotMatch(render(unknown), /DO NOT REPEAT THIS/u);
  assert.match(render(empty), /\[\[ECHO:RCP:VECTOR_ORBIT\]\] is missing its payload/u);
  assert.match(render(oldValidation), /Use the exact required markers in order/u);
  assert.equal(validate(valid).formatIssue, undefined);
});

test('audit diagnostics name the empty RCP move and first misnumbered RV Lite sketch', () => {
  const phase5 = [
    '[[ECHO:RCP:5.1]] movement', '[[ECHO:RCP:5.2:T1]] before', '[[ECHO:RCP:5.2:T2]] now',
    '[[ECHO:RCP:5.2:T3]] after', '[[ECHO:RCP:5.3]] anomaly',
    '[[ECHO:RCP:5.4:MOVE:1]] forward', '[[ECHO:RCP:5.4:MOVE:2]]',
  ].join('\n');
  const move = validateResponse('rcp.phase5.v1', phase5);
  assert.equal(move.ok, false);
  assert.deepEqual(move.formatIssue, { code: 'EMPTY_PAYLOAD', expected: 'RCP:5.4:MOVE:2' });
  assert.match(renderViewerPrompt({
    session: { protocol_id: 'rcp', protocol_version: '1.5a', current_step_id: 'rcp.phase5' },
    tasking: { tasking_mode: 'no_code' },
    previousValidation: move,
  }), /\[\[ECHO:RCP:5.4:MOVE:2\]\] is missing its payload/u);

  const sketch = validateResponse('rv-lite.step4.v1', '[[ECHO:RVL:FUNCTIONAL_SKETCH:2]] [x]\n[[ECHO:WRONG]] [y]');
  assert.equal(sketch.ok, false);
  assert.deepEqual(sketch.formatIssue, { code: 'MARKER_SEQUENCE', position: 1, expected: 'RVL:FUNCTIONAL_SKETCH:1' });
});

test('owner-facing prompt fallback still stops simulation when identity hides the tool', () => {
  const api = makeMockApi();
  register(api);
  assert.equal(toolFor(api, 'echo_owner_session', { agentId: 'main', senderIsOwner: true }), null);
  const [hook] = api._hooks.get('before_prompt_build');
  assert.match(hook.handler({}, { agentId: 'main' }).appendSystemContext, /stop and report the blocker/u);
  assert.match(hook.handler({}, { agentId: 'echo-monitor' }).appendSystemContext, /Never simulate/u);
  assert.equal(hook.handler({}, { agentId: 'echo-viewer' }), undefined);
  assert.equal(hook.handler({}, { agentId: 'unrelated' }), undefined);
});

test('E5-1 keeps ordinary sessions available and requires a separate Advisor for full training', async () => {
  for (const advisorAgentId of [undefined, 'echo-advisor']) {
    const api = makeMockApi();
    if (advisorAgentId) api.pluginConfig.advisorAgentId = advisorAgentId;
    register(api);
    const owner = toolFor(api, 'echo_owner_session', ownerCtx());
    const monitor = toolFor(api, 'echo_monitor_session', monitorCtx('A'));
    const setup = await call(owner, { action: 'training_setup' });
    assert.equal(setup.advisor_agent_id, advisorAgentId ?? null);
    assert.equal(setup.full_training_available, Boolean(advisorAgentId));
    assert.equal((await call(monitor, { action: 'training_setup' })).error.code, 'FORBIDDEN');
    const training = await call(owner, createParams({ mode: 'full_training' }));
    if (advisorAgentId) assert.equal(training.consultation.status, 'AWAITING_REVEAL');
    else assert.equal(training.error.code, 'ADVISOR_REQUIRED');
    assert.equal(api._runCalls.length, 0);
    const session = await call(owner, createParams());
    assert.ok(session.session_id);
    if (advisorAgentId) {
      const advisor = { ...ownerCtx(), agentId: advisorAgentId };
      assert.equal(toolFor(api, 'echo_owner_session', advisor), null);
      assert.equal(toolFor(api, 'echo_monitor_session', advisor), null);
      const hook = api._hooks.get('before_prompt_build')[0].handler;
      assert.match(hook({}, advisor).appendSystemContext, /independent mentor/u);
      assert.match(hook({}, advisor).appendSystemContext, /echo-advisor-library\/INDEX\.md/u);
      const monitorPrompt = hook({}, { agentId: 'echo-monitor' }).appendSystemContext;
      assert.match(monitorPrompt, /monitor_reference/u);
      assert.doesNotMatch(monitorPrompt, /echo-advisor-library|Devils Tower|Harvey|Harness|CC BY|https?:/u);
      assert.doesNotMatch(hook({}, { agentId: 'main' }).appendSystemContext, /echo-advisor-library/u);
      assert.equal(hook({}, { agentId: 'echo-viewer' }), undefined);
    }
  }
});

test('Monitor reads either full English reference through its own tool', async () => {
  const api = makeMockApi();
  api.pluginConfig.advisorAgentId = 'echo-advisor';
  register(api);
  const monitor = toolFor(api, 'echo_monitor_session', monitorCtx());
  const owner = toolFor(api, 'echo_owner_session', ownerCtx());
  assert.equal(toolFor(api, 'echo_monitor_session', monitorCtx('A', 'echo-advisor')), null);
  const denied = await call(owner, { action: 'monitor_reference' });
  assert.equal(denied.error.code, 'MONITOR_CONTEXT_REQUIRED');
  for (const [protocol_id, variant] of [['rcp', 'RV'], ['telepathy', 'TELEPATHY']]) {
    const file = `MONITOR-${variant}.txt`;
    const response = await call(monitor, { action: 'monitor_reference', protocol_id, language: 'pl' });
    assert.equal(response.file, file);
    assert.equal(response.language, 'en');
    assert.equal(response.text, fs.readFileSync(new URL(`../agents/monitor/${file}`, import.meta.url), 'utf8'));
    assert.match(response.text, /CONTINUE_PROTOCOL/u);
    assert.match(response.descriptor_guide, /Ground or surface[\s\S]*Noise or background/u);
  }
  const session = await call(owner, createParams({ protocol_id: 'telepathy', protocol_version: '1.1', conductor_mode: 'ai_monitor' }));
  const status = { action: 'status', session_id: session.session_id };
  const ref = { ...status, action: 'monitor_reference', protocol_id: 'rcp' };
  const foreignMonitor = toolFor(api, 'echo_monitor_session', monitorCtx('other-user'));
  assert.equal((await call(foreignMonitor, ref)).error.code, 'FORBIDDEN_SESSION_OWNER');
  assert.equal((await call(monitor, status)).monitor_guidance.reference.file, 'MONITOR-TELEPATHY.txt');
  assert.equal((await call(monitor, ref)).file, 'MONITOR-TELEPATHY.txt');
  assert.equal((await call(monitor, status)).monitor_guidance, undefined);
  const resumedMonitor = toolFor(api, 'echo_monitor_session', { ...monitorCtx(), sessionId: 'new-host-context' });
  assert.equal((await call(resumedMonitor, status)).monitor_guidance.reference.file, 'MONITOR-TELEPATHY.txt');
  assert.equal((await call(owner, status)).monitor_guidance, undefined);
  assert.equal(api._runCalls.length, 0);
});

test('each session tool exposes three lines of OpenClaw prompt guidance for its own role', () => {
  const api = makeMockApi();
  register(api);
  for (const { opts } of api._tools) {
    const lines = opts.promptGuidance.split('\n');
    assert.equal(lines.length, 3);
    assert.ok(lines[0].includes(opts.name));
    assert.match(lines[1], /stop and report the blocker/u);
    assert.match(lines[2], /openclaw echo-claw doctor/u);
  }
});

test('E3-T08 provider retry creates a second physical receipt without losing logical attempt',async()=>{ const api=makeMockApi({retryFirstRun:true}); const def=register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); const r=await call(t,{action:'run_next',session_id:s.session_id}); assert.equal(r.status,'ACCEPTED'); assert.equal(api.providerSends,2); });
test('E3-T09 pre-dispatch receipt failure blocks simulated provider send',async()=>{ const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); const adapterHook=api._hooks.get('before_model_request')[0]; const original=adapterHook.handler; adapterHook.handler=async()=>{ throw Object.assign(new Error('disk fail'),{code:'WRITE_FAIL'}); }; const r=await call(t,{action:'run_next',session_id:s.session_id}); assert.equal(r.ok,false); assert.equal(r.error.code,'WRITE_FAIL'); assert.equal(api.providerSends,0); adapterHook.handler=original; });
test('E3-T10 Viewer subagent is always launched with tools disabled',async()=>{ const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); await call(t,{action:'run_next',session_id:s.session_id}); assert.equal(api._runCalls[0].disableTools,true); assert.equal(api._runCalls[0].promptMode,'minimal'); assert.equal(api._runCalls[0].deliver,false); });
test('E3-T11 multiple Viewer steps reuse one persistent sessionKey',async()=>{ const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); await call(t,{action:'run_next',session_id:s.session_id}); await call(t,{action:'run_next',session_id:s.session_id}); assert.equal(api._runCalls.length,2); assert.equal(api._runCalls[0].sessionKey,api._runCalls[1].sessionKey); });
test('E3-T12 Viewer generation reset transitions core to RECOVERING before another provider send',async()=>{ const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); await call(t,{action:'run_next',session_id:s.session_id}); const key=api._runCalls[0].sessionKey; const g=api._generations.get(key); api._generations.set(key,{sessionId:'replacement',lifecycleRevision:g.lifecycleRevision+1}); const sends=api.providerSends; const r=await call(t,{action:'run_next',session_id:s.session_id}); assert.equal(r.status,'RECOVERING'); assert.equal(r.session.state,'RECOVERING'); assert.equal(api.providerSends,sends); });
test('E3-T13 owner B cannot read or control owner A session',async()=>{ const api=makeMockApi(); register(api); const a=toolFor(api,'echo_owner_session',ownerCtx('A')); const b=toolFor(api,'echo_owner_session',ownerCtx('B')); const s=await call(a,createParams()); const r=await call(b,{action:'status',session_id:s.session_id}); assert.equal(r.ok,false); assert.equal(r.error.code,'FORBIDDEN_SESSION_OWNER'); });
test('E3-T14 Monitor B cannot read owner A AI-monitor session',async()=>{ const api=makeMockApi(); register(api); const owner=toolFor(api,'echo_owner_session',ownerCtx('A')); const s=await call(owner,createParams({conductor_mode:'ai_monitor'})); const monB=toolFor(api,'echo_monitor_session',monitorCtx('B')); const r=await call(monB,{action:'status',session_id:s.session_id}); assert.equal(r.ok,false); assert.equal(r.error.code,'FORBIDDEN_SESSION_OWNER'); });
test('E3-T15 Monitor cannot conduct human_user session',async()=>{ const api=makeMockApi(); register(api); const owner=toolFor(api,'echo_owner_session',ownerCtx('A')); const s=await call(owner,createParams()); const mon=toolFor(api,'echo_monitor_session',monitorCtx('A')); const r=await call(mon,{action:'start',session_id:s.session_id}); assert.equal(r.ok,false); assert.equal(r.error.code,'WRONG_CONDUCTOR'); });
test('E3-T16 Owner cannot substitute for AI Monitor conductor decision',async()=>{ const api=makeMockApi(); register(api); const owner=toolFor(api,'echo_owner_session',ownerCtx('A')); const s=await call(owner,createParams({conductor_mode:'ai_monitor'})); const r=await call(owner,{action:'start',session_id:s.session_id}); assert.equal(r.ok,false); assert.equal(r.error.code,'WRONG_CONDUCTOR'); });
test('E3-T17 no_code prompt contains approved start and no code placeholder/remnant',()=>{ const p=resolveProtocol('rv-lite-extended','1.1.0'); const session={protocol_id:p.id,protocol_version:p.version,current_step_id:'rv-lite-extended.steps1-2',language:'pl'}; const text=renderViewerPrompt({session,tasking:{tasking_mode:'no_code',neutral_code:null}}); assert.match(text,/Cel został wybrany\. Rozpocznij sesję/u); assert.equal(/SESSION_CODE|kod celu|otrzymasz kod/iu.test(text),false); });
test('E3-T18 uncontrolled provider request on bound Viewer session is blocked',async()=>{ const api=makeMockApi(); const def=register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); const key=`agent:echo-viewer:subagent:echo-${s.session_id}`; const hook=api._hooks.get('before_model_request')[0].handler; await assert.rejects(()=>hook({payload:{}},{agentId:'echo-viewer',sessionKey:key,runId:'rogue',modelProviderId:'openai',modelId:'x'}),/no active logical attempt/); });
test('E3-T19 missing OpenClaw model hook coverage fails closed into RECOVERING',async()=>{ const api=makeMockApi({skipModelHooks:true}); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); const r=await call(t,{action:'run_next',session_id:s.session_id}); assert.equal(r.status,'RECOVERING'); assert.equal(r.reason,'MISSING_PHYSICAL_TRANSPORT_PROOF'); });
test('E3-T20 host invocation assertion is exercised across run launch and terminal commit',async()=>{ const c={value:0}; const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx('A',{assertCount:c})); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); await call(t,{action:'run_next',session_id:s.session_id}); assert.ok(c.value>=4); });
test('E3-T21 Viewer session key contains ECHO session id but no target metadata',async()=>{ const api=makeMockApi(); register(api); const t=toolFor(api,'echo_owner_session',ownerCtx()); const s=await call(t,createParams()); await call(t,{action:'start',session_id:s.session_id}); await call(t,{action:'run_next',session_id:s.session_id}); const key=api._runCalls[0].sessionKey; assert.ok(key.includes(s.session_id)); assert.equal(/long|location|activity|telepathic|target_/iu.test(key),false); });
test('E3-T22 manifest requests conversation read and both tool contracts',()=>{ const m=JSON.parse(fs.readFileSync(new URL('../openclaw.plugin.json',import.meta.url))); assert.deepEqual(m.contracts.conversationAccess,['read']); assert.deepEqual(new Set(m.contracts.tools),new Set(['echo_owner_session','echo_monitor_session'])); });
test('E3-T23 OpenClaw config example explicitly enables final model-request gate',()=>{ const text=fs.readFileSync(new URL('../docs/openclaw/openclaw.config.example.json5',import.meta.url),'utf8'); assert.match(text,/allowModelRequest:\s*true/u); assert.match(text,/allowConversationAccess:\s*true/u); assert.match(text,/allowPromptModification:\s*true/u); });
test('E3-T24 integration store persists generation and active binding across reopen',async()=>{ const dir=tmp(); const core=path.join(dir,'core.sqlite'), integ=path.join(dir,'int.sqlite'); const api=makeMockApi({dataDir:dir}); const a=new EchoOpenClawAdapter({api,coreDbPath:core,integrationDbPath:integ}); const ctx=a.ownerContext(ownerCtx('A')); const s=a.prepareSession(ctx,createParams()); const b=a.store.getBinding(s.session_id); a.store.setGeneration(s.session_id,{hostSessionId:'h',lifecycleRevision:7}); a.close(); const a2=new EchoOpenClawAdapter({api,coreDbPath:core,integrationDbPath:integ}); const b2=a2.store.getBinding(s.session_id); assert.equal(b2.host_session_id,'h'); assert.equal(b2.lifecycle_revision,7); a2.close(); });

test('E3-T25 a second provider request after a COMPLETED transport fails closed',async()=>{
  const api=makeMockApi({doubleSuccessFirstRun:true});
  register(api);
  const t=toolFor(api,'echo_owner_session',ownerCtx());
  const s=await call(t,createParams());
  await call(t,{action:'start',session_id:s.session_id});
  const r=await call(t,{action:'run_next',session_id:s.session_id});
  assert.equal(r.ok,false);
  assert.equal(r.error.code,'PHYSICAL_TRANSPORT_ALREADY_COMPLETED');
  assert.equal(api.providerSends,1);
});

test('E3-T26 active logical attempt and run id persist across integration-store reopen',()=>{
  const dir=tmp(); const core=path.join(dir,'core.sqlite'), integ=path.join(dir,'int.sqlite');
  const api=makeMockApi({dataDir:dir});
  const a=new EchoOpenClawAdapter({api,coreDbPath:core,integrationDbPath:integ});
  const ctx=a.ownerContext(ownerCtx('A'));
  const s=a.prepareSession(ctx,createParams());
  a.store.setActiveAttempt(s.session_id,{attemptId:'attempt-persist',stepInstanceId:'step-persist'});
  a.store.setRunId(s.session_id,'run-persist');
  a.close();
  const a2=new EchoOpenClawAdapter({api,coreDbPath:core,integrationDbPath:integ});
  const b=a2.store.getBinding(s.session_id);
  assert.equal(b.current_attempt_id,'attempt-persist');
  assert.equal(b.current_step_instance_id,'step-persist');
  assert.equal(b.current_run_id,'run-persist');
  a2.close();
});

test('E3-T27 ECHO-3 package pins the audited OpenClaw compatibility range',()=>{
  const pkg=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url)));
  assert.equal(pkg.peerDependencies.openclaw,'>=2026.12.1 <2026.12.2');
  assert.equal(pkg.openclaw.compat.minGatewayVersion,'2026.12.1');
  assert.equal(pkg.openclaw.build.openclawVersion,'2026.12.1');
});

test('E3-T28 owner-authority tool is unavailable inside the AI Monitor agent even for an owner-originated turn',()=>{
  const api=makeMockApi(); register(api);
  const monitorTurnFromOwner={...ownerCtx('A'),agentId:'echo-monitor',sessionKey:'agent:echo-monitor:A'};
  assert.equal(toolFor(api,'echo_owner_session',monitorTurnFromOwner),null);
  assert.ok(toolFor(api,'echo_monitor_session',monitorCtx('A')));
});


test('E3-FIX-A1 Monitor cannot run_next or collect a human_user session after access check', async()=>{
  const api=makeMockApi({pendingRuns:true}); register(api);
  const owner=toolFor(api,'echo_owner_session',ownerCtx('A'));
  const mon=toolFor(api,'echo_monitor_session',monitorCtx('A'));
  const s=await call(owner,createParams()); await call(owner,{action:'start',session_id:s.session_id});
  const m1=await call(mon,{action:'run_next',session_id:s.session_id}); assert.equal(m1.ok,false); assert.equal(m1.error.code,'WRONG_CONDUCTOR');
  const r=await call(owner,{action:'run_next',session_id:s.session_id}); assert.equal(r.status,'RUNNING');
  const m2=await call(mon,{action:'collect',session_id:s.session_id}); assert.equal(m2.ok,false); assert.equal(m2.error.code,'WRONG_CONDUCTOR');
});

test('E3-FIX-A2 unknown model callId never completes another physical transport', async()=>{
  const api=makeMockApi({mismatchedEndCallId:true}); register(api);
  const owner=toolFor(api,'echo_owner_session',ownerCtx('A'));
  const s=await call(owner,createParams()); await call(owner,{action:'start',session_id:s.session_id});
  const r=await call(owner,{action:'run_next',session_id:s.session_id});
  assert.equal(r.status,'RECOVERING');
  assert.equal(r.session.state,'RECOVERING');
});

test('E3-FIX-A3 T10 support verifier rejects appended novel information',()=>{
  assert.equal(strictT10SupportVerifier('The subject is calm and happy but holds a weapon.','The subject is calm and happy.'),'UNSUPPORTED');
  assert.equal(strictT10SupportVerifier('The subject is calm and happy.','The subject is calm and happy.'),'SUPPORTED');
});

test('E3-FIX-A4 recovery Resume rotates Viewer session and replays accepted blind outputs', async()=>{
  const api=makeMockApi(); register(api);
  const owner=toolFor(api,'echo_owner_session',ownerCtx('A'));
  const s=await call(owner,createParams()); await call(owner,{action:'start',session_id:s.session_id});
  await call(owner,{action:'run_next',session_id:s.session_id});
  const oldKey=api._runCalls[0].sessionKey; const g=api._generations.get(oldKey);
  api._generations.set(oldKey,{sessionId:'replacement',lifecycleRevision:g.lifecycleRevision+1});
  const lost=await call(owner,{action:'run_next',session_id:s.session_id}); assert.equal(lost.status,'RECOVERING');
  const resumed=await call(owner,{action:'resume',session_id:s.session_id}); assert.equal(resumed.state,'BLIND_RUNNING');
  const sends=api.providerSends;
  const next=await call(owner,{action:'run_next',session_id:s.session_id}); assert.equal(next.status,'ACCEPTED'); assert.equal(api.providerSends,sends+1);
  const newCall=api._runCalls.at(-1); assert.notEqual(newCall.sessionKey,oldKey); assert.match(newCall.sessionKey,/recovery-1/u); assert.match(newCall.message,/RECOVERY CONTEXT/u); assert.match(newCall.message,/READY/u);
});

test('E3-FIX-A5 Telepathy T9 questions and adjunct probes are exposed only through trusted neutrality verification', async()=>{
  const api=makeMockApi(); register(api); const owner=toolFor(api,'echo_owner_session',ownerCtx('A'));
  const s=await call(owner,createParams({protocol_id:'telepathy',protocol_version:'1.1'})); await call(owner,{action:'start',session_id:s.session_id});
  // Reach T2 checkpoint, freeze a generic neutral adjunct, then continue.
  await call(owner,{action:'run_next',session_id:s.session_id}); await call(owner,{action:'run_next',session_id:s.session_id}); await call(owner,{action:'run_next',session_id:s.session_id});
  let st=await call(owner,{action:'status',session_id:s.session_id}); assert.equal(st.current_step_id,'telepathy.t2'); assert.equal(st.checkpoint_pending,true);
  const adj=await call(owner,{action:'freeze_adjunct',session_id:s.session_id,instruction:'Explore the subject surroundings and movement'}); assert.equal(adj.neutrality_status,'NEUTRAL');
  const blocked=await call(owner,{action:'freeze_adjunct',session_id:s.session_id,instruction:'Ask whether the subject is holding a weapon'}); assert.equal(blocked.ok,false); assert.equal(blocked.error.code,'ADJUNCT_NOT_NEUTRAL');
  await call(owner,{action:'continue',session_id:s.session_id}); await call(owner,{action:'run_next',session_id:s.session_id}); assert.match(api._runCalls.at(-1).message,/FROZEN NEUTRAL ADJUNCT PROBES/u);
  // Move to T8 checkpoint.
  for (;;) {
    st=await call(owner,{action:'status',session_id:s.session_id});
    if (st.current_step_id==='telepathy.t8' && st.checkpoint_pending) break;
    if (st.checkpoint_pending) await call(owner,{action:'continue',session_id:s.session_id}); else await call(owner,{action:'run_next',session_id:s.session_id});
  }
  const q=await call(owner,{action:'freeze_t9',session_id:s.session_id,questions:['What is the subject feeling','Describe the subject state']}); assert.equal(q.count,2);
  await call(owner,{action:'continue',session_id:s.session_id}); const t9=await call(owner,{action:'run_next',session_id:s.session_id}); assert.equal(t9.status,'ACCEPTED'); assert.match(api._runCalls.at(-1).message,/Frozen neutral tasking questions/u);
});

test('E3-FIX-A6 first-run data directory is created before either SQLite database and tilde is expanded',()=>{
  const leaf=`.echo-claw-e3-${Date.now()}-${Math.random().toString(16).slice(2)}`; const configured=`~/${leaf}`;
  const api=makeMockApi(); api.pluginConfig={...api.pluginConfig,dataDir:configured};
  const a=new EchoOpenClawAdapter({api,config:api.pluginConfig});
  const expected=path.join(os.homedir(),leaf); assert.equal(a.config.dataDir,expected); assert.equal(fs.existsSync(expected),true); assert.equal(a.core.db.path,path.join(expected,'session-core.sqlite')); a.close(); fs.rmSync(expected,{recursive:true,force:true});
});

test('E3-FIX-A8 integration store migrates schema v1 to v6 and preserves existing bindings',()=>{
  const dir=tmp(); const dbPath=path.join(dir,'openclaw-integration.sqlite');
  const legacy=new DatabaseSync(dbPath);
  legacy.exec(`
    CREATE TABLE echo_openclaw_meta (key TEXT PRIMARY KEY,value TEXT NOT NULL);
    INSERT INTO echo_openclaw_meta(key,value) VALUES ('schema_version','1');
    CREATE TABLE viewer_bindings (
      echo_session_id TEXT PRIMARY KEY, owner_principal_id TEXT NOT NULL, viewer_agent_id TEXT NOT NULL,
      viewer_session_key TEXT NOT NULL UNIQUE, core_viewer_session_id TEXT NOT NULL, host_session_id TEXT,
      lifecycle_revision INTEGER, current_attempt_id TEXT, current_run_id TEXT, current_step_instance_id TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    INSERT INTO viewer_bindings VALUES ('s1','owner-A','echo-viewer','viewer-key','core-viewer',NULL,NULL,NULL,NULL,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
    CREATE TABLE transport_links (
      transport_attempt_id TEXT PRIMARY KEY, echo_session_id TEXT NOT NULL, attempt_id TEXT NOT NULL, run_id TEXT,
      session_key TEXT NOT NULL, physical_ordinal INTEGER NOT NULL, call_id TEXT, status TEXT NOT NULL, provider_id TEXT NOT NULL,
      request_sha256 TEXT NOT NULL, upstream_request_id_hash TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE runtime_event_dedup (event_id TEXT PRIMARY KEY,event_type TEXT NOT NULL,echo_session_id TEXT NOT NULL,recorded_at TEXT NOT NULL);
  `);
  legacy.close();
  const store=new EchoOpenClawStore(dbPath);
  const version=store.db.prepare("SELECT value FROM echo_openclaw_meta WHERE key='schema_version'").get();
  assert.equal(version.value,'6');
  assert.equal(store.getBinding('s1').owner_principal_id,'owner-A');
  const cols=store.db.prepare('PRAGMA table_info(viewer_recovery)').all().map((r)=>r.name);
  assert.ok(cols.includes('recovery_context_json'));
  assert.ok(cols.includes('resume_status'));
  assert.ok(cols.includes('resume_operation_id'));
  assert.ok(cols.includes('planned_session_key'));
  const eventCols=store.db.prepare('PRAGMA table_info(runtime_event_dedup)').all().map((r)=>r.name);
  assert.ok(eventCols.includes('status'));
  assert.ok(eventCols.includes('applied_at'));
  store.close(); fs.rmSync(dir,{recursive:true,force:true});
});

test('E3-FIX-B0 integration store migrates schema v2 to v6 with legacy runtime events left PENDING',()=>{
  const dir=tmp(); const dbPath=path.join(dir,'openclaw-integration.sqlite'); const legacy=new DatabaseSync(dbPath);
  legacy.exec(`
    CREATE TABLE echo_openclaw_meta (key TEXT PRIMARY KEY,value TEXT NOT NULL);
    INSERT INTO echo_openclaw_meta(key,value) VALUES ('schema_version','2');
    CREATE TABLE viewer_bindings (
      echo_session_id TEXT PRIMARY KEY, owner_principal_id TEXT NOT NULL, viewer_agent_id TEXT NOT NULL,
      viewer_session_key TEXT NOT NULL UNIQUE, core_viewer_session_id TEXT NOT NULL, host_session_id TEXT,
      lifecycle_revision INTEGER, current_attempt_id TEXT, current_run_id TEXT, current_step_instance_id TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE viewer_recovery (
      echo_session_id TEXT PRIMARY KEY, recovery_revision INTEGER NOT NULL DEFAULT 0, recovery_context_json TEXT,
      recovery_required INTEGER NOT NULL DEFAULT 0 CHECK (recovery_required IN (0,1)), updated_at TEXT NOT NULL
    );
    CREATE TABLE transport_links (
      transport_attempt_id TEXT PRIMARY KEY, echo_session_id TEXT NOT NULL, attempt_id TEXT NOT NULL, run_id TEXT,
      session_key TEXT NOT NULL, physical_ordinal INTEGER NOT NULL, call_id TEXT, status TEXT NOT NULL, provider_id TEXT NOT NULL,
      request_sha256 TEXT NOT NULL, upstream_request_id_hash TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE runtime_event_dedup (event_id TEXT PRIMARY KEY,event_type TEXT NOT NULL,echo_session_id TEXT NOT NULL,recorded_at TEXT NOT NULL);
    INSERT INTO runtime_event_dedup VALUES ('evt-old','VIEWER_CONTEXT_LOST','s-old','2026-01-01T00:00:00.000Z');
  `); legacy.close();
  const store=new EchoOpenClawStore(dbPath); const version=store.db.prepare("SELECT value FROM echo_openclaw_meta WHERE key='schema_version'").get();
  assert.equal(version.value,'6'); const migrated=store.getRuntimeEvent('evt-old'); assert.equal(migrated.status,'PENDING'); assert.equal(migrated.applied_at,null);
  const recoveryCols=store.db.prepare('PRAGMA table_info(viewer_recovery)').all().map((r)=>r.name); assert.ok(recoveryCols.includes('resume_status')); assert.ok(recoveryCols.includes('planned_session_key'));
  store.close(); fs.rmSync(dir,{recursive:true,force:true});
});

test('E3-FIX-B1 PENDING Viewer context-loss event is safely completed after restart', async()=>{
  const dir=tmp(); const coreDb=path.join(dir,'core.sqlite'); const integrationDb=path.join(dir,'integration.sqlite');
  const api1=makeMockApi({dataDir:dir});
  const a1=new EchoOpenClawAdapter({api:api1,config:api1.pluginConfig,coreDbPath:coreDb,integrationDbPath:integrationDb});
  const ctx1=a1.ownerContext(ownerCtx('A')); const s=a1.prepareSession(ctx1,createParams()); a1.core.startBlind(ctx1,s.session_id);
  const binding1=a1.store.getBinding(s.session_id); a1.store.setGeneration(s.session_id,{hostSessionId:'host-old',lifecycleRevision:1});
  api1._generations.set(binding1.viewer_session_key,{sessionId:'host-new',lifecycleRevision:2});
  const originalViewerContextLost=a1.core.viewerContextLost.bind(a1.core); let crashed=false;
  a1.core.viewerContextLost=(...args)=>{ if(!crashed){ crashed=true; throw new Error('simulated crash after durable event PENDING'); } return originalViewerContextLost(...args); };
  await assert.rejects(()=>a1.runNext(ctx1,s.session_id),/simulated crash/u);
  const eventId=`viewer-context-lost:${s.session_id}:host-old:1`; const pending=a1.store.getRuntimeEvent(eventId);
  assert.equal(pending.status,'PENDING'); assert.equal(a1.core.getSession(ctx1,s.session_id).state,'BLIND_RUNNING'); a1.close();

  const api2=makeMockApi({dataDir:dir}); const a2=new EchoOpenClawAdapter({api:api2,config:api2.pluginConfig,coreDbPath:coreDb,integrationDbPath:integrationDb});
  const ctx2=a2.ownerContext(ownerCtx('A')); const binding2=a2.store.getBinding(s.session_id);
  api2._generations.set(binding2.viewer_session_key,{sessionId:'host-newer',lifecycleRevision:3});
  const result=await a2.runNext(ctx2,s.session_id); assert.equal(result.status,'RECOVERING');
  assert.equal(a2.store.getRuntimeEvent(eventId).status,'APPLIED'); assert.equal(a2.core.getSession(ctx2,s.session_id).state,'RECOVERING');
  assert.equal(a2.store.getRecovery(s.session_id).recovery_required,1);
  const auditB1=a2.core.auditTrail(a2.coreContext('A'),s.session_id); assert.equal(auditB1.filter((e)=>e.event_type==='VIEWER_CONTEXT_LOST'&&e.payload?.runtime_event_id===eventId).length,1);
  a2.close(); fs.rmSync(dir,{recursive:true,force:true});
});

test('E3-FIX-B2 Resume saga completes after crash between Session Core resume and Integration Store commit', async()=>{
  const dir=tmp(); const coreDb=path.join(dir,'core.sqlite'); const integrationDb=path.join(dir,'integration.sqlite');
  const api1=makeMockApi({dataDir:dir}); const a1=new EchoOpenClawAdapter({api:api1,config:api1.pluginConfig,coreDbPath:coreDb,integrationDbPath:integrationDb});
  const ctx1=a1.ownerContext(ownerCtx('A')); const s=a1.prepareSession(ctx1,createParams()); a1.core.startBlind(ctx1,s.session_id);
  const binding=a1.store.getBinding(s.session_id); a1.store.setGeneration(s.session_id,{hostSessionId:'host-old',lifecycleRevision:1});
  api1._generations.set(binding.viewer_session_key,{sessionId:'host-new',lifecycleRevision:2});
  const detected=await a1.runNext(ctx1,s.session_id); assert.equal(detected.status,'RECOVERING');
  const originalMark=a1.store.markRecoveryCoreApplied.bind(a1.store); let crashed=false;
  a1.store.markRecoveryCoreApplied=(...args)=>{ if(!crashed){ crashed=true; throw new Error('simulated crash after core.resume'); } return originalMark(...args); };
  await assert.rejects(()=>a1.recoverViewerContext(ctx1,s.session_id),/simulated crash/u);
  assert.equal(a1.core.getSession(ctx1,s.session_id).state,'BLIND_RUNNING');
  const half=a1.store.getRecovery(s.session_id); assert.equal(half.resume_status,'PENDING'); assert.ok(half.planned_session_key); const planned=half.planned_session_key;
  await assert.rejects(()=>a1.perform(ctx1,'pause',{session_id:s.session_id}), (error)=>error?.code==='RECOVERY_RESUME_INCOMPLETE'); a1.close();

  const api2=makeMockApi({dataDir:dir}); const a2=new EchoOpenClawAdapter({api:api2,config:api2.pluginConfig,coreDbPath:coreDb,integrationDbPath:integrationDb});
  const ctx2=a2.ownerContext(ownerCtx('A')); const resumed=await a2.perform(ctx2,'resume',{session_id:s.session_id});
  assert.equal(resumed.state,'BLIND_RUNNING'); const finalRecovery=a2.store.getRecovery(s.session_id);
  assert.equal(finalRecovery.resume_status,'COMPLETE'); assert.equal(finalRecovery.recovery_required,0); assert.equal(a2.store.getBinding(s.session_id).viewer_session_key,planned);
  const again=await a2.perform(ctx2,'resume',{session_id:s.session_id}); assert.equal(again.state,'BLIND_RUNNING');
  const auditB2=a2.core.auditTrail(a2.coreContext('A'),s.session_id); assert.equal(auditB2.filter((e)=>e.event_type==='SESSION_RESUMED').length,1);
  a2.close(); fs.rmSync(dir,{recursive:true,force:true});
});



test('E3-FIX-C1 pending Viewer context-loss after Core RECOVERING is reconciled before Resume and survives a second restart', async()=>{
  const dir=tmp(); const coreDb=path.join(dir,'core.sqlite'); const integrationDb=path.join(dir,'integration.sqlite');
  const api1=makeMockApi({dataDir:dir}); const a1=new EchoOpenClawAdapter({api:api1,config:api1.pluginConfig,coreDbPath:coreDb,integrationDbPath:integrationDb});
  const ctx1=a1.ownerContext(ownerCtx('A')); const s=a1.prepareSession(ctx1,createParams()); a1.core.startBlind(ctx1,s.session_id);

  // Preserve one accepted blind result so reconciliation must not overwrite accepted work.
  const coreCtx1=a1.coreContext('A');
  const acceptedAttempt=a1.core.createAttempt(coreCtx1,s.session_id,{});
  const acceptedReceipt=a1.core.authorizePhysicalTransport(coreCtx1,acceptedAttempt.attempt_id,{provider_id:'test-provider',request_sha256:'a'.repeat(64)});
  a1.core.markTransportDispatched(coreCtx1,acceptedReceipt.transport_attempt_id);
  a1.core.completeTransport(coreCtx1,acceptedReceipt.transport_attempt_id,{provider_request_id:'c1-accepted'});
  a1.core.recordAttemptResponse(coreCtx1,acceptedAttempt.attempt_id,'READY',{transport_attempt_id:acceptedReceipt.transport_attempt_id});
  a1.core.acceptAttempt(coreCtx1,acceptedAttempt.attempt_id);
  const beforeCrash=a1.core.getSession(ctx1,s.session_id); const acceptedStep=beforeCrash.last_accepted_step_instance_id; assert.ok(acceptedStep);

  const binding1=a1.store.getBinding(s.session_id);
  a1.store.setGeneration(s.session_id,{hostSessionId:'host-c1-old',lifecycleRevision:1});
  api1._generations.set(binding1.viewer_session_key,{sessionId:'host-c1-replacement',lifecycleRevision:2});
  const currentGeneration={sessionId:'host-c1-old',lifecycleRevision:1};

  // Crash after Session Core has durably entered RECOVERING and recovered interrupted work,
  // but before Integration Store writes the recovery snapshot and marks the event APPLIED.
  const originalComplete=a1.store.completeViewerContextLossEvent.bind(a1.store); let crashed=false;
  a1.store.completeViewerContextLossEvent=(...args)=>{ if(!crashed){ crashed=true; throw new Error('simulated C1 crash after Core recovery before Integration Store apply'); } return originalComplete(...args); };
  await assert.rejects(()=>a1.runNext(ctx1,s.session_id),/simulated C1 crash/u);
  const eventId=`viewer-context-lost:${s.session_id}:${currentGeneration.sessionId}:${currentGeneration.lifecycleRevision}`;
  assert.equal(a1.core.getSession(ctx1,s.session_id).state,'RECOVERING');
  assert.equal(a1.store.getRuntimeEvent(eventId).status,'PENDING');
  assert.equal(a1.store.getRecovery(s.session_id),null);
  assert.equal(a1.core.getSession(ctx1,s.session_id).last_accepted_step_instance_id,acceptedStep);
  a1.close();

  // First restart: run_next must reconcile the orphaned event instead of throwing ILLEGAL_STATE.
  const api2=makeMockApi({dataDir:dir}); const a2=new EchoOpenClawAdapter({api:api2,config:api2.pluginConfig,coreDbPath:coreDb,integrationDbPath:integrationDb});
  const ctx2=a2.ownerContext(ownerCtx('A'));
  const afterRestart=await a2.runNext(ctx2,s.session_id);
  assert.equal(afterRestart.status,'RECOVERING');
  assert.equal(a2.store.getRuntimeEvent(eventId).status,'APPLIED');
  const recovered=a2.store.getRecovery(s.session_id); assert.equal(recovered.recovery_required,1); assert.ok(recovered.recovery_context);
  assert.equal(a2.core.getSession(ctx2,s.session_id).last_accepted_step_instance_id,acceptedStep);
  const audit1=a2.core.auditTrail(a2.coreContext('A'),s.session_id);
  assert.equal(audit1.filter((e)=>e.event_type==='VIEWER_CONTEXT_LOST'&&e.payload?.runtime_event_id===eventId).length,1);
  assert.equal(audit1.filter((e)=>e.event_type==='INTERRUPTED_WORK_RECOVERED'&&String(e.payload?.reason??'').includes(`runtime_event_id=${eventId}`)).length,1);
  a2.close();

  // Second restart: Resume completes the existing workflow, without duplicating loss/recovery events.
  const api3=makeMockApi({dataDir:dir}); const a3=new EchoOpenClawAdapter({api:api3,config:api3.pluginConfig,coreDbPath:coreDb,integrationDbPath:integrationDb});
  const ctx3=a3.ownerContext(ownerCtx('A')); const resumed=await a3.perform(ctx3,'resume',{session_id:s.session_id});
  assert.equal(resumed.state,'BLIND_RUNNING');
  assert.equal(a3.store.getRuntimeEvent(eventId).status,'APPLIED');
  assert.equal(a3.store.getRecovery(s.session_id).resume_status,'COMPLETE');
  assert.equal(a3.core.getSession(ctx3,s.session_id).last_accepted_step_instance_id,acceptedStep);
  const audit2=a3.core.auditTrail(a3.coreContext('A'),s.session_id);
  assert.equal(audit2.filter((e)=>e.event_type==='VIEWER_CONTEXT_LOST'&&e.payload?.runtime_event_id===eventId).length,1);
  assert.equal(audit2.filter((e)=>e.event_type==='INTERRUPTED_WORK_RECOVERED'&&String(e.payload?.reason??'').includes(`runtime_event_id=${eventId}`)).length,1);
  assert.equal(audit2.filter((e)=>e.event_type==='SESSION_RESUMED').length,1);
  a3.close(); fs.rmSync(dir,{recursive:true,force:true});
});
test('E3-FIX-A7 Viewer prompt contains canonical methodology, not only ECHO markers',()=>{
  const cases=[
    [{protocol_id:'rcp',protocol_version:'1.5a',current_step_id:'rcp.phase1',language:'en'},/Purpose: Record the AI’s first contact/u],
    [{protocol_id:'rv-lite-core',protocol_version:'1.1.0',current_step_id:'rv-lite-core.prepare',language:'pl'},/Krok 0: Uziemienie i Cisza/u],
    [{protocol_id:'rv-lite-extended',protocol_version:'1.1.0',current_step_id:'rv-lite-extended.step3',language:'pl'},/obowiązkowo wykonaj Deepening Movement/u],
    [{protocol_id:'telepathy',protocol_version:'1.1',current_step_id:'telepathy.t4',language:'en'},/Deep Mind Probe/u],
  ];
  for(const [session,re] of cases){ const text=renderViewerPrompt({session,tasking:{tasking_mode:'neutral_code',neutral_code:'AB12'}}); assert.match(text,/CANONICAL METHODOLOGY/u); assert.match(text,re); }
});

test('E3-FIX-A7b RV Lite Prompt 4 excludes the Reveal boundary section in both PL and EN',()=>{
  for (const protocol_id of ['rv-lite-core', 'rv-lite-extended']) {
    for (const language of ['pl', 'en']) {
      const text = renderViewerPrompt({
        session: { protocol_id, protocol_version: '1.1.0', current_step_id: `${protocol_id}.step4`, language },
        tasking: { tasking_mode: 'no_code', neutral_code: null },
      });
      assert.match(text, /## PROMPT 4/u);
      assert.doesNotMatch(text, /^## (?:Granica Reveal|Reveal boundary)\b/mu);
      assert.doesNotMatch(text, /AI RV Harness/u);
    }
  }
});

async function completeBlind(conductor, created, { protocol_id, conductor_mode }) {
  let st=await call(conductor,{action:'start',session_id:created.session_id});
  let guard=0;
  while(st.state!=='BLIND_COMPLETE'){
    if(++guard>80) throw new Error(`session loop exceeded guard for ${protocol_id}/${conductor_mode}/${tasking_mode}: ${JSON.stringify(st)}`);
    st=await call(conductor,{action:'status',session_id:created.session_id});
    if(st.state==='BLIND_COMPLETE') break;
    if(st.checkpoint_pending){
      const freezesT9 = protocol_id === 'telepathy' && st.current_step_id === 'telepathy.t8' && !st.telepathy_tasking_frozen_count;
      if (conductor_mode === 'ai_monitor') {
        assert.match(st.monitor_guidance.decision, freezesT9 ? /Submit the questions through `freeze_t9`/u : /write one concise, neutral follow-up/u);
      } else {
        assert.equal(st.monitor_guidance, undefined);
      }
      if (freezesT9) {
        const fr = await call(conductor, { action: 'freeze_t9', session_id: created.session_id, questions: ['What is the subject feeling'] });
        assert.equal(fr.count, 1);
        const frozen = await call(conductor, { action: 'status', session_id: created.session_id });
        assert.equal(frozen.monitor_guidance?.decision, undefined);
      }
      st=await call(conductor,{action:'continue',session_id:created.session_id});
    } else {
      const r=await call(conductor,{action:'run_next',session_id:created.session_id}); assert.equal(r.status,'ACCEPTED',JSON.stringify(r)); st=r.session;
    }
  }
}

async function driveFullSession({protocol_id,protocol_version,conductor_mode,tasking_mode}) {
  const api=makeMockApi(); register(api); const owner=toolFor(api,'echo_owner_session',ownerCtx('A')); const monitor=toolFor(api,'echo_monitor_session',monitorCtx('A'));
  const created=await call(owner,createParams({protocol_id,protocol_version,conductor_mode,tasking_mode,language:tasking_mode==='no_code'?'en':'pl'})); const conductor=conductor_mode==='ai_monitor'?monitor:owner;
  await completeBlind(conductor, created, { protocol_id, conductor_mode });
  const request = { action: 'post_reveal', session_id: created.session_id };
  const sealed = await call(conductor, request);
  assert.equal(sealed.error.code, 'TARGET_SEALED');
  assert.equal(sealed.review_guidance, undefined);
  const reveal=await call(conductor,{action:'reveal',session_id:created.session_id}); assert.ok(reveal.reveal_operation_id);
  const alien = toolFor(api, 'echo_owner_session', ownerCtx('B'));
  const denied = await call(alien, request);
  assert.equal(denied.error.code, 'FORBIDDEN_SESSION_OWNER');
  assert.equal(denied.review_guidance, undefined);
  const runsBeforeReview = api._runCalls.length;
  const post=await call(conductor,request); assert.equal(post.session.state,'POST_REVEAL');
  const review = post.review_guidance;
  const english = tasking_mode === 'no_code';
  assert.match(review.viewer.review_prompt, english ? /sealed blind-session record/u : /zapieczętowany zapis części ślepej/u);
  assert.match(review.viewer.review_prompt, english ? /plausible but unverified/u : /niezweryfikowaną zgodność/u);
  assert.match(review.viewer.review_prompt, english ? /own perceptual experience/u : /własne doświadczenie percepcyjne/u);
  assert.match(review.viewer.notes_prompt, /NO_CHANGE/u);
  if (conductor_mode === 'ai_monitor') {
    assert.match(review.monitor.review_prompt, /Review your own interventions/u);
    assert.match(review.monitor.review_prompt, /Respond in the session language/u);
    assert.match(review.monitor.notes_prompt, /Otherwise report `NO_CHANGE`/u);
    assert.equal(post.monitor_guidance, undefined);
  } else {
    assert.equal(review.monitor, undefined);
  }
  assert.equal(review.advisor, undefined);
  assert.equal(api._runCalls.length, runsBeforeReview);
  const closed=await call(conductor,{action:'close',session_id:created.session_id}); assert.equal(closed.state,'CLOSED');
}

test('E3-FIX-E2E all four protocols complete under both conductors and both tasking modes', async(t)=>{
  const protocols=[['rcp','1.5a'],['rv-lite-core','1.1.0'],['rv-lite-extended','1.1.0'],['telepathy','1.1']];
  for(const [protocol_id,protocol_version] of protocols) for(const conductor_mode of ['human_user','ai_monitor']) for(const tasking_mode of ['neutral_code','no_code']) {
    await t.test(`${protocol_id} / ${conductor_mode} / ${tasking_mode}`,()=>driveFullSession({protocol_id,protocol_version,conductor_mode,tasking_mode}));
  }
});

function simulateExistingConsultation(api, sessionId, version = 0) {
  const db = new DatabaseSync(path.join(api.pluginConfig.dataDir, 'openclaw-integration.sqlite'));
  try { db.prepare('UPDATE post_reveal_training SET dialogue_version=? WHERE echo_session_id=?').run(version, sessionId); }
  finally { db.close(); }
}

test('E5-3 runs isolated reflections and actual two-way consultation after Reveal only', async () => {
  const turnReplies = {
    viewer_reflection: 'Independent Viewer reflection.',
    monitor_reflection: 'CONSULT_MONITOR\nWhat about my checkpoint question?',
    advisor_feedback: 'Advisor opening feedback.',
    viewer_reply: 'ASK_ADVISOR\nHow should I handle the texture?',
    advisor_viewer_reply: 'Try describing texture before interpreting it.',
    advisor_monitor_feedback: 'Ask for one observable detail.',
    monitor_reply: 'I can ask about one detail next time.',
  };
  const api = makeMockApi({
    viewerReply(message) {
      const turn = /^ECHO-CLAW post-Reveal turn: (\w+)/u.exec(message)?.[1];
      return turn ? turnReplies[turn] : viewerReplyFor(message);
    },
  });
  api.pluginConfig.advisorAgentId = 'echo-advisor';
  register(api);
  const owner = toolFor(api, 'echo_owner_session', ownerCtx('A'));
  const monitor = toolFor(api, 'echo_monitor_session', monitorCtx('A'));
  const created = await call(owner, createParams({ mode: 'full_training', conductor_mode: 'ai_monitor' }));
  const session_id = created.session_id;
  assert.ok(session_id, JSON.stringify(created));
  assert.equal(created.training_mode, 'full_training');
  simulateExistingConsultation(api, session_id);
  const post = { action: 'post_reveal', session_id };
  assert.equal((await call(monitor, post)).error.code, 'TARGET_SEALED');
  await completeBlind(monitor, created, { protocol_id: 'rv-lite-extended', conductor_mode: 'ai_monitor' });
  assert.equal((await call(monitor, post)).error.code, 'TARGET_SEALED');
  assert.ok(api._runCalls.every(({ sessionKey, message }) => !sessionKey.includes('echo-reveal-') && !message.includes('sealed_blind_record')));
  const blindRuns = api._runCalls.length;
  const reveal = await call(monitor, { action: 'reveal', session_id });
  assert.ok(reveal.reveal_operation_id);
  assert.equal(reveal.consultation.status, 'RUNNING');
  assert.equal(reveal.consultation.next_turn, 'viewer_reflection');
  assert.equal((await call(owner, post)).error.code, 'WRONG_CONDUCTOR');
  const alien = toolFor(api, 'echo_owner_session', ownerCtx('B'));
  assert.equal((await call(alien, post)).error.code, 'FORBIDDEN_SESSION_OWNER');
  const result = await call(monitor, post);
  const consultation = result.session.consultation;
  assert.equal(consultation.status, 'COMPLETE');
  assert.deepEqual(consultation.completed_turns.map(({ turn }) => turn), Object.keys(turnReplies));
  const runs = api._runCalls.slice(blindRuns);
  const roles = ['viewer', 'monitor', 'advisor', 'viewer', 'advisor', 'advisor', 'monitor'];
  for (const [i, role] of roles.entries()) {
    assert.equal(runs[i].sessionKey, `agent:echo-${role}:subagent:echo-reveal-${session_id}-${role}`);
    assert.equal(runs[i].disableTools, true);
    assert.equal(runs[i].deliver, false);
    assert.equal(runs[i].promptMode, 'minimal');
  }
  assert.doesNotMatch(runs[1].message, /Independent Viewer reflection/u);
  assert.match(runs[2].message, /Independent Viewer reflection/u);
  assert.match(runs[3].message, /Advisor opening feedback/u);
  assert.match(runs[4].message, /How should I handle the texture/u);
  assert.match(runs[5].message, /What about my checkpoint question/u);
  assert.match(runs[6].message, /Ask for one observable detail/u);
  assert.match(consultation.notes_guidance.advisor, /NO_CHANGE/u);
  assert.equal((await call(monitor, { action: 'close', session_id })).state, 'CLOSED');
  assert.deepEqual((await call(monitor, post)).session.consultation, consultation);
  assert.equal(api._runCalls.length, blindRuns + 7);
});

test('E5-3 retains a pending run across restart, permits one confirmed retry and closes RV independently', async () => {
  const dataDir = tmp();
  const api = makeMockApi({ dataDir });
  api.pluginConfig.advisorAgentId = 'echo-advisor';
  register(api);
  const owner = toolFor(api, 'echo_owner_session', ownerCtx('A'));
  const created = await call(owner, createParams({ mode: 'full_training', consultation_turn_limit: 2 }));
  const session_id = created.session_id;
  simulateExistingConsultation(api, session_id);
  const post = { action: 'post_reveal', session_id };
  await completeBlind(owner, created, { protocol_id: 'rv-lite-extended', conductor_mode: 'human_user' });
  await call(owner, { action: 'reveal', session_id });
  const wait = api.runtime.subagent.waitForRun;
  api.runtime.subagent.waitForRun = async () => ({ status: 'error', retryableTransportError: true });
  const pending = (await call(owner, post)).session.consultation;
  assert.equal(pending.status, 'RUNNING');
  assert.equal(pending.next_turn, 'viewer_reflection');
  assert.equal((await call(owner, { action: 'close', session_id })).state, 'CLOSED');
  api.runtime.subagent.waitForRun = wait;
  await api._hooks.get('gateway_stop')[0].handler();

  const reopened = makeMockApi({
    dataDir,
    viewerReply: (message) => message.includes('advisor_feedback') && !message.includes('viewer_reply') ? 'Advisor comment.' : 'Viewer response.',
  });
  reopened.pluginConfig.advisorAgentId = 'echo-advisor';
  reopened._runs.set(pending.run_id, { status: 'ok', terminalReply: { text: 'Recovered independent reflection.' } });
  register(reopened);
  const reopenedOwner = toolFor(reopened, 'echo_owner_session', ownerCtx('A'));
  const waitReopened = reopened.runtime.subagent.waitForRun;
  reopened.runtime.subagent.waitForRun = ({ runId }) => runId === 'run-1'
    ? Promise.resolve({ status: 'error', endedAt: Date.now() }) : waitReopened({ runId });
  const failed = (await call(reopenedOwner, post)).session.consultation;
  assert.equal(failed.status, 'RETRY_AVAILABLE');
  assert.equal(failed.next_turn, 'advisor_feedback');
  assert.equal(reopened._runCalls.length, 1);
  assert.match(reopened._runCalls[0].message, /Recovered independent reflection/u);
  const completed = (await call(reopenedOwner, post)).session.consultation;
  assert.equal(completed.status, 'COMPLETE');
  assert.equal(completed.completed_turns[0].run_id, pending.run_id);
  assert.equal(reopened._runCalls.length, 3);
  assert.equal((await call(reopenedOwner, { action: 'status', session_id })).state, 'CLOSED');
  await reopened._hooks.get('gateway_stop')[0].handler();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('E5-3 never redispatches a consultation launch with unknown admission', async () => {
  const api = makeMockApi();
  api.pluginConfig.advisorAgentId = 'echo-advisor';
  register(api);
  const owner = toolFor(api, 'echo_owner_session', ownerCtx('A'));
  const created = await call(owner, createParams({ mode: 'full_training' }));
  const session_id = created.session_id;
  await completeBlind(owner, created, { protocol_id: 'rv-lite-extended', conductor_mode: 'human_user' });
  let admitted = 0;
  api.runtime.subagent.run = async () => { admitted += 1; throw new Error('lost acknowledgement'); };
  const reveal = await call(owner, { action: 'reveal', session_id });
  assert.ok(reveal.reveal_operation_id);
  assert.equal(reveal.consultation.status, 'LAUNCH_UNCONFIRMED');
  const post = { action: 'post_reveal', session_id };
  assert.equal((await call(owner, post)).session.consultation.status, 'LAUNCH_UNCONFIRMED');
  assert.equal((await call(owner, post)).session.consultation.status, 'LAUNCH_UNCONFIRMED');
  assert.equal(admitted, 1);
});

test('E5-4 reads selected verified excerpts and writes separate native notes after Reveal', async (t) => {
  const root = tmp();
  const dataDir = path.join(root, 'echo');
  const agents = Object.fromEntries(['main','echo-viewer','echo-monitor','echo-advisor']
    .map(id => [id, { workspace: path.join(root, id) }]));
  for (const { workspace } of Object.values(agents)) fs.mkdirSync(workspace);
  const library = path.join(agents['echo-advisor'].workspace, 'echo-advisor-library');
  fs.cpSync(new URL('../agents/advisor/echo-advisor-library', import.meta.url), library, { recursive: true });
  const api = makeMockApi({
    dataDir,
    viewerReply(message) {
      const turn = /^ECHO-CLAW post-Reveal turn: (\w+)/u.exec(message)?.[1];
      if (!turn) return viewerReplyFor(message);
      if (turn.endsWith('_memory_search')) return '["texture and inference"]';
      if (turn === 'advisor_reference_retry') return '[{"file":"ai_structural_vocabulary.md","line":2}]';
      if (turn === 'advisor_reference_selection') return '```json\n[{"file":"ai_structural_vocabulary.md","line":2},{"file":"../MEMORY.md","line":1}]\n```';
      if (turn === 'monitor_reflection') return 'CONSULT_MONITOR\nHow can I ask about texture?';
      if (turn === 'viewer_reply') return 'END_CONSULTATION\nI am ready to finish.';
      if (turn.endsWith('_learning_note')) {
        return JSON.stringify({ lesson: `Reusable ${turn.split('_')[0]} lesson about distinguishing texture from inference.`, effect: 'unknown' });
      }
      return 'Reflection or advice about texture.';
    },
  });
  api.pluginConfig.advisorAgentId = 'echo-advisor';
  api.runtime.config = { current: () => ({ agents: { entries: agents } }) };
  api.runtime.agent = { resolveAgentWorkspaceDir: (config, id) => config.agents.entries[id].workspace };
  register(api);
  t.after(async () => {
    await api._hooks.get('gateway_stop')[0].handler();
    fs.rmSync(root, { force: true, recursive: true });
  });

  async function run(principal, options = {}) {
    const owner = toolFor(api, 'echo_owner_session', ownerCtx(principal));
    const monitor = toolFor(api, 'echo_monitor_session', monitorCtx(principal));
    const created = await call(owner, createParams({ mode: 'full_training', conductor_mode: 'ai_monitor', ...options }));
    simulateExistingConsultation(api, created.session_id);
    const first = api._runCalls.length;
    await completeBlind(monitor, created, { protocol_id: 'rv-lite-extended', conductor_mode: 'ai_monitor' });
    const blind = api._runCalls.slice(first);
    assert.ok(blind.every(({ message }) => !message.includes('previous_lessons') && !message.includes('Reusable ')));
    const blindCount = api._runCalls.length;
    const reveal = await call(monitor, { action: 'reveal', session_id: created.session_id });
    assert.equal(reveal.consultation.next_turn, 'viewer_reflection');
    assert.equal(api._runCalls.length, blindCount + 1);
    const repeatedReveal = await call(monitor, { action: 'reveal', session_id: created.session_id });
    assert.equal(repeatedReveal.reveal_operation_id, reveal.reveal_operation_id);
    assert.equal(api._runCalls.length, blindCount + 1);
    const post = { action: 'post_reveal', session_id: created.session_id };
    const consultation = (await call(monitor, post)).session.consultation;
    assert.equal(consultation.status, 'COMPLETE');
    assert.ok(consultation.completed_turns.some(({ turn }) => turn === 'advisor_monitor_feedback'));
    assert.ok(!consultation.completed_turns.some(({ turn }) => turn.endsWith('_learning_note')));
    const count = api._runCalls.length;
    assert.deepEqual((await call(monitor, post)).session.consultation, consultation);
    assert.equal(api._runCalls.length, count);
    return { consultation, calls: api._runCalls.slice(blindCount), sessionId: created.session_id };
  }

  const first = await run('owner-A');
  const opening = first.calls.find(({ message }) => message.startsWith('ECHO-CLAW post-Reveal turn: advisor_feedback\n'));
  const evidence = JSON.parse(opening.message.split('\n\n').at(-1));
  assert.equal(evidence.learner_agent_id, 'echo-viewer');
  assert.equal(evidence.session_id, first.sessionId);
  assert.deepEqual(evidence.advisor_library.excerpts.map(item => item.file), ['ai_structural_vocabulary.md']);
  assert.ok(evidence.advisor_library.excerpts[0].text.length > 100);
  for (const role of ['viewer','monitor','advisor']) {
    const receipt = first.consultation.learning_memory[role];
    assert.equal(receipt.status, 'SAVED');
    const note = fs.readFileSync(path.join(agents[`echo-${role}`].workspace, receipt.file), 'utf8');
    assert.match(note, new RegExp(`Reusable ${role} lesson`, 'u'));
    assert.ok(note.includes(`Learner: echo-${role === 'monitor' ? 'monitor' : 'viewer'}`));
    assert.match(note, /Effect evidence: model self-report, unverified/u);
    assert.ok(note.includes(first.sessionId));
  }
  const second = await run('owner-A');
  const secondMonitor = second.calls.find(({ message }) => message.startsWith('ECHO-CLAW post-Reveal turn: monitor_reflection\n'));
  const secondViewer = second.calls.find(({ message }) => message.startsWith('ECHO-CLAW post-Reveal turn: viewer_reflection\n'));
  const retry = second.calls.filter(({ message }) => message.startsWith('ECHO-CLAW post-Reveal turn: advisor_reference_retry\n'));
  assert.equal(retry.length, 1);
  assert.match(retry[0].message, /USE_FILE_FROM_INDEX/u);
  assert.doesNotMatch(retry[0].message, /\.\.\/MEMORY\.md/u);
  assert.match(secondMonitor.message, /Reusable monitor lesson/u);
  assert.match(secondViewer.message, /Reusable viewer lesson/u);
  const monitorAdvice = second.calls.find(({ message }) => message.startsWith('ECHO-CLAW post-Reveal turn: advisor_monitor_feedback\n'));
  const monitorEvidence = JSON.parse(monitorAdvice.message.split('\n\n').at(-1));
  assert.equal(monitorEvidence.learner_agent_id, 'echo-monitor');
  assert.equal(monitorEvidence.participant_agents.viewer, 'echo-viewer');
  assert.equal(monitorEvidence.participant_agents.advisor, 'echo-advisor');
  assert.equal(second.consultation.learning_memory.advisor_monitor.status, 'SAVED');
  assert.deepEqual(evidence.memory_search, { status: 'UNAVAILABLE' });
  const alien = await run('owner-B');
  const alienAdvisor = alien.calls.find(({ message }) => message.startsWith('ECHO-CLAW post-Reveal turn: advisor_feedback\n'));
  assert.doesNotMatch(alienAdvisor.message, /Reusable advisor lesson/u);
  const control = await run('owner-A', { learning_memory: 'off' });
  assert.deepEqual(control.consultation.learning_memory, { status: 'OFF' });
  assert.ok(control.calls.every(({ message }) => !message.includes('previous_lessons') && !message.includes('_learning_note') && !message.includes('_memory_search')));
  fs.appendFileSync(path.join(library, 'ai_structural_vocabulary.md'), '\nUNVERIFIED_CONTENT');
  const altered = await run('owner-A', { learning_memory: 'off' });
  const alteredOpening = altered.calls.find(({ message }) => message.startsWith('ECHO-CLAW post-Reveal turn: advisor_feedback\n'));
  const alteredEvidence = JSON.parse(alteredOpening.message.split('\n\n').at(-1));
  assert.deepEqual(alteredEvidence.advisor_library.excerpts, [{ file: 'ai_structural_vocabulary.md', status: 'UNVERIFIED' }]);
  assert.doesNotMatch(alteredOpening.message, /UNVERIFIED_CONTENT/u);
});

test('E5-4 migration preserves completed v4 turns and leaves existing memory disabled', () => {
  const root = tmp();
  const file = path.join(root, 'v4.sqlite');
  const original = new DatabaseSync(file);
  original.exec(`
    CREATE TABLE echo_openclaw_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    INSERT INTO echo_openclaw_meta VALUES ('schema_version','4');
    CREATE TABLE post_reveal_training (
      echo_session_id TEXT PRIMARY KEY, viewer_agent_id TEXT NOT NULL,
      advisor_agent_id TEXT NOT NULL, monitor_agent_id TEXT, dialogue_turn_limit INTEGER NOT NULL
    );
    INSERT INTO post_reveal_training VALUES ('s','v','a',NULL,2);
    CREATE TABLE post_reveal_turns (
      echo_session_id TEXT NOT NULL REFERENCES post_reveal_training(echo_session_id),
      turn TEXT NOT NULL, attempt INTEGER NOT NULL, state TEXT NOT NULL,
      run_id TEXT, reply TEXT, issue TEXT, updated_at TEXT NOT NULL,
      PRIMARY KEY (echo_session_id, turn)
    );
    INSERT INTO post_reveal_turns VALUES ('s','viewer_reflection',1,'COMPLETE','run-1','original',NULL,'2026-12-01T04:05:06Z');
  `);
  original.close();
  const migrated = new EchoOpenClawStore(file);
  try {
    assert.equal(migrated.getPostRevealTraining('s').learning_memory, 0);
    assert.equal(migrated.getPostRevealTraining('s').dialogue_version, 0);
    assert.deepEqual(migrated.getPostRevealTraining('s').workspaces, {});
    assert.equal(migrated.getPostRevealTurns('s').get('viewer_reflection').reply, 'original');
  } finally {
    migrated.close();
    fs.rmSync(root, { force: true, recursive: true });
  }
});

test('E5-4 Advisor queries the native memory index and receives only verified notes for the current learner and owner', async (t) => {
  const workspace = fs.realpathSync.native(tmp());
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const common = {
    workspace, role: 'advisor', principal: 'owner-A', learner: 'viewer-A', save: true,
    session: { session_id: 'fc35796b-9bb4-417e-aa72-0b7223f7237a', protocol_id: 'rcp', protocol_version: '1.5a' },
    feedback: { title: 'Target name', content: 'The wooden tower stands behind two low metal fences and a road.' },
    reply: '{"lesson":"Ask about texture before suggesting categories.","effect":"preliminary_positive"}',
  };
  const old = workspaceNote(common);
  assert.equal(old.status, 'SAVED');
  const foreign = workspaceNote({ ...common, principal: 'owner-B' });
  const monitor = workspaceNote({ ...common, learner: 'monitor-A' });
  assert.equal(foreign.status, 'SAVED');
  assert.equal(monitor.status, 'SAVED');
  const current = workspaceNote({
    ...common, session: { ...common.session, session_id: '32617a57-8474-4fa2-91c3-7650d5886721' },
  });
  assert.equal(current.status, 'SAVED');
  const request = {
    runtime: { config: { current: () => ({}) } }, workspace, agentId: 'advisor-A', principal: 'owner-A',
    learner: 'viewer-A', sessionId: '32617a57-8474-4fa2-91c3-7650d5886721',
    request: '["texture"]', timeoutMs: 2000, assertCurrent() {},
    openSearch: async ({ agentId }) => {
      assert.equal(agentId, 'advisor-A');
      return { manager: { async search(query, options) {
        assert.equal(query, 'texture');
        assert.deepEqual(options.sources, ['memory']);
        return [
          { path: old.file, source: 'sessions', snippet: 'ECHO_BLIND_LEAK' },
          ...[foreign.file, monitor.file, current.file, old.file].map(path => ({ path, source: 'memory', snippet: 'unverified index snippet' })),
        ];
      } } };
    },
  };
  const result = await searchAdvisorMemory(request);
  assert.equal(result.status, 'SEARCHED');
  assert.deepEqual(result.matches.map(match => match.file), [old.file]);
  assert.match(result.matches[0].note, /Effect evidence: model self-report, unverified/u);
  assert.doesNotMatch(result.matches[0].note, /unverified index snippet/u);
  assert.equal((await searchAdvisorMemory({ ...request, request: '{"query":"texture"}' })).status, 'INVALID_QUERY');
  assert.equal(workspaceNote({
    ...common,
    reply: '{"lesson":"The wooden tower stands behind two low metal fences and a road.","effect":"unknown"}',
  }).status, 'TARGET_REFERENCE_REJECTED');
});

test('E5-5 bounds each dialogue per role, preserves independent notes, and retrieves only scoped notes after Reveal', async (t) => {
  const root = tmp();
  const agents = Object.fromEntries(['main','echo-viewer','echo-monitor','echo-advisor']
    .map(id => [id, { workspace: path.join(root, id) }]));
  for (const { workspace } of Object.values(agents)) fs.mkdirSync(workspace);
  const seen = new Map();
  let endEarlier = false;
  let requestMonitor = true;
  const api = makeMockApi({
    dataDir: path.join(root, 'echo'),
    viewerReply(message) {
      const turn = /^ECHO-CLAW post-Reveal turn: (\w+)/u.exec(message)?.[1];
      if (!turn) return viewerReplyFor(message);
      const evidence = JSON.parse(message.split('\n\n').at(-1));
      seen.set(turn, { evidence, message });
      if (turn === 'monitor_reflection') {
        return requestMonitor ? 'CONSULT_MONITOR\nHow can I keep checkpoint questions neutral?' : 'Independent monitoring reflection.';
      }
      if (turn.endsWith('_memory_search')) return '["categorical texture"]';
      if (turn === 'advisor_reference_selection') return '[]';
      if (turn === 'advisor_feedback' && stateMemory === 'workspace') {
        assert.match(fs.readdirSync(path.join(agents['echo-viewer'].workspace, 'memory')).join(' '),
          new RegExp(`${evidence.session_id}-independent\\.md`, 'u'));
      }
      if (turn.endsWith('_learning_note')) {
        return JSON.stringify({ lesson: `Compare categorical texture in ${turn}.`, effect: 'unknown' });
      }
      if (endEarlier && ['advisor_feedback', 'advisor_monitor_feedback'].includes(turn)) return 'END_CONSULTATION\nAgreed next steps.';
      return `Exchange ${turn}.`;
    },
  });
  let stateMemory;
  api.pluginConfig.advisorAgentId = 'echo-advisor';
  api.runtime.config = { current: () => ({ agents: { entries: agents } }) };
  api.runtime.agent = { resolveAgentWorkspaceDir: (config, id) => config.agents.entries[id].workspace };
  register(api);
  t.after(async () => {
    await api._hooks.get('gateway_stop')[0].handler();
    fs.rmSync(root, { force: true, recursive: true });
  });

  async function run(principal, memory = 'workspace', previousVersion) {
    stateMemory = memory;
    seen.clear();
    const owner = toolFor(api, 'echo_owner_session', ownerCtx(principal));
    const monitor = toolFor(api, 'echo_monitor_session', monitorCtx(principal));
    const first = api._runCalls.length;
    const created = await call(owner, createParams({ mode: 'full_training', conductor_mode: 'ai_monitor', learning_memory: memory }));
    if (previousVersion !== undefined) simulateExistingConsultation(api, created.session_id, previousVersion);
    await completeBlind(monitor, created, { protocol_id: 'rv-lite-extended', conductor_mode: 'ai_monitor' });
    assert.ok(api._runCalls.slice(first).every(({ message, sessionKey }) =>
      !/previous_lessons|memory_search|categorical texture|sealed_blind_record/u.test(message) && !sessionKey.includes('echo-reveal-')));
    const session_id = created.session_id;
    await call(monitor, { action: 'reveal', session_id });
    const post = { action: 'post_reveal', session_id };
    const result = (await call(monitor, post)).session.consultation;
    assert.equal(result.status, 'COMPLETE');
    assert.equal(result.next_action, undefined);
    const count = api._runCalls.length;
    assert.deepEqual((await call(monitor, post)).session.consultation, result);
    assert.equal(api._runCalls.length, count);
    return result;
  }

  const first = await run('owner-A');
  const dialogue = first.completed_turns.filter(({ turn }) => seen.get(turn).evidence.dialogue);
  for (const [partner, respondent, limit] of [['advisor', 'viewer', 5], ['monitor', 'advisor', 3]]) {
    const exchange = dialogue.filter(({ turn }) => seen.get(turn).evidence.dialogue.partner === partner);
    assert.equal(exchange.length, limit * 2);
    for (const [index, { role, turn }] of exchange.entries()) {
      assert.equal(role, index % 2 === 0 ? partner : respondent);
      assert.deepEqual(seen.get(turn).evidence.dialogue.remaining,
        { [partner]: limit - Math.ceil(index / 2), [respondent]: limit - Math.floor(index / 2) });
      assert.equal(seen.get(turn).evidence.dialogue.messages.length, index);
    }
  }
  const monitorReply = seen.get('advisor_monitor_feedback').evidence;
  assert.equal(monitorReply.learner_agent_id, 'echo-monitor');
  assert.match(monitorReply.monitor_reflection, /checkpoint questions/u);
  assert.deepEqual(monitorReply.dialogue.messages, [{ role: 'monitor', message: 'Exchange monitor_advisor_question.' }]);
  assert.equal(monitorReply.viewer_reflection, undefined);
  const advisorDelivery = api._runCalls.find(({ message }) => message.startsWith('ECHO-CLAW post-Reveal turn: advisor_monitor_feedback\n'));
  assert.match(advisorDelivery.sessionKey, /^agent:echo-advisor:/u);
  const monitorAdvisorNote = first.learning_memory.advisor_monitor_learning_note;
  assert.match(fs.readFileSync(path.join(agents['echo-advisor'].workspace, monitorAdvisorNote.file), 'utf8'), /Learner: echo-monitor/u);
  assert.equal(seen.get('viewer_independent_learning_note').evidence.dialogue, undefined);
  assert.match(seen.get('viewer_independent_learning_note').message, /ECHO-CLAW validates and writes/u);
  assert.match(seen.get('viewer_learning_note').message, /What did you learn/u);
  assert.deepEqual(seen.get('viewer_learning_note').evidence.dialogue.closure, { reason: 'limit_reached' });
  assert.deepEqual(seen.get('monitor_learning_note').evidence.dialogue.closure, { reason: 'limit_reached' });
  const receipts = Object.values(first.learning_memory);
  assert.equal(receipts.length, 5);
  assert.ok(receipts.every(receipt => receipt.status === 'SAVED'));
  assert.equal(new Set(receipts.map(receipt => receipt.file)).size, 5);

  endEarlier = true;
  await run('owner-A');
  assert.equal(seen.has('viewer_reply'), false);
  assert.deepEqual(seen.get('viewer_learning_note').evidence.dialogue.closure, { reason: 'participant_ended', by: 'advisor' });
  assert.deepEqual(seen.get('monitor_learning_note').evidence.dialogue.closure, { reason: 'participant_ended', by: 'advisor' });
  assert.match(seen.get('viewer_learning_note').message, /The advisor ended this consultation/u);
  assert.match(seen.get('monitor_learning_note').message, /The advisor ended this consultation/u);
  const viewerMatches = seen.get('advisor_feedback').evidence.memory_search.matches;
  const monitorMatches = seen.get('advisor_monitor_feedback').evidence.memory_search.matches;
  assert.equal(viewerMatches.length, 1);
  assert.doesNotMatch(viewerMatches[0].note, /advisor_monitor_learning_note/u);
  assert.equal(monitorMatches.length, 1);
  assert.match(monitorMatches[0].note, /advisor_monitor_learning_note/u);
  assert.equal(seen.get('viewer_learning_note').evidence.dialogue.messages.at(-1).message, 'Agreed next steps.');
  await run('owner-B');
  assert.deepEqual(seen.get('advisor_feedback').evidence.memory_search, { status: 'SEARCHED', matches: [] });
  const off = await run('owner-A', 'off');
  assert.deepEqual(off.learning_memory, { status: 'OFF' });
  assert.ok([...seen.keys()].every(name => !/_memory_search$|_learning_note$/u.test(name)));
  assert.match(seen.get('advisor_closure_viewer').message, /The advisor ended this consultation/u);
  assert.match(seen.get('monitor_closure_monitor').message, /The advisor ended this consultation/u);
  const previous = await run('owner-A', 'off', 1);
  assert.ok(previous.completed_turns.some(({ role, turn }) => role === 'viewer' && turn === 'viewer_monitor_reply'));
  assert.ok(!seen.has('advisor_monitor_feedback'));
  requestMonitor = false;
  const noConsultation = await run('owner-A');
  assert.ok(noConsultation.completed_turns.some(({ turn }) => turn === 'monitor_reflection'));
  assert.ok(!seen.has('advisor_monitor_feedback'));
  assert.ok(!seen.has('advisor_monitor_learning_note'));
  assert.equal(noConsultation.learning_memory.monitor_learning_note.status, 'SAVED');
  assert.match(noConsultation.learning_memory.monitor_learning_note.file, /-independent\.md$/u);
});

test('E5-6 activity journal projects one owner-only entry per completed session and adds later facts', async (t) => {
  const dataDir = tmp();
  const api = makeMockApi({
    dataDir,
    viewerReply(message) {
      const turn = /^ECHO-CLAW post-Reveal turn: (\w+)/u.exec(message)?.[1];
      if (!turn) return viewerReplyFor(message);
      if (turn === 'monitor_reflection') return 'CONSULT_MONITOR\nPrivate reflection about checkpoint neutrality.';
      if (['viewer_reply', 'advisor_monitor_feedback'].includes(turn)) return 'END_CONSULTATION\nPrivate dialogue that should stay out of the journal.';
      return 'Private post-Reveal response.';
    },
  });
  api.pluginConfig.advisorAgentId = 'echo-advisor';
  register(api);
  t.after(async () => {
    await api._hooks.get('gateway_stop')[0].handler();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const owner = toolFor(api, 'echo_owner_session', ownerCtx('journal-owner'));
  const otherOwner = toolFor(api, 'echo_owner_session', ownerCtx('other-owner'));
  const monitor = toolFor(api, 'echo_monitor_session', monitorCtx('journal-owner'));
  const params = { action: 'activity_log' };
  const blindArgs = { protocol_id: 'rv-lite-extended', conductor_mode: 'human_user' };
  const coachArgs = { ...blindArgs, conductor_mode: 'ai_monitor' };
  assert.ok(!monitor.parameters.properties.action.enum.includes(params.action));
  assert.equal((await call(monitor, params)).error.code, 'FORBIDDEN');

  const ordinary = await call(owner, createParams());
  assert.deepEqual(await call(owner, params), { entries: [] });
  await completeBlind(owner, ordinary, blindArgs);
  const blind = (await call(owner, params)).entries[0];
  assert.equal(blind.session_id, ordinary.session_id);
  assert.equal(blind.mode, 'manual');
  assert.match(blind.completed_at, /^\d{4}-\d{2}-\d{2}T/u);
  assert.match(blind.entry, /Sesja zwykła RV Lite Extended 1\.1\.0\. Prowadził człowiek\./u);
  assert.equal(blind.target, undefined);
  const feedback = await call(owner, { action: 'reveal', session_id: ordinary.session_id });
  const ordinaryEntry = (await call(owner, { ...params, language: 'en' })).entries[0];
  assert.equal(ordinaryEntry.target, feedback.title?.trim().replace(/\s+/gu, ' ') || feedback.target_id);
  assert.equal(ordinaryEntry.advisor_consultations, undefined);
  assert.match(ordinaryEntry.entry, /Standard session RV Lite Extended/u);
  assert.equal(ordinaryEntry.completed_at, blind.completed_at);
  assert.ok(!Object.hasOwn(ordinaryEntry, 'content'));

  const training = await call(owner, createParams({ ...coachArgs, mode: 'full_training', learning_memory: 'off' }));
  await completeBlind(monitor, training, coachArgs);
  await call(monitor, { action: 'reveal', session_id: training.session_id });
  const before = (await call(owner, params)).entries.find(e => e.session_id === training.session_id);
  assert.equal(before.mode, 'full_training');
  assert.match(before.entry, /Prowadził Monitor AI/u);
  assert.equal(before.advisor_consultations, undefined);
  const after = await call(monitor, { action: 'post_reveal', session_id: training.session_id });
  assert.equal(after.session.consultation.status, 'COMPLETE');
  await call(monitor, { action: 'close', session_id: training.session_id });

  const otherSession = await call(otherOwner, createParams());
  await completeBlind(otherOwner, otherSession, blindArgs);
  const beforeRead = api._runCalls.length;
  const journal = await call(owner, params);
  assert.deepEqual(await call(owner, params), journal);
  assert.equal(api._runCalls.length, beforeRead);
  assert.equal(journal.entries.length, 2);
  assert.deepEqual(journal.entries.find(e => e.session_id === training.session_id).advisor_consultations, ['viewer', 'monitor']);
  assert.doesNotMatch(JSON.stringify(journal), /Private reflection|Private dialogue|Private post-Reveal/u);
  assert.deepEqual((await call(otherOwner, params)).entries.map(e => e.session_id), [otherSession.session_id]);
  assert.deepEqual(await call(owner, { ...params, before_session_id: otherSession.session_id }), { entries: [] });

  const db = new DatabaseSync(path.join(dataDir, 'session-core.sqlite'));
  try {
    const row = { ...db.prepare('SELECT * FROM sessions WHERE session_id=?').get(ordinary.session_id) };
    const columns = Object.keys(row);
    const insert = db.prepare(`INSERT INTO sessions(${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`);
    for (let n = 0; n < 20; n += 1) {
      insert.run(...Object.values({ ...row, session_id: `journal-historical-${n}` }));
    }
  } finally { db.close(); }
  const first = await call(owner, params);
  const next = await call(owner, { ...params, before_session_id: first.next_before_session_id });
  assert.equal(first.entries.length, 20);
  assert.equal(next.entries.length, 2);
  assert.equal(next.next_before_session_id, undefined);
  assert.equal(new Set([...first.entries, ...next.entries].map(e => e.session_id)).size, 22);
});

test('OpenClaw 2026.12.1 local WebChat and CLI owner turns expose session tools without external requesterSenderId', async (t) => {
  const dataDir = tmp();
  const optOutApi = makeMockApi({ dataDir, singleLocalOwner: false });
  const api = makeMockApi({ dataDir });
  register(optOutApi);
  register(api);
  t.after(async () => {
    await api._hooks.get('gateway_stop')[0].handler();
    await optOutApi._hooks.get('gateway_stop')[0].handler();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const webchatOwner = {
    agentId: 'main',
    senderIsOwner: true,
    requesterSenderId: undefined,
    sessionKey: 'agent:main:main',
    sessionId: 'webchat-main',
    runId: 'run-webchat',
    messageChannel: 'webchat',
    assertInvocationCurrent() {},
  };
  const cliMonitor = {
    agentId: 'echo-monitor',
    senderIsOwner: true,
    requesterSenderId: undefined,
    sessionKey: 'agent:echo-monitor:main',
    sessionId: 'cli-monitor',
    runId: 'run-cli',
    assertInvocationCurrent() {},
  };
  assert.equal(toolFor(optOutApi, 'echo_owner_session', webchatOwner), null);
  assert.equal(toolFor(optOutApi, 'echo_monitor_session', cliMonitor), null);
  assert.equal(resolveHostRequesterPrincipal(webchatOwner), 'local-owner');
  assert.equal(resolveHostRequesterPrincipal(cliMonitor), 'local-owner');
  assert.equal(resolveHostRequesterPrincipal({ ...webchatOwner, senderIsOwner: false }), null);
  assert.equal(resolveHostRequesterPrincipal({ ...webchatOwner, messageChannel: 'telegram' }), null);
  assert.equal(resolveHostRequesterPrincipal({ agentId: 'main', senderIsOwner: true }), null);

  const owner = toolFor(api, 'echo_owner_session', webchatOwner);
  assert.ok(owner);
  const setupInfo = await call(owner, { action: 'training_setup' });
  assert.equal(setupInfo.advisor_agent_id, null);

  const created = await call(owner, createParams({ conductor_mode: 'ai_monitor' }));
  assert.ok(created.session_id);

  const cliOwner = toolFor(api, 'echo_owner_session', {
    ...webchatOwner,
    messageChannel: undefined,
    sessionKey: 'agent:main:separate-cli-chat',
  });
  assert.equal((await call(cliOwner, { action: 'status', session_id: created.session_id })).session_id, created.session_id);

  const monitor = toolFor(api, 'echo_monitor_session', cliMonitor);
  assert.ok(monitor);
  const status = await call(monitor, { action: 'status', session_id: created.session_id });
  assert.equal(status.session_id, created.session_id);

  const namedOwner = (id) => toolFor(api, 'echo_owner_session', { ...webchatOwner, requesterSenderId: id });
  const firstOwner = namedOwner('owner-A');
  const secondOwner = namedOwner('owner-B');
  const firstSession = await call(firstOwner, createParams());
  const secondSession = await call(secondOwner, createParams());
  assert.ok(firstSession.session_id);
  assert.ok(secondSession.session_id);
  assert.equal((await call(firstOwner, { action: 'status', session_id: firstSession.session_id })).session_id, firstSession.session_id);
  assert.equal((await call(secondOwner, { action: 'status', session_id: firstSession.session_id })).error.code, 'FORBIDDEN_SESSION_OWNER');
  assert.equal((await call(firstOwner, { action: 'status', session_id: secondSession.session_id })).error.code, 'FORBIDDEN_SESSION_OWNER');
  assert.equal((await call(firstOwner, { action: 'status', session_id: created.session_id })).error.code, 'FORBIDDEN_SESSION_OWNER');
  assert.equal((await call(owner, { action: 'status', session_id: firstSession.session_id })).error.code, 'FORBIDDEN_SESSION_OWNER');
  assert.equal(toolFor(api, 'echo_owner_session', { ...webchatOwner, senderIsOwner: false }), null);
  assert.equal(toolFor(api, 'echo_monitor_session', { ...cliMonitor, senderIsOwner: false }), null);
  assert.equal(toolFor(api, 'echo_owner_session', { ...webchatOwner, messageChannel: 'telegram' }), null);
  assert.equal(toolFor(api, 'echo_monitor_session', { ...cliMonitor, messageChannel: 'telegram' }), null);
});

test('First use explains AI Viewer and starts manual RCP only with the created ID', async () => {
  const api = makeMockApi();
  register(api);
  const tool = toolFor(api, 'echo_owner_session', ownerCtx());
  const guide = await call(tool, { action: 'training_setup' });
  assert.match(guide.owner_intro, /AI Viewer/);
  assert.equal((await call(tool, { action: 'start' })).error.code, 'SESSION_ID_REQUIRED');
  const stale = await call(tool, { action: 'start', session_id: '4588-e848' });
  assert.equal(stale.error.code, 'SESSION_NOT_FOUND');
  assert.match(stale.error.message, /create/);
  assert.equal(api.providerSends, 0);
  const session = await call(tool, guide.rcp_example);
  assert.equal(session.protocol_id, 'rcp');
  const session_id = session.session_id;
  assert.equal((await call(tool, { action: 'start', session_id })).state, 'BLIND_RUNNING');
  assert.equal((await call(tool, { action: 'run_next', session_id })).status, 'ACCEPTED');
  assert.equal(api.providerSends, 1);
});
