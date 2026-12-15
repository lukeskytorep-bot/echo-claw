import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { EchoSessionEngine, normalizeExternalTargetCode } from '../session-engine.mjs';
import { ecjSha256 } from '../canonical.mjs';
import { createExecutionAuthority } from '../security.mjs';
import { importBundledTargets } from '../target-library.mjs';
import { resolveProtocol } from '../protocol-runtime.mjs';
import { EchoError } from '../errors.mjs';
import { EchoOpenClawStore } from './integration-store.mjs';
import { renderViewerPrompt, strictT10SupportVerifier } from './prompt-renderer.mjs';
import { postRevealGuidance } from './post-reveal-guidance.mjs';
import { completedAdvisorConsultations, consultationSummary, learnerRole, reviewMessage, reviewTurns } from './post-reveal-training.mjs';
import { advisorReferences, learningWorkspaces, parseWorkspaceReply, previousLessons, searchAdvisorMemory, searchLearningNotes, workspaceNote } from './learning-workspace.mjs';
import { sessionActivityEntry } from './session-activity.mjs';
import { strictBlindNeutralityVerifier } from './neutrality-verifier.mjs';
import { normalizeLanguage } from '../execution-profile.mjs';
import { buildOwnerHelp, OWNER_INTRO_VERSION } from './owner-help.mjs';

function sha256Json(value) { return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function safeId(value) { return String(value).replace(/[^A-Za-z0-9._-]/gu, '_'); }
function terminalText(result) {
  const v = result?.terminalReply;
  if (typeof v === 'string') return v;
  if (v && typeof v.text === 'string') return v.text;
  if (v && typeof v.rawText === 'string') return v.rawText;
  if (typeof result?.text === 'string') return result.text;
  return '';
}
function providerId(ctx, event = null) { return [event?.provider ?? ctx?.modelProviderId ?? ctx?.provider ?? 'unknown', event?.model ?? ctx?.modelId ?? ctx?.model ?? 'unknown'].join('/'); }
function expandHome(value) { const v=String(value); return v === '~' ? os.homedir() : v.startsWith('~/') || v.startsWith('~\\') ? path.join(os.homedir(), v.slice(2)) : v; }
function normalizeDataDir(value) { return path.resolve(expandHome(value)); }

export const ECHO_OPENCLAW_COMPAT = Object.freeze({
  host: 'OpenClaw',
  tested_release: '2026.11.7',
  viewer_runtime: 'plugin-owned persistent subagent session',
  required_model_gate: 'before_model_request',
  unsupported_transport_policy: 'fail-closed if no ECHO physical receipt is produced',
});

export function resolveHostRequesterPrincipal(toolCtx, singleLocalOwner = true) {
  if (typeof toolCtx?.requesterSenderId === 'string' && toolCtx.requesterSenderId.trim()) return toolCtx.requesterSenderId.trim();
  if (
    singleLocalOwner === true &&
    toolCtx?.senderIsOwner === true &&
    typeof toolCtx?.assertInvocationCurrent === 'function' &&
    typeof toolCtx?.sessionKey === 'string' &&
    toolCtx.sessionKey.trim() &&
    (!toolCtx?.messageChannel || toolCtx.messageChannel === 'webchat')
  ) {
    return 'local-owner';
  }
  return null;
}

export class EchoOpenClawAdapter {
  constructor({ api, config = {}, coreDbPath = null, integrationDbPath = null, waitTimeoutMs = 60000 } = {}) {
    if (!api?.runtime?.subagent || !api?.runtime?.system) throw new EchoError('OPENCLAW_RUNTIME_REQUIRED', 'OpenClaw subagent and system runtime helpers are required');
    this.api = api;
    this.config = {
      ...config,
      ownerAgentId: config.ownerAgentId ?? 'main',
      monitorAgentId: config.monitorAgentId ?? 'echo-monitor',
      viewerAgentId: config.viewerAgentId ?? 'echo-viewer',
      viewerMode: config.viewerMode === 'self' ? 'self' : 'dedicated',
      dataDir: normalizeDataDir(config.dataDir ?? path.join(os.homedir(), '.openclaw', 'echo-claw')),
    };
    fs.mkdirSync(this.config.dataDir, { recursive: true });
    const viewerIds = [...new Set([this.config.viewerAgentId, this.config.ownerAgentId])];
    this.authority = createExecutionAuthority({ monitorAgentIds: [this.config.monitorAgentId], viewerAgentIds: viewerIds });
    this.core = new EchoSessionEngine({ authority: this.authority, dbPath: coreDbPath ?? path.join(this.config.dataDir, 'session-core.sqlite') });
    this.store = new EchoOpenClawStore(integrationDbPath ?? path.join(this.config.dataDir, 'openclaw-integration.sqlite'));
    this.systemCtx = this.authority.fromHostFacts({ actorKind: 'system', requesterPrincipalId: 'system:echo-claw' });
    importBundledTargets(this.core, this.systemCtx);
    this.waitTimeoutMs = waitTimeoutMs;
  }

  close() {
    if (this._closed) return;
    this._closed = true;
    this.store.close();
    this.core.close();
  }

  effectiveViewerAgentId() {
    return this.config.viewerMode === 'self' ? this.config.ownerAgentId : this.config.viewerAgentId;
  }

  ownerContext(toolCtx) {
    const principal = resolveHostRequesterPrincipal(toolCtx, this.config.singleLocalOwner);
    if (toolCtx?.sessionKey?.includes(':subagent:echo-')) throw new EchoError('OWNER_CONTEXT_REQUIRED', 'owner tool is forbidden inside ECHO subagent sessions');
    if (toolCtx?.agentId === this.config.advisorAgentId || toolCtx?.senderIsOwner !== true || !principal || toolCtx?.agentId !== this.config.ownerAgentId) throw new EchoError('OWNER_CONTEXT_REQUIRED', 'host-verified owner sender on the configured owner-facing agent is required');
    return this.authority.fromHostFacts({ actorKind: 'owner', principalId: principal, requesterPrincipalId: principal, agentId: toolCtx.agentId, sessionKey: toolCtx.sessionKey, sessionId: toolCtx.sessionId, runId: toolCtx.runId });
  }

  monitorContext(toolCtx) {
    const principal = resolveHostRequesterPrincipal(toolCtx, this.config.singleLocalOwner);
    if (toolCtx?.agentId === this.config.advisorAgentId || toolCtx?.agentId !== this.config.monitorAgentId || !principal) throw new EchoError('MONITOR_CONTEXT_REQUIRED', 'configured Monitor plus host-trusted requester identity required');
    return this.authority.fromHostFacts({ actorKind: 'agent', agentId: toolCtx.agentId, requesterPrincipalId: principal, sessionKey: toolCtx.sessionKey, sessionId: toolCtx.sessionId, runId: toolCtx.runId });
  }

  coreContext(ownerPrincipalId) {
    return this.authority.fromHostFacts({ actorKind: 'system', requesterPrincipalId: ownerPrincipalId });
  }

  #assertConductorExecution(ctx, sessionId) {
    const visible = this.core.getSession(ctx, sessionId);
    const internal = this.core.getSession(this.systemCtx, sessionId);
    this.authority.requireConductor(ctx, internal);
    return visible;
  }

  viewerSessionKey(sessionId, viewerAgentId = this.effectiveViewerAgentId()) {
    const prefix = viewerAgentId === this.config.ownerAgentId ? 'echo-blind-' : 'echo-';
    return `agent:${viewerAgentId}:subagent:${prefix}${safeId(sessionId)}`;
  }

  #inspectAdvisorReadiness() {
    const advisorId = this.config.advisorAgentId ?? null;
    if (!advisorId) {
      return { status: 'not_configured', registered: false, model: null, can_attempt_full_training: false };
    }
    if (!this.#isSeparateAdvisor(advisorId)) {
      return { status: 'invalid_binding', registered: false, model: null, can_attempt_full_training: false };
    }
    let cfg = null;
    try { cfg = this.api.runtime.config?.current?.() ?? null; } catch { cfg = null; }
    const entries = cfg?.agents?.entries;
    if (entries && typeof entries === 'object') {
      if (!(advisorId in entries)) {
        return { status: 'not_registered', registered: false, model: null, can_attempt_full_training: false };
      }
      const entry = entries[advisorId] ?? {};
      const rawModel = entry.model?.primary ?? (typeof entry.model === 'string' ? entry.model : null)
        ?? cfg?.agents?.defaults?.model?.primary ?? (typeof cfg?.agents?.defaults?.model === 'string' ? cfg.agents.defaults.model : null);
      let workspaceReady = null;
      if (typeof this.api.runtime.agent?.resolveAgentWorkspaceDir === 'function') {
        try {
          const dir = this.api.runtime.agent.resolveAgentWorkspaceDir(cfg, advisorId);
          workspaceReady = typeof dir === 'string' && fs.existsSync(dir) && fs.statSync(dir).isDirectory();
        } catch { workspaceReady = false; }
      }
      if (workspaceReady === false) {
        return { status: 'workspace_not_ready', registered: true, model: rawModel ?? 'not_checked', can_attempt_full_training: false };
      }
      return { status: 'configured_provider_unverified', registered: true, model: rawModel ?? 'not_checked', can_attempt_full_training: true };
    }
    return { status: 'not_checked', registered: 'not_checked', model: 'not_checked', can_attempt_full_training: true };
  }

  prepareSession(ctx, input = {}) {
    const fullTraining = input.mode === 'full_training';
    const turnLimit = input.consultation_turn_limit ?? 5;
    const memory = input.learning_memory ?? 'workspace';
    if (fullTraining) {
      this.authority.requireRole(ctx, ['human_user']);
      if (!this.config.advisorAgentId) throw new EchoError('ADVISOR_REQUIRED', 'Full training requires a separate OpenClaw Advisor. Run openclaw echo-claw setup --advisor-agent <id> --accept-capabilities.');
      if (!this.#isSeparateAdvisor(this.config.advisorAgentId)) throw new EchoError('INVALID_ADVISOR_AGENT', 'Advisor must be separate from the owner, Viewer and Monitor.');
      const readiness = this.#inspectAdvisorReadiness();
      if (readiness.status === 'not_registered') {
        throw new EchoError('ADVISOR_NOT_READY', `Configured Advisor "${this.config.advisorAgentId}" is not registered in OpenClaw config. Run openclaw echo-claw setup --advisor-agent ${this.config.advisorAgentId} --accept-capabilities and openclaw echo-claw doctor --json.`);
      }
      if (readiness.status === 'workspace_not_ready') {
        throw new EchoError('ADVISOR_NOT_READY', `Configured Advisor "${this.config.advisorAgentId}" workspace is unavailable. Run openclaw echo-claw doctor --json before full training.`);
      }
      if (!['workspace', 'off'].includes(memory)) throw new EchoError('INVALID_LEARNING_MEMORY', 'Learning memory must be workspace or off.');
      if (![2, 5].includes(turnLimit)) throw new EchoError('INVALID_CONSULTATION_TURN_LIMIT', 'Consultation turn limit must be 2 or 5.');
    }
    const hasExternalCode = input.external_target_code !== undefined && input.external_target_code !== null;
    const requestedMode = fullTraining ? 'training' : (input.mode ?? 'manual');
    const requestedConductor = input.conductor_mode ?? (ctx.role === 'ai_monitor' ? 'ai_monitor' : 'human_user');
    const requestedTasking = input.tasking_mode ?? 'neutral_code';
    let normalizedExternalCode = null;
    if (hasExternalCode) {
      if (input.target_id !== undefined && input.target_id !== null) {
        throw new EchoError('CONFLICTING_TARGET_OPTIONS', 'Cannot combine external_target_code with library target_id.');
      }
      if (fullTraining || requestedMode !== 'manual' || requestedConductor !== 'human_user') {
        throw new EchoError('EXTERNAL_TARGET_MODE_UNSUPPORTED', 'External target code is only supported for manual sessions led by human_user.');
      }
      if (requestedTasking !== 'neutral_code') {
        throw new EchoError('EXTERNAL_TARGET_MODE_UNSUPPORTED', 'External target code requires tasking_mode: neutral_code.');
      }
      normalizedExternalCode = normalizeExternalTargetCode(input.external_target_code);
    }
    const viewerAgentId = this.effectiveViewerAgentId();
    const protocol = resolveProtocol(input.protocol_id ?? 'rv-lite-extended', input.protocol_version ?? (input.protocol_id === 'rcp' ? '1.5a' : input.protocol_id === 'telepathy' ? '1.1' : '1.1.0'));
    const session = this.core.createSession(ctx, {
      mode: requestedMode,
      protocol_id: protocol.id,
      protocol_version: protocol.version,
      conductor_mode: requestedConductor,
      tasking_mode: requestedTasking,
      human_blindness: input.human_blindness ?? (hasExternalCode ? 'USER_KNOWN' : 'BLIND'),
      viewer_blindness: input.viewer_blindness ?? 'BLIND',
      target_exposure_class: input.target_exposure_class ?? 'public',
      viewer_agent_id: viewerAgentId,
      language: input.language === undefined || input.language === null ? 'en' : normalizeLanguage(input.language),
    });
    if (hasExternalCode) {
      this.core.commitExternalTargetCode(ctx, session.session_id, normalizedExternalCode);
    } else {
      this.core.reserveTarget(ctx, session.session_id, { target_id: input.target_id ?? null });
      this.core.commitReservedTarget(ctx, session.session_id);
    }
    const key = this.viewerSessionKey(session.session_id, viewerAgentId);
    this.core.bindViewer(ctx, session.session_id, key);
    const internal = this.core.getSession(this.systemCtx, session.session_id);
    this.store.bindViewer({ echoSessionId: session.session_id, ownerPrincipalId: internal.owner_principal_id, viewerAgentId, viewerSessionKey: key, coreViewerSessionId: key });
    if (fullTraining) {
      const monitor = session.conductor_mode === 'ai_monitor' ? this.config.monitorAgentId : null;
      this.store.bindPostRevealTraining(session.session_id, viewerAgentId, this.config.advisorAgentId,
        monitor, turnLimit, memory === 'workspace', this.#availableWorkspaces({
          viewer_agent_id: viewerAgentId,
          advisor_agent_id: this.config.advisorAgentId,
          monitor_agent_id: monitor,
        }));
    }
    return this.#withConsultation(this.core.getSession(ctx, session.session_id));
  }

  #isSeparateAdvisor(advisor) {
    return typeof advisor === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/u.test(advisor)
      && ![this.config.ownerAgentId, this.config.viewerAgentId, this.config.monitorAgentId].includes(advisor);
  }

  #isSelfViewerWorkspaceExclusive() {
    return this.config.selfViewerPrivateWorkspace === true && this.store.countDistinctOwners() <= 1;
  }

  #availableWorkspaces(binding) {
    const allowSelfViewer = binding.viewer_agent_id === this.config.ownerAgentId;
    return learningWorkspaces(this.api.runtime, {
      owner: this.config.ownerAgentId, viewer: binding.viewer_agent_id,
      monitor: binding.monitor_agent_id ?? this.config.monitorAgentId, advisor: binding.advisor_agent_id,
    }, this.config.dataDir, { allowSelfViewer, selfViewerPrivateWorkspace: this.#isSelfViewerWorkspaceExclusive() });
  }

  #boundWorkspaces(binding) {
    const current = this.#availableWorkspaces(binding);
    return Object.fromEntries(Object.entries(binding.workspaces).filter(([role, dir]) => current[role] === dir));
  }

  #consultationStatus(session, binding, replies, { feedback, save = false, assertCurrent = () => {} } = {}) {
    const summary = consultationSummary(binding, replies, postRevealGuidance(session));
    if (!binding.learning_memory) return { ...summary, learning_memory: { status: 'OFF' } };
    const roots = this.#boundWorkspaces(binding);
    const sharedSelfBlocked = binding.viewer_agent_id === this.config.ownerAgentId && !this.#isSelfViewerWorkspaceExclusive();
    const principal = this.store.getBinding(session.session_id).owner_principal_id;
    if (binding.dialogue_version >= 1) {
      const notes = reviewTurns(binding, replies, postRevealGuidance(session)).filter(({ noteStage }) => noteStage);
      const learning = Object.fromEntries(notes.map(turn => {
        const { name, role, noteStage } = turn;
        const row = replies.get(name);
        let receipt;
        if (role === 'viewer' && sharedSelfBlocked) {
          receipt = { status: 'SHARED_WORKSPACE_BLOCKED', reason: 'Owner workspace exclusivity is not proven; skipping write to shared native memory index.' };
        } else if (!roots[role]) receipt = { status: 'WORKSPACE_UNAVAILABLE' };
        else if (row?.state !== 'COMPLETE') {
          receipt = { status: row?.state === 'FAILED' && row.attempt >= 2 ? 'PROPOSAL_FAILED' : 'AWAITING_PROPOSAL' };
        } else if (!feedback) receipt = { status: 'AWAITING_VERIFICATION' };
        else {
          if (save) assertCurrent();
          receipt = workspaceNote({ role, workspace: roots[role], principal, learner: binding[`${learnerRole(turn)}_agent_id`],
            session, feedback, reply: row.reply, stage: noteStage, save });
        }
        return [name, receipt];
      }));
      const retryWrite = notes.some(({ name, role }) => roots[role] && replies.get(name)?.state === 'COMPLETE'
        && ['PENDING_WRITE', 'WORKSPACE_UNAVAILABLE'].includes(learning[name].status));
      if (sharedSelfBlocked) {
        learning.viewer_workspace_policy = {
          status: 'SHARED_WORKSPACE_BLOCKED',
          reason: 'Owner workspace exclusivity is not proven; skipping write to shared native memory index.',
        };
      }
      return { ...summary, learning_memory: learning,
        ...(retryWrite && summary.status === 'COMPLETE' ? { next_action: 'post_reveal' } : {}) };
    }
    const authors = [['viewer', 'viewer'], ['advisor', 'advisor']];
    if (binding.monitor_agent_id) authors.push(['monitor', 'monitor']);
    if (binding.workspaces.advisor && replies.has('advisor_monitor_memory_search')) authors.push(['advisor_monitor', 'advisor']);
    const learning = Object.fromEntries(authors.map(([kind, role]) => {
      const row = replies.get(`${kind}_learning_note`);
      if (role === 'viewer' && sharedSelfBlocked) return [kind, { status: 'SHARED_WORKSPACE_BLOCKED' }];
      if (!roots[role]) return [kind, { status: 'WORKSPACE_UNAVAILABLE' }];
      if (row?.state !== 'COMPLETE') {
        return [kind, { status: row?.state === 'FAILED' && row.attempt >= 2 ? 'PROPOSAL_FAILED' : 'AWAITING_PROPOSAL' }];
      }
      if (!feedback) return [kind, { status: 'AWAITING_VERIFICATION' }];
      if (save) assertCurrent();
      const learner = binding[`${kind.includes('monitor') ? 'monitor' : 'viewer'}_agent_id`];
      // E5-4 wrote the Monitor's own notes using the Viewer key.
      if (kind === 'monitor') {
        const previous = workspaceNote({ role, workspace: roots[role], principal, learner: binding.viewer_agent_id,
          session, feedback, reply: row.reply, save: false });
        if (previous.status === 'SAVED') return [kind, previous];
      }
      return [kind, workspaceNote({ role, workspace: roots[role], principal, learner, session, feedback, reply: row.reply, save })];
    }));
    const retryWrite = authors.some(([kind, role]) => roots[role] && replies.get(`${kind}_learning_note`)?.state === 'COMPLETE'
      && ['PENDING_WRITE', 'WORKSPACE_UNAVAILABLE'].includes(learning[kind].status));
    return { ...summary, learning_memory: learning,
      ...(retryWrite && summary.status === 'COMPLETE' ? { next_action: 'post_reveal' } : {}) };
  }

  #withConsultation(session, ctx) {
    const binding = this.store.getPostRevealTraining(session.session_id);
    if (!binding) return session;
    const revealed = ['REVEALED', 'POST_REVEAL', 'CLOSED'].includes(session.state);
    return {
      ...session,
      training_mode: 'full_training',
      consultation: revealed
        ? this.#consultationStatus(session, binding, this.store.getPostRevealTurns(session.session_id),
          { feedback: this.core.getTargetFeedback(ctx, session.session_id) })
        : { status: 'AWAITING_REVEAL' },
    };
  }

  async #runConsultation(session, feedback, binding, assertCurrent, { startOnly = false } = {}) {
    const sessionId = session.session_id;
    const allowedViewers = [this.config.viewerAgentId, this.config.ownerAgentId];
    if (binding.advisor_agent_id !== this.config.advisorAgentId || !this.#isSeparateAdvisor(binding.advisor_agent_id)
        || !allowedViewers.includes(binding.viewer_agent_id)
        || (binding.monitor_agent_id && binding.monitor_agent_id !== this.config.monitorAgentId)) {
      throw new EchoError('CONSULTATION_ROLE_BINDING_CHANGED', 'Restore the original Viewer, Advisor and participating Monitor bindings to continue this consultation.');
    }
    const guidance = postRevealGuidance(session);
    const acceptedResults = this.core.getBlindRecoveryContext(this.systemCtx, sessionId).accepted_results;
    const monitorInterventions = binding.monitor_agent_id ? {
      adjuncts: this.core.getFrozenAdjuncts(this.systemCtx, sessionId).map(({ step_instance_id, instruction_text }) => ({ step_instance_id, instruction_text })),
      t9_questions: JSON.parse(this.core.getSession(this.systemCtx, sessionId).telepathy_tasking_questions_json ?? '[]').map(({ text }) => text),
    } : undefined;
    const summarize = (replies, save = false) => this.#consultationStatus(session, binding, replies, { feedback, save, assertCurrent });
    const deadline = Date.now() + this.waitTimeoutMs;

    while (true) {
      const replies = this.store.getPostRevealTurns(sessionId);
      const extended = binding.dialogue_version >= 1;
      const summary = summarize(replies, extended && !startOnly);
      if (summary.status === 'COMPLETE') return startOnly || extended ? summary : summarize(replies, true);
      if (!summary.next_action || Date.now() >= deadline || (startOnly && summary.status !== 'READY')) return summary;
      const turn = reviewTurns(binding, replies, guidance).find(({ name }) => name === summary.next_turn);
      const agentId = binding[`${turn.role}_agent_id`];
      assertCurrent();
      let active = replies.get(turn.name);
      if (active?.state !== 'RUNNING') {
        const roots = this.#boundWorkspaces(binding);
        const workspaceData = {};
        const learner = binding[`${learnerRole(turn)}_agent_id`];
        const principal = this.store.getBinding(sessionId).owner_principal_id;
        if (turn.role === 'advisor') {
          const selected = parseWorkspaceReply(replies.get('advisor_reference_selection')?.reply);
          const corrected = parseWorkspaceReply(replies.get('advisor_reference_retry')?.reply);
          if (turn.name === 'advisor_reference_selection' || turn.name === 'advisor_reference_retry') {
            workspaceData.advisor_library = advisorReferences(roots.advisor);
            if (turn.name.endsWith('_retry')) workspaceData.selection_issues = selected?.issues;
          } else if (turn.learner !== 'monitor') {
            const selection = corrected?.selection ?? selected?.selection ?? selected;
            workspaceData.advisor_library = advisorReferences(roots.advisor, selection ?? []);
          }
          if (!extended && binding.learning_memory && (!turn.workspaceTurn || turn.name.endsWith('_learning_note'))) {
            const queryTurn = learnerRole(turn) === 'monitor' ? 'advisor_monitor_memory_search' : 'advisor_memory_search';
            const request = replies.get(queryTurn)?.reply;
            if (request) workspaceData.memory_search = await searchAdvisorMemory({
              runtime: this.api.runtime, workspace: roots.advisor, agentId, principal, learner, sessionId,
              request, timeoutMs: deadline - Date.now(), assertCurrent,
            });
          }
        } else if (binding.learning_memory) {
          workspaceData.previous_lessons = previousLessons(roots[turn.role], turn.role, principal, learner, sessionId);
          if (turn.role === 'monitor' && workspaceData.previous_lessons.length === 0) {
            workspaceData.previous_lessons = previousLessons(roots.monitor, 'monitor', principal, binding.viewer_agent_id, sessionId);
          }
        }
        if (extended && binding.learning_memory) {
          const request = replies.get(turn.queryTurn)?.reply;
          if (request) workspaceData.memory_search = searchLearningNotes({
            workspace: roots[turn.role], role: turn.role, principal, learner, sessionId, request,
          });
          if (turn.role === 'viewer' && summary.learning_memory.viewer_independent_learning_note && !turn.noteStage) {
            workspaceData.independent_note_receipt = summary.learning_memory.viewer_independent_learning_note;
          }
        }
        assertCurrent();
        if (Date.now() >= deadline) return summarize(this.store.getPostRevealTurns(sessionId));
        const message = reviewMessage({ turn, session, feedback, acceptedResults, monitorInterventions, replies, binding, workspaceData });
        const attempt = this.store.claimPostRevealTurn(sessionId, turn.name);
        if (!attempt) return summarize(this.store.getPostRevealTurns(sessionId));
        let launched;
        try {
          launched = await this.api.runtime.subagent.run({
            sessionKey: `agent:${agentId}:subagent:echo-reveal-${safeId(sessionId)}-${turn.role}${extended ? `-${turn.name}` : ''}`,
            message,
            promptMode: 'minimal',
            disableTools: true,
            deliver: false,
            assertCurrent,
          });
        } catch {
          return summarize(this.store.getPostRevealTurns(sessionId));
        }
        if (typeof launched?.runId !== 'string' || !launched.runId) return summarize(this.store.getPostRevealTurns(sessionId));
        this.store.recordPostRevealRun(sessionId, turn.name, attempt, launched.runId);
        active = { attempt, run_id: launched.runId };
        if (startOnly) return summarize(this.store.getPostRevealTurns(sessionId));
      }
      let waited;
      try {
        waited = await this.api.runtime.subagent.waitForRun({
          runId: active.run_id,
          timeoutMs: Math.max(1, deadline - Date.now()),
        });
      } catch {
        return summarize(this.store.getPostRevealTurns(sessionId));
      }
      assertCurrent();
      if (waited?.retryableTransportError || waited?.pendingError) return summarize(this.store.getPostRevealTurns(sessionId));
      const reply = waited?.status === 'ok' ? terminalText(waited).trim() : '';
      // An observation failure or deadline without a terminal receipt does not authorize another run.
      const observedTerminal = Number.isFinite(waited?.endedAt);
      if (!reply && (!observedTerminal || !['ok', 'error', 'timeout'].includes(waited.status))) {
        return summarize(this.store.getPostRevealTurns(sessionId));
      }
      const issue = waited.status === 'timeout' ? 'HOST_RUN_TIMED_OUT'
        : waited.status === 'error' ? 'HOST_RUN_FAILED'
        : !reply ? 'EMPTY_REPLY' : reply.length > 4000 ? 'REPLY_TOO_LONG' : null;
      let storedReply = reply;
      if (!issue && ['advisor_reference_selection', 'advisor_reference_retry'].includes(turn.name)) {
        const selection = parseWorkspaceReply(reply);
        const { issues = [] } = advisorReferences(this.#boundWorkspaces(binding).advisor, selection);
        storedReply = JSON.stringify({ selection, issues });
      }
      this.store.finishPostRevealTurn(sessionId, turn.name, active.attempt, active.run_id,
        issue ? { issue } : { reply: storedReply });
      if (issue) return summarize(this.store.getPostRevealTurns(sessionId));
    }
  }

  #coreAuditHas(coreCtx, sessionId, eventType, predicate = () => true) {
    return this.core.auditTrail(coreCtx, sessionId).some((event) => event.event_type === eventType && predicate(event.payload ?? {}));
  }

  #reconcilePendingViewerContextLoss(binding, { generation = null } = {}) {
    const pendingEvent = this.store.pendingRuntimeEvent('VIEWER_CONTEXT_LOST', binding.echo_session_id);
    if (!pendingEvent) return null;
    const eventId = pendingEvent.event_id;
    const coreCtx = this.coreContext(binding.owner_principal_id);
    let session = this.core.getSession(coreCtx, binding.echo_session_id);
    const coreHasLoss = this.#coreAuditHas(coreCtx, binding.echo_session_id, 'VIEWER_CONTEXT_LOST', (payload) => payload.runtime_event_id === eventId);
    if (!coreHasLoss) {
      if (session.state === 'RECOVERING') {
        throw new EchoError('RECOVERY_EVENT_CORE_MISMATCH', 'pending Viewer context-loss event has no matching Session Core audit record');
      }
      const runtimeCtx = this.authority.fromRuntimeEvent({ actorKind: 'runtime', eventType: 'VIEWER_CONTEXT_LOST', eventId, echoSessionId: binding.echo_session_id, viewerAgentId: binding.viewer_agent_id, viewerSessionId: binding.core_viewer_session_id, requesterPrincipalId: binding.owner_principal_id, sessionId: generation?.sessionId ?? null });
      this.core.viewerContextLost(runtimeCtx, binding.echo_session_id, 'OpenClaw Viewer session generation changed or disappeared');
      session = this.core.getSession(coreCtx, binding.echo_session_id);
    }
    const recoveryMarker = `runtime_event_id=${eventId}`;
    if (!this.#coreAuditHas(coreCtx, binding.echo_session_id, 'INTERRUPTED_WORK_RECOVERED', (payload) => String(payload.reason ?? '').includes(recoveryMarker))) {
      if (session.state !== 'RECOVERING') {
        throw new EchoError('RECOVERY_EVENT_CORE_MISMATCH', `pending Viewer context-loss event cannot be reconciled from Session Core state ${session.state}`);
      }
      this.core.recoverInterruptedWork(coreCtx, binding.echo_session_id, `Viewer context lost; ${recoveryMarker}; unresolved work marked unknown before rebind`);
    }
    const snapshot = this.core.getBlindRecoveryContext(coreCtx, binding.echo_session_id);
    this.store.completeViewerContextLossEvent({ eventId, echoSessionId: binding.echo_session_id, recoveryContext: snapshot, currentAttemptId: binding.current_attempt_id });
    return this.store.getRuntimeEvent(eventId);
  }

  async #checkViewerGeneration(binding) {
    if (!binding.host_session_id || !Number.isInteger(binding.lifecycle_revision)) return { ok: true, first: true };
    const generation = await this.api.runtime.system.captureSessionGeneration({ agentId: binding.viewer_agent_id, sessionKey: binding.viewer_session_key });
    const pendingEvent = this.store.pendingRuntimeEvent('VIEWER_CONTEXT_LOST', binding.echo_session_id);
    if (pendingEvent) {
      this.#reconcilePendingViewerContextLoss(binding, { generation });
      return { ok: false, generation };
    }
    if (!generation || generation.sessionId !== binding.host_session_id || generation.lifecycleRevision !== binding.lifecycle_revision) {
      const eventId = `viewer-context-lost:${binding.echo_session_id}:${safeId(binding.host_session_id)}:${binding.lifecycle_revision}`;
      this.store.beginRuntimeEvent(eventId, 'VIEWER_CONTEXT_LOST', binding.echo_session_id);
      this.#reconcilePendingViewerContextLoss(binding, { generation });
      return { ok: false, generation };
    }
    return { ok: true, generation };
  }

  async #captureGeneration(binding) {
    const generation = await this.api.runtime.system.captureSessionGeneration({ agentId: binding.viewer_agent_id, sessionKey: binding.viewer_session_key });
    if (!generation) throw new EchoError('VIEWER_GENERATION_MISSING', 'OpenClaw did not expose a generation for the Viewer session');
    if (binding.host_session_id && (generation.sessionId !== binding.host_session_id || generation.lifecycleRevision !== binding.lifecycle_revision)) {
      await this.#checkViewerGeneration(binding);
      throw new EchoError('VIEWER_CONTEXT_LOST', 'Viewer generation changed during the ECHO run');
    }
    this.store.setGeneration(binding.echo_session_id, { hostSessionId: generation.sessionId, lifecycleRevision: generation.lifecycleRevision });
    return generation;
  }

  async runNext(ctx, sessionId, { assertCurrent = () => {} } = {}) {
    let session = this.#assertConductorExecution(ctx, sessionId);
    const binding = this.store.getBinding(sessionId);
    if (!binding) throw new EchoError('VIEWER_BINDING_NOT_FOUND', 'Viewer OpenClaw binding missing');
    if (session.state === 'RECOVERING') {
      const reconciled = this.#reconcilePendingViewerContextLoss(binding);
      if (reconciled) return { status: 'RECOVERING', session: this.core.getSession(ctx, sessionId), reason: 'VIEWER_CONTEXT_LOST' };
    }
    if (session.state !== 'BLIND_RUNNING') throw new EchoError('ILLEGAL_STATE', 'run_next requires BLIND_RUNNING');
    if (session.checkpoint_pending) return { status: 'CHECKPOINT_PENDING', session };
    const continuity = await this.#checkViewerGeneration(binding);
    if (!continuity.ok) return { status: 'RECOVERING', session: this.core.getSession(ctx, sessionId), reason: 'VIEWER_CONTEXT_LOST' };

    if (binding.current_run_id && binding.current_attempt_id) return this.collectRun(ctx, sessionId, { assertCurrent });

    const coreCtx = this.coreContext(binding.owner_principal_id);
    assertCurrent();
    const rejected = this.core.getLastRejectedAttemptForCurrentStep(coreCtx, sessionId);
    const attempt = this.core.createAttempt(coreCtx, sessionId, { retry_of: rejected?.attemptId ?? null });
    this.store.setActiveAttempt(sessionId, { attemptId: attempt.attempt_id, stepInstanceId: attempt.step_instance_id });
    const tasking = this.core.getBlindTasking(coreCtx, sessionId);
    let questions = [];
    if (session.current_step_id === 'telepathy.t9') questions = this.core.getTelepathyTaskingQuestions(coreCtx, sessionId);
    const recovery = this.store.getRecovery(sessionId)?.recovery_context ?? null;
    const internalSession = this.core.getSession(coreCtx, sessionId);
    const adjuncts = this.core.getFrozenAdjuncts(coreCtx, sessionId).filter((a) => a.step_instance_id === internalSession.last_accepted_step_instance_id);
    const message = renderViewerPrompt({ session: internalSession, tasking, telepathyQuestions: questions, recoveryContext: recovery, adjuncts, previousValidation: rejected ?? undefined });
    const promptKey = `blind_prompts:${sessionId}`;
    const priorPrompts = this.store.getMetaJson(promptKey)?.prompts ?? [];
    const promptHash = sha256Json(message);
    if (!priorPrompts.includes(promptHash)) priorPrompts.push(promptHash);
    this.store.setMetaJson(promptKey, { current: promptHash, prompts: priorPrompts });
    assertCurrent();
    let launched;
    try {
      launched = await this.api.runtime.subagent.run({
        sessionKey: binding.viewer_session_key,
        message,
        promptMode: 'minimal',
        disableTools: true,
        deliver: false,
        assertCurrent,
      });
    } catch (error) {
      this.core.failAttempt(coreCtx, attempt.attempt_id, `OpenClaw subagent launch failed: ${error?.message ?? error}`);
      this.store.clearActiveAttempt(sessionId, attempt.attempt_id);
      throw error;
    }
    this.store.setRunId(sessionId, launched.runId);
    this.store.attachRunToLatest(binding.viewer_session_key, attempt.attempt_id, launched.runId);
    return this.collectRun(ctx, sessionId, { assertCurrent });
  }

  async collectRun(ctx, sessionId, { assertCurrent = () => {} } = {}) {
    const session = this.#assertConductorExecution(ctx, sessionId);
    const binding = this.store.getBinding(sessionId);
    if (!binding?.current_run_id || !binding.current_attempt_id) throw new EchoError('NO_ACTIVE_VIEWER_RUN', 'no active OpenClaw Viewer run to collect');
    const coreCtx = this.coreContext(binding.owner_principal_id);
    const waited = await this.api.runtime.subagent.waitForRun({ runId: binding.current_run_id, timeoutMs: this.waitTimeoutMs });
    if (waited.status === 'timeout' || waited.status === 'pending') return { status: 'RUNNING', run_id: binding.current_run_id, session };
    assertCurrent();
    if (waited.status !== 'ok') {
      const open = this.store.latestOpenTransportByRun(binding.current_run_id);
      if (open) { try { this.core.failTransport(coreCtx, open.transport_attempt_id, waited.error ?? `OpenClaw run ${waited.status}`); } catch {} this.store.finishTransportLink(open.transport_attempt_id, { status: 'FAILED' }); }
      this.core.failAttempt(coreCtx, binding.current_attempt_id, waited.error ?? `OpenClaw Viewer run ended with ${waited.status}`);
      this.store.clearActiveAttempt(sessionId, binding.current_attempt_id);
      return { status: 'FAILED', error: waited.error ?? waited.status, session: this.core.getSession(ctx, sessionId) };
    }
    await this.#captureGeneration(binding);
    const transport = this.store.latestCompletedTransport(binding.current_attempt_id);
    if (!transport) {
      this.core.recoverInterruptedWork(coreCtx, sessionId, 'Viewer run completed without a provable completed before_model_request transport receipt');
      this.store.clearActiveAttempt(sessionId, binding.current_attempt_id);
      return { status: 'RECOVERING', reason: 'MISSING_PHYSICAL_TRANSPORT_PROOF', session: this.core.getSession(ctx, sessionId) };
    }
    const text = terminalText(waited);
    if (!text.trim()) {
      this.core.failAttempt(coreCtx, binding.current_attempt_id, 'OpenClaw Viewer run returned no terminal text');
      this.store.clearActiveAttempt(sessionId, binding.current_attempt_id);
      return { status: 'REJECTED', errors: ['empty terminal Viewer response'], session: this.core.getSession(ctx, sessionId) };
    }
    const recorded = this.core.recordAttemptResponse(coreCtx, binding.current_attempt_id, text, { transport_attempt_id: transport.transport_attempt_id, supportVerifier: strictT10SupportVerifier });
    if (!recorded.validation.ok) {
      this.store.clearActiveAttempt(sessionId, binding.current_attempt_id);
      return { status: 'REJECTED', errors: recorded.validation.errors, ...(recorded.validation.formatIssue ? { formatIssue: recorded.validation.formatIssue } : {}), session: this.core.getSession(ctx, sessionId) };
    }
    this.core.acceptAttempt(coreCtx, binding.current_attempt_id);
    this.store.clearActiveAttempt(sessionId, binding.current_attempt_id);
    if (this.store.getRecovery(sessionId)?.recovery_context) this.store.clearRecoveryContext(sessionId);
    return { status: 'ACCEPTED', response: text, session: this.core.getSession(ctx, sessionId) };
  }

  #messageText(msg) {
    if (typeof msg?.content === 'string') return msg.content;
    if (Array.isArray(msg?.content)) {
      return msg.content.map((part) => (typeof part === 'string' ? part : (typeof part?.text === 'string' ? part.text : ''))).join('\n');
    }
    return '';
  }

  #assertNoVaultTargetLeak(payload, sessionId) {
    const internal = this.core.db.getSession(sessionId);
    if (!internal?.target_id || !internal?.target_revision || ['REVEALED', 'POST_REVEAL', 'CLOSED'].includes(internal.state)) return;
    const target = this.core.db.getTarget(internal.target_id, internal.target_revision);
    if (!target) return;
    const serialized = JSON.stringify(payload).toLowerCase();
    const checks = [];
    if (typeof target.title === 'string' && target.title.trim().length >= 6) checks.push(target.title.trim().toLowerCase());
    if (typeof target.content === 'string') {
      const snippet = target.content.trim().slice(0, 48).toLowerCase();
      if (snippet.length >= 24) checks.push(snippet);
    }
    if (checks.some((needle) => serialized.includes(needle))) {
      throw new EchoError('BLIND_TARGET_LEAK_BLOCKED', 'Blocked blind model request because target vault content appeared in the outgoing payload.');
    }
  }

  #hasNonEmptyValue(value) {
    if (value === null || value === undefined || value === false) return false;
    if (typeof value === 'string') return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object') return Object.keys(value).length > 0;
    return true;
  }

  #assertNoTopLevelContextFields(event, payload, { label = 'Self-Viewer', allowedSystemText = null } = {}) {
    const contextFields = [
      'system', 'systemPrompt', 'system_prompt', 'instructions', 'extraSystemPrompt',
      'developerPrompt', 'developer_prompt', 'prependContext', 'appendSystemContext',
      'context', 'memory', 'history', 'workspaceFiles', 'files', 'input', 'prompt',
    ];
    const allowedKeys = new Set([
      'sessionKey', 'messages', 'model', 'provider', 'temperature', 'max_tokens', 'maxTokens',
      'top_p', 'topP', 'stream', 'stop', 'metadata', 'tools', 'tool_choice', 'toolChoice',
      'response_format', 'responseFormat', 'seed', 'user',
      'historyIncluded', 'memoryInjected', 'workspaceFilesIncluded',
    ]);
    for (const container of [payload, event]) {
      if (!container || typeof container !== 'object') continue;
      for (const field of contextFields) {
        if (!this.#hasNonEmptyValue(container[field])) continue;
        if (allowedSystemText && ['system', 'systemPrompt', 'system_prompt'].includes(field)
            && typeof container[field] === 'string' && container[field].trim() === allowedSystemText) {
          continue;
        }
        throw new EchoError('BLIND_ISOLATION_VIOLATION', `${label} blind request contains disallowed top-level context field "${field}".`);
      }
    }
    if (payload && typeof payload === 'object') {
      for (const [key, val] of Object.entries(payload)) {
        if (allowedKeys.has(key) || contextFields.includes(key)) continue;
        if (this.#hasNonEmptyValue(val)) {
          throw new EchoError('BLIND_ISOLATION_UNVERIFIED', `${label} blind request contains unverified payload field "${key}" that may carry foreign context.`);
        }
      }
    }
  }

  #assertBlindRequestIsolation(event, hookCtx, binding) {
    const payload = event?.payload ?? event ?? null;
    const isSelf = binding.viewer_agent_id === this.config.ownerAgentId;
    if (isSelf && !String(hookCtx?.sessionKey ?? '').includes(':subagent:echo-blind-')) {
      throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Self-agent blind turn must run in an isolated :subagent:echo-blind- session key.');
    }
    if (isSelf) {
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.messages) || payload.messages.length === 0) {
        throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Cannot prove self-Viewer blind isolation: outgoing model request lacks inspectable messages. Use viewerMode: "dedicated" (echo-viewer).');
      }
      this.#assertNoTopLevelContextFields(event, payload, { label: 'Self-Viewer' });
      const promptMeta = this.store.getMetaJson(`blind_prompts:${binding.echo_session_id}`);
      const allowedUserHashes = new Set(promptMeta?.prompts ?? []);
      const currentPromptHash = promptMeta?.current ?? null;
      const acceptedOutputs = new Set(
        this.core.getBlindRecoveryContext(this.systemCtx, binding.echo_session_id).accepted_results.map((r) => String(r.result_text ?? '').trim()),
      );
      let sawCurrentPrompt = false;
      for (const msg of payload.messages) {
        const role = String(msg?.role ?? '');
        const text = this.#messageText(msg);
        if (role === 'system') {
          if (text.trim().length > 0) {
            throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Self-Viewer blind request contains non-empty system context that may carry owner memory or instructions. Use viewerMode: "dedicated".');
          }
          continue;
        }
        if (role === 'user') {
          const h = sha256Json(text);
          if (!allowedUserHashes.has(h)) {
            throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Self-Viewer blind request contains foreign user message outside this blind ECHO session. Use viewerMode: "dedicated".');
          }
          if (h === currentPromptHash) sawCurrentPrompt = true;
          continue;
        }
        if (role === 'assistant') {
          if (!acceptedOutputs.has(text.trim())) {
            throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Self-Viewer blind request contains foreign assistant message outside accepted blind steps.');
          }
          continue;
        }
        throw new EchoError('BLIND_ISOLATION_VIOLATION', `Disallowed message role "${role}" in self-Viewer blind request.`);
      }
      if (!sawCurrentPrompt) {
        throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Self-Viewer blind request did not contain the expected active ECHO blind prompt.');
      }
    }
    if (payload && typeof payload === 'object') {
      const tools = payload.tools ?? event?.tools;
      if (Array.isArray(tools) && tools.length > 0) {
        throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Blind Viewer model request must not include active tools.');
      }
      if (payload.historyIncluded === true || payload.memoryInjected === true || payload.workspaceFilesIncluded === true) {
        throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Host reported non-isolated chat history, memory, or workspace injection in blind Viewer request.');
      }
      this.#assertNoVaultTargetLeak(payload, binding.echo_session_id);
    }
  }

  #extractAssistantToolCalls(msg) {
    const calls = [];
    if (Array.isArray(msg?.tool_calls)) {
      for (const tc of msg.tool_calls) {
        const name = tc?.function?.name ?? tc?.name ?? null;
        const rawArgs = tc?.function?.arguments ?? tc?.arguments ?? tc?.input ?? null;
        let args = null;
        if (typeof rawArgs === 'string') {
          try { args = JSON.parse(rawArgs); } catch { args = null; }
        } else if (rawArgs && typeof rawArgs === 'object') {
          args = rawArgs;
        }
        calls.push({ id: tc?.id ?? null, name, args });
      }
    }
    if (Array.isArray(msg?.content)) {
      for (const part of msg.content) {
        if (part?.type === 'tool_use') {
          calls.push({ id: part.id ?? null, name: part.name ?? null, args: part.input && typeof part.input === 'object' ? part.input : null });
        }
      }
    }
    return calls;
  }

  // Reserve before execution. A crash or uncertain completion must never allow
  // a second side effect or promote a partial record to trusted history.
  beginMonitorCall(sessionKey, toolCallId, params) {
    const handoff = sessionKey && this.store.getMonitorHandoffBySessionKey(sessionKey);
    if (!handoff) return null; // Independent Monitor sessions do not use handoff history.
    if (handoff.monitor_session_key !== sessionKey || params?.session_id !== handoff.session_id) {
      throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor call does not belong to this handoff.');
    }
    const id = typeof toolCallId === 'string' ? toolCallId.trim() : '';
    if (!id || id !== toolCallId) throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'A stable Monitor call ID is required.');
    const key = `monitor_tool_ledger:${handoff.session_id}`;
    const entry = {
      session_id: handoff.session_id, session_key: sessionKey,
      name: 'echo_monitor_session', action: params.action,
      args_sha256: ecjSha256(params), recorded_at: new Date().toISOString(),
    };
    this.store.transaction(() => {
      const ledger = this.store.getMetaJson(key) ?? {};
      if (Object.hasOwn(ledger, id)) {
        throw new EchoError('MONITOR_CALL_ID_REUSED', 'Monitor call already recorded. Check session status with a new call ID.');
      }
      this.store.setMetaJson(key, { ...ledger, [id]: entry });
    });
    return (value) => {
      const digest = ecjSha256(value);
      this.store.transaction(() => {
        const ledger = this.store.getMetaJson(key);
        if (!ledger || !Object.hasOwn(ledger, id) || ecjSha256(ledger[id]) !== ecjSha256(entry)) {
          throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Monitor call record changed before completion.');
        }
        this.store.setMetaJson(key, { ...ledger, [id]: { ...entry, result_sha256: digest } });
      });
    };
  }

  #assertValidMonitorToolPayload(rawContent, sessionId, toolCallId, ledger) {
    let parsed = null;
    if (rawContent && typeof rawContent === 'object' && !Array.isArray(rawContent)) {
      parsed = rawContent;
    } else {
      const text = typeof rawContent === 'string' ? rawContent.trim() : this.#messageText({ content: rawContent }).trim();
      if (!text) {
        throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains empty or unverified tool result.');
      }
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains non-JSON tool result whose session provenance cannot be verified.');
      }
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains invalid tool result payload.');
    }
    const payloadSessionId = parsed.session_id ?? parsed.session?.session_id ?? null;
    const trusted = ledger?.[toolCallId] ?? null;
    if (!trusted) {
      throw new EchoError('BLIND_ISOLATION_UNVERIFIED', `Monitor blind request contains tool result for tool_call_id "${toolCallId}" with no trusted ECHO execution record; provenance cannot be verified.`);
    }
    if (trusted.session_id !== sessionId || (payloadSessionId !== null && payloadSessionId !== sessionId)) {
      throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains tool result that does not belong to this ECHO session.');
    }
    const actualSha = ecjSha256(parsed);
    if (actualSha !== trusted.result_sha256) {
      throw new EchoError('BLIND_ISOLATION_VIOLATION', `Monitor blind request contains modified or forged tool result for tool_call_id "${toolCallId}".`);
    }
  }

  #assertMonitorBlindIsolation(event, handoff) {
    const payload = event?.payload ?? event ?? null;
    if (!payload || typeof payload !== 'object') {
      throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Monitor blind model request has no inspectable payload.');
    }
    const tools = payload.tools ?? event?.tools;
    if (Array.isArray(tools) && tools.some((t) => (typeof t === 'string' ? t : t?.name) === 'echo_owner_session')) {
      throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind model request must not expose echo_owner_session.');
    }
    if (payload.historyIncluded === true || payload.memoryInjected === true || payload.workspaceFilesIncluded === true) {
      throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Host reported non-isolated owner history or memory in blind Monitor request.');
    }
    this.#assertNoTopLevelContextFields(event, payload, { label: 'Monitor' });
    if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
      throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Monitor blind model request lacks inspectable messages.');
    }
    const expectedPrompt = String(handoff.prompt_text ?? '').trim();
    const sessionId = handoff.session_id;
    const ledger = this.store.getMetaJson(`monitor_tool_ledger:${sessionId}`) ?? {};
    let sawExpectedPrompt = false;
    let sawAssistantToolCall = false;
    const seenToolCallIds = new Set();
    const consumedToolCallIds = new Set();

    for (const msg of payload.messages) {
      const role = String(msg?.role ?? '');
      const text = this.#messageText(msg).trim();

      if (role === 'system') {
        if (text.length > 0) {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains unverified non-empty system message.');
        }
        continue;
      }

      if (role === 'developer') {
        throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains disallowed developer message.');
      }

      if (role === 'user') {
        if (Array.isArray(msg?.content) && msg.content.length > 0 && msg.content.every((part) => part?.type === 'tool_result')) {
          if (!sawExpectedPrompt || !sawAssistantToolCall) {
            throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains tool_result before a valid ECHO Monitor tool call.');
          }
          for (const part of msg.content) {
            const toolUseId = typeof part?.tool_use_id === 'string' ? part.tool_use_id.trim() : '';
            if (!toolUseId) {
              throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Monitor blind request contains tool_result without tool_use_id; provenance cannot be verified.');
            }
            if (!seenToolCallIds.has(toolUseId)) {
              throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains tool_result with unknown tool_use_id.');
            }
            if (consumedToolCallIds.has(toolUseId)) {
              throw new EchoError('BLIND_ISOLATION_VIOLATION', `Monitor blind request contains duplicate tool_result for tool_use_id "${toolUseId}".`);
            }
            consumedToolCallIds.add(toolUseId);
            this.#assertValidMonitorToolPayload(part.content, sessionId, toolUseId, ledger);
          }
          continue;
        }
        if (sawExpectedPrompt || !expectedPrompt || text !== expectedPrompt) {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains foreign user message outside the ECHO handoff prompt.');
        }
        sawExpectedPrompt = true;
        continue;
      }

      if (role === 'assistant') {
        if (!sawExpectedPrompt) {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains foreign assistant message before the ECHO handoff prompt.');
        }
        if (text.length > 0) {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains unverified free-form assistant text.');
        }
        const toolCalls = this.#extractAssistantToolCalls(msg);
        if (toolCalls.length === 0) {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains assistant message without verified echo_monitor_session tool calls.');
        }
        for (const tc of toolCalls) {
          if (tc.name !== 'echo_monitor_session') {
            throw new EchoError('BLIND_ISOLATION_VIOLATION', `Monitor blind request contains disallowed assistant tool call "${tc.name ?? 'unknown'}".`);
          }
          if (!tc.args || tc.args.session_id !== sessionId) {
            throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains echo_monitor_session tool call for a different or missing session_id.');
          }
          const tcId = typeof tc.id === 'string' ? tc.id.trim() : '';
          if (!tcId) {
            throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Monitor blind request contains echo_monitor_session tool call without an identifier; provenance cannot be verified.');
          }
          if (seenToolCallIds.has(tcId)) {
            throw new EchoError('BLIND_ISOLATION_VIOLATION', `Monitor blind request contains duplicate assistant tool call id "${tcId}".`);
          }
          const proof = Object.hasOwn(ledger, tcId) ? ledger[tcId] : null;
          if (!proof?.args_sha256 || !proof.result_sha256) {
            throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Monitor call has no complete execution record.');
          }
          if (tcId !== tc.id || proof.session_key !== handoff.monitor_session_key ||
              proof.session_id !== sessionId || proof.name !== tc.name ||
              proof.action !== tc.args.action || proof.args_sha256 !== ecjSha256(tc.args)) {
            throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor call differs from its recorded execution.');
          }
          seenToolCallIds.add(tcId);
        }
        sawAssistantToolCall = true;
        continue;
      }

      if (role === 'tool') {
        if (!sawExpectedPrompt || !sawAssistantToolCall) {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains foreign tool message before a valid ECHO Monitor tool call.');
        }
        const toolName = msg?.name ?? msg?.tool_name ?? null;
        if (toolName !== null && toolName !== 'echo_monitor_session') {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', `Monitor blind request contains disallowed tool message from "${toolName}".`);
        }
        const rawId = msg?.tool_call_id ?? msg?.toolCallId ?? '';
        const toolCallId = typeof rawId === 'string' ? rawId.trim() : '';
        if (!toolCallId) {
          throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Monitor blind request contains tool message without tool_call_id; provenance cannot be verified.');
        }
        if (!seenToolCallIds.has(toolCallId)) {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', 'Monitor blind request contains tool message with unknown tool_call_id.');
        }
        if (consumedToolCallIds.has(toolCallId)) {
          throw new EchoError('BLIND_ISOLATION_VIOLATION', `Monitor blind request contains duplicate tool message for tool_call_id "${toolCallId}".`);
        }
        consumedToolCallIds.add(toolCallId);
        this.#assertValidMonitorToolPayload(msg?.content, sessionId, toolCallId, ledger);
        continue;
      }

      throw new EchoError('BLIND_ISOLATION_VIOLATION', `Monitor blind request contains disallowed message role "${role}".`);
    }

    if (seenToolCallIds.size !== consumedToolCallIds.size) {
      throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Incomplete Monitor history. Wait for all tool results before continuing.');
    }
    if (expectedPrompt && !sawExpectedPrompt) {
      throw new EchoError('BLIND_ISOLATION_UNVERIFIED', 'Monitor blind request did not contain the expected ECHO handoff prompt.');
    }
    this.#assertNoVaultTargetLeak(payload, sessionId);
  }

  async handleBeforeModelRequest(event, hookCtx) {
    const sessionKey = hookCtx?.sessionKey;
    if (!sessionKey) return undefined;
    const binding = this.store.getBindingBySessionKey(sessionKey);
    if (!binding) {
      const monitorHandoff = this.store.getMonitorHandoffBySessionKey(sessionKey);
      if (monitorHandoff) this.#assertMonitorBlindIsolation(event, monitorHandoff);
      return undefined;
    }
    if (hookCtx.agentId && hookCtx.agentId !== binding.viewer_agent_id) throw new EchoError('VIEWER_AGENT_MISMATCH', 'ECHO Viewer sessionKey used by unexpected agent');
    if (!binding.current_attempt_id) throw new EchoError('ECHO_UNCONTROLLED_MODEL_REQUEST', 'ECHO Viewer model request has no active logical attempt');
    this.#assertBlindRequestIsolation(event, hookCtx, binding);
    const currentProvider = providerId(hookCtx, event);
    const modelKey = `session_model:${binding.echo_session_id}`;
    const pinnedModel = this.store.getMetaJson(modelKey);
    if (pinnedModel?.provider_id && currentProvider !== 'unknown/unknown' && pinnedModel.provider_id !== 'unknown/unknown' && pinnedModel.provider_id !== currentProvider) {
      throw new EchoError('VIEWER_MODEL_CHANGED', `Viewer model changed mid-session from ${pinnedModel.provider_id} to ${currentProvider}; blind run halted.`);
    }
    if (!pinnedModel?.provider_id && currentProvider !== 'unknown/unknown') {
      this.store.setMetaJson(modelKey, { provider_id: currentProvider, viewer_agent_id: binding.viewer_agent_id });
    }
    const coreCtx = this.coreContext(binding.owner_principal_id);
    const prior = this.store.latestOpenTransport({ sessionKey, attemptId: binding.current_attempt_id });
    if (prior) {
      this.core.markTransportUnknown(coreCtx, prior.transport_attempt_id, 'OpenClaw issued another provider request before prior transport reached a terminal hook outcome');
      this.store.finishTransportLink(prior.transport_attempt_id, { status: 'UNKNOWN' });
    }
    const receipt = this.core.authorizePhysicalTransport(coreCtx, binding.current_attempt_id, { provider_id: currentProvider, request_sha256: sha256Json(event?.payload ?? event ?? null) });
    this.core.markTransportDispatched(coreCtx, receipt.transport_attempt_id);
    const ordinal = this.store.nextPhysicalOrdinal(binding.current_attempt_id);
    this.store.insertTransportLink({ transportAttemptId: receipt.transport_attempt_id, echoSessionId: binding.echo_session_id, attemptId: binding.current_attempt_id, runId: hookCtx.runId ?? binding.current_run_id, sessionKey, physicalOrdinal: ordinal, providerId: currentProvider, requestSha256: receipt.request_sha256, status: 'DISPATCHED' });
    return undefined;
  }

  handleModelCallStarted(event, hookCtx) {
    const runId = event?.runId ?? hookCtx?.runId;
    if (!runId) return;
    const binding = this.store.getBindingByRunId(runId) ?? (hookCtx?.sessionKey ? this.store.getBindingBySessionKey(hookCtx.sessionKey) : null);
    if (!binding) return;
    this.store.attachRunToLatest(binding.viewer_session_key, binding.current_attempt_id, runId);
    this.store.attachCall(runId, event?.callId ?? null);
  }

  handleModelCallEnded(event, hookCtx) {
    const runId = event?.runId ?? hookCtx?.runId;
    if (!runId) return;
    const link = this.store.transportForCall(runId, event?.callId ?? null);
    if (!link) {
      const open = this.store.openTransportsByRun(runId);
      const binding = this.store.getBindingByRunId(runId);
      if (open.length && binding) {
        const coreCtx = this.coreContext(binding.owner_principal_id);
        for (const row of open) {
          try { this.core.markTransportUnknown(coreCtx, row.transport_attempt_id, `OpenClaw model_call_ended could not be matched exactly to callId=${event?.callId ?? 'missing'}`); } catch {}
          this.store.finishTransportLink(row.transport_attempt_id, { status: 'UNKNOWN' });
        }
        try { this.core.recoverInterruptedWork(coreCtx, binding.echo_session_id, 'Unmatched OpenClaw model-call terminal event'); } catch {}
      }
      return;
    }
    if (link.status !== 'DISPATCHED') return;
    const coreCtx = this.coreContext(this.store.getBinding(link.echo_session_id)?.owner_principal_id);
    const ok = ['ok','success','completed'].includes(String(event?.outcome ?? '').toLowerCase());
    if (ok) this.core.completeTransport(coreCtx, link.transport_attempt_id, { provider_request_id: event?.upstreamRequestIdHash ?? null });
    else this.core.failTransport(coreCtx, link.transport_attempt_id, `OpenClaw model call outcome=${event?.outcome ?? 'unknown'}`);
    this.store.finishTransportLink(link.transport_attempt_id, { status: ok ? 'COMPLETED' : 'FAILED', upstreamRequestIdHash: event?.upstreamRequestIdHash ?? null });
  }

  #sessionProgressFingerprint(sessionId) {
    const raw = this.core.db.getSession(sessionId);
    const binding = this.store.getBinding(sessionId);
    const attempts = this.core.db.db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE session_id=?').get(sessionId)?.n ?? 0;
    const results = this.core.db.db.prepare('SELECT COUNT(*) AS n FROM step_results WHERE session_id=?').get(sessionId)?.n ?? 0;
    return JSON.stringify({
      state: raw?.state ?? null,
      step: raw?.current_step_id ?? null,
      checkpoint: Boolean(raw?.checkpoint_pending),
      last_accepted: raw?.last_accepted_step_instance_id ?? null,
      t9: raw?.telepathy_tasking_frozen_count ?? 0,
      run_id: binding?.current_run_id ?? null,
      attempts: Number(attempts),
      results: Number(results),
    });
  }

  async handoffToMonitor(ctx, sessionId, { assertCurrent = () => {}, collectOnly = false } = {}) {
    this.authority.requireRole(ctx, ['human_user']);
    if (!sessionId?.trim()) {
      throw new EchoError('SESSION_ID_REQUIRED', 'handoff_monitor requires the session_id returned by create.');
    }
    const session = this.core.getSession(ctx, sessionId);
    if (session.conductor_mode !== 'ai_monitor') {
      throw new EchoError('MONITOR_HANDOFF_NOT_APPLICABLE', 'Only sessions with conductor_mode ai_monitor can be handed off to the AI Monitor.');
    }
    if (['CLOSED', 'CANCELLED'].includes(session.state)) {
      return {
        status: session.state,
        handoff_status: 'NOT_NEEDED',
        session: this.#withConsultation(session, ctx),
        next_action: null,
      };
    }
    if (session.state === 'PAUSED') {
      return {
        status: 'PAUSED',
        handoff_status: 'PAUSED',
        session: this.#withConsultation(session, ctx),
        next_action: 'resume',
      };
    }

    const monitorSessionKey = `agent:${this.config.monitorAgentId}:subagent:echo-monitor-${safeId(sessionId)}`;
    let record = this.store.getMonitorHandoff(sessionId);

    if (collectOnly) {
      if (record?.status === 'STARTING' || record?.status === 'ADMISSION_UNKNOWN') {
        return {
          status: 'MONITOR_ADMISSION_UNKNOWN',
          handoff_status: 'ADMISSION_UNKNOWN',
          attempt: record.attempt,
          session: this.#withConsultation(session, ctx),
          next_action: 'status',
        };
      }
      if (record?.status !== 'RUNNING' || !record.run_id) {
        throw new EchoError('NO_ACTIVE_MONITOR_HANDOFF', 'No active Monitor handoff run to collect for this session.');
      }
    } else {
      const beforeFingerprint = this.#sessionProgressFingerprint(sessionId);
      const message = [
        'ECHO-CLAW Blind Monitor Handoff',
        `session_id: ${session.session_id}`,
        `protocol: ${session.protocol_id}@${session.protocol_version}`,
        `language: ${session.language}`,
        `current_state: ${session.state}`,
        `current_step_id: ${session.current_step_id ?? 'none'}`,
        `checkpoint_pending: ${Boolean(session.checkpoint_pending)}`,
        'Use only echo_monitor_session. Include this session_id in every call, including monitor_reference. Read monitor_reference before your first decision, then execute allowed transitions (start, run_next, collect, continue, freeze_t9, freeze_adjunct) until BLIND_COMPLETE, then reveal, post_reveal, and close (or stop on a blocking error). Remain strictly blind until Reveal. Report the final state and summary.',
      ].join('\n');
      const claimId = crypto.randomUUID();
      const claim = this.store.claimMonitorHandoff(sessionId, {
        claimId,
        monitorAgentId: this.config.monitorAgentId,
        monitorSessionKey,
        beforeFingerprint,
        promptText: message,
      });

      if (!claim.claimed) {
        record = claim.record;
        if (claim.reason === 'ADMISSION_UNKNOWN') {
          return {
            status: 'MONITOR_ADMISSION_UNKNOWN',
            handoff_status: 'ADMISSION_UNKNOWN',
            attempt: record.attempt,
            session: this.#withConsultation(this.core.getSession(ctx, sessionId), ctx),
            next_action: 'status',
          };
        }
        if (claim.reason === 'STALLED_NO_PROGRESS') {
          return {
            status: 'MONITOR_NO_PROGRESS',
            handoff_status: 'STALLED_NO_PROGRESS',
            attempt: record.attempt,
            no_progress_streak: record.no_progress_streak,
            session: this.#withConsultation(this.core.getSession(ctx, sessionId), ctx),
            next_action: null,
          };
        }
        if (claim.reason === 'LIMIT_EXCEEDED') {
          throw new EchoError('MONITOR_HANDOFF_LIMIT_EXCEEDED', 'Monitor handoff reached the maximum retry limit (3). Inspect session status or cancel.');
        }
        // ALREADY_RUNNING: fall through to collect the active run_id without launching another run.
      } else {
        record = claim.record;
        assertCurrent();
        let launched;
        try {
          launched = await this.api.runtime.subagent.run({
            sessionKey: monitorSessionKey,
            message,
            deliver: false,
            assertCurrent,
          });
        } catch (error) {
          const confirmedRejected = error?.confirmedRejected === true || error?.code === 'LAUNCH_REJECTED';
          this.store.updateMonitorHandoff(sessionId, claimId, () => ({
            status: confirmedRejected ? 'FAILED' : 'ADMISSION_UNKNOWN',
            error: String(error?.message ?? error),
            ended_at: new Date().toISOString(),
          }));
          if (!confirmedRejected) {
            return {
              status: 'MONITOR_ADMISSION_UNKNOWN',
              handoff_status: 'ADMISSION_UNKNOWN',
              attempt: record.attempt,
              error: String(error?.message ?? error),
              session: this.#withConsultation(this.core.getSession(ctx, sessionId), ctx),
              next_action: 'status',
            };
          }
          throw new EchoError('MONITOR_HANDOFF_LAUNCH_FAILED', `Monitor subagent launch rejected: ${error?.message ?? error}`);
        }
        if (typeof launched?.runId !== 'string' || !launched.runId) {
          this.store.updateMonitorHandoff(sessionId, claimId, () => ({
            status: 'ADMISSION_UNKNOWN',
            error: 'missing runId',
            ended_at: new Date().toISOString(),
          }));
          return {
            status: 'MONITOR_ADMISSION_UNKNOWN',
            handoff_status: 'ADMISSION_UNKNOWN',
            attempt: record.attempt,
            error: 'missing runId',
            session: this.#withConsultation(this.core.getSession(ctx, sessionId), ctx),
            next_action: 'status',
          };
        }
        const attached = this.store.updateMonitorHandoff(sessionId, claimId, () => ({ status: 'RUNNING', run_id: launched.runId }));
        record = attached.record;
      }
    }

    const activeClaimId = record.claim_id;
    const waited = await this.api.runtime.subagent.waitForRun({ runId: record.run_id, timeoutMs: this.waitTimeoutMs });
    assertCurrent();
    if (waited?.status === 'timeout' || waited?.status === 'pending') {
      return {
        status: 'MONITOR_RUNNING',
        handoff_status: 'RUNNING',
        run_id: record.run_id,
        attempt: record.attempt,
        session: this.#withConsultation(this.core.getSession(ctx, sessionId), ctx),
        next_action: 'collect_monitor',
      };
    }
    if (waited?.status !== 'ok') {
      const err = waited?.error ?? waited?.status ?? 'unknown';
      this.store.updateMonitorHandoff(sessionId, activeClaimId, () => ({
        status: 'FAILED',
        error: String(err),
        ended_at: new Date().toISOString(),
      }));
      return {
        status: 'MONITOR_FAILED',
        handoff_status: 'FAILED',
        error: String(err),
        attempt: record.attempt,
        session: this.#withConsultation(this.core.getSession(ctx, sessionId), ctx),
      };
    }
    const reply = terminalText(waited).trim();
    const updated = this.core.getSession(ctx, sessionId);
    const afterFingerprint = this.#sessionProgressFingerprint(sessionId);
    const madeProgress = afterFingerprint !== record.before_fingerprint;
    const nextStreak = madeProgress ? 0 : (Number(record.no_progress_streak ?? 0) + 1);
    const stalled = !madeProgress && nextStreak >= 2;

    this.store.updateMonitorHandoff(sessionId, activeClaimId, () => ({
      status: stalled ? 'STALLED_NO_PROGRESS' : 'COMPLETE',
      ended_at: new Date().toISOString(),
      observed_state: updated.state,
      after_fingerprint: afterFingerprint,
      no_progress_streak: nextStreak,
    }));

    if (!madeProgress && !['CLOSED', 'CANCELLED'].includes(updated.state)) {
      return {
        status: 'MONITOR_NO_PROGRESS',
        handoff_status: stalled ? 'STALLED_NO_PROGRESS' : 'NO_PROGRESS',
        attempt: record.attempt,
        no_progress_streak: nextStreak,
        monitor_reply: reply,
        session: this.#withConsultation(updated, ctx),
        next_action: stalled ? null : 'status',
      };
    }
    return {
      status: ['CLOSED', 'BLIND_COMPLETE'].includes(updated.state) ? updated.state : 'MONITOR_TURN_COMPLETE',
      handoff_status: 'COMPLETE',
      attempt: record.attempt,
      monitor_reply: reply,
      session: this.#withConsultation(updated, ctx),
      next_action: ['CLOSED', 'CANCELLED'].includes(updated.state) ? null : (updated.state === 'PAUSED' ? 'resume' : 'handoff_monitor'),
    };
  }

  async recoverViewerContext(ctx, sessionId, { assertCurrent = () => {} } = {}) {
    let session = this.#assertConductorExecution(ctx, sessionId);
    const binding = this.store.getBinding(sessionId);
    if (!binding) throw new EchoError('VIEWER_BINDING_NOT_FOUND', 'Viewer OpenClaw binding missing');
    this.#reconcilePendingViewerContextLoss(binding);
    session = this.core.getSession(ctx, sessionId);
    const coreCtx = this.coreContext(binding.owner_principal_id);
    let recovery = this.store.getRecovery(sessionId);
    if (!recovery?.recovery_context) {
      if (session.state !== 'RECOVERING') throw new EchoError('ILLEGAL_STATE', 'Viewer recovery requires RECOVERING or an existing durable recovery workflow');
      recovery = this.store.setRecoveryRequired(sessionId, this.core.getBlindRecoveryContext(coreCtx, sessionId));
    }
    if (recovery.resume_status === 'COMPLETE') {
      if (session.state !== 'BLIND_RUNNING') throw new EchoError('RECOVERY_STATE_MISMATCH', 'Integration Store says recovery completed but Session Core is not BLIND_RUNNING');
      return this.core.getSession(ctx, sessionId);
    }
    const newKey = recovery.planned_session_key ?? `${this.viewerSessionKey(sessionId, binding.viewer_agent_id)}:recovery-${recovery.recovery_revision}`;
    recovery = this.store.beginRecoveryResume(sessionId, newKey);
    assertCurrent();
    session = this.core.getSession(ctx, sessionId);
    if (recovery.resume_status === 'PENDING') {
      if (session.state === 'RECOVERING') {
        this.core.resume(ctx, sessionId);
        session = this.core.getSession(ctx, sessionId);
      } else if (session.state !== 'BLIND_RUNNING') {
        throw new EchoError('RECOVERY_STATE_MISMATCH', `cannot reconcile Viewer recovery with Session Core state ${session.state}`);
      }
      if (session.state !== 'BLIND_RUNNING') throw new EchoError('RECOVERY_CORE_RESUME_FAILED', 'Session Core did not reach BLIND_RUNNING during Viewer recovery');
      recovery = this.store.markRecoveryCoreApplied(sessionId, recovery.resume_operation_id);
    }
    if (recovery.resume_status === 'CORE_APPLIED') {
      this.store.finalizeRecovery(sessionId, recovery.resume_operation_id);
    }
    return this.core.getSession(ctx, sessionId);
  }

  #activityLog(ctx, { before_session_id, language }) {
    const resolvedLanguage = language === undefined || language === null ? undefined : normalizeLanguage(language);
    const page = this.core.listCompletedSessionActivity(ctx, before_session_id);
    const entries = page.entries.map(row => {
      const binding = this.store.getPostRevealTraining(row.session_id);
      const consultations = row.revealed_at && binding
        ? completedAdvisorConsultations(binding, this.store.getPostRevealTurns(row.session_id), postRevealGuidance(row))
        : [];
      return sessionActivityEntry(row, { fullTraining: Boolean(binding), consultations, language: resolvedLanguage });
    });
    return { ...page, entries };
  }

  async perform(ctx, action, params = {}, { assertCurrent = () => {} } = {}) {
    const effect = (fn) => { assertCurrent(); return fn(); };
    if (action === 'help' || action === 'training_setup') {
      this.authority.requireRole(ctx, ['human_user']);
      const language = params.language === undefined || params.language === null ? 'en' : normalizeLanguage(params.language);
      const detail = params.detail === undefined || params.detail === null ? 'basic' : params.detail;
      if (!['basic', 'extended'].includes(detail)) {
        throw new EchoError('INVALID_HELP_DETAIL', 'Help detail must be basic or extended.');
      }
      const defaultPurpose = action === 'training_setup' ? 'diagnostic' : 'explicit_help';
      const purpose = params.purpose === undefined || params.purpose === null ? defaultPurpose : params.purpose;
      if (!['diagnostic', 'onboarding', 'explicit_help'].includes(purpose)) {
        throw new EchoError('INVALID_HELP_PURPOSE', 'Help purpose must be diagnostic, onboarding, or explicit_help.');
      }
      let introState;
      if (purpose === 'onboarding') {
        const recorded = this.store.recordOwnerOnboardingPresented(ctx.requesterPrincipalId, OWNER_INTRO_VERSION);
        const shouldPresent = recorded.was_first_for_version && !recorded.prior_sessions;
        introState = {
          intro_version: OWNER_INTRO_VERSION,
          purpose,
          recommended: shouldPresent,
          intro_action: shouldPresent ? 'present_intro' : 'skip_welcome',
          presented_requested: true,
          prior_sessions: recorded.prior_sessions,
          delivery_confirmation: 'host_unconfirmed',
        };
      } else {
        const existing = this.store.getOwnerOnboarding(ctx.requesterPrincipalId);
        const alreadyPresented = existing.intro_version === OWNER_INTRO_VERSION && existing.intro_presented_count > 0;
        const recommended = !alreadyPresented && !existing.prior_sessions;
        introState = {
          intro_version: OWNER_INTRO_VERSION,
          purpose,
          recommended,
          intro_action: purpose === 'explicit_help' ? 'answer_help' : 'diagnostic_only',
          presented_requested: alreadyPresented,
          prior_sessions: existing.prior_sessions,
          delivery_confirmation: 'host_unconfirmed',
        };
      }
      return buildOwnerHelp({
        config: this.config,
        language,
        isSeparateAdvisor: this.#isSeparateAdvisor(this.config.advisorAgentId),
        advisorReadiness: this.#inspectAdvisorReadiness(),
        viewerMode: this.config.viewerMode,
        effectiveViewerId: this.effectiveViewerAgentId(),
        detail,
        introState,
      });
    }
    if (action === 'create') return effect(() => this.prepareSession(ctx, params));
    if (action === 'activity_log') return effect(() => this.#activityLog(ctx, params));
    if (action === 'status') return this.#withConsultation(this.core.getSession(ctx, params.session_id), ctx);
    if (params.session_id) {
      const recoveryWorkflow = this.store.getRecovery(params.session_id);
      if (recoveryWorkflow?.recovery_context && ['PENDING','CORE_APPLIED'].includes(recoveryWorkflow.resume_status) && action !== 'resume') {
        throw new EchoError('RECOVERY_RESUME_INCOMPLETE', 'Viewer recovery Resume is durably incomplete; only status or resume may proceed');
      }
    }
    if (action === 'start') return effect(() => this.core.startBlind(ctx, params.session_id));
    if (action === 'continue') return effect(() => this.core.continueCheckpoint(ctx, params.session_id));
    if (action === 'pause') return effect(() => this.core.pause(ctx, params.session_id, params.reason ?? 'paused by conductor'));
    if (action === 'resume') {
      const session = this.#assertConductorExecution(ctx, params.session_id);
      const recovery = this.store.getRecovery(params.session_id);
      const incompleteSaga = recovery?.recovery_context && ['PENDING','CORE_APPLIED'].includes(recovery.resume_status);
      const completedSagaReplyLost = recovery?.recovery_context && recovery.resume_status === 'COMPLETE' && session.state === 'BLIND_RUNNING';
      if (session.state === 'RECOVERING' || incompleteSaga || completedSagaReplyLost) return this.recoverViewerContext(ctx, params.session_id, { assertCurrent });
      return effect(() => this.core.resume(ctx, params.session_id));
    }
    if (action === 'freeze_t9') return effect(() => this.core.freezeTelepathyTaskingQuestions(ctx, params.session_id, params.questions, { neutralityVerifier: strictBlindNeutralityVerifier, neutralityVerifierId: 'echo-openclaw-strict-blind-v1' }));
    if (action === 'freeze_adjunct') return effect(() => this.core.freezeAdjunct(ctx, params.session_id, params.instruction, { neutralityVerifier: strictBlindNeutralityVerifier, neutralityVerifierId: 'echo-openclaw-strict-blind-v1' }));
    if (action === 'cancel') return effect(() => this.core.cancel(ctx, params.session_id, params.reason ?? 'cancelled by conductor'));
    if (action === 'reveal') return effect(async () => {
      const id = params.session_id;
      const key = `openclaw:${id}:reveal:v1`;
      const binding = this.store.getPostRevealTraining(id);
      let session = binding ? this.#assertConductorExecution(ctx, id) : null;
      let feedback;
      if (session && ['REVEALED', 'POST_REVEAL', 'CLOSED'].includes(session.state)) {
        feedback = this.core.getTargetFeedback(ctx, id);
      } else if (id && this.core.db.getExternalTarget(id)) {
        feedback = this.core.executeExternalReveal(ctx, id, {
          content: params.reveal_content,
          title: params.reveal_title ?? null,
          idempotencyKey: key,
        });
      } else {
        const auth = this.core.authorizeReveal(ctx, id, key);
        feedback = this.core.executeReveal(ctx, id, auth.authorization_id, key);
      }
      if (!binding) return feedback;
      try {
        assertCurrent();
        session = this.core.getSession(ctx, id);
        if (session.state === 'REVEALED') session = this.core.enterPostReveal(ctx, id);
        const consultation = await this.#runConsultation(session, feedback, binding, assertCurrent, { startOnly: true });
        return { ...feedback, consultation };
      } catch (error) {
        return { ...feedback, consultation: { status: 'START_DEFERRED', issue: error.code ?? 'CONSULTATION_START_DEFERRED', next_action: 'post_reveal' } };
      }
    });
    if (action === 'post_reveal') return effect(async () => {
      const feedback = this.core.getTargetFeedback(ctx, params.session_id);
      const binding = this.store.getPostRevealTraining(params.session_id);
      if (!binding) {
        const session = this.core.enterPostReveal(ctx, params.session_id);
        return { feedback, session, review_guidance: postRevealGuidance(session) };
      }
      let session = this.#assertConductorExecution(ctx, params.session_id);
      if (session.state === 'REVEALED') session = this.core.enterPostReveal(ctx, params.session_id);
      const consultation = await this.#runConsultation(session, feedback, binding, assertCurrent);
      session = this.core.getSession(ctx, params.session_id);
      return { feedback, session: { ...session, training_mode: 'full_training', consultation }, review_guidance: postRevealGuidance(session) };
    });
    if (action === 'close') return effect(() => this.#withConsultation(this.core.closeSession(ctx, params.session_id), ctx));
    throw new EchoError('UNKNOWN_OPENCLAW_ACTION', `unknown ECHO action ${action}`);
  }
}
