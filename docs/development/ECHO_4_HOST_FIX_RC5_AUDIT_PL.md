# ECHO-4 HOST FIX RC5 — raport implementacyjny do audytu

Kandydat: **0.4.0-rc.5**. Baza: zaakceptowany offline RC4 A1–A7 (ZIP z SHA-256 `094ab80c4be1e9ad466d1e91a9abebaeafff85aa4d9783d16b6300d52fd51d28`) z nałożonym `ECHO_CLAW_POST_ANALYSIS_FIX_CHANGED_FILES.zip` (SHA-256 `f9a195c20ee4290f3f5bfce08110c49b1392cb9618fb5cf696e8578ffa50285a`). Nie pobrano aktualnego commita GitHub; bieżący main musi odpowiadać tej bazie. Baza po nakładce: manifest 281/281 PASS.

## Zgłoszenie użytkownika

Natywny Windows, Node 26.13.1, OpenClaw 2026.11.12 zainstalowany w standardowym prefiksie npm. Automatyczny RC4 kończył się `got unavailable`; ręcznie skopiowano repo do wewnętrznego katalogu `node_modules/openclaw/plugins/echo-claw`, ale `plugins list` nie wykazywał pluginu, `plugins inspect ...` zwracał `Plugin not found`, a narzędzie `echo_owner_session` było nieznane. To nie jest udany odbiór hosta. Przyczyna shim .cmd/.ps1 jest mocną hipotezą wynikającą z kodu i zgłoszenia, nie potwierdzonym śladem błędu spawn z prawdziwego Windows. Ręczna kopia nie była oficjalną rejestracją.

## Implementacja

- HOST-01/02: bezpowłokowy resolver dla npm Windows, PATH i APPDATA fallback, jawny override JS/EXE, walidacja nazwy i bin pakietu oraz granicy realpath. W PowerShell wrapper może wskazać faktyczny plik; Node zbieżny z instalatorem. POSIX npm bin rozpoznawany poprzez realpath; inne natywne komendy bez zmiany. Nie uruchamiamy dowolnego .cmd/.bat/.ps1 poprzez shell.
- HOST-03: raport platformy i sygnału WSL, bez automatycznego przełączania środowiska lub Gateway. Native Windows jest priorytetem zgłoszenia.
- HOST-04: status wywołania wersji, errorCode, ścieżka startowa; niezerowy exit z poprawnie wyglądającą wersją nie daje PASS.
- HOST-05/06: oficjalna instalacja, sprawdzenie inventory, wykrywanie nieznanej struktury/duplikatów, możliwej starej kopii w npm pakiecie. Nie usuwać jej ani nie nadpisywać tracked pluginu. Jawny deny/disable pozostaje blokadą także dla force-conflicts.
- HOST-07: lokalny import SDK z dokładnie wykrytego pakietu hosta. Po zgodzie i sprawdzeniu wersji link node_modules/openclaw w checkoutcie (junction/symlink); istniejących zależności nie nadpisujemy. Odrzucamy tworzenie linków wewnątrz samego hosta i konfliktowy node_modules. Link zostaje jako lokalne przygotowanie checkoutu, również po rollbacku; nie jest częścią mutacji konfiguracji OpenClaw. Nie pobieramy drugiego hosta. Dla nieznanych dystrybucji SDK pozostaje do weryfikacji przez oficjalny validator.
- HOST-08: weryfikacja inventory po instalacji, wymagany gatewayRuntime loaded gdy RPC osiągalne; stan offline nie oznacza gotowości. Owner policy i granice uprawnień ECHO-3 bez osłabienia. Rzeczywista dostępność narzędzia dla kontekstu właściciela nadal wymaga H3. Wydłużony timeout operacji lifecycle do 660 s w związku z budżetem CLI `--wait`.
- HOST-09: `diagnose --json`: wybrane wyniki wersji, konfiguracji, inventory, Gateway, runtime i polityk. Bez reload/instalacji/provider calls; nie kopiuje pełnej konfiguracji ani surowych logów. Raport należy sprawdzić przed udostępnieniem. Inspect może zaimportować kod pluginu; nie oznacza to braku wszelkich efektów inicjalizacji runtime.
- HOST-10: instrukcja PL/EN i README. Wymagany niezależny checkout; zewnętrzny terminal. Stara kopia nie jest automatycznie usuwana. Nie obchodzimy zabezpieczeń hosta.
- HOST-11: CI offline Windows/Linux × Node 24.x/26.x. Workflow dodany, ale nie uruchomiony tutaj. Fake CLI uruchamiany przez Node na obu platformach, test crash recovery używa file URL i uwzględnia Windows exit status. Nie zmieniono Session Core, protokołów, targetów ani kodu polityk właściciela.

## Testy i granice dowodu

212/212 PASS, wszystkie dziewięć plików testowych wykonano indywidualnie w końcowym drzewie. E2 76, E3 58 (z poprzednią regresją PL/EN Reveal), E4 78 (w tym 14 wcześniejszych regresji A1–A7 i 15 nowych HOST). Test E4-T31 nadal kontroluje przywrócenie istniejącej konfiguracji, ale fixture zmieniono z enabled:false na enabled:true, ponieważ RC5 celowo blokuje jawne disable; osobny test wymaga odmowy nawet z force-conflicts. Testy npm hosta symulują 2026.11.12 i przeprowadzają instalację, SDK, inventory, diagnozę oraz rollback bez naruszenia ręcznej kopii. Ścieżki Windows sprawdzane na fixture, bez rzeczywistego Windows. Pełne pojedyncze npm test wcześniej przekroczyło limit narzędzia; nie deklarujemy tego jednego przebiegu PASS. Surowe logi w integrity/echo4-host-fix-rc5. Baseline 4 protokoły, overlay i 126 targetów PASS. Node w kontenerze 22.16.0, poza docelowym profilem. PowerShell i natywny Gateway niedostępne. CI, Node 24/26 i H1–H6 pozostają NOT_RUN. 

## Odbiór

Audyt kodu, weryfikacja paczki, Windows/Linux CI na wspieranym Node, następnie nowa próba instalacji na rzeczywistym natywnym Windows z raportem `diagnose`, H1–H6 i zachowaniem dowodów. Nie ogłaszać finalnego PASS ani uruchamiać ECHO-5 na podstawie samych fixture. Stara ręczna kopia może wymagać świadomego przeniesienia, jeżeli pojawia się rzeczywisty konflikt. Repozytorium i instalator lokalny nie są automatycznie publikowane.

Źródła zewnętrznej weryfikacji kontraktów: https://docs.openclaw.ai/cli/plugins ; https://docs.openclaw.ai/plugins/dependency-resolution ; https://docs.openclaw.ai/cli/plugins/install ; https://docs.openclaw.ai/plugins/manage-plugins ; https://docs.openclaw.ai/gateway/config-agents/entries-and-multi-agent . Aktualna dokumentacja opisuje kontrakty, nie zastępuje testu na konkretnym wydaniu 2026.11.12.
