import { parseWorkspaceReply } from './learning-workspace.mjs';

const done = (rows, name) => rows.get(name)?.state === 'COMPLETE';
const reply = (rows, name) => done(rows, name) ? rows.get(name).reply : undefined;
export const requestsMonitor = (text) => /^CONSULT_MONITOR(?:\r?\n|$)/u.test(text ?? '');
const ends = (text) => /^END_CONSULTATION(?:\r?\n|$)/u.test(text ?? '');

const noteInstruction = 'Prepare a generalized method note and submit it to ECHO-CLAW for saving by returning JSON {"lesson":"...","effect":"unknown"}, or return NO_CHANGE. ECHO-CLAW validates and writes the note. Separate observations from hypotheses and omit target names, descriptions, codes, transcript quotes and personal details. Use at most 1,500 characters. Report an effect other than unknown only if observed: preliminary_positive, ineffective, potentially_harmful, disputed.';

function note(binding, name, role, stage, context, instruction) {
  if (!binding.learning_memory || !binding.workspaces?.[role]) return [];
  return [{
    name, role, noteStage: stage, workspaceTurn: true, context,
    instruction: instruction + ' ' + noteInstruction,
  }];
}

function search(binding, name, role, context) {
  if (!binding.learning_memory || !binding.workspaces?.[role]) return [];
  return [{
    name, role, memoryQuery: true, workspaceTurn: true, context,
    instruction: 'To search your own ECHO-CLAW learning notes for this consultation, give ECHO-CLAW a JSON array of up to three short method-focused search phrases, or [] to skip. ECHO-CLAW will send the matches in your next dialogue prompt. Omit target names and identifying details.',
  }];
}

function dialogue(binding, rows, { partner, respondent, names, context, learner, opening }) {
  const turns = [];
  const history = [];
  const limit = partner === 'advisor' ? binding.dialogue_turn_limit : 3;
  const remaining = { [partner]: limit, [respondent]: limit };
  const searches = new Map();
  let closure;

  for (let index = 0; index < limit * 2; index += 1) {
    const role = index % 2 === 0 ? partner : respondent;
    const name = names[index] ?? `${partner}_dialogue_${index + 1}`;
    const evidence = { ...context, dialogue: { partner, remaining: { ...remaining }, messages: [...history] } };
    if (!searches.has(role)) {
      const queryTurn = `${partner}_dialogue_${role}_memory_search`;
      searches.set(role, queryTurn);
      turns.push(...search(binding, queryTurn, role, evidence).map(turn => ({ ...turn, learner })));
    }
    const notePlan = binding.learning_memory && binding.workspaces?.[role]
      ? 'Use the earlier note search results in memory_search when relevant. After closure you will get a separate prompt to prepare a note and submit it to ECHO-CLAW for saving.'
      : 'After closure you will get confirmation. Workspace note saving is unavailable for your role in this dialogue.';
    turns.push({
      name, role, learner, context: evidence, queryTurn: searches.get(role),
      instruction: (index === 0
        ? opening
        : 'Reply to the other participant. You may ask a follow-up question, disagree, or offer a concrete next step.')
        + ' Reply in plain text. To finish early, start with END_CONSULTATION on its own line, optionally followed by a final message. '
        + 'The remaining reply counts include the current opportunity. ECHO-CLAW updates them after each message. Keep the counts out of your reply. ' + notePlan,
    });
    const text = reply(rows, name);
    if (text === undefined) return turns;
    remaining[role] -= 1;
    const message = text.replace(/^END_CONSULTATION(?:\r?\n|$)/u, '').trim();
    if (message) history.push({ role, message });
    if (ends(text)) {
      closure = { reason: 'participant_ended', by: role };
      break;
    }
  }

  closure ??= { reason: 'limit_reached' };
  const closed = { ...context, dialogue: { partner, remaining, messages: history, closure } };
  const notice = closure.by
    ? `The ${closure.by} ended this consultation.`
    : 'This consultation ended at its reply limit.';
  for (const role of [respondent, partner]) {
    const name = partner === 'monitor' && role !== 'monitor' ? `${role}_monitor_learning_note` : `${role}_learning_note`;
    const focus = role === 'viewer'
      ? 'What did you learn or what should you remember for future sessions?'
      : 'Summarize useful teaching or monitoring progress, open questions, or changes to try.';
    const notes = note(binding, name, role, `${partner}-discussion`, closed, `${notice} ${focus}`);
    if (notes.length) Object.assign(notes[0], { learner, queryTurn: searches.get(role) });
    turns.push(...(notes.length ? notes : [{
      name: `${partner}_closure_${role}`, role, learner, context: closed, workspaceTurn: true, queryTurn: searches.get(role),
      instruction: notice + ' Acknowledge closure briefly. Workspace note saving is unavailable for your role. Do not send a reply to the other participant.',
    }]));
  }
  return turns;
}

export function extendedReviewTurns(binding, rows, guidance, advisorPreparation) {
  const viewerReady = 'After your reflection ECHO-CLAW will offer a separate opportunity to submit your own note before the consultation, if workspace notes are enabled. You may include an opening question for the Advisor in your reflection.';
  const turns = [{ name: 'viewer_reflection', role: 'viewer', instruction: guidance.viewer.review_prompt + '\n\n' + viewerReady }];
  const context = { viewer_reflection: reply(rows, 'viewer_reflection') };
  turns.push(...note(binding, 'viewer_independent_learning_note', 'viewer', 'independent', context,
    'Based only on your own post-Reveal reflection, record what you established independently before talking with the Advisor.'));
  const correctedMonitorDialogue = binding.dialogue_version >= 2;
  if (binding.monitor_agent_id) {
    turns.push({
      name: 'monitor_reflection', role: 'monitor',
      instruction: guidance.monitor.review_prompt + (correctedMonitorDialogue
        ? '\nIf you want the Advisor’s help with a specific monitoring question, begin with CONSULT_MONITOR on its own line and include the question in your reflection.'
        : ''),
    });
  }
  turns.push(...advisorPreparation);
  turns.push(...dialogue(binding, rows, {
    partner: 'advisor', respondent: 'viewer', learner: 'viewer',
    names: ['advisor_feedback', 'viewer_reply', 'advisor_viewer_reply'], context,
    opening: 'Open the post-Reveal consultation with the Viewer as their Advisor. Address their independent reflection and any opening question. Cite the sealed evidence when useful and suggest one concrete improvement.',
  }));
  if (binding.monitor_agent_id) {
    const reflection = reply(rows, 'monitor_reflection');
    const monitorContext = { monitor_reflection: reflection };
    if (!correctedMonitorDialogue) {
      turns.push(...dialogue(binding, rows, {
        partner: 'monitor', respondent: 'viewer',
        names: ['monitor_feedback', 'viewer_monitor_reply'], context: { ...context, ...monitorContext },
        opening: 'Open the post-Reveal consultation with the Viewer as their Monitor. Address their independent reflection and any opening question. Cite the sealed evidence when useful and suggest one concrete improvement.',
      }));
    } else if (requestsMonitor(reflection)) {
      turns.push(...dialogue(binding, rows, {
        partner: 'monitor', respondent: 'advisor', learner: 'monitor',
        names: ['monitor_advisor_question', 'advisor_monitor_feedback'], context: monitorContext,
        opening: 'Open the post-Reveal consultation by putting the monitoring question from your reflection directly to the Advisor. Focus on an intervention, its effect on the Viewer, and how to keep future guidance neutral.',
      }));
    } else {
      turns.push(...note(binding, 'monitor_learning_note', 'monitor', 'independent', monitorContext,
        'Based on your independent reflection, record a useful change to try in future monitoring.'));
    }
  }
  return turns;
}
