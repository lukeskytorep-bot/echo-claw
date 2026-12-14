# Instalacja ECHO-CLAW 0.4.0-rc.8

Uruchom polecenia w tym samym środowisku i profilu co Gateway OpenClaw. Zakres wersji to `>=2026.12.1 <2026.12.2`. Wymagany jest Node 24.16+ w linii 24.x albo 26.1+ w linii 26.x. W OpenClaw 2026.11.12 brakuje hooka `before_model_request` potrzebnego do ochrony ślepego transportu Viewera. Przed załadowaniem RC8 zaktualizuj OpenClaw do 2026.12.1.

## Instalacja ręczna bezpośrednio z GitHuba

Uruchom kolejno poniższe polecenia w PowerShellu lub terminalu. Po każdym poczekaj na pomyślny wynik. OpenClaw pobierze bieżącą wersję z gałęzi `main` bezpośrednio z GitHuba. Pierwsze polecenie może zastąpić istniejącą instalację i zatwierdza uprawnienia wtyczki, w tym dostęp do rozmów i obsługi żądań modelu.

```powershell
openclaw plugins install "git:github.com/lukeskytorep-bot/echo-claw@main" --force --accept-capabilities
openclaw echo-claw setup --accept-capabilities --json
openclaw echo-claw doctor --json
```

Oczekiwany wynik ostatniej komendy to `READY`. Jeśli widzisz `RESTART_REQUIRED`, uruchom Gateway i powtórz ostatnie polecenie. Aby zainstalować konkretną wersję, zastąp `main` identyfikatorem commita lub tagiem.

## Instalacja przez agenta OpenClaw

Poleć agentowi zainstalować ECHO-CLAW ze wskazanej wersji na GitHubie. Agent korzysta z mechanizmu instalacji OpenClaw i wykorzystuje wcześniej przyznane zgody. Przy aktualizacji porównuje zapisany commit instalacji z żądanym commitem. Jeśli różnią się, instaluje wskazany ref podanym wyżej poleceniem Git. Zachowuje zatwierdzenia, których nadal wymaga host. Po instalacji uruchamia `openclaw echo-claw setup --accept-capabilities --defer-reload --json`.

OpenClaw domyślnie udostępnia właścicielowi ECHO-CLAW po ukończeniu instalacji i konfiguracji. Gdy host potwierdza właściciela, ale WebChat lub CLI nie przekazuje identyfikatora nadawcy, ECHO-CLAW zachowuje jedną lokalną tożsamość między rozmowami. Kiedy host przekazuje odrębne identyfikatory, sesje są przypisane do tych identyfikatorów. Na Gatewayu, który wymaga indywidualnych identyfikatorów, można ustawić `plugins.entries.echo-claw.config.singleLocalOwner` na `false`.

Przy `RELOAD_PENDING` agent korzysta z natywnego narzędzia `plugins` z akcją `reloadAndResume` i `pluginId: "echo-claw"`, jeśli host udostępnia tę akcję w danej rozmowie. W przeciwnym razie kończy turę ze statusem `RELOAD_PENDING`. Operator może wtedy przeładować plugin z osobnego terminala poleceniem `openclaw plugins reload echo-claw --wait --json`. Po przeładowaniu agent uruchamia Doctor. Po wyniku `READY` w nowej turze właściciela wywołuje `echo_owner_session` z akcją `training_setup`. Udane wywołanie kończy instalację.

## Diagnostyka i przywracanie

Jeśli polecenie `openclaw echo-claw` jest niedostępne, pobierz tę samą wersję źródeł z GitHuba przez **Code → Download ZIP**, rozpakuj ją, otwórz terminal w katalogu z plikiem `package.json` i uruchom `node installer/echo4-install.mjs diagnose --json`. Jeśli CLI jest za niestandardowym wrapperem, ustaw `ECHO_OPENCLAW_BIN` na katalog pakietu OpenClaw, punkt wejścia JavaScript lub natywny plik wykonywalny. `local-link` służy do prac deweloperskich.

Setup zwraca katalog transakcji. Cofniesz jego zmiany poleceniem `node installer/echo4-install.mjs rollback --transaction ŚCIEŻKA --json`. Instalacją pakietu zarządza OpenClaw. Jej cofnięcie wymaga osobnej operacji hosta. Pliki `AGENTS.md` i `SOUL.md` obu agentów muszą być samodzielnymi zwykłymi plikami. Konflikty plików lub polityki hosta są widoczne w diagnostyce.

Scenariusze akceptacyjne są w [bramkach H1–H6](ECHO_4_REAL_HOST_GATE_PL.md).

## Z istniejącego checkoutu programistycznego

```text
node installer/echo4-install.mjs preflight --source local-link --json
node installer/echo4-install.mjs plan --json
node installer/echo4-install.mjs install --source local-link --accept-capabilities --json
```

Brak linku SDK w świeżym checkoutcie jest spodziewany. Instalator przygotowuje symlink POSIX lub junction Windows do lokalnego pakietu hosta. Istniejącej zależności SDK nie nadpisuje. Jeśli stary checkout zawiera dane runtime, zachowaj go wraz z backupem do czasu potwierdzenia konfiguracji i działania nowej instalacji.

Uruchom test Gateway z osobnego terminala. Test transportu wywoła skonfigurowanego providera po przekazaniu wyraźnej zgody.

```text
node installer/echo4-host-self-test.mjs
node installer/echo4-live-gateway-smoke.mjs --confirm-provider-call --full-session
```

## Doradca i model Monitora (ECHO-5)

Zwykłe sesje RV działają również bez Doradcy. Aby skonfigurować tę rolę, wybierz
osobnego agenta w OpenClaw albo utwórz go poleceniem
`openclaw agents add echo-advisor`. Model, providera i uwierzytelnienie ustaw
w OpenClaw. Następnie przypisz Doradcę do ECHO:

```sh
openclaw echo-claw setup --advisor-agent echo-advisor --accept-capabilities
openclaw echo-claw doctor --json
```

Doradca musi mieć odrębne ID, workspace i katalog stanu agenta. Instalator
dodaje `ECHO-ADVISOR.md` i zachowuje osobiste instrukcje i notatki. Powtórzenie
`setup` zachowuje zapisane powiązanie. Aby zmienić Doradcę, uruchom polecenie
ponownie z ID nowego agenta.

Monitor dziedziczy model domyślny OpenClaw. Możesz przypisać mu inny model w
natywnej konfiguracji agenta. Własne ustawienia Viewera i Monitora są zachowane.
Przy wspólnym kluczu sugerowany jest model Doradcy inny niż model Viewera.
Przy oddzielnym dostępie można skorzystać z tego samego modelu.

`setup` i `doctor` zwracają w sekcji `training` wykryte modele ról i stan
konfiguracji Doradcy. Agent właściciela może przekazać instrukcję przy prośbie
o konfigurację lub pełny trening. E5-1 przygotowuje role. Automatyczna
konsultacja z Doradcą po Reveal wymaga dalszego etapu ECHO-5.

### Biblioteka Doradcy

`setup` automatycznie kopiuje bibliotekę do osobnego workspace Doradcy przy
przypisaniu agenta do ECHO. Pod ścieżką `echo-advisor-library/INDEX.md` Doradca
znajdzie indeks sesji Devils Tower i Harvey oraz notatek Gemmy. Ponowne
`setup` uzupełnia brakujące pliki i zachowuje pliki osobiste. Jeśli istniejący
plik biblioteki ma inną treść, instalator zgłasza konflikt i zachowuje plik.

`openclaw echo-claw doctor --json` pokazuje ścieżkę i stan biblioteki w
`training.advisorLibrary`. `FILES_VERIFIED` oznacza zgodność plików
z manifestem źródłowym dystrybucji. ECHO przekazuje odsyłacz Doradcy.
Weryfikacja plików nie obejmuje prób uruchomienia natywnego czytnika.

Biblioteka zawiera publiczne materiały szkoleniowe, oba słowniki i pełne
protokoły. Zakres licencji oraz informacje o źródłach są w `NOTICE.md` i
`THIRD_PARTY_NOTICES.md`.

### Instrukcje Monitora

Po aktualizacji uruchom `openclaw echo-claw setup --accept-capabilities`,
aby skopiować angielskie pliki `MONITOR-RV.txt` i `MONITOR-TELEPATHY.txt`
do workspace Monitora. Przed pierwszą decyzją Monitor odczytuje pełny
dokument właściwy dla protokołu i krótki `MONITOR-DESCRIPTORS.md` przez akcję `monitor_reference` z
`session_id`. Przy zmianie kontekstu sesji lub restarcie hosta ECHO ponownie
prosi o odczyt. Jeśli skrócenie historii usunie treść z tego samego kontekstu,
Monitor ma sięgnąć po dokument ponownie.

ECHO przekazuje krótką wskazówkę przy checkpointcie, osobną przy T8 do
przygotowania pytań T9 oraz instrukcję oceny i notatek po Reveal. Monitor
formułuje pytania na podstawie zapisu Viewera i odpowiada w języku sesji.

Diagnostyka pokazuje politykę dostępu do workspace osobno od integralności
publicznej biblioteki. Politykę hosta należy uwzględnić przy ochronie
aktualnych celów blind oraz indywidualnej pamięci i materiałów agentów.
