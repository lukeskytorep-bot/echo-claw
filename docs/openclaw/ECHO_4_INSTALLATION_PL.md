# ECHO-4 — instalacja na OpenClaw 2026.11.7

Status: kandydat 0.4.0-rc.7 po FIX HOST; zachowuje FIX A1–A7 oraz poprawkę granicy Reveal PL/EN. RC7 zachowuje kontrole RC6 i odrzuca fizycznie nakładające się workspace (symlink/junction) oraz jawną blokadę narzędzia właściciela, także z `--force-conflicts`. AGENTS.md i SOUL.md muszą być niezależnymi zwykłymi plikami (bez symlinków i hardlinków), również przy wymuszaniu instalacji. Nie jest to jeszcze finalny release PASS; wymagane są bramki H1–H6 na rzeczywistym hoście.

## Wymagania

- OpenClaw `>=2026.11.7 <2026.12.0`; 2026.11.7 jest pierwotnym celem SDK/build, a 2026.11.12 wersją zgłoszoną w pierwszej próbie na Windows. Nie jest to dowód zgodności live.
- ECHO-4 rc.5 dopuszcza Node `>=24.16.0 <25 || >=26.1.0 <27`. OpenClaw może akceptować także inne linie (obecnie Node 27 development), ale ECHO pozostaje fail-closed, dopóki dana linia nie przejdzie osobnego audytu pluginu/Gateway.
- skonfigurowany model dla agenta `main` i możliwość uruchamiania subagenta Viewera.
- repozytorium ECHO-CLAW z zaakceptowanym ECHO-3.

## 0. Pierwsza instalacja na natywnym Windows (RC5)

1. Pobierz repozytorium i rozpakuj je do niezależnego, stałego katalogu, np. `Documents/echo-claw`. Nie używaj katalogu `node_modules/openclaw/plugins/echo-claw` jako źródła.
2. Otwórz osobny PowerShell w katalogu repozytorium, w tym samym profilu/systemie co działający Gateway. Nie wykonuj instalacji/reload z tury agenta, która może blokować przeładowywany plugin.
3. Przeczytaj `openclaw.plugin.json`, a następnie wykonaj:

```powershell
node .\installer\echo4-install.mjs install --source local-link --accept-capabilities --json
node .\installer\echo4-install.mjs diagnose --json
```

Alternatywa: `./installer/install-echo4.ps1 -AcceptCapabilities`. Gdy wykrywanie CLI wymaga wskazania konkretnego pliku, użyj `$env:ECHO_OPENCLAW_BIN = "$env:APPDATA\npm\openclaw.cmd"` lub `-OpenClawBin` w wrapperze. Nie trzeba zmieniać polityki wykonywania skryptów PowerShell, jeżeli używasz polecenia `node`.

RC5 wykrywa npm-owe `.cmd/.bat/.ps1`, odczytuje bin z `package.json` zainstalowanego OpenClaw i uruchamia ten plik przez aktualny Node z argumentami przekazywanymi bez powłoki. W razie braku PATH sprawdza standardowy `%APPDATA%/npm`. Nie uruchamia automatycznie komend w innym systemie (WSL/Windows); uruchom go w środowisku aktywnego Gateway.

Przy wykrytym pakiecie npm lokalny checkout otrzyma, po zgodzie na instalację, link `node_modules/openclaw` do tego samego pakietu hosta (Windows junction / POSIX symlink). Jest on niezbędny dla lokalnego importu SDK, pozostaje w ignorowanym przez Git `node_modules` po rollbacku, nie kopiuje pakietu i nie nadpisuje istniejących zależności. Błędne lub konfliktowe linki wymagają sprawdzenia, nie są automatycznie usuwane. `preflight` jest bez przygotowania zależności: świeży checkout może zgłosić `LOCAL_SDK_LINK_REQUIRED`; właściwa komenda `install` przygotowuje link i ponawia pełną walidację. Nie instaluj innej wersji OpenClaw w checkoutcie w celu ominięcia błędu.

Jeżeli wcześniej ręcznie skopiowano plugin do globalnego pakietu OpenClaw, RC5 zgłasza `UNMANAGED_PLUGIN_COPY`, nie usuwa tej kopii. Jeżeli inventory widzi konflikt lub duplikat, zatrzymaj się, ustal jego źródło i dopiero wtedy odłóż potwierdzoną ręczną kopię poza katalog pakietu. Nie usuwaj działających, zarejestrowanych pluginów ani katalogu hosta.

`diagnose` wykonuje tylko sprawdzenia wersji, pliku konfiguracji, inventory, Gateway, runtime i polityk narzędzi. Nie instaluje, nie przeładowuje i nie wywołuje providera. `RUNTIME_REPORTED_LOADED_OWNER_INVOCATION_NOT_TESTED` oznacza zgłoszoną rejestrację i poprawne sprawdzone polityki, nie dowód realnego wywołania Owner. Do kolejnych testów użyj H1–H6. Jeśli wynik jest negatywny, przekaż raport po sprawdzeniu, czy nie zawiera prywatnych danych. Nie udostępniaj tokenów ani pełnego `openclaw.json`.

## 1. Kontrola przed instalacją

Windows PowerShell:

```powershell
node .\installer\echo4-install.mjs preflight --json
node .\installer\echo4-install.mjs plan --json
```

Linux/macOS/WSL:

```bash
node ./installer/echo4-install.mjs preflight --json
node ./installer/echo4-install.mjs plan --json
```

`plan` nie modyfikuje konfiguracji. Jawne wyłączenie pluginów lub ECHO jest blokadą również przy `--force-conflicts`. Konflikt istniejącego `echo-monitor`, `echo-viewer` albo ECHO `dataDir` zatrzymuje zwykłą instalację.

## 2. Instalacja z bieżącego repo

### Jawna zgoda na capabilities

`--force` w OpenClaw potwierdza pochodzenie lokalnego/Git źródła, ale nie zatwierdza deklarowanych capabilities. ECHO-4 wymaga osobnej, jawnej flagi `--accept-capabilities` po przeczytaniu `openclaw.plugin.json`. Bez niej instalator kończy się przed pierwszą mutacją.


```bash
node ./installer/echo4-install.mjs install --source local-link --accept-capabilities --json
```

Instalator:

1. sprawdza wersję Node/OpenClaw, konfigurację i manifest pluginu;
2. zapisuje weryfikowaną kopię konfiguracji OpenClaw;
3. instaluje ECHO jako lokalny link;
4. ustawia wymagane hook permissions;
5. tworzy/uzupełnia workspace Monitora i Viewera;
6. ogranicza Monitor do `echo_monitor_session`, a Viewerowi blokuje narzędzia;
7. dodaje `echo_owner_session` do polityki `main` bez usuwania istniejącego allowlistu;
8. waliduje konfigurację;
9. jeśli Gateway RPC jest już osiągalny, wymaga udanego `plugins reload echo-claw --wait --json`;
10. sprawdza runtime registration i wymaga potwierdzenia załadowania przez osiągalny Gateway; gdy Gateway jest offline, stan `INSTALLED_GATEWAY_NOT_VERIFIED` nie oznacza gotowości do sesji.

Instalator nie uruchamia sam `gateway restart`. Dla aktywnego Gateway używa bezpieczniejszego `plugins reload echo-claw --wait --json`; pełny restart jest osobnym testem H4.

## 3. Instalacja z GitHuba

Po sprawdzeniu konkretnego commita można użyć:

```bash
node ./installer/echo4-install.mjs install --source git --git-ref <COMMIT_SHA> --accept-capabilities --json
```

Źródło jest instalowane jako `git:github.com/lukeskytorep-bot/echo-claw@<COMMIT_SHA>`. Dla powtarzalności zalecany jest commit SHA zamiast ruchomego brancha.

## 4. Aktywny Gateway

Po instalacji uruchom lub przeładuj Gateway zgodnie z własnym sposobem instalacji, a następnie:

```bash
node ./installer/echo4-host-self-test.mjs
```

Self-test wymaga:

- działającego RPC Gateway;
- poprawnego runtime inspect pluginu;
- `echo_owner_session` i `echo_monitor_session`;
- hooków `before_model_request`, `model_call_started`, `model_call_ended`;
- wymaganych hook permissions;
- właściwych polityk narzędzi Monitora/Viewera.

## 5. Rollback

Każda instalacja zapisuje katalog transakcji, domyślnie pod:

`~/.openclaw/echo-claw-install-transactions/`

Automatyczny rollback działa przy błędzie w trakcie instalacji. Po udanej instalacji można wykonać jawny rollback:

```bash
node ./installer/echo4-install.mjs rollback --transaction <KATALOG_TRANSAKCJI> --json
```

Rollback przywraca wartości konfiguracji zapisane przed instalacją, przywraca/usuwa pliki workspace zarządzane przez tę transakcję i odinstalowuje plugin, jeżeli właśnie ta transakcja go zainstalowała.

## 6. Test providera i pełnej sesji

Te testy powodują rzeczywiste wywołania modelu i są opt-in.

Jeden krok Viewera:

```bash
node ./installer/echo4-live-gateway-smoke.mjs --confirm-provider-call
```

Pełny RV Lite Core aż do Reveal/Post-Reveal/CLOSED:

```bash
node ./installer/echo4-live-gateway-smoke.mjs --confirm-provider-call --full-session
```

Skrypt nie uznaje samej odpowiedzi agenta za dowód. Po turze odczytuje bazę Session Core i wymaga zaakceptowanego kroku powiązanego z zakończonym fizycznym transport receipt. Pełny test wymaga dodatkowo `CLOSED` i dokładnie jednego Reveal.
