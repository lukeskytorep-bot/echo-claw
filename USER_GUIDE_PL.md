# ECHO-CLAW — Przewodnik użytkownika

Instrukcje instalacji i diagnostyki Gatewaya znajdziesz w [docs/openclaw/ECHO_4_INSTALLATION_PL.md](docs/openclaw/ECHO_4_INSTALLATION_PL.md). Opis techniczny znajduje się w [DEVELOPER.md](DEVELOPER.md).

## Role i tryby Viewera (B1)

- **Właściciel (`main`)** koordynuje sesję przez narzędzie `echo_owner_session`.
- **Viewer (`viewerMode: "self"` lub `"dedicated"`):**
  - **Własny agent (`viewerMode: "self"`):** Twój uprawniony agent (`main`) wykonuje kroki ślepe w osobnym, izolowanym kontekście subagenta (`:subagent:echo-blind-<id>`) z odebranym narzędziem właściciela, kontrolą izolacji w `before_model_request` oraz własnymi notatkami po Reveal (w trybie jednego właściciela).
  - **Dedykowany Viewer (`viewerMode: "dedicated"`):** osobny profil `echo-viewer` z własnym kontekstem i przestrzenią roboczą.
  - Przełączanie: `openclaw echo-claw setup --viewer-mode self|dedicated --accept-capabilities --json`. Aktywne sesje zachowują swoje pierwotne powiązanie Viewera.
  - Człowiek nigdy nie odgrywa Viewera — protokół wykonuje Viewer AI.
- **Monitor (`echo-monitor`)** to ślepy prowadzący AI dla sesji automatycznych.
- **Doradca (opcjonalny)** to osobny agent OpenClaw używany wyłącznie do omówienia po Reveal w **pełnym treningu**. Zwykła sesja działa bez Doradcy.

## Pomoc bez uruchamiania sesji

Poproś agenta o pomoc ECHO (`echo_owner_session` z `action: "help"` lub `"training_setup"`):

- `purpose: "diagnostic"` (domyślne dla `training_setup`) sprawdza konfigurację bez zużywania pierwszego powitania.
- `purpose: "onboarding"` zapisuje zlecenie prezentacji pierwszego powitania (`delivery_confirmation: "host_unconfirmed"`, ponieważ OpenClaw nie zwraca potwierdzenia wyświetlenia tekstu).
- `purpose: "explicit_help"` (domyślne dla `help`) odpowiada na jawną prośbę o pomoc bez powtarzania powitania.
- Pomoc nigdy nie tworzy sesji, nie rezerwuje celu, nie wywołuje modelu Viewera i nie zapisuje notatek.
- Pomoc rozszerzona (`detail: "extended"`) zawiera przykłady Telepatii, rozdzielenia języka, pauzy/wznowienia, dziennika aktywności i zmiany modelu Monitora.

## Język rozmowy i język sesji

- **Język rozmowy** podąża za językiem użytkownika.
- **Język sesji** (`pl` lub `en`) można wybrać niezależnie przy tworzeniu sesji.
- Przy pominięciu `language` w `create` lub `help` domyślnym wyborem jest **angielski (`en`)**.
- Nieobsługiwany język jest odrzucany (`INVALID_LANGUAGE`) z prośbą o wybór `pl` lub `en`.
- Zapisana sesja zachowuje swój pierwotny język przy `pause` i `resume`.

## Protokoły

- **RV Lite Core (`rv-lite-core` 1.1.0)** — krótszy wariant Remote Viewing.
- **RV Lite Extended (`rv-lite-extended` 1.1.0)** — wariant domyślny z krokami pogłębiania.
- **RCP (`rcp` 1.5a)** — wielofazowy protokół Remote Viewing.
- **Telepatia (`telepathy` 1.1)** — osobny protokół telepatyczny (z zamrażaniem pytań T8/T9 i podsumowaniem T10 ze źródłami).

## Tryby sesji i sterowanie (A1 + B2 + B3)

1. **Manualna (`mode: manual`, `conductor_mode: human_user`)** — właściciel wywołuje `create` → `start` → `run_next`.
   > Rozpocznij RCP po polsku z celem z biblioteki. Ja prowadzę. Zatrzymuj się w punktach decyzji.
   - **Własny kod celu (B3):** W sesji manualnej prowadzonej przez człowieka możesz podać własny kod celu w parametrze `external_target_code` (2–64 znaki, 1–4 człony rozdzielone spacją, każdy z co najmniej jedną cyfrą, np. `4588 e848` lub `0042-09`). ECHO tworzy osobny `session_id`, nie losuje celu z biblioteki i przekazuje Twój kod do Viewera jako neutralny bodziec. Zwykłe frazy słowne bez cyfr są odrzucane przed utworzeniem sesji. Po zakończeniu fazy ślepej (`BLIND_COMPLETE`) wywołaj `reveal` z `reveal_content` (i opcjonalnym `reveal_title`), aby zapisać `external_human_reveal` (`unverified_external_disclosure`, bez dodawania celu do wspólnej biblioteki), albo `cancel` bez Reveal.
2. **Automatyczna (`mode: automation`, `conductor_mode: ai_monitor`)** — właściciel wywołuje `create` → `handoff_monitor` (oraz `collect_monitor`, gdy zwrócono `MONITOR_RUNNING`). Właściciel nigdy nie wywołuje `start` bezpośrednio dla sesji `ai_monitor` (kontrola `requireConductor` pozostaje aktywna).
   > Zleć Monitorowi AI poprowadzenie jednej sesji RV Lite Extended po polsku z celem z biblioteki.
3. **Trening (`mode: training`, `viewer_blindness: BLIND`)** — działa zarówno z prowadzeniem człowieka (`human_user`: `create` → `start` → `run_next`), jak i z Monitorem AI (`ai_monitor`: `create` → `handoff_monitor`).
   > Przeprowadź trening RCP po polsku z ukrytym celem z biblioteki do Reveal.
4. **Pełny trening (`mode: full_training`)** — przed `create` sprawdź gotowość Doradcy (`help` / `openclaw echo-claw doctor --json`).
   > Sprawdź gotowość osobnego Doradcy, a potem uruchom pełny trening RV Lite po polsku. Po Reveal niech Viewer najpierw sam wyciągnie wnioski, a potem porozmawia z Doradcą.
   - Aby pominąć odczyt i zapis notatek, wskaż `learning_memory: off`.
   - Nauka oznacza zapis zweryfikowanych notatek w przestrzeniach ról — nie zmienia wag modelu.

## Zarządzanie sesją i historia

- **Pauza / Wznowienie / Anulowanie:** Użyj właściwego `session_id` z `create` (`pause`, `resume`, `cancel`). Działa również w sesjach z własnym kodem celu.
- **Dziennik aktywności:** Napisz *„Pokaż mój dziennik aktywności ECHO”* (`action: activity_log`).
- **Model Monitora:** Monitor dziedziczy domyślny model OpenClaw, dopóki nie ustawisz natywnego modelu dla `echo-monitor`.

## Uwagi i weryfikacja na hoście

- **Prywatność własnego celu:** Prywatny cel ujawniony przez `reveal_content` jest zapisywany wyłącznie w tabeli `external_reveals` dla danej sesji i nigdy nie trafia do wspólnej biblioteki `targets`. Ponieważ cel nie był wcześniej zdeponowany w Vault ECHO, wynik jest jawnie oznaczony jako `unverified_external_disclosure` z `target_sha256: null`.
- **Weryfikacja na żywym hoście:** Izolację własnego Viewera (`viewerMode: "self"`) oraz przekazanie Monitorowi (`handoff_monitor`) należy potwierdzić na docelowym OpenClaw Gateway; jeżeli dana wersja hosta nie izoluje subagenta `main`, użyj `viewerMode: "dedicated"`.
- **Zakaz symulacji:** Przy braku narzędzia, błędzie hooka lub odrzuconym kroku agent musi podać kod błędu, etap i jeden następny krok zamiast symulować sesję w czacie.
