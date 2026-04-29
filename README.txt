PR-MACHINE
══════════════════════════════════════════════════════════════════
A self-contained HTML/JS app that fetches GitHub pull-requests
from any organization and lets you reshape, filter and export
the result.

QUICK START
──────────────────────────────────────────────────────────────────
  1. Double-click index.html (opens in your default browser).
     - Or run a tiny local server in this folder:
         python3 -m http.server 8765
       then open http://localhost:8765
  2. Paste a GitHub token (classic or fine-grained).
       Required scopes: repo, read:org
       Create one: https://github.com/settings/tokens
  3. Set the organization (default: PitcherAG).
  4. (Optional) leave AUTHOR blank — it will auto-detect from the
     token. Or click DETECT, or type a different username.
  5. Pick a date range (defaults: 2017-01-01 → today).
  6. Hit ▶ INITIATE FETCH.

FEATURES
──────────────────────────────────────────────────────────────────
  · Column show/hide   — toggle 11 columns on the fly
  · Sortable table     — click any header
  · Live filter        — search title / repo / author / state
  · XLSX export        — formatted spreadsheet via SheetJS
  · CSV export         — UTF-8 BOM, Excel-compatible
  · Auto date splitting — bypasses GitHub Search API's 1000 cap
  · Token stored locally only (optional toggle).

PRIVACY
──────────────────────────────────────────────────────────────────
The token never leaves your browser. The app speaks directly to
api.github.com from your machine. Nothing else is contacted.

FILES
──────────────────────────────────────────────────────────────────
  index.html   — markup
  style.css    — paper-and-ink editorial styling
  app.js       — fetch, render, export
  README.txt   — this file
