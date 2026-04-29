/* ─────────────────────────────────────────────────────────────
   PR-MACHINE · app.js
   github pull-request retrieval apparatus
   ───────────────────────────────────────────────────────────── */
(() => {
  "use strict";

  // ──────────────────────────────────────── columns

  const COLUMNS = [
    { key: "repo",     label: "REPO",          default: true,  sortable: true,  render: (r) => r.repo },
    { key: "number",   label: "PR #",          default: true,  sortable: true,  render: (r) => `<span class="cell-num">#${r.number}</span>` },
    { key: "title",    label: "TITLE",         default: true,  sortable: true,  render: (r) => escapeHtml(r.title) },
    { key: "state",    label: "STATE",         default: true,  sortable: true,  render: (r) => `<span class="cell-state cell-state--${r.state}">${r.state}</span>` },
    { key: "date",     label: "OPENED · DATE", default: true,  sortable: true,  render: (r) => r.date },
    { key: "time",     label: "OPENED · TIME", default: true,  sortable: true,  render: (r) => r.time },
    { key: "author",   label: "AUTHOR",        default: false, sortable: true,  render: (r) => r.author },
    { key: "merged",   label: "MERGED?",       default: false, sortable: true,  render: (r) => r.merged ? "yes" : "—" },
    { key: "draft",    label: "DRAFT?",        default: false, sortable: true,  render: (r) => r.draft  ? "yes" : "—" },
    { key: "comments", label: "COMMENTS",      default: false, sortable: true,  render: (r) => `<span class="cell-num">${r.comments}</span>` },
    { key: "url",      label: "URL",           default: false, sortable: false, render: (r) => `<a class="cell-url" href="${escapeAttr(r.url)}" target="_blank" rel="noopener">${escapeHtml(r.url.replace("https://github.com/", ""))} ↗</a>` },
  ];

  // ──────────────────────────────────────── state

  const state = {
    rows: [],
    visibleCols: new Set(COLUMNS.filter((c) => c.default).map((c) => c.key)),
    sort: { key: "date", dir: "desc" },
    filter: "",
    aborter: null,
    fetchedAt: null,
    org: "",
  };

  // ──────────────────────────────────────── element refs

  const $ = (id) => document.getElementById(id);
  const els = {
    token: $("token"),
    toggleToken: $("toggleToken"),
    rememberToken: $("rememberToken"),
    org: $("org"),
    author: $("author"),
    detectAuthor: $("detectAuthor"),
    dateFrom: $("dateFrom"),
    dateTo: $("dateTo"),
    fetchBtn: $("fetchBtn"),
    cancelBtn: $("cancelBtn"),
    status: $("status"),
    statusLamp: $("statusLamp"),
    statusLine: $("statusLine"),
    progressBar: $("progressBar"),
    columnToggles: $("columnToggles"),
    filterInput: $("filterInput"),
    exportXlsxBtn: $("exportXlsxBtn"),
    exportCsvBtn: $("exportCsvBtn"),
    ledger: $("ledger"),
    ledgerHead: $("ledgerHead"),
    ledgerBody: $("ledgerBody"),
    recordMeta: $("recordMeta"),
    footerLeft: $("footerLeft"),
    footerRight: $("footerRight"),
    todaysDate: $("todaysDate"),
    buildTag: $("buildTag"),
  };

  // ──────────────────────────────────────── helpers

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s); }

  function setStatus(line, kind = "idle", progress = null) {
    els.statusLine.textContent = line;
    els.statusLamp.classList.remove("is-busy", "is-ok", "is-error");
    if (kind === "busy")  els.statusLamp.classList.add("is-busy");
    if (kind === "ok")    els.statusLamp.classList.add("is-ok");
    if (kind === "error") els.statusLamp.classList.add("is-error");
    if (progress != null) {
      const pct = Math.max(0, Math.min(100, progress));
      els.progressBar.style.right = (100 - pct) + "%";
    }
  }

  function todayISO() { return new Date().toISOString().slice(0, 10); }

  function formatLocal(dateIso) {
    // dateIso is UTC like "2026-04-21T12:03:38Z"
    const d = new Date(dateIso);
    const pad = (n) => String(n).padStart(2, "0");
    return {
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
    };
  }

  // ──────────────────────────────────────── github fetch

  async function ghJson(url, token, signal) {
    const res = await fetch(url, {
      headers: {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Authorization": `Bearer ${token}`,
      },
      signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status} · ${body.slice(0, 240)}`);
    }
    return res.json();
  }

  async function detectAuthorFromToken() {
    const token = els.token.value.trim();
    if (!token) { setStatus("token required for auto-detect", "error"); return; }
    setStatus("detecting authenticated user…", "busy");
    try {
      const me = await ghJson("https://api.github.com/user", token);
      els.author.value = me.login;
      setStatus(`detected: ${me.login}`, "ok");
    } catch (e) {
      setStatus(`detect failed · ${e.message}`, "error");
    }
  }

  /**
   * Fetch all PRs by author in org between [from..to] using GitHub Search API.
   * Auto-splits the date range when a chunk hits the 1000-result cap.
   */
  async function fetchAllPrs({ token, org, author, from, to, signal, onProgress, onPartial }) {
    const all = new Map(); // url -> normalized row
    const queue = [[from, to]]; // list of [fromISO, toISO]
    let queriesDone = 0;
    let queriesTotal = 1; // grows as we split

    while (queue.length) {
      if (signal?.aborted) throw new DOMException("aborted", "AbortError");
      const [a, b] = queue.shift();

      const q = `author:${author} org:${org} type:pr created:${a}..${b}`;
      const encoded = encodeURIComponent(q);

      let totalThisRange = 0;
      let pageCount = 1;
      // Search API caps at 1000 (10 pages of 100). Detect via total_count.
      for (let page = 1; page <= 10; page++) {
        const url = `https://api.github.com/search/issues?q=${encoded}&advanced_search=true&per_page=100&page=${page}`;
        const data = await ghJson(url, token, signal);

        if (page === 1) {
          totalThisRange = data.total_count;
          pageCount = Math.min(10, Math.ceil(data.total_count / 100));
        }
        for (const it of data.items || []) {
          const { date, time } = formatLocal(it.created_at);
          const repoFull = it.repository_url.replace("https://api.github.com/repos/", "");
          all.set(it.html_url, {
            url:     it.html_url,
            repo:    repoFull.split("/")[1] || repoFull,
            repoFull,
            number:  it.number,
            title:   it.title,
            state:   it.draft ? "draft" : (it.pull_request?.merged_at ? "merged" : it.state),
            date,
            time,
            createdAt: it.created_at,
            author:  it.user?.login || "",
            merged:  Boolean(it.pull_request?.merged_at),
            draft:   Boolean(it.draft),
            comments: it.comments || 0,
          });
        }
        onPartial?.(all.size);

        if (page >= pageCount || (data.items || []).length < 100) break;
      }

      queriesDone++;
      // If the cap is hit, the range is too wide → split in half and re-queue
      if (totalThisRange >= 1000 && a !== b) {
        const mid = midDate(a, b);
        queue.unshift([a, mid], [addDays(mid, 1), b]);
        queriesTotal += 2;
      }

      onProgress?.(queriesDone, queriesTotal);
      // gentle pacing to avoid secondary rate limit
      await sleep(300);
    }

    return Array.from(all.values()).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  }

  function midDate(a, b) {
    const da = new Date(a + "T00:00:00Z").getTime();
    const db = new Date(b + "T00:00:00Z").getTime();
    const m = new Date((da + db) / 2);
    return m.toISOString().slice(0, 10);
  }
  function addDays(iso, n) {
    const d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  // ──────────────────────────────────────── render

  function buildColumnToggles() {
    els.columnToggles.innerHTML = "";
    for (const col of COLUMNS) {
      const id = `col_${col.key}`;
      const lbl = document.createElement("label");
      lbl.className = "checkbox";
      lbl.innerHTML = `
        <input type="checkbox" id="${id}" ${state.visibleCols.has(col.key) ? "checked" : ""} />
        <span class="checkbox__box"></span>
        <span class="checkbox__label">${col.label}</span>
      `;
      lbl.querySelector("input").addEventListener("change", (e) => {
        if (e.target.checked) state.visibleCols.add(col.key);
        else state.visibleCols.delete(col.key);
        renderTable();
      });
      els.columnToggles.appendChild(lbl);
    }
  }

  function renderTable() {
    const cols = COLUMNS.filter((c) => state.visibleCols.has(c.key));

    // header
    els.ledgerHead.innerHTML = `
      <tr>
        ${cols.map((c) => {
          const isSort = state.sort.key === c.key;
          const arrow = isSort ? (state.sort.dir === "desc" ? "▼" : "▲") : "";
          return `<th data-key="${c.key}">${c.label}${isSort ? ` <span class="sort-arrow">${arrow}</span>` : ""}</th>`;
        }).join("")}
      </tr>
    `;
    els.ledgerHead.querySelectorAll("th").forEach((th) => {
      th.addEventListener("click", () => {
        const k = th.dataset.key;
        if (state.sort.key === k) state.sort.dir = state.sort.dir === "desc" ? "asc" : "desc";
        else { state.sort.key = k; state.sort.dir = "desc"; }
        renderTable();
      });
    });

    // body
    const filtered = applyFilter(state.rows, state.filter);
    const sorted = sortRows(filtered, state.sort.key, state.sort.dir);

    if (sorted.length === 0) {
      els.ledgerBody.innerHTML = `
        <tr class="ledger__empty">
          <td colspan="${cols.length || 1}">
            <div class="empty-state">
              <div class="empty-state__ascii">┌─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─┐</div>
              <div class="empty-state__text">${state.rows.length === 0 ? "NO DATA. RUN A FETCH ABOVE." : "NO ROWS MATCH THIS FILTER."}</div>
              <div class="empty-state__ascii">└─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─┘</div>
            </div>
          </td>
        </tr>
      `;
    } else {
      const html = sorted.map((row) => {
        return `<tr>${cols.map((c) => `<td>${c.render(row)}</td>`).join("")}</tr>`;
      }).join("");
      els.ledgerBody.innerHTML = html;
    }

    // meta
    const total = state.rows.length;
    const shown = sorted.length;
    els.recordMeta.textContent = total === 0
      ? "no records loaded"
      : (total === shown ? `${total} records` : `${shown} of ${total} records`);
    els.footerLeft.textContent = state.fetchedAt
      ? `last fetch · ${state.fetchedAt}`
      : "—";
    els.footerRight.textContent = total > 0
      ? `org=${state.org}  ·  cols=${cols.length}/${COLUMNS.length}`
      : "—";

    const hasRows = total > 0;
    els.exportXlsxBtn.disabled = !hasRows;
    els.exportCsvBtn.disabled = !hasRows;
  }

  function applyFilter(rows, q) {
    if (!q) return rows;
    const needle = q.toLowerCase();
    return rows.filter((r) =>
      r.title.toLowerCase().includes(needle) ||
      r.repo.toLowerCase().includes(needle)  ||
      r.author.toLowerCase().includes(needle) ||
      r.state.toLowerCase().includes(needle) ||
      String(r.number).includes(needle)
    );
  }

  function sortRows(rows, key, dir) {
    const sign = dir === "desc" ? -1 : 1;
    return [...rows].sort((a, b) => {
      let av = a[key], bv = b[key];
      if (key === "date") { av = a.createdAt; bv = b.createdAt; }
      if (key === "time") { av = a.createdAt; bv = b.createdAt; }
      if (typeof av === "boolean") { av = av ? 1 : 0; bv = bv ? 1 : 0; }
      if (av == null) av = "";
      if (bv == null) bv = "";
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * sign;
      return String(av).localeCompare(String(bv), undefined, { numeric: true }) * sign;
    });
  }

  // ──────────────────────────────────────── export

  function exportXlsx() {
    const cols = COLUMNS.filter((c) => state.visibleCols.has(c.key));
    const rows = sortRows(applyFilter(state.rows, state.filter), state.sort.key, state.sort.dir);
    const aoa = [
      cols.map((c) => c.label),
      ...rows.map((r) => cols.map((c) => plainCell(r, c))),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = cols.map((c) => ({ wch: colWidth(c.key) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "PRs");
    XLSX.writeFile(wb, fileName("xlsx"));
  }

  function exportCsv() {
    const cols = COLUMNS.filter((c) => state.visibleCols.has(c.key));
    const rows = sortRows(applyFilter(state.rows, state.filter), state.sort.key, state.sort.dir);
    const lines = [
      cols.map((c) => csvCell(c.label)).join(","),
      ...rows.map((r) => cols.map((c) => csvCell(plainCell(r, c))).join(",")),
    ];
    // UTF-8 BOM so Excel reads non-ASCII correctly
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    triggerDownload(blob, fileName("csv"));
  }

  function plainCell(r, c) {
    if (c.key === "url") return r.url;
    if (c.key === "title") return r.title;
    if (c.key === "state") return r.state;
    if (c.key === "merged") return r.merged ? "yes" : "no";
    if (c.key === "draft") return r.draft ? "yes" : "no";
    if (c.key === "number") return r.number;
    return r[c.key];
  }
  function csvCell(v) {
    const s = String(v ?? "");
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }
  function colWidth(k) {
    return ({ url: 70, title: 60, repo: 38, number: 8, state: 12, date: 14, time: 12, author: 22, merged: 10, draft: 10, comments: 12 })[k] || 18;
  }
  function fileName(ext) {
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16);
    return `pr-machine_${(state.org || "export").toLowerCase()}_${stamp}.${ext}`;
  }
  function triggerDownload(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // ──────────────────────────────────────── orchestrate fetch

  async function runFetch() {
    const token = els.token.value.trim();
    const org = els.org.value.trim();
    let author = els.author.value.trim();
    const from = els.dateFrom.value;
    const to = els.dateTo.value;

    if (!token) return setStatus("token required", "error");
    if (!org)   return setStatus("organization required", "error");
    if (!from || !to) return setStatus("date range required", "error");
    if (from > to) return setStatus("from-date must be ≤ to-date", "error");

    if (!author) {
      try {
        setStatus("auto-detecting author…", "busy");
        const me = await ghJson("https://api.github.com/user", token);
        author = me.login;
        els.author.value = author;
      } catch (e) {
        return setStatus(`auto-detect failed · ${e.message}`, "error");
      }
    }

    // persist token if requested
    if (els.rememberToken.checked) {
      try { localStorage.setItem("pr-machine.token", token); } catch {}
    } else {
      try { localStorage.removeItem("pr-machine.token"); } catch {}
    }
    try { localStorage.setItem("pr-machine.org", org); } catch {}

    state.org = org;
    state.aborter = new AbortController();
    els.fetchBtn.disabled = true;
    els.cancelBtn.disabled = false;
    setStatus(`fetching ${author}@${org} ${from}…${to}`, "busy", 2);

    try {
      const rows = await fetchAllPrs({
        token, org, author, from, to,
        signal: state.aborter.signal,
        onProgress: (done, total) => {
          const pct = Math.round((done / Math.max(1, total)) * 100);
          setStatus(`query ${done} of ${total} · ${pct}%`, "busy", pct);
        },
        onPartial: (n) => {
          // keep status fresh during deep pages
          els.statusLine.textContent += "";
          els.recordMeta.textContent = `${n} records (incoming)`;
        },
      });
      state.rows = rows;
      state.fetchedAt = new Date().toLocaleString("en-GB", { hour12: false });
      setStatus(`done · ${rows.length} pull-requests retrieved`, "ok", 100);
      renderTable();
    } catch (e) {
      if (e.name === "AbortError") setStatus("aborted by user", "idle", 0);
      else setStatus(`fetch failed · ${e.message}`, "error");
    } finally {
      els.fetchBtn.disabled = false;
      els.cancelBtn.disabled = true;
      state.aborter = null;
    }
  }

  // ──────────────────────────────────────── persistence + boot

  function loadPersisted() {
    try {
      const t = localStorage.getItem("pr-machine.token");
      if (t) { els.token.value = t; els.rememberToken.checked = true; }
      const o = localStorage.getItem("pr-machine.org");
      if (o) els.org.value = o;
    } catch {}
  }

  function bindEvents() {
    els.toggleToken.addEventListener("click", () => {
      const showing = els.token.type === "text";
      els.token.type = showing ? "password" : "text";
      els.toggleToken.querySelector(".ghost-btn__label").textContent = showing ? "SHOW" : "HIDE";
    });
    els.detectAuthor.addEventListener("click", detectAuthorFromToken);
    els.fetchBtn.addEventListener("click", runFetch);
    els.cancelBtn.addEventListener("click", () => state.aborter?.abort());
    els.filterInput.addEventListener("input", (e) => {
      state.filter = e.target.value;
      renderTable();
    });
    els.exportXlsxBtn.addEventListener("click", exportXlsx);
    els.exportCsvBtn.addEventListener("click", exportCsv);

    // Enter in any text field triggers fetch
    [els.token, els.org, els.author, els.dateFrom, els.dateTo].forEach((el) => {
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") runFetch();
      });
    });
  }

  function decorate() {
    const today = todayISO();
    els.dateTo.value = today;
    els.todaysDate.textContent = today;
    els.buildTag.textContent = "BUILD " + Math.random().toString(16).slice(2, 10).toUpperCase();
  }

  function init() {
    decorate();
    loadPersisted();
    buildColumnToggles();
    bindEvents();
    renderTable();
    setStatus("stand-by · paste a token, set the org, hit fetch", "idle", 0);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
