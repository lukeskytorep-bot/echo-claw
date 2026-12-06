# ECHO5 — integracja zadań 1–3

Baza `71f63638d98c3f1ff5783252789b1f15e5f4cdf7`. Paczka obejmuje poprzednie zmiany E5-2 i dwa pełne angielskie dokumenty referencyjne Monitora.

| Zadanie | Wynik przekazany przez wykonawcę | Zastosowanie w tej paczce |
|---|---|---|
| 1 — biblioteka Doradcy | Rzeczywisty Gateway OpenClaw 2026.12.1, lokalny model testowy. Natywny odczyt indeksu i fragmentu działał. Ustawienie workspace-only ma znaczenie dla izolacji plików. Wyszukiwanie pamięci potrzebuje osobnej konfiguracji ścieżek. | Diagnostyka ustawienia globalnego i jawnych wyłączeń per agent. Bez potwierdzonego ustawienia ECHO pomija ścieżkę biblioteki w instrukcji Doradcy. Sprawdzenie integralności plików pozostaje osobne. Ustawienie hosta i faktyczne uprawnienia jego narzędzi pozostają pod kontrolą operatora. |
| 2 — dialog | Dwie tury na rzeczywistym Gatewayu z deterministycznymi modelami lokalnymi. Zachowano historię po restarcie i sprawdzono oddzielną sesję blind. | Do E5-3 przyjęto kolejność: najpierw utworzenie wydzielonej sesji refleksji Viewera, potem wiadomości Doradcy. Zapisać trwałe identyfikatory rozmów i tur. Przy integracji sprawdzić w Gatewayu kierunkową komunikację, izolację i zachowanie po restarcie na aktualnej wtyczce. Produkcyjny cykl E5-3 nadal oczekuje wdrożenia. |
| 3 — przykłady danych | 10 fikcyjnych przypadków i 11 testów wraz z testem nadrzędnym. | Próbki biblioteki i importu włączono do standardowego runnera. Walidator referencyjny jest testem próbek przyszłego formatu. Nie wykonuje importu produkcyjnego i nie zastępuje walidacji manifestu paczki Doradcy. |

Natywne próby pochodzą z przekazanej paczki wykonawcy. Lokalnie uruchomiono testy zintegrowanego kodu. Nie powtarzano prób dialogu i odczytu na żywym Gatewayu po zmianach. Kierunkowe uprawnienia komunikacji wymagają osobnego odbioru z E5-3. Materiały doradcze właściciela nadal pochodzą z osobnej paczki workspace. Nie są zawartością kodu repozytorium.
