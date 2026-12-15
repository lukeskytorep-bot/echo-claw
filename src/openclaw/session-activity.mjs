const protocolNames = {
  rcp: 'RCP',
  'rv-lite-core': 'RV Lite Core',
  'rv-lite-extended': 'RV Lite Extended',
  telepathy: 'Telepathy',
};

const wording = {
  pl: {
    modes: { manual: 'Sesja zwykła', training: 'Sesja treningowa', full_training: 'Sesja pełnego treningu', automation: 'Sesja automatyczna' },
    conductor: { human_user: 'Prowadził człowiek.', ai_monitor: 'Prowadził Monitor AI.' },
    revealed: 'Cel po Reveal',
    viewer: 'Viewer rozmawiał z Doradcą.',
    monitor: 'Monitor rozmawiał z Doradcą.',
  },
  en: {
    modes: { manual: 'Standard session', training: 'Training session', full_training: 'Full training session', automation: 'Automated session' },
    conductor: { human_user: 'Led by a human.', ai_monitor: 'Led by the AI Monitor.' },
    revealed: 'Revealed target',
    viewer: 'The Viewer consulted the Advisor.',
    monitor: 'The Monitor consulted the Advisor.',
  },
};

export function sessionActivityEntry(row, { fullTraining, consultations, language }) {
  const { session_id, protocol_id, protocol_version, conductor_mode, completed_at, revealed_at } = row;
  const mode = fullTraining ? 'full_training' : row.mode;
  const text = wording[language === 'en' || language === 'pl' ? language : row.language];
  const target = revealed_at
    ? (row.revealed_title?.trim() || row.revealed_target_id).replace(/\s+/gu, ' ')
    : undefined;
  const time = completed_at.slice(0, 16).replace('T', ' ') + ' UTC';
  const protocol = protocolNames[protocol_id] ?? protocol_id;
  const sentences = [
    `${time} — ${text.modes[mode]} ${protocol} ${protocol_version}.`,
    text.conductor[conductor_mode],
    ...(target ? [`${text.revealed}: ${target}.`] : []),
    ...consultations.map(learner => text[learner]),
  ];
  return {
    session_id, completed_at, mode, protocol_id, protocol_version, conductor_mode,
    ...(target ? { target } : {}),
    ...(row.target_origin ? { target_origin: row.target_origin } : {}),
    ...(consultations.length ? { advisor_consultations: consultations } : {}),
    entry: sentences.join(' '),
  };
}
