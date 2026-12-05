import { readFileSync } from 'node:fs';
import { registerEchoCli } from '../../installer/plugin-cli.mjs';
import { EchoOpenClawAdapter } from './adapter.mjs';
import { EchoError } from '../errors.mjs';

const advisorInstructions = readFileSync(new URL('../../agents/advisor/ECHO-ADVISOR.md', import.meta.url), 'utf8').trim();
const advisorOption = { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,63}$' };

const TOOL_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: { type: 'string', enum: ['create','status','training_setup','start','run_next','collect','continue','pause','resume','freeze_t9','freeze_adjunct','cancel','reveal','post_reveal','close'] },
    session_id: { type: 'string' },
    protocol_id: { type: 'string', enum: ['rcp','rv-lite-core','rv-lite-extended','telepathy'] },
    protocol_version: { type: 'string' },
    conductor_mode: { type: 'string', enum: ['human_user','ai_monitor'] },
    tasking_mode: { type: 'string', enum: ['neutral_code','no_code'] },
    mode: { type: 'string', enum: ['manual','training','automation','full_training'] },
    language: { type: 'string', enum: ['pl','en'] },
    human_blindness: { type: 'string', enum: ['BLIND','USER_KNOWN','PARTIALLY_KNOWN'] },
    viewer_blindness: { type: 'string', enum: ['BLIND','KNOWN_TARGET_TRAINING'] },
    target_exposure_class: { type: 'string', enum: ['public','private'] },
    target_id: { type: 'string' },
    reason: { type: 'string' },
    questions: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string', minLength: 1 } },
    instruction: { type: 'string', minLength: 1 },
  },
  required: ['action'],
};

const monitorParameters = {
  ...TOOL_PARAMETERS,
  properties: {
    ...TOOL_PARAMETERS.properties,
    action: { ...TOOL_PARAMETERS.properties.action, enum: TOOL_PARAMETERS.properties.action.enum.filter(action => action !== 'training_setup') },
    mode: { ...TOOL_PARAMETERS.properties.mode, enum: TOOL_PARAMETERS.properties.mode.enum.filter(mode => mode !== 'full_training') },
  },
};

const sessionGuidance = (toolName) => [
  `For Remote Viewing (RV), RCP, RV Lite, or Telepathy, use ${toolName}.`,
  'Follow the state returned by the tool. After a successful Reveal, call post_reveal before close to obtain the review and note prompts. If the tool is unavailable, stop and report the blocker; never simulate an RV step from memory.',
  'For operator diagnostics, use openclaw echo-claw doctor.' + (toolName === 'echo_owner_session'
    ? ' For ECHO setup or full training, call training_setup and relay its current guidance to the owner.'
    : ''),
].join('\n');

function resultEnvelope(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], details: value };
}
function errorEnvelope(error) {
  const details = { ok: false, error: { code: error?.code ?? 'ECHO_OPENCLAW_ERROR', message: String(error?.message ?? error) } };
  return resultEnvelope(details);
}

function createConcreteTool({ name, description, adapter, coreContextFactory, toolContext }) {
  return {
    name,
    label: name === 'echo_owner_session' ? 'ECHO-CLAW Owner Session' : 'ECHO-CLAW Monitor Session',
    description,
    parameters: name === 'echo_owner_session' ? TOOL_PARAMETERS : monitorParameters,
    executionMode: 'sequential',
    async execute(_toolCallId, params) {
      try {
        const ctx = coreContextFactory(toolContext);
        const assertCurrent = toolContext.assertInvocationCurrent ?? (() => {});
        if (params.action === 'run_next') return resultEnvelope(await adapter.runNext(ctx, params.session_id, { assertCurrent }));
        if (params.action === 'collect') return resultEnvelope(await adapter.collectRun(ctx, params.session_id, { assertCurrent }));
        return resultEnvelope(await adapter.perform(ctx, params.action, params, { assertCurrent }));
      } catch (error) {
        if (error instanceof EchoError || error?.code) return errorEnvelope(error);
        throw error;
      }
    },
  };
}

export function createEchoPluginDefinition() {
  let adapter = null;
  const getAdapter = (api) => {
    if (!adapter) adapter = new EchoOpenClawAdapter({ api, config: api.pluginConfig ?? {} });
    return adapter;
  };

  return {
    id: 'echo-claw',
    name: 'ECHO-CLAW',
    description: 'Blind Remote Viewing session orchestration with durable Session Core, Vault, Reveal Gate, and OpenClaw Viewer continuity.',
    configSchema: {
      type: 'object', additionalProperties: false,
      properties: {
        dataDir: { type: 'string' },
        ownerAgentId: { type: 'string', default: 'main' },
        monitorAgentId: { type: 'string', default: 'echo-monitor' },
        viewerAgentId: { type: 'string', default: 'echo-viewer' },
        advisorAgentId: advisorOption,
      },
    },
    register(api) {
      const mode = api.registrationMode;
      if (!mode || ['cli-metadata', 'discovery', 'full'].includes(mode)) registerEchoCli(api);
      if (mode && !['full', 'tool-discovery'].includes(mode)) return;
      api.registerTool({
        contextVersion: 2,
        create(toolContext) {
          if (toolContext.agentId === api.pluginConfig?.advisorAgentId || toolContext.senderIsOwner !== true || !toolContext.requesterSenderId || toolContext.agentId !== (api.pluginConfig?.ownerAgentId ?? 'main')) return null;
          const a = getAdapter(api);
          return createConcreteTool({ name: 'echo_owner_session', description: 'Create and conduct blind Remote Viewing (RV), RCP, RV Lite, and Telepathy sessions as the OpenClaw-verified owner.', adapter: a, coreContextFactory: (tc) => a.ownerContext(tc), toolContext });
        },
      }, { name: 'echo_owner_session', promptGuidance: sessionGuidance('echo_owner_session') });

      api.registerTool({
        contextVersion: 2,
        create(toolContext) {
          if (toolContext.agentId === api.pluginConfig?.advisorAgentId || toolContext.agentId !== (api.pluginConfig?.monitorAgentId ?? 'echo-monitor') || !toolContext.requesterSenderId) return null;
          const a = getAdapter(api);
          return createConcreteTool({ name: 'echo_monitor_session', description: 'Conduct ECHO-CLAW sessions as the configured blind AI Monitor for the host-trusted requester. Core owner binding and conductor mode remain authoritative.', adapter: a, coreContextFactory: (tc) => a.monitorContext(tc), toolContext });
        },
      }, { name: 'echo_monitor_session', promptGuidance: sessionGuidance('echo_monitor_session') });

      if (api.registrationMode && api.registrationMode !== 'full') return;
      const a = getAdapter(api);
      api.on('before_prompt_build', (_event, ctx) => {
        if (ctx.agentId === (api.pluginConfig?.viewerAgentId ?? 'echo-viewer')) return;
        const isOwnerAgent = ctx.agentId === (api.pluginConfig?.ownerAgentId ?? 'main');
        const isMonitorAgent = ctx.agentId === (api.pluginConfig?.monitorAgentId ?? 'echo-monitor');
        if (ctx.agentId && ctx.agentId === api.pluginConfig?.advisorAgentId) {
          if (!isOwnerAgent && !isMonitorAgent) return { appendSystemContext: advisorInstructions };
          return;
        }
        if (isOwnerAgent || isMonitorAgent) {
          const setupGuidance = isOwnerAgent
            ? ' For ECHO setup or full training consult training_setup, or direct the owner to openclaw echo-claw doctor if tool access is unavailable.'
            : '';
          return { appendSystemContext: 'For ECHO-CLAW RV, RCP, RV Lite, or Telepathy: if the required ECHO session tool is unavailable, stop and report the blocker. Never simulate the session from memory.' + setupGuidance };
        }
      });
      api.on('before_model_request', async (event, ctx) => a.handleBeforeModelRequest(event, ctx), { priority: 1000, timeoutMs: 10000 });
      api.on('model_call_started', (event, ctx) => { a.handleModelCallStarted(event, ctx); });
      api.on('model_call_ended', (event, ctx) => { a.handleModelCallEnded(event, ctx); });
      api.on('gateway_stop', async () => { a.close(); });
      api.logger?.info?.('ECHO-CLAW runtime registered');
    },
  };
}
