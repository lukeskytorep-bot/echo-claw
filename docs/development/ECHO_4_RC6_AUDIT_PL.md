# ECHO-4 RC6: mała korekta po audycie RC5

Baza: pełny audytowany RC5, SHA-256 `0105f535dd269cb95fe9ef32c7964bb3c301981c31885e6d5ad0344caad22e9e`. Wymaga poprzedniej nakładki PL/EN Reveal na main, jeśli aktualizujemy z RC4. Nie zmieniano Session Core, protokołów, targetów ani mechanizmu Windows CLI/SDK.

## RC5-A1
Porównanie ścieżek tekstowych i fizycznych (realpath istniejącego przodka, z odtworzeniem nieistniejącej końcówki). Odrzucenie tej samej lokalizacji oraz relacji rodzic–potomek, nawet z force. Nierozwiązywalne dowiązania i błędy odczytu nie są ignorowane. Ponowna kontrola przed przygotowaniem plików workspace, zapis do rozwiązanego katalogu. Regresja obejmuje alias, brakujący podkatalog oraz nazwę zaczynającą się od dwóch kropek; osobne fizyczne katalogi pozostają dopuszczalne. Nie jest to ochrona przed aktywnym równoczesnym podmienianiem dowiązań w trakcie operacji.

## RC5-A2
Wspólna funkcja ownerToolPolicy w instalatorze, self-teście i diagnose. Jawny lokalny deny dla echo_owner_session lub * blokuje instalację, również z force. Niepoprawny typ polityki blokuje instalację. Kontrola przed dodaniem narzędzia i po konfiguracji/inspekcji. Zachowano dotychczasowe pierwszeństwo jawnego allow przed alsoAllow stosowane przez instalator. Nie usuwamy deny. Regresja sprawdza wszystkie trzy powierzchnie i brak mutacji konfiguracji w przypadku odmowy. Kontrola lokalna nie jest dowodem skutecznej polityki całego runtime ani tożsamości właściciela.

## Wyniki
214/214 testów w zakończonych grupach (76 E2, 58 E3, 80 E4, w tym 2 nowe). Agregator npm test przerwany limitem środowiska po trzech zakończonych plikach, reszta uruchomiona osobno. Linux Node 22.16.0; Windows junction i wspierane wersje Node wymagają CI. H1–H6 NOT_RUN. Baseline 4 protokoły, overlay, 126 targetów PASS. Nie uruchomiono rzeczywistego Gateway, nie zweryfikowano aktualnego main. RC6 to kandydat do audytu i testu hosta, nie finalny release.
