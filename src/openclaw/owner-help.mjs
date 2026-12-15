import { resolveProtocol } from '../protocol-runtime.mjs';

export const OWNER_INTRO_VERSION = 'a1';

const PROTOCOL_SPECS = Object.freeze([
  { id: 'rv-lite-core', version: '1.1.0' },
  { id: 'rv-lite-extended', version: '1.1.0', default: true },
  { id: 'rcp', version: '1.5a' },
  { id: 'telepathy', version: '1.1' },
]);

function verifiedProtocols() {
  return PROTOCOL_SPECS.map((entry) => {
    const resolved = resolveProtocol(entry.id, entry.version);
    return entry.default
      ? { id: resolved.id, version: resolved.version, default: true }
      : { id: resolved.id, version: resolved.version };
  });
}

function advisorIntroLine(language, advisorId, advisorReadiness) {
  const status = advisorReadiness?.status ?? (advisorId ? 'not_checked' : 'not_configured');
  if (language === 'pl') {
    if (status === 'not_configured') return 'Doradca: brak (uruchom openclaw echo-claw setup --advisor-agent <id> --accept-capabilities).';
    if (['not_registered', 'invalid_binding', 'workspace_not_ready'].includes(status)) return `Doradca: ${advisorId} (niegotowy: ${status}; uruchom doctor).`;
    if (status === 'configured_provider_unverified') return `Doradca: ${advisorId} (lokalnie OK; dostawca nie sprawdzony).`;
    return `Doradca: ${advisorId} (powiązany, nie sprawdzony; uruchom doctor).`;
  }
  if (status === 'not_configured') return 'Advisor: none (run openclaw echo-claw setup --advisor-agent <id> --accept-capabilities).';
  if (['not_registered', 'invalid_binding', 'workspace_not_ready'].includes(status)) return `Advisor: ${advisorId} (not ready: ${status}; run doctor).`;
  if (status === 'configured_provider_unverified') return `Advisor: ${advisorId} (local OK; provider unverified).`;
  return `Advisor: ${advisorId} (bound, unverified; run doctor).`;
}

function buildOwnerIntro({ language, config, viewerMode, effectiveViewerId, advisorReadiness }) {
  const monitorId = config.monitorAgentId;
  const advisorId = config.advisorAgentId ?? null;
  const advisorReady = advisorReadiness?.can_attempt_full_training === true;
  const vPl = viewerMode === 'self' ? `własny agent (${effectiveViewerId}, kontekst ślepy)` : `osobny Viewer AI (${effectiveViewerId})`;
  const vEn = viewerMode === 'self' ? `self agent (${effectiveViewerId}, blind context)` : `separate AI Viewer (${effectiveViewerId})`;

  if (language === 'pl') {
    return [
      `ECHO: RV Lite (Core, domyślny Extended), RCP, Telepatia. Wykonuje ${vPl}; prowadzisz ręcznie lub przez Monitora AI (${monitorId}).`,
      'Manualna: „Rozpocznij RCP z celem z biblioteki. Ja prowadzę.”',
      'Automatyczna: „Zleć Monitorowi AI sesję RV Lite Extended z celem z biblioteki.”',
      'Trening: „Przeprowadź trening RCP (ja prowadzę lub Monitor) na ukrytym celu do Reveal.”',
      advisorReady
        ? 'Pełny trening: „Po treningu RV Lite zorganizuj omówienie z Doradcą i zapisz wnioski.”'
        : 'Pełny trening wymaga gotowego osobnego Doradcy (zwykła sesja działa bez niego).',
      `Viewer: ${effectiveViewerId} (${viewerMode}, model nie sprawdzony). Monitor: ${monitorId}. ${advisorIntroLine('pl', advisorId, advisorReadiness)} Notatki: przestrzeń roli (learning_memory=off wyłącza); nauka nie zmienia wag modelu.`,
    ].join('\n');
  }

  return [
    `ECHO: RV Lite (Core, default Extended), RCP, Telepathy. Performed by ${vEn}; guide manually or via AI Monitor (${monitorId}).`,
    'Manual: "Start an RCP session with a library target. I will guide."',
    'Automatic: "Have the AI Monitor conduct one RV Lite Extended session with a library target."',
    'Training: "Run an RCP training session (human or Monitor) with a hidden target until Reveal."',
    advisorReady
      ? 'Full training: "After RV Lite training, run an Advisor review and save notes."'
      : 'Full training requires a ready separate Advisor (ordinary sessions work without one).',
    `Viewer: ${effectiveViewerId} (${viewerMode}, model not checked). Monitor: ${monitorId}. ${advisorIntroLine('en', advisorId, advisorReadiness)} Notes: role workspace (learning_memory=off skips); learning does not change model weights.`,
  ].join('\n');
}

function buildAgentGuide({ language, introState }) {
  return [
    `Chat lang=${language}; no raw JSON. intro_action=${introState.intro_action} (purpose=onboarding for first welcome, diagnostic for checks, explicit_help for help; skip welcome on resume/direct command).`,
    'Explicit language (pl|en) on create (default en; never coerce).',
    'Use action without dot. human_user: create->start(session_id)->run_next. ai_monitor: NEVER call start/run_next as owner; call create->handoff_monitor(session_id) (collect_monitor if running). Existing: status first.',
    'Check roles.advisor.readiness/Doctor before full_training create. Never use target code as session_id or substitute library target (use external_target_code for manual human_user: 1-4 tokens, each with >=1 digit). Never simulate; human is never Viewer.',
  ].join(' ');
}

function buildExtendedExamples(language) {
  if (language === 'pl') {
    return {
      telepathy: '„Rozpocznij sesję Telepatii po polsku z celem z biblioteki. Ja prowadzę.”',
      external_target_code: '„Poprowadzę sesję RCP. Mój kod celu to 4588 e848.” (format: 2–64 znaki, 1–4 człony, każdy z co najmniej jedną cyfrą, np. 4588 e848 lub 0042-09; po BLIND_COMPLETE ujawnij przez reveal z reveal_content).',
      language: '„Rozmawiaj ze mną po polsku, ale sesję RCP wykonaj po angielsku (language: en).”',
      pause_resume: '„Wstrzymaj sesję” (pause), „Wznów sesję <session_id>” (resume), „Anuluj sesję <session_id>” (cancel).',
      activity_log: '„Pokaż mój dziennik aktywności ECHO” (action: activity_log).',
      monitor_model: 'Monitor dziedziczy domyślny model OpenClaw, dopóki nie ustawisz natywnego modelu agenta echo-monitor.',
    };
  }
  return {
    telepathy: '"Start a Telepathy session in English with a library target. I will guide."',
    external_target_code: '"I will guide an RCP session. My target code is 4588 e848." (format: 2-64 chars, 1-4 tokens, each containing at least one digit, e.g. 4588 e848 or 0042-09; after BLIND_COMPLETE call reveal with reveal_content).',
    language: '"Talk to me in English, but run the RCP session in Polish (language: pl)."',
    pause_resume: '"Pause the session" (pause), "Resume session <session_id>" (resume), "Cancel session <session_id>" (cancel).',
    activity_log: '"Show my ECHO activity journal" (action: activity_log).',
    monitor_model: 'Monitor inherits the OpenClaw default model until you set a native model on echo-monitor.',
  };
}

export function buildOwnerHelp({
  config,
  language = 'en',
  isSeparateAdvisor = false,
  advisorReadiness,
  viewerMode = 'dedicated',
  effectiveViewerId = config.viewerAgentId,
  introState,
  detail = 'basic',
}) {
  const advisorId = config.advisorAgentId ?? null;
  const advStatus = advisorReadiness?.status ?? (isSeparateAdvisor ? 'not_checked' : 'not_configured');
  const result = {
    language,
    intro_state: introState,
    owner_intro: buildOwnerIntro({ language, config, viewerMode, effectiveViewerId, advisorReadiness }),
    agent_guide: buildAgentGuide({ language, introState }),
    rcp_example: { action: 'create', protocol_id: 'rcp', mode: 'manual', conductor_mode: 'human_user', language },
    protocols: verifiedProtocols(),
    modes: {
      manual: { conductor: 'human_user', flow: 'create->start->run_next' },
      automation: { conductor: 'ai_monitor', flow: 'create->handoff_monitor', status: 'monitor_handoff_available' },
      training: { conductor: 'human_user', flow: 'create->start->run_next' },
      training_monitor: { conductor: 'ai_monitor', flow: 'create->handoff_monitor' },
      full_training: { conductor: 'human_user|ai_monitor', status: advStatus },
    },
    roles: {
      owner: { id: config.ownerAgentId, registered: 'not_checked', model: 'not_checked' },
      viewer: { id: effectiveViewerId, mode: viewerMode, dedicated_id: config.viewerAgentId, model: 'not_checked' },
      monitor: { id: config.monitorAgentId, model: 'not_checked' },
      advisor: {
        id: advisorId,
        separate: isSeparateAdvisor,
        registered: advisorReadiness?.registered ?? (advisorId ? 'not_checked' : false),
        model: advisorReadiness?.model ?? (advisorId ? 'not_checked' : null),
        readiness: advStatus,
        provider_verified: 'not_checked',
        full_training_ready: advStatus === 'configured_provider_unverified' ? 'local_only' : (advStatus === 'not_checked' ? 'not_checked' : false),
      },
    },
    full_training_available: isSeparateAdvisor,
    full_training_usage: language === 'pl'
      ? 'create z mode=full_training (po sprawdzeniu Doradcy); po Reveal użyj post_reveal (learning_memory=off wyłącza notatki).'
      : 'create with mode=full_training (after Advisor check); after Reveal use post_reveal (learning_memory=off skips notes).',
    advisor_agent_id: advisorId,
    advisor_setup: 'openclaw echo-claw setup --advisor-agent <id> --accept-capabilities',
    monitor_agent_id: config.monitorAgentId,
    monitor_setup: 'Monitor inherits OpenClaw default unless its native agent model is set.',
    doctor: 'openclaw echo-claw doctor --json',
  };

  if (detail === 'extended') {
    result.examples = {
      manual: { action: 'create', protocol_id: 'rcp', mode: 'manual', conductor_mode: 'human_user', language },
      automation: { action: 'create', protocol_id: 'rv-lite-extended', mode: 'automation', conductor_mode: 'ai_monitor', language },
      training: { action: 'create', protocol_id: 'rcp', mode: 'training', conductor_mode: 'human_user', viewer_blindness: 'BLIND', language },
      training_monitor: { action: 'create', protocol_id: 'rcp', mode: 'training', conductor_mode: 'ai_monitor', viewer_blindness: 'BLIND', language },
      full_training: { action: 'create', protocol_id: 'rv-lite-extended', mode: 'full_training', conductor_mode: 'human_user', language },
      ...buildExtendedExamples(language),
    };
  }

  return result;
}
