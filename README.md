# kc-ui-theme

Wspólny motyw platformy KeepControl — **design tokens** jako zmienne CSS.
Jedno miejsce prawdy o wyglądzie: zmiana wartości w `tokens.css` przemalowuje
Core i panele wszystkich pluginów, które go importują.

## Jak to działa

- Katalog leży na dysku serwera obok pluginów (`~/KeepControl AI Server/kc-ui-theme`),
  tak jak `kc-plugin-sdk`. Prywatne, bez publikacji.
- Nginx frontendu Core serwuje go z bind-mountu jako **`/theme/`**
  (`location /theme/` → `/usr/share/nginx/theme/`). Edycja `tokens.css`
  działa **od razu** (twardy refresh w przeglądarce) — zero rebuildów.
- Frontend pluginu dołącza tokeny **PO** własnym stylesheet:

  ```html
  <link rel="stylesheet" href="style.css">
  <link rel="stylesheet" href="/theme/tokens.css">
  ```

  a we własnym `style.css` trzyma **fallbackowe** `:root { --kc-*... }`
  (kopia wartości). W meshu tokeny platformy nadpisują fallback (późniejszy
  stylesheet wygrywa); standalone (bez Core) link daje 404 i działa fallback.
  Reguła twarda jak w SDK: plugin NIE może twardo zależeć od Core.
- W stylach używaj wyłącznie `var(--kc-*)` zamiast hexów
  (lista tokenów: `tokens.css`; konwencja: PLUGIN_HANDBOOK §10).

## Adopcja (stan 2026-07-05)

- serwowanie `/theme/tokens.css` — ✅ (compose bind-mount + nginx location),
- plugin-sms — ✅ pilot (panel na tokenach),
- SPA Core — konsumuje przez aliasy legacy (`--bg-primary` itd. w tokens.css);
  pełne przejście index.css na `--kc-*` = osobne zadanie,
- pozostałe pluginy — przy migracji na SDK / najbliższym ruszaniu frontendu.

## Wersjonowanie

`VERSION` + tag `vX.Y.Z` po zmianach. Zmiana wartości tokenu = patch;
nowy token = minor; zmiana nazwy/usunięcie = major (łamie konsumentów).
