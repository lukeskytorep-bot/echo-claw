# ECHO-CLAW E5-2 — automatyczna instalacja biblioteki Doradcy

Paczka zmian jest przeznaczona do nałożenia na bazę E5-1 Post-Reveal, commit
`71f63638d98c3f1ff5783252789b1f15e5f4cdf7`. Zawiera też wcześniejszą integrację
zadań 1–3. Jedna paczka wystarcza do wdrożenia zakresu E5-2.

Podczas standardowego `setup` ECHO kopiuje bibliotekę do workspace agenta
przypisanego jako Doradca. Nowe przypisanie odbywa się przez `--advisor-agent`,
a kolejne uruchomienia używają zapisanego ID. Instalator weryfikuje manifest
źródła i kopię po instalacji. Zapisuje kopiowanie w transakcji wraz
z plikami ról i zmianami konfiguracji. Ponowienie uzupełnia braki i akceptuje
identyczne pliki z wcześniejszej instalacji. Rozbieżny plik pozostaje na miejscu
i powoduje zgłoszenie konfliktu. Instrukcje osobiste oraz pamięć zachowują
dotychczasową zawartość.

Pod `echo-advisor-library/INDEX.md` znajdują się sesje Devils Tower i Harvey
w PDF i TXT oraz Guide i Notes Gemmy. Wszystkie siedem plików, wliczając
manifest, pochodzi z materiałów startowych Doradcy. Osobny workspace Monitora
otrzymuje cztery kompletne instrukcje Harnessa. ECHO udostępnia odsyłacz do
biblioteki tylko Doradcy przy zweryfikowanej konfiguracji ograniczającej
natywne narzędzia plikowe do workspace.

## Uzupełnienie po audycie E5-2

Zadanie A1 dodaje oba słowniki i siedem źródłowych dokumentów protokołów.
A3 sprawdza każdą wymaganą nazwę i sumę względem manifestu w dystrybucji.
A2 dotyczyło poufności materiałów bibliotecznych. Właściciel potwierdził
publiczny charakter załączonych materiałów szkoleniowych. Stan polityki
plików nadal jest pokazywany osobno dla ochrony danych sesji i pamięci.
Krótkie zestawienie deskryptorów Monitora jest zwracane przy odczycie
instrukcji protokołu.

## Odbiór pierwotnego zestawu sesji i notatek

- Próba instalatora z symulatorem CLI obejmuje przypisanie Doradcy, instalację
  wszystkich siedmiu plików bajt w bajt, zachowanie notatek i pamięci,
  uzupełnianie brakującego indeksu, blokadę nadpisania własnej edycji,
  odrzucenie przekierowania katalogu do innego miejsca i rollback.
- `npm run pack:verify` sprawdza, czy przygotowany do dystrybucji
  zestaw plików zawiera zasoby używane przez instalator. Dozwolone PDF-y
  są ograniczone do dwóch wskazanych sesji Doradcy.
- Sześć sum z manifestu biblioteki zachowało zgodność po dodaniu do indeksu
  Git. Osobna reguła atrybutów zachowuje oryginalne końce linii notatek Gemmy.
- Materiały szkoleniowe dostarczone z biblioteką są publiczne i są
  dystrybuowane za zgodą właściciela. Atrybucję opisują `NOTICE.md` i
  `THIRD_PARTY_NOTICES.md`.

- Linux, Node 24.22.3. `npm test`: 240/240 testów w 12 zestawach.
- `npm run verify:baselines`: cztery protokoły i 126 plików celów.
- `npm run pack:verify`: 198 plików zgodnych bajt w bajt z drzewem źródłowym.
- Wszystkie siedem plików biblioteki zweryfikowano również w osobnym profilu
  rzeczywistego OpenClaw 2026.12.1. Bezpośrednie uruchomienie instalatora
  z rozpakowanej dystrybucji zakończyło się statusem `RELOAD_PENDING`,
  zgodnie z użytym `--defer-reload`. Biblioteka miała status
  `FILES_VERIFIED`. Workspace Viewera i Monitora nie otrzymały biblioteki.
- Próba rejestracji za pomocą `openclaw plugins install` i załadowania wtyczki
  nie przeszła w tym środowisku. OpenClaw otrzymał `EPERM` przy tworzeniu
  gniazda swojego procesu pomocniczego. Audyt na działającym Gatewayu
  ma potwierdzić natywny odczyt przez Doradcę oraz izolację sesji blind.
