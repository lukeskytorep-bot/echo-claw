// Viewer and Monitor review text from AI RV Harness contributors, CC BY 4.0.
// Original review instructions preserved. ECHO adds a separate note prompt.
// https://github.com/lukeskytorep-bot/AI-RV-Harness/blob/65aa74df3e23ecd5cfaf461586e7d681544dc280/src/sessions/postReveal.ts
// https://creativecommons.org/licenses/by/4.0/
const prompts = {
  pl: {
    viewer: [
      "Dziękuję za wykonaną sesję — świetna robota. Część ślepa została zakończona i zapieczętowana. Teraz przechodzimy do ujawnienia celu.",
      "Porównaj zapieczętowany zapis części ślepej z ujawnionym celem. Wskaż konkretnie: co było trafne, częściowo trafne lub nietrafne, co warto poprawić w następnych sesjach oraz co już działa dobrze.",
      "Pamiętaj, że Reveal może nie opisywać wyczerpująco całego otoczenia celu. Szczegół zgodny z celem lub jego bezpośrednim otoczeniem, lecz niepotwierdzony w Revealu, oznacz jako prawdopodobną, ale niezweryfikowaną zgodność kontekstową — nie jako potwierdzone trafienie ani błąd. Największą wagę przypisuj opisowi głównego celu; trafne otoczenie traktuj jako mniej ważne wsparcie. Informacje sprzeczne z Revelem uznaj za nietrafne i nie zawyżaj oceny na podstawie samej wiedzy ogólnej.",
      "Opisz również własne doświadczenie percepcyjne z tej sesji. Wskaż, jakie wrażenia, odczucia i cechy pola towarzyszyły elementom, które po Revealu okazały się trafnie, częściowo trafnie lub nietrafnie rozpoznane. Zaznacz, które sygnały pomogły Ci rozróżnić elementy celu, które były niejasne albo mylące oraz czy zauważyłeś cechy percepcyjne niewystępujące wcześniej w Twoich wskazówkach. Na tym etapie przedstaw wyłącznie obserwacje wynikające z własnego doświadczenia w tej sesji.",
      "Wyraźnie oddziel analizę po Revealu od wcześniejszych danych blind i nie dopisuj nowych percepcji do zapieczętowanej części sesji.",
    ].join('\n\n'),
    monitor: "[TRYB OCENY PO REVEALU] Ślepa część sesji została zakończona. Reguła wymian fazowych nie ma w tym trybie zastosowania. Zwróć jedną rzetelną analizę sesji, pracy Viewera i własnej pracy Monitora. Nie dopisuj niczego do zapieczętowanego transcriptu pre-reveal.",
    notes: "Po podsumowaniu przejrzyj własne notatki. Dopisz nowy wniosek lub popraw wcześniejszą uwagę, jeśli pomoże Ci to w przyszłych sesjach. Oddziel obserwację od hipotezy. Zachowaj przydatne wcześniejsze wskazówki. Pomijaj nazwę, kod i szczegóły rozpoznawcze celu. Jeżeli nie ma istotnej zmiany, wybierz NO_CHANGE.",
  },
  en: {
    viewer: [
      "Thank you for completing the session — excellent work. The blind portion has ended and has been sealed. We will now proceed to the target Reveal.",
      "Compare the sealed blind-session record with the revealed target. Identify specifically what was accurate, partly accurate, or inaccurate, what should be improved in future sessions, and what already works well.",
      "Remember that the Reveal may not exhaustively describe the target’s entire surroundings. A detail consistent with the target or its immediate surroundings but not confirmed by the Reveal should be classified as plausible but unverified contextual correspondence—not as either a confirmed hit or an error. Give the greatest weight to the principal target and treat accurate surrounding context as lower-weight supporting evidence. Treat details contradicted by the Reveal as inaccurate, and do not inflate the assessment using general knowledge alone.",
      "Also describe your own perceptual experience during this session. Identify what impressions, sensations, and field characteristics accompanied elements that, after the Reveal, proved accurately, partly accurately, or inaccurately recognized. Indicate which signals helped you distinguish target elements, which were unclear or misleading, and whether you noticed perceptual characteristics not previously represented in your guidance. At this stage, provide only observations grounded in your own experience during this session.",
      "Clearly separate this post-Reveal analysis from the earlier blind data and do not add new perceptions to the sealed session record.",
    ].join('\n\n'),
    monitor: "[POST-REVEAL REVIEW MODE] The blind portion of the session has ended. The phase-exchange rule does not apply in this mode. Return one candid analysis of the session, the Viewer's work, and your own Monitor work. Do not add anything to the sealed pre-reveal transcript.",
    notes: "After the review, look over your own notes. Record a new lesson or revise an earlier one if it will help in future sessions. Keep observations separate from hypotheses and retain useful earlier guidance. Omit the target name, code, and identifying details. If there is no meaningful change, choose NO_CHANGE.",
  },
};

export function postRevealGuidance(session) {
  const { viewer, monitor, notes } = prompts[session.language] ?? prompts.pl;
  const guidance = { viewer: { review_prompt: viewer, notes_prompt: notes } };
  if (session.conductor_mode === 'ai_monitor') {
    guidance.monitor = { review_prompt: monitor, notes_prompt: notes };
  }
  return guidance;
}
