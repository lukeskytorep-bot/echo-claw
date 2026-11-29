# ECHO-4 RC7: korekta RC6-A1 oraz błędów CI

Baza: pełny audytowany RC6, SHA-256 `039f18c2bd7b69908f9449e6e95451286bf7a1f4e95befa2687d293dbe7300fa`. Zakres: wyłącznie warstwa instalacyjna, test E2-T61, dokumentacja i dowody. Session Core, adapter OpenClaw, protokoły, targety i resolver CLI/SDK niezmienione.

## RC6-A1: pliki workspace

Sprawdzanie wszystkich AGENTS.md i SOUL.md obu fizycznych workspace przez lstat przed przygotowaniem SDK, backupem i mutacją hosta. Plan zgłasza workspaceFileBlocks; symlink (także dangling), hardlink (nlink != 1), katalog i inny nieprawidłowy typ są blokadą niezależnie od force. Kontrola ponawiana podczas planowania, przed zapisem i podczas rollbacku. Przed zapisem ponownie porównywany jest hash stanu początkowego, a tworzenie nowych plików używa COPYFILE_EXCL. Rollback nie zapisuje przez podmieniony hardlink nawet przy force-user-changes; taki wymuszony rollback może zakończyć się ROLLBACK_INCOMPLETE. Statyczne aliasy są objęte ochroną, nie deklarujemy pełnej odporności na złośliwe równoczesne podmienianie ścieżek (TOCTOU). Regresje obejmują symlink, dangling symlink, hardlink, katalog, SOUL.md powiązany z plikiem zewnętrznym i podmianę po instalacji. Na Windows testy symlinków wymagające dodatkowych uprawnień mogą zgłosić informację diagnostyczną; hardlink i pozostałe przypadki pozostają obowiązkowe.

## CI Windows E2-T61

Zastąpiono new URL(import.meta.url).pathname przez fileURLToPath(import.meta.url). Błąd D:\D:\a\... dotyczył testu, nie runtime. Kontrola hashy protokołów pozostaje bez zmian. E2-T61 i całe E2 przechodzą lokalnie; rzeczywiste Windows CI oczekuje.

## CI Linux: nadmiarowy PDF

Na zgłoszonym main pozostaje `docs/reference/TELEPATHY MODULE ÔÇô PROTOCOL FOR AI VIEWER v1.1.pdf`. Należy usunąć dokładnie tę starą ścieżkę, zachowując `docs/reference/TELEPATHY MODULE – PROTOCOL FOR AI VIEWER v1.1.pdf`. Audytowana baza RC6 ma już tylko poprawną nazwę. Zwykła nakładka ZIP nie usuwa plików. Nie zmieniono zasad verify-package. Dołączono osobną instrukcję usunięcia pliku na GitHubie. Nie sprawdzono bieżącego main bezpośrednio; stan nadmiarowego pliku wynika z logów użytkownika.

## Wyniki

Linux, Node 22.16.0: 216/216 w dziesięciu ukończonych osobnych przebiegach, E2 76/76, E3 58/58, E4 82/82. Dwie nowe regresje RC6-A1 PASS. Łączny przebieg trzech grup przekroczył limit narzędzia; wyniki zaliczono wyłącznie na podstawie zakończonych osobnych przebiegów. Baseline 4 protokoły, overlay, 126 targetów PASS. Syntax 36/36 PASS. Windows/Linux CI na deklarowanych wersjach Node 24/26 oraz H1–H6: NOT_RUN w RC7. Zmiana numeru wersji do RC7 dla jednoznacznego rozpoznania instalacji. Kandydat do niezależnego audytu i testu hosta, nie finalny release.
