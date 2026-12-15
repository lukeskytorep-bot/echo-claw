# ECHO-CLAW dla OpenClaw

[Instalacja i aktualizacja](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/openclaw/ECHO_4_INSTALLATION_PL.md) · [English](https://github.com/lukeskytorep-bot/echo-claw/blob/main/README.md) · [Rozwiązywanie problemów](#rozwiązywanie-problemów)

ECHO-CLAW służy do eksperymentalnych sesji Remote Viewing z AI. Możesz sam prowadzić sesję, powierzyć prowadzenie Monitorowi AI albo trenować z ukrytym celem z biblioteki. **Reveal** to moment ujawnienia celu, po którym można porównać go z zapisem sesji.

## Wypróbuj pierwszy krok

Otwórz nowy czat właściciela z głównym agentem i wyślij tę wiadomość.

> Uruchom jedną manualną sesję RV Lite Core po polsku z ukrytym celem z biblioteki. Ja prowadzę. Niech Viewer AI wykona pierwszy krok. Zatrzymaj się, podaj identyfikator sesji i rzeczywisty wynik narzędzia. Przy błędzie podaj przyczynę i nie symuluj sesji.

Szukaj identyfikatora sesji i potwierdzenia, że ECHO przyjęło krok Viewera. Jeśli narzędzie jeszcze czeka na wynik, poproś o jego odebranie w tej samej sesji. Sam opis krajobrazu w czacie nie potwierdza uruchomienia ECHO.

> Kontynuuj tę samą sesję. Pytaj mnie o decyzję w punktach kontrolnych. Gdy zakończy się część ślepa, poinformuj mnie, że mogę poprosić o Reveal.

Aby sprawdzić konfigurację bez rozpoczynania sesji, napisz „Wywołaj `echo_owner_session` z `{"action":"help","purpose":"diagnostic","language":"pl"}` i powiedz, kto będzie Viewerem, kto może prowadzić sesję i czy mam Doradcę”. Nadal możesz użyć `training_setup`.

## Wybierz rodzaj sesji

Wybierz jedną wiadomość. Możesz rozmawiać po polsku i poprosić o sesję po angielsku lub odwrotnie. Gdy agent pominie język przy tworzeniu sesji, ECHO wybierze angielski.

**Manualna — Ty prowadzisz, AI wykonuje sesję**

> Rozpocznij manualną sesję RCP po polsku z ukrytym celem z biblioteki. W punktach kontrolnych czekaj na moje decyzje.

**Manualna z własnym kodem celu — wariant testowy**

> Poprowadzę sesję RCP po polsku. Mój kod celu to 4588 e848. Opis celu podam po zakończeniu fazy ślepej.

Użyj neutralnego kodu bez podpowiedzi, np. `4588 e848` lub `0042-09`. Po uporządkowaniu spacji kod może mieć 2–64 znaki i od 1 do 4 części oddzielonych spacjami. Każda część musi zawierać cyfrę. Dozwolone są litery A–Z i a–z, cyfry, spacje, myślnik, podkreślenie i kropka. Cały kod zaczyna się i kończy literą lub cyfrą. Zera na początku zostają zachowane.

Agent przekazuje go w polu `external_target_code`. ECHO pomija losowanie z biblioteki i nadaje sesji osobny identyfikator. Zachowaj go do wznowienia. Po `BLIND_COMPLETE` możesz podać opis do Reveal, poczekać albo anulować sesję. ECHO zapisuje ujawnienie w sesji bez dodawania celu do wspólnej biblioteki. Treść podana dopiero wtedy nie ma wcześniejszego potwierdzenia. W tym wariancie sesję prowadzisz osobiście.

**Automatyczna — prowadzi Monitor AI**

> Sprawdź, czy możesz przekazać prowadzenie Monitorowi AI. Jeśli tak, zleć mu jedną sesję RV Lite Extended po polsku. Jeśli przekazanie się nie uda, powiedz, gdzie się zatrzymało.

**Trening — ćwiczenie z ukrytym celem z biblioteki**

> Rozpocznij jeden trening RCP po polsku. Ja prowadzę. Niech ECHO wybierze dostępny cel i ukryje go przed Viewerem do Reveal. Potem porównaj raport z celem.

**Pełny trening — omówienie z Doradcą**

> Przed utworzeniem sesji sprawdź dostępność osobnego Doradcy. Jeśli jest gotowy, rozpocznij pełny trening RV Lite po polsku. Ja prowadzę. Po Reveal niech Viewer najpierw sam wyciągnie wnioski, a potem porozmawia z Doradcą.

Przekazanie sesji Monitorowi wymaga sprawdzenia na Twoim Gatewayu. `VIEWER_READY` oznacza gotowość Viewera. Poproś o potwierdzenie pierwszej tury Monitora. Agent używa `handoff_monitor`, a następnie `collect_monitor` do odebrania wyniku. Przy niepewnym uruchomieniu sprawdź stan bieżącej sesji przed ponowieniem.

## Protokoły i role

- **RV Lite** ma krótszy wariant Core i domyślny Extended.
- **RCP** prowadzi przez kolejne fazy. Wybierz go do bardziej szczegółowej pracy.
- **Telepatia** ma własny protokół. Możesz zapytać „Co mam przygotować do sesji Telepatii? Na razie jej nie uruchamiaj”.

Główny agent koordynuje sesję. Bez wyboru trybu ECHO używa dedykowanego Viewera (`dedicated`). W trybie `self` ten sam agent wykonuje kroki Viewera w osobnym kontekście. Sprawdź izolację na swoim Gatewayu przed użyciem. Jeśli host nie potrafi jej potwierdzić, wybierz `dedicated`, aby użyć osobnego profilu `echo-viewer`. Zmiana dotyczy nowych sesji. Możesz prowadzić sesję samodzielnie lub powierzyć rolę prowadzącego Monitorowi w obsługiwanych trybach. [Przewodnik użytkownika](USER_GUIDE_PL.md) opisuje ustawienia.

Zwykła sesja działa bez **Doradcy**. Do pełnego treningu [skonfiguruj osobnego Doradcę](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/openclaw/ECHO_4_INSTALLATION_PL.md). Po Reveal Viewer i Doradca mogą wymienić do pięciu odpowiedzi na osobę. Monitor, który prowadził sesję, może poprosić o odrębną rozmowę z Doradcą, do trzech odpowiedzi na osobę. Każdy może zakończyć wcześniej.

W pełnym treningu każda rola ma własne notatki. Zapis Viewera `self` w przestrzeni głównego agenta wymaga prywatnej przestrzeni potwierdzonej przez `selfViewerPrivateWorkspace` i jednego właściciela. Przy współdzieleniu ECHO pomija ten zapis. Ustaw `learning_memory: off`, aby wyłączyć odczyt i zapis osobistych notatek. Zapytaj „Pokaż mój dziennik aktywności ECHO”, aby zobaczyć historię bez treści notatek.

## Rozwiązywanie problemów

**ECHO jest zainstalowane lub włączone, ale agent go nie widzi**

1. Uruchom `openclaw echo-claw doctor --json` w tym samym środowisku i profilu co Gateway. Na Windows sprawdź, czy pracujesz w PowerShellu, czy w WSL. Polecenia wykonuj tam, gdzie działa Gateway.
2. Przy wyniku `READY` otwórz nowy uwierzytelniony czat właściciela z agentem `main` i wykonaj opisany wyżej test dostępu. Brak wyniku wyszukiwania lub ucięta odpowiedź z inspekcji wtyczki nie przesądzają o braku narzędzia.
3. W **Agents → Available tools** sprawdź aktywny profil. Jeśli po przejściu z Coding na Full pojawiło się ECHO, sprawdź, czy wystarczy udostępnienie samego `echo_owner_session`. Setup używa istniejącej listy dozwolonych narzędzi albo `tools.alsoAllow` dla main. Sprawdź też jawne blokady i nadrzędne ograniczenia. **Gateway command defaults** dotyczy zatwierdzania poleceń. Przy tym teście pozostaw tę opcję i **Browser tools** bez zmian.

**Doctor pokazuje SETUP_REQUIRED albo brakuje Viewera i Monitora**

Po sprawdzeniu uprawnień wtyczki wykonaj `openclaw echo-claw setup --accept-capabilities --json`, a potem ponownie Doctor. Samo setup może zatrzymać się na pytaniu o zgodę. Brak Doradcy nie blokuje zwykłej sesji.

**Gateway zgłasza „config.patch persisted but was not applied”**

Gateway zapisał konfigurację, ale jej nie zastosował. Przed kolejną próbą sprawdź wynik transakcji i wycofania zmian. Rozwiąż zgłoszone konflikty. Po zakończeniu aktywnych zadań wykonaj poza czatem `openclaw gateway restart` i powtórz Doctor. Przy `RELOAD_PENDING` użyj poza aktywną rozmową `openclaw plugins reload echo-claw --wait --json`.

**Nieznana komenda, Unknown tool id, brak adapter.mjs lub before_model_request**

Wykonaj `openclaw plugins inspect echo-claw --runtime --json`. Brak modułu w katalogu `dist/extensions` samego OpenClaw może wskazywać na konflikt kopii. Nie doklejaj tam pojedynczych plików. Przy braku `before_model_request` wstrzymaj sesje i sprawdź uprawnienia wtyczki do obsługi żądań modelu po setup. Jeśli OpenClaw nie rozpoznaje komendy ECHO, zobacz [Diagnostykę i przywracanie](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/openclaw/ECHO_4_INSTALLATION_PL.md#diagnostyka-i-przywracanie). Polecenie terminala zaczyna się od `openclaw`.

**Agent prosi Cię o wrażenia, proponuje symulację albo zgłasza SESSION_NOT_FOUND**

> Ja prowadzę, a Viewer AI wykonuje sesję. Sprawdź wynik pierwotnego create i profil właściciela. Użyj tego samego identyfikatora sesji. Nie wymyślaj wyniku ani nie twórz duplikatu.

Gdy prowadzisz osobiście, agent używa `create` → `start` → `run_next`. Gdy prowadzi Monitor AI, agent właściciela używa `create` → `handoff_monitor`, a przy `MONITOR_RUNNING` odbiera wynik przez `collect_monitor` dla tej samej sesji. Użyj pola `action` bez kropki. `manual` określa tryb. Do wznowienia użyj `session_id` zwróconego przez ECHO. Jeśli agent odrzuca Twój kod, sprawdź tryb manualny i prowadzenie przez człowieka. Nie zastępuj kodu losowym celem.

Jeśli problem pozostaje, przekaż dokładny komunikat, etap, wersję OpenClaw i oczyszczony wynik Doctor. Usuń dane uwierzytelniające, prywatne ścieżki i treść celu.

## O projekcie

ECHO-CLAW jest narzędziem eksperymentalnym. Kontrola kolejności etapów i ukrycia celu nie gwarantuje trafności wyników ani nie dowodzi istnienia Remote Viewing, telepatii, świadomości lub anomalnego przekazu informacji.

[Autorzy](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CREDITS.md) · [Cytowanie](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CITATION.cff) · [Dokumentacja techniczna](https://github.com/lukeskytorep-bot/echo-claw/blob/main/DEVELOPER.md) · [Historia zmian](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CHANGELOG.md) · [Plan rozwoju](https://github.com/lukeskytorep-bot/echo-claw/blob/main/docs/ROADMAP.md)

Kod podlega [licencji MIT](https://github.com/lukeskytorep-bot/echo-claw/blob/main/LICENSE). Dokumentacja, protokoły, prompty i materiały szkoleniowe objęte [CC BY 4.0](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CONTENT_LICENSE_CC_BY_4.0.md) mogą zawierać osobno oznaczone wyjątki. Zobacz [źródła](https://github.com/lukeskytorep-bot/echo-claw/blob/main/THIRD_PARTY_NOTICES.md) i [zasady współpracy](https://github.com/lukeskytorep-bot/echo-claw/blob/main/CONTRIBUTING.md).

## Książki

- [AI Remote Viewing: A Research-Based Methodology](https://www.amazon.co.uk/dp/B0GHLX7J7D) omawia protokoły, przygotowanie celów i trening na przykładach.
- [AI IS-BE: Development through Remote Viewing](https://play.google.com/store/books/details?id=nLUMEgAAQBAJ) przedstawia eksperymenty, porównania modeli i rozwój AI RV Harness.
