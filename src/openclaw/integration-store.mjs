import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { EchoError } from '../errors.mjs';

function nowIso() { return new Date().toISOString(); }

export class EchoOpenClawStore {
  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys=ON;');
    if (dbPath !== ':memory:') this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
    this.#migrate();
  }

  #migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS echo_openclaw_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    const schemaRow = this.db.prepare("SELECT value FROM echo_openclaw_meta WHERE key='schema_version'").get();
    const existingVersion = schemaRow ? Number(schemaRow.value) : 0;
    if (!Number.isInteger(existingVersion) || existingVersion < 0 || existingVersion > 6) {
      throw new EchoError('OPENCLAW_STORE_SCHEMA_UNSUPPORTED', `unsupported OpenClaw integration store schema version: ${schemaRow?.value ?? 'unknown'}`);
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS viewer_bindings (
        echo_session_id TEXT PRIMARY KEY,
        owner_principal_id TEXT NOT NULL,
        viewer_agent_id TEXT NOT NULL,
        viewer_session_key TEXT NOT NULL UNIQUE,
        core_viewer_session_id TEXT NOT NULL,
        host_session_id TEXT,
        lifecycle_revision INTEGER,
        current_attempt_id TEXT,
        current_run_id TEXT,
        current_step_instance_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS viewer_bindings_by_run ON viewer_bindings(current_run_id);
      CREATE TABLE IF NOT EXISTS viewer_recovery (
        echo_session_id TEXT PRIMARY KEY,
        recovery_revision INTEGER NOT NULL DEFAULT 0,
        recovery_context_json TEXT,
        recovery_required INTEGER NOT NULL DEFAULT 0 CHECK (recovery_required IN (0,1)),
        resume_status TEXT NOT NULL DEFAULT 'NONE' CHECK (resume_status IN ('NONE','PENDING','CORE_APPLIED','COMPLETE')),
        resume_operation_id TEXT,
        planned_session_key TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS transport_links (
        transport_attempt_id TEXT PRIMARY KEY,
        echo_session_id TEXT NOT NULL,
        attempt_id TEXT NOT NULL,
        run_id TEXT,
        session_key TEXT NOT NULL,
        physical_ordinal INTEGER NOT NULL,
        call_id TEXT,
        status TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        request_sha256 TEXT NOT NULL,
        upstream_request_id_hash TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS transport_links_lookup ON transport_links(session_key, attempt_id, physical_ordinal);
      CREATE INDEX IF NOT EXISTS transport_links_run ON transport_links(run_id, status, physical_ordinal);
      CREATE TABLE IF NOT EXISTS post_reveal_training (
        echo_session_id TEXT PRIMARY KEY,
        viewer_agent_id TEXT NOT NULL,
        advisor_agent_id TEXT NOT NULL,
        monitor_agent_id TEXT,
        dialogue_turn_limit INTEGER NOT NULL CHECK (dialogue_turn_limit IN (2,5)),
        learning_memory INTEGER NOT NULL DEFAULT 0,
        workspaces_json TEXT NOT NULL DEFAULT '{}',
        dialogue_version INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS post_reveal_turns (
        echo_session_id TEXT NOT NULL REFERENCES post_reveal_training(echo_session_id),
        turn TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('STARTING','RUNNING','COMPLETE','FAILED')),
        run_id TEXT,
        reply TEXT,
        issue TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (echo_session_id, turn)
      );
      CREATE TABLE IF NOT EXISTS runtime_event_dedup (
        event_id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        echo_session_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPLIED')),
        recorded_at TEXT NOT NULL,
        applied_at TEXT
      );
    `);
    const recoveryColumns = new Set(this.db.prepare('PRAGMA table_info(viewer_recovery)').all().map((r) => r.name));
    if (!recoveryColumns.has('resume_status')) this.db.exec("ALTER TABLE viewer_recovery ADD COLUMN resume_status TEXT NOT NULL DEFAULT 'NONE'");
    if (!recoveryColumns.has('resume_operation_id')) this.db.exec('ALTER TABLE viewer_recovery ADD COLUMN resume_operation_id TEXT');
    if (!recoveryColumns.has('planned_session_key')) this.db.exec('ALTER TABLE viewer_recovery ADD COLUMN planned_session_key TEXT');
    const eventColumns = new Set(this.db.prepare('PRAGMA table_info(runtime_event_dedup)').all().map((r) => r.name));
    if (!eventColumns.has('status')) this.db.exec("ALTER TABLE runtime_event_dedup ADD COLUMN status TEXT NOT NULL DEFAULT 'PENDING'");
    if (!eventColumns.has('applied_at')) this.db.exec('ALTER TABLE runtime_event_dedup ADD COLUMN applied_at TEXT');
    const trainingColumns = new Set(this.db.prepare('PRAGMA table_info(post_reveal_training)').all().map(row => row.name));
    if (!trainingColumns.has('learning_memory')) this.db.exec('ALTER TABLE post_reveal_training ADD COLUMN learning_memory INTEGER NOT NULL DEFAULT 0');
    if (!trainingColumns.has('workspaces_json')) this.db.exec("ALTER TABLE post_reveal_training ADD COLUMN workspaces_json TEXT NOT NULL DEFAULT '{}'");
    if (!trainingColumns.has('dialogue_version')) this.db.exec('ALTER TABLE post_reveal_training ADD COLUMN dialogue_version INTEGER NOT NULL DEFAULT 0');
    if (existingVersion === 0) {
      this.db.prepare("INSERT INTO echo_openclaw_meta(key,value) VALUES ('schema_version','6')").run();
    } else if (existingVersion < 6) {
      this.db.prepare("UPDATE echo_openclaw_meta SET value='6' WHERE key='schema_version'").run();
    }
  }

  close() { this.db.close(); }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE;');
    try { const result = fn(); this.db.exec('COMMIT;'); return result; }
    catch (error) { try { this.db.exec('ROLLBACK;'); } catch {} throw error; }
  }

  bindPostRevealTraining(sessionId, viewer, advisor, monitor, turnLimit, learningMemory, workspaces) {
    this.db.prepare('INSERT INTO post_reveal_training (echo_session_id,viewer_agent_id,advisor_agent_id,monitor_agent_id,dialogue_turn_limit,learning_memory,workspaces_json,dialogue_version) VALUES (?,?,?,?,?,?,?,2)')
      .run(sessionId, viewer, advisor, monitor, turnLimit, Number(learningMemory), JSON.stringify(workspaces));
  }

  getPostRevealTraining(sessionId) {
    const row = this.db.prepare('SELECT * FROM post_reveal_training WHERE echo_session_id=?').get(sessionId);
    return row ? { ...row, workspaces: JSON.parse(row.workspaces_json) } : null;
  }

  getPostRevealTurns(sessionId) {
    return new Map(this.db.prepare('SELECT * FROM post_reveal_turns WHERE echo_session_id=?')
      .all(sessionId).map(row => [row.turn, row]));
  }

  claimPostRevealTurn(sessionId, turn) {
    const claimed = this.db.prepare(`INSERT INTO post_reveal_turns
      (echo_session_id,turn,attempt,state,updated_at) VALUES (?,?,1,'STARTING',?)
      ON CONFLICT(echo_session_id,turn) DO UPDATE SET
        attempt=post_reveal_turns.attempt+1,state='STARTING',run_id=NULL,issue=NULL,updated_at=excluded.updated_at
      WHERE post_reveal_turns.state='FAILED' AND post_reveal_turns.attempt<2
      RETURNING attempt`).get(sessionId, turn, nowIso());
    return claimed?.attempt ?? null;
  }

  recordPostRevealRun(sessionId, turn, attempt, runId) {
    this.db.prepare(`UPDATE post_reveal_turns SET state='RUNNING',run_id=?,updated_at=?
      WHERE echo_session_id=? AND turn=? AND attempt=? AND state='STARTING'`)
      .run(runId, nowIso(), sessionId, turn, attempt);
  }

  finishPostRevealTurn(sessionId, turn, attempt, runId, { reply = null, issue = null } = {}) {
    this.db.prepare(`UPDATE post_reveal_turns SET state=?,reply=?,issue=?,updated_at=?
      WHERE echo_session_id=? AND turn=? AND attempt=? AND state='RUNNING' AND run_id=?`)
      .run(issue ? 'FAILED' : 'COMPLETE', reply, issue, nowIso(), sessionId, turn, attempt, runId);
  }

  bindViewer({ echoSessionId, ownerPrincipalId, viewerAgentId, viewerSessionKey, coreViewerSessionId }) {
    const now = nowIso();
    const existing = this.getBinding(echoSessionId);
    if (existing) {
      if (existing.owner_principal_id !== ownerPrincipalId || existing.viewer_agent_id !== viewerAgentId || existing.viewer_session_key !== viewerSessionKey || existing.core_viewer_session_id !== coreViewerSessionId) {
        throw new EchoError('VIEWER_BINDING_MISMATCH', 'existing OpenClaw Viewer binding differs from requested binding');
      }
      return existing;
    }
    this.db.prepare(`INSERT INTO viewer_bindings(
      echo_session_id,owner_principal_id,viewer_agent_id,viewer_session_key,core_viewer_session_id,
      host_session_id,lifecycle_revision,current_attempt_id,current_run_id,current_step_instance_id,created_at,updated_at
    ) VALUES (?,?,?,?,?,NULL,NULL,NULL,NULL,NULL,?,?)`).run(
      echoSessionId, ownerPrincipalId, viewerAgentId, viewerSessionKey, coreViewerSessionId, now, now,
    );
    return this.getBinding(echoSessionId);
  }

  getBinding(echoSessionId) {
    return this.db.prepare('SELECT * FROM viewer_bindings WHERE echo_session_id=?').get(echoSessionId) ?? null;
  }
  getBindingBySessionKey(sessionKey) {
    return this.db.prepare('SELECT * FROM viewer_bindings WHERE viewer_session_key=?').get(sessionKey) ?? null;
  }
  getBindingByRunId(runId) {
    return this.db.prepare('SELECT * FROM viewer_bindings WHERE current_run_id=?').get(runId) ?? null;
  }

  setGeneration(echoSessionId, { hostSessionId, lifecycleRevision }) {
    const row = this.getBinding(echoSessionId);
    if (!row) throw new EchoError('VIEWER_BINDING_NOT_FOUND', 'OpenClaw Viewer binding missing');
    this.db.prepare('UPDATE viewer_bindings SET host_session_id=?, lifecycle_revision=?, updated_at=? WHERE echo_session_id=?')
      .run(hostSessionId ?? null, Number.isInteger(lifecycleRevision) ? lifecycleRevision : null, nowIso(), echoSessionId);
    return this.getBinding(echoSessionId);
  }

  setActiveAttempt(echoSessionId, { attemptId, stepInstanceId, runId = null }) {
    const row = this.getBinding(echoSessionId);
    if (!row) throw new EchoError('VIEWER_BINDING_NOT_FOUND', 'OpenClaw Viewer binding missing');
    this.db.prepare('UPDATE viewer_bindings SET current_attempt_id=?, current_step_instance_id=?, current_run_id=?, updated_at=? WHERE echo_session_id=?')
      .run(attemptId, stepInstanceId, runId, nowIso(), echoSessionId);
    return this.getBinding(echoSessionId);
  }

  setRunId(echoSessionId, runId) {
    this.db.prepare('UPDATE viewer_bindings SET current_run_id=?, updated_at=? WHERE echo_session_id=?').run(runId, nowIso(), echoSessionId);
  }

  clearActiveAttempt(echoSessionId, attemptId) {
    const row = this.getBinding(echoSessionId);
    if (!row || (attemptId && row.current_attempt_id !== attemptId)) return false;
    this.db.prepare('UPDATE viewer_bindings SET current_attempt_id=NULL,current_run_id=NULL,current_step_instance_id=NULL,updated_at=? WHERE echo_session_id=?')
      .run(nowIso(), echoSessionId);
    return true;
  }

  nextPhysicalOrdinal(attemptId) {
    const row = this.db.prepare('SELECT MAX(physical_ordinal) AS n FROM transport_links WHERE attempt_id=?').get(attemptId);
    return Number(row?.n ?? 0) + 1;
  }

  insertTransportLink({ transportAttemptId, echoSessionId, attemptId, runId = null, sessionKey, physicalOrdinal, providerId, requestSha256, status = 'DISPATCHED' }) {
    const now = nowIso();
    this.db.prepare(`INSERT INTO transport_links(
      transport_attempt_id,echo_session_id,attempt_id,run_id,session_key,physical_ordinal,call_id,status,provider_id,request_sha256,upstream_request_id_hash,created_at,updated_at
    ) VALUES (?,?,?,?,?,?,NULL,?,?,?,NULL,?,?)`).run(
      transportAttemptId, echoSessionId, attemptId, runId, sessionKey, physicalOrdinal, status, providerId, requestSha256, now, now,
    );
    return this.getTransportLink(transportAttemptId);
  }

  getTransportLink(transportAttemptId) {
    return this.db.prepare('SELECT * FROM transport_links WHERE transport_attempt_id=?').get(transportAttemptId) ?? null;
  }

  latestOpenTransport({ sessionKey, attemptId }) {
    return this.db.prepare(`SELECT * FROM transport_links WHERE session_key=? AND attempt_id=? AND status='DISPATCHED' ORDER BY physical_ordinal DESC LIMIT 1`)
      .get(sessionKey, attemptId) ?? null;
  }

  latestCompletedTransport(attemptId) {
    return this.db.prepare(`SELECT * FROM transport_links WHERE attempt_id=? AND status='COMPLETED' ORDER BY physical_ordinal DESC LIMIT 1`).get(attemptId) ?? null;
  }

  latestOpenTransportByRun(runId) {
    return this.db.prepare(`SELECT * FROM transport_links WHERE run_id=? AND status='DISPATCHED' ORDER BY physical_ordinal DESC LIMIT 1`).get(runId) ?? null;
  }

  attachRunToLatest(sessionKey, attemptId, runId) {
    const row = this.db.prepare(`SELECT transport_attempt_id FROM transport_links WHERE session_key=? AND attempt_id=? AND run_id IS NULL ORDER BY physical_ordinal DESC LIMIT 1`).get(sessionKey, attemptId);
    if (row) this.db.prepare('UPDATE transport_links SET run_id=?,updated_at=? WHERE transport_attempt_id=?').run(runId, nowIso(), row.transport_attempt_id);
  }

  attachCall(runId, callId) {
    const row = this.db.prepare(`SELECT transport_attempt_id FROM transport_links WHERE run_id=? AND status='DISPATCHED' AND call_id IS NULL ORDER BY physical_ordinal DESC LIMIT 1`).get(runId);
    if (!row) return null;
    this.db.prepare('UPDATE transport_links SET call_id=?,updated_at=? WHERE transport_attempt_id=?').run(callId ?? null, nowIso(), row.transport_attempt_id);
    return this.getTransportLink(row.transport_attempt_id);
  }

  transportForCall(runId, callId) {
    if (callId) {
      return this.db.prepare('SELECT * FROM transport_links WHERE run_id=? AND call_id=? ORDER BY physical_ordinal DESC LIMIT 1').get(runId, callId) ?? null;
    }
    const rows = this.db.prepare(`SELECT * FROM transport_links WHERE run_id=? AND status='DISPATCHED' ORDER BY physical_ordinal DESC`).all(runId);
    if (rows.length !== 1 || rows[0].call_id) return null;
    return rows[0];
  }

  openTransportsByRun(runId) {
    return this.db.prepare(`SELECT * FROM transport_links WHERE run_id=? AND status='DISPATCHED' ORDER BY physical_ordinal`).all(runId);
  }

  setRecoveryRequired(echoSessionId, recoveryContext) {
    const now = nowIso();
    const row = this.db.prepare('SELECT recovery_revision FROM viewer_recovery WHERE echo_session_id=?').get(echoSessionId);
    const rev = Number(row?.recovery_revision ?? 0) + 1;
    this.db.prepare(`INSERT INTO viewer_recovery(
      echo_session_id,recovery_revision,recovery_context_json,recovery_required,resume_status,resume_operation_id,planned_session_key,updated_at
    ) VALUES (?,?,?,?,'NONE',NULL,NULL,?)
      ON CONFLICT(echo_session_id) DO UPDATE SET
        recovery_revision=excluded.recovery_revision,
        recovery_context_json=excluded.recovery_context_json,
        recovery_required=1,
        resume_status='NONE',resume_operation_id=NULL,planned_session_key=NULL,updated_at=excluded.updated_at`)
      .run(echoSessionId, rev, JSON.stringify(recoveryContext ?? {}), 1, now);
    return this.getRecovery(echoSessionId);
  }

  getRecovery(echoSessionId) {
    const row = this.db.prepare('SELECT * FROM viewer_recovery WHERE echo_session_id=?').get(echoSessionId);
    if (!row) return null;
    return { ...row, recovery_context: row.recovery_context_json ? JSON.parse(row.recovery_context_json) : null };
  }

  beginRecoveryResume(echoSessionId, newSessionKey) {
    const recovery = this.getRecovery(echoSessionId);
    if (!recovery || !recovery.recovery_required) throw new EchoError('RECOVERY_NOT_REQUIRED', 'Viewer recovery is not pending');
    const operationId = recovery.resume_operation_id ?? `resume:${echoSessionId}:${recovery.recovery_revision}`;
    const plannedKey = recovery.planned_session_key ?? newSessionKey;
    if (recovery.planned_session_key && recovery.planned_session_key !== newSessionKey) {
      throw new EchoError('RECOVERY_KEY_MISMATCH', 'recovery already planned with a different Viewer session key');
    }
    this.db.prepare(`UPDATE viewer_recovery SET resume_status=CASE WHEN resume_status IN ('CORE_APPLIED','COMPLETE') THEN resume_status ELSE 'PENDING' END,
      resume_operation_id=?,planned_session_key=?,updated_at=? WHERE echo_session_id=?`)
      .run(operationId, plannedKey, nowIso(), echoSessionId);
    return this.getRecovery(echoSessionId);
  }

  markRecoveryCoreApplied(echoSessionId, operationId) {
    const recovery = this.getRecovery(echoSessionId);
    if (!recovery || recovery.resume_operation_id !== operationId) throw new EchoError('RECOVERY_OPERATION_MISMATCH', 'unknown Viewer recovery operation');
    if (recovery.resume_status === 'COMPLETE') return recovery;
    this.db.prepare("UPDATE viewer_recovery SET resume_status='CORE_APPLIED',updated_at=? WHERE echo_session_id=?")
      .run(nowIso(), echoSessionId);
    return this.getRecovery(echoSessionId);
  }

  finalizeRecovery(echoSessionId, operationId) {
    const recovery = this.getRecovery(echoSessionId);
    if (!recovery || recovery.resume_operation_id !== operationId) throw new EchoError('RECOVERY_OPERATION_MISMATCH', 'unknown Viewer recovery operation');
    if (!['CORE_APPLIED','COMPLETE'].includes(recovery.resume_status)) throw new EchoError('RECOVERY_CORE_NOT_APPLIED', 'Session Core Resume has not been durably observed');
    const binding = this.getBinding(echoSessionId);
    if (!binding) throw new EchoError('VIEWER_BINDING_NOT_FOUND', 'OpenClaw Viewer binding missing');
    if (recovery.resume_status === 'COMPLETE') return binding;
    this.transaction(() => {
      this.db.prepare('UPDATE viewer_bindings SET viewer_session_key=?,host_session_id=NULL,lifecycle_revision=NULL,current_attempt_id=NULL,current_run_id=NULL,current_step_instance_id=NULL,updated_at=? WHERE echo_session_id=?')
        .run(recovery.planned_session_key, nowIso(), echoSessionId);
      this.db.prepare("UPDATE viewer_recovery SET recovery_required=0,resume_status='COMPLETE',updated_at=? WHERE echo_session_id=?")
        .run(nowIso(), echoSessionId);
    });
    return this.getBinding(echoSessionId);
  }

  clearRecoveryContext(echoSessionId) {
    this.db.prepare("UPDATE viewer_recovery SET recovery_context_json=NULL,resume_status='NONE',resume_operation_id=NULL,planned_session_key=NULL,updated_at=? WHERE echo_session_id=?")
      .run(nowIso(), echoSessionId);
  }

  beginRuntimeEvent(eventId, eventType, echoSessionId) {
    const existing = this.getRuntimeEvent(eventId);
    if (existing) {
      if (existing.event_type !== eventType || existing.echo_session_id !== echoSessionId) {
        throw new EchoError('RUNTIME_EVENT_ID_COLLISION', 'runtime event id is already bound to different event metadata');
      }
      return existing;
    }
    this.db.prepare(`INSERT INTO runtime_event_dedup(event_id,event_type,echo_session_id,status,recorded_at,applied_at)
      VALUES (?,?,?,'PENDING',?,NULL)`).run(eventId, eventType, echoSessionId, nowIso());
    return this.getRuntimeEvent(eventId);
  }

  getRuntimeEvent(eventId) {
    return this.db.prepare('SELECT * FROM runtime_event_dedup WHERE event_id=?').get(eventId) ?? null;
  }

  pendingRuntimeEvent(eventType, echoSessionId) {
    return this.db.prepare("SELECT * FROM runtime_event_dedup WHERE event_type=? AND echo_session_id=? AND status='PENDING' ORDER BY recorded_at,event_id LIMIT 1")
      .get(eventType, echoSessionId) ?? null;
  }

  completeViewerContextLossEvent({ eventId, echoSessionId, recoveryContext, currentAttemptId = null }) {
    const event = this.getRuntimeEvent(eventId);
    if (!event) throw new EchoError('RUNTIME_EVENT_NOT_FOUND', 'runtime event must be begun before it can be applied');
    if (event.echo_session_id !== echoSessionId || event.event_type !== 'VIEWER_CONTEXT_LOST') throw new EchoError('RUNTIME_EVENT_MISMATCH', 'runtime event metadata mismatch');
    if (event.status === 'APPLIED') return event;
    this.transaction(() => {
      const now = nowIso();
      const row = this.db.prepare('SELECT recovery_revision FROM viewer_recovery WHERE echo_session_id=?').get(echoSessionId);
      const rev = Number(row?.recovery_revision ?? 0) + 1;
      this.db.prepare(`INSERT INTO viewer_recovery(
        echo_session_id,recovery_revision,recovery_context_json,recovery_required,resume_status,resume_operation_id,planned_session_key,updated_at
      ) VALUES (?,?,?,?,'NONE',NULL,NULL,?)
        ON CONFLICT(echo_session_id) DO UPDATE SET
          recovery_revision=excluded.recovery_revision,recovery_context_json=excluded.recovery_context_json,recovery_required=1,
          resume_status='NONE',resume_operation_id=NULL,planned_session_key=NULL,updated_at=excluded.updated_at`)
        .run(echoSessionId, rev, JSON.stringify(recoveryContext ?? {}), 1, now);
      const binding = this.getBinding(echoSessionId);
      if (binding && (!currentAttemptId || binding.current_attempt_id === currentAttemptId)) {
        this.db.prepare('UPDATE viewer_bindings SET current_attempt_id=NULL,current_run_id=NULL,current_step_instance_id=NULL,updated_at=? WHERE echo_session_id=?')
          .run(now, echoSessionId);
      }
      this.db.prepare("UPDATE runtime_event_dedup SET status='APPLIED',applied_at=? WHERE event_id=?").run(now, eventId);
    });
    return this.getRuntimeEvent(eventId);
  }

  finishTransportLink(transportAttemptId, { status, upstreamRequestIdHash = null }) {
    this.db.prepare('UPDATE transport_links SET status=?,upstream_request_id_hash=?,updated_at=? WHERE transport_attempt_id=?')
      .run(status, upstreamRequestIdHash, nowIso(), transportAttemptId);
    return this.getTransportLink(transportAttemptId);
  }

  getOwnerOnboarding(ownerPrincipalId) {
    const key = `owner_onboarding:${ownerPrincipalId}`;
    const row = this.db.prepare('SELECT value FROM echo_openclaw_meta WHERE key=?').get(key);
    const sessions = this.db.prepare('SELECT COUNT(*) AS n FROM viewer_bindings WHERE owner_principal_id=?').get(ownerPrincipalId);
    let parsed = null;
    if (row?.value) {
      try { parsed = JSON.parse(row.value); } catch { parsed = null; }
    }
    return {
      intro_version: parsed?.intro_version ?? null,
      intro_presented_count: Number(parsed?.intro_presented_count ?? 0),
      first_presented_at: parsed?.first_presented_at ?? null,
      last_presented_at: parsed?.last_presented_at ?? null,
      prior_sessions: Number(sessions?.n ?? 0) > 0,
    };
  }

  recordOwnerOnboardingPresented(ownerPrincipalId, introVersion) {
    const now = nowIso();
    const key = `owner_onboarding:${ownerPrincipalId}`;
    const existing = this.getOwnerOnboarding(ownerPrincipalId);
    const sameVersion = existing.intro_version === introVersion;
    const next = {
      intro_version: introVersion,
      intro_presented_count: sameVersion ? existing.intro_presented_count + 1 : 1,
      first_presented_at: existing.first_presented_at ?? now,
      last_presented_at: now,
    };
    this.db.prepare('INSERT INTO echo_openclaw_meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(key, JSON.stringify(next));
    return {
      ...next,
      prior_sessions: existing.prior_sessions,
      was_first_for_version: !sameVersion || existing.intro_presented_count === 0,
    };
  }

  getMetaJson(key) {
    const row = this.db.prepare('SELECT value FROM echo_openclaw_meta WHERE key=?').get(key);
    if (!row?.value) return null;
    try { return JSON.parse(row.value); } catch { return null; }
  }

  setMetaJson(key, value) {
    this.db.prepare('INSERT INTO echo_openclaw_meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(key, JSON.stringify(value));
    return value;
  }

  countDistinctOwners() {
    const row = this.db.prepare('SELECT COUNT(DISTINCT owner_principal_id) AS n FROM viewer_bindings').get();
    return Number(row?.n ?? 0);
  }

  getMonitorHandoff(sessionId) {
    return this.getMetaJson(`monitor_handoff:${sessionId}`);
  }

  getMonitorHandoffBySessionKey(monitorSessionKey) {
    const idx = this.getMetaJson(`monitor_handoff_key:${monitorSessionKey}`);
    if (!idx?.session_id) return null;
    return this.getMonitorHandoff(idx.session_id);
  }

  claimMonitorHandoff(sessionId, { claimId, monitorAgentId, monitorSessionKey, beforeFingerprint, promptText }) {
    return this.transaction(() => {
      const key = `monitor_handoff:${sessionId}`;
      const existing = this.getMetaJson(key);
      if (existing?.status === 'RUNNING' && existing.run_id) {
        return { claimed: false, reason: 'ALREADY_RUNNING', record: existing };
      }
      if (existing?.status === 'STARTING' || existing?.status === 'ADMISSION_UNKNOWN') {
        return { claimed: false, reason: 'ADMISSION_UNKNOWN', record: existing };
      }
      if (existing?.status === 'STALLED_NO_PROGRESS' && existing.after_fingerprint === beforeFingerprint) {
        return { claimed: false, reason: 'STALLED_NO_PROGRESS', record: existing };
      }
      if (existing?.status === 'FAILED' && Number(existing.attempt ?? 0) >= 3) {
        return { claimed: false, reason: 'LIMIT_EXCEEDED', record: existing };
      }
      const next = {
        session_id: sessionId,
        claim_id: claimId,
        attempt: Number(existing?.attempt ?? 0) + 1,
        status: 'STARTING',
        run_id: null,
        monitor_agent_id: monitorAgentId,
        monitor_session_key: monitorSessionKey,
        before_fingerprint: beforeFingerprint,
        after_fingerprint: null,
        no_progress_streak: existing?.after_fingerprint === beforeFingerprint ? Number(existing?.no_progress_streak ?? 0) : 0,
        prompt_text: promptText,
        started_at: nowIso(),
      };
      this.setMetaJson(key, next);
      this.setMetaJson(`monitor_handoff_key:${monitorSessionKey}`, { session_id: sessionId });
      return { claimed: true, record: next };
    });
  }

  updateMonitorHandoff(sessionId, claimId, updater) {
    return this.transaction(() => {
      const key = `monitor_handoff:${sessionId}`;
      const current = this.getMetaJson(key);
      if (!current || current.claim_id !== claimId) return { updated: false, record: current };
      const next = { ...current, ...updater(current) };
      this.setMetaJson(key, next);
      return { updated: true, record: next };
    });
  }

}
