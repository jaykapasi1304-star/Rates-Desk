# Rates Desk source

The page at the root of this repository (`index.html`) is built from these files.

Build:  `python3 build.py` (run inside `src/`) writes `index.html`; copy it to the repository root.

- `engine.js`, `rd_*.js`: pricing and risk engine (curves, vol cube, models, book, XVA, lifecycle, feeds).
- `app_core.js`, `mod_*.js`: the textbook Library pages and shared UI helpers.
- `dui_*.js`: the desk pages (in build order: Curves and vol, Pricer, risk and P&L, RV and ideas, book, feeds,
  overview, models and signals, US live, limits/VaR/hedging/fixings, bank workflow and workspace, Claude trade
  ideas, futures basis, ORE revaluation, Strata conventions and backup, limit checks, costs, financing, daily marks,
  fund performance (`dui_q.js`), strategy backtests (`dui_r.js`), orders/RFQs and alerts (`dui_s.js`), and the
  Event playbook (`dui_u.js`: past central-bank decisions and key US data against daily closes, with today's book applied
  to each past move; dates from `data/events.json`, EUR history from `data/eur_aaa_hist.json`, GBP and other markets
  from the shared history files below).
  VaR and ES (`dui_v.js` on the engine's `rd_var.js`): full-revaluation historical simulation across every currency with
  daily history; on each past day every curve is rebuilt from that day's moves and every trade repriced on background
  Web Workers (one-day and overlapping ten-day horizons, stressed VaR on the worst 250 days since 2006, a realized-vol
  proxy for implied vols, FX translation, Euler ES contributions, Basel/Kupiec/Christoffersen backtests). Histories:
  `data/hist_usd.json` (FRED Treasuries from 2006), `data/hist_eur.json` (ECB AAA par yields from 2004),
  `data/hist_gbp.json` (Bank of England OIS and gilt curves, converted to par; built on the laptop, not kept in git),
  `data/hist_fx.json` (FRED H.10) and `data/hist_fix.json` (official SOFR, €STR and SONIA fixings, which the pricer
  uses for running periods). All are built by `tools/varhist.py` through `tools/update_data.py hist`.
  Research section (`dui_t.js`: the research agenda built from the live book and current market conditions, morning
  note, dossiers, views and track record, library with Find papers and the SSRN feeds you follow, Ask; it also folds
  News, Calendar and Positioning and supply into one place).
- `dui_o.js`: bridge used when the laptop server (`laptop/rdserver.py`) serves the page.
- `zz_boot.js`: starts the page; it must stay last.
- `shell.html`: page shell and styles.
- `pykit/`: the Python + QuantLib laptop kit (independent model checks and data fetchers; `var_check.py` rebuilds
  sampled VaR days in QuantLib from the page's "Check file for Python").
- `tests/`: browser tests (Playwright) used during development; `mk_test.py` builds a test copy that exposes internals.

No private data lives here: books, closes, ideas and results stay in each user's own storage.
