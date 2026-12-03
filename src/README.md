# Rates Desk source

The page at the root of this repository (`index.html`) is built from these files.

Build:  `python3 build.py` (run inside `src/`) writes `index.html`; copy it to the repository root.

- `engine.js`, `rd_*.js`: pricing and risk engine (curves, vol cube, models, book, XVA, lifecycle, feeds).
- `app_core.js`, `mod_*.js`: the textbook Library pages and shared UI helpers.
- `dui_*.js`: the desk pages (in build order: Curves and vol, Pricer, risk and P&L, RV and ideas, book, feeds,
  overview, models and signals, US live, limits/VaR/hedging/fixings, bank workflow and workspace, Claude trade
  ideas, futures basis, ORE revaluation, Strata conventions and backup, limit checks, costs, financing, daily marks,
  fund performance (`dui_q.js`), strategy backtests (`dui_r.js`), orders/RFQs and alerts (`dui_s.js`), and the
  Research section (`dui_t.js`: morning note, dossiers, views and track record, library, Ask; it also folds News,
  Calendar and Positioning and supply into one place).
- `dui_o.js`: bridge used when the laptop server (`laptop/rdserver.py`) serves the page.
- `zz_boot.js`: starts the page; it must stay last.
- `shell.html`: page shell and styles.
- `pykit/`: the Python + QuantLib laptop kit (independent model checks and data fetchers).
- `tests/`: browser tests (Playwright) used during development; `mk_test.py` builds a test copy that exposes internals.

No private data lives here: books, closes, ideas and results stay in each user's own storage.
