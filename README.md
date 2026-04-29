# PR-MACHINE

> *A GitHub pull-request retrieval apparatus.*
> Fetches · indexes · exports · no server required.

A self-contained HTML/JS app that pulls every pull-request from any GitHub organization (or personal namespace), with column toggling, sorting, live filtering, and one-click XLSX/CSV export. Runs entirely in your browser — your token never leaves the page.

![PR-MACHINE interface](screenshot.png)

---

## Quick start

1. Open [`index.html`](index.html) in any modern browser. Either:
   - Double-click the file, **or**
   - Serve the folder locally for fonts/SheetJS to load reliably:
     ```bash
     python3 -m http.server 8765
     # then open http://localhost:8765
     ```
2. Paste a GitHub token (classic or fine-grained). Required scopes: `repo`, `read:org`. Create one at <https://github.com/settings/tokens>.
3. Set the **organization** (defaults to `PitcherAG`).
4. Leave **author** blank — it auto-detects from the token. Or click `DETECT`. Or type any other username.
5. Pick a date range (defaults: `2017-01-01` → today).
6. Hit **▶ INITIATE FETCH**.

## Features

- **Org selector** — point it at any GitHub org or user namespace.
- **11 columns** with on-the-fly toggling: Repo, PR #, Title, State, Date, Time, Author, Merged, Draft, Comments, URL.
- **Click headers to sort** (asc/desc).
- **Live filter** across title, repo, author, state, and PR number.
- **XLSX export** — formatted spreadsheet via SheetJS (visible columns only, current sort order).
- **CSV export** — UTF-8 BOM, opens cleanly in Excel.
- **Auto date splitting** — the GitHub Search API caps at 1000 results per query; PR-Machine bisects the date range automatically when a chunk hits the cap.
- **Optional token persistence** — explicit checkbox; uses `localStorage` only.
- **Abort button** — cancel a running fetch mid-flight.

## Privacy

The token never leaves your browser. The app talks directly to `api.github.com` from your machine. No backend, no analytics, no third-party calls beyond the public Google Fonts and SheetJS CDNs.

## Files

| File | Purpose |
|------|---------|
| `index.html` | Markup |
| `style.css`  | Paper-and-ink editorial styling |
| `app.js`     | Fetch, render, sort, filter, export |
| `screenshot.png` | UI preview |

## Aesthetic

Industrial blueprint × engineering ledger. Major Mono Display wordmark, JetBrains Mono UI, oxidized-red accents on a warm cream paper, heavy black borders, corner registration ticks, and a faint grain overlay. No rounded corners.
