# Instalacja ECHO-CLAW 0.4.0-rc.8

Uruchom polecenia w tym samym środowisku i profilu co Gateway OpenClaw. Zakres wersji to `>=2026.12.1 <2026.12.2`. Wymagany jest Node 24.16+ w linii 24.x albo 26.1+ w linii 26.x. W OpenClaw 2026.11.12 brakuje hooka `before_model_request` potrzebnego do ochrony ślepego transportu Viewera. Przed załadowaniem RC8 zaktualizuj OpenClaw do 2026.12.1.

## PowerShell albo terminal

Pobierz pakiet `presence-beyond-form-echo-claw-0.4.0-rc.8.tgz` i zweryfikuj SHA-256. Przed potwierdzeniem przeczytaj manifest pluginu oraz sprawdź pochodzenie pakietu. Instalacja obejmuje dostęp do odczytu rozmowy i hooki modelu potrzebne do sesji RV.

```text
openclaw plugins install "npm-pack:./presence-beyond-form-echo-claw-0.4.0-rc.8.tgz" --force --accept-capabilities
openclaw echo-claw setup --accept-capabilities --json
openclaw echo-claw doctor --json
```

Alternatywą jest `openclaw plugins install "git:github.com/lukeskytorep-bot/echo-claw@SPRAWDZONY_REF" --force --accept-capabilities`. Użyj sprawdzonego commita lub tagu. Jeżeli istnieje wcześniejsza kopia, sprawdź jej źródło przed aktualizacją.

## Instalacja przez agenta OpenClaw

Poleć agentowi zainstalować ECHO-CLAW z zatwierdzonego pakietu albo przypiętego commita GitHuba. Agent korzysta z mechanizmu instalacji OpenClaw i wykorzystuje wcześniej przyznane zgody. Zachowuje zatwierdzenia, których nadal wymaga host. Po instalacji uruchamia `openclaw echo-claw setup --accept-capabilities --defer-reload --json`.

Przy `RELOAD_PENDING` agent korzysta z natywnego narzędzia `plugins` z akcją `reloadAndResume` i `pluginId: "echo-claw"`, jeśli host udostępnia tę akcję w danej rozmowie. W przeciwnym razie kończy turę ze statusem `RELOAD_PENDING`. Operator może wtedy przeładować plugin z osobnego terminala poleceniem `openclaw plugins reload echo-claw --wait --json`. Po przeładowaniu uruchom Doctor. Pierwszą sesję RV rozpocznij w następnej turze po potwierdzeniu `READY`.

## Diagnostyka i przywracanie

Jeśli polecenie `openclaw echo-claw` jest niedostępne, rozpakuj pakiet do osobnego katalogu i uruchom `node installer/echo4-install.mjs diagnose --json`. Jeśli CLI jest za niestandardowym wrapperem, ustaw `ECHO_OPENCLAW_BIN` na katalog pakietu OpenClaw, punkt wejścia JavaScript lub natywny plik wykonywalny. `local-link` służy do prac deweloperskich.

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
