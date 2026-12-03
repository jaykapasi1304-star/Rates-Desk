# Python kit

Six scripts for your laptop. They run in Anaconda on Windows. The checks need QuantLib (and `var_check.py` and `cms_check.py` need numpy and scipy, which Anaconda has); the two download scripts use Python's standard library.

| Script | What it does | When |
|---|---|---|
| `validate.py` | Rebuilds the Desk's curves in QuantLib and re-prices the book, so a bug on either side shows up | Once to set up, then after big changes |
| `fetch_market.py` | Downloads fixings, government curves and US auctions from free official sources into one file for the Desk | Every evening |
| `fetch_history.py` | Downloads years of US Treasury yields, and SOFR if asked, for Relative value and Vol RV | Now and then |
| `models_check.py` | Re-prices the Models tab's calibrations and model prices in QuantLib and numpy, with as many simulation paths as you allow | After the models calibrate |
| `var_check.py` | Checks the full-revaluation VaR three ways: rebuilds the day-by-day curve shifts from the history files, reprices each sampled day in QuantLib, and recomputes VaR and ES with numpy | After a VaR run you want to rely on |
| `cms_check.py` | Prices the CMS cap again by static replication with QuantLib's SABR and adaptive integration | After changing CMS trades or the vol cube |

Inputs live in `samples`. Everything the scripts write goes to `output`.

## 1. Set up and check (once, about 15 minutes)

1. Unzip `RatesDesk.zip` into `Documents`, so you have `Documents\RatesDesk`.
2. Open **Anaconda Prompt** from the Start menu. The plain Command Prompt may not find Anaconda's Python.
3. Type `pip show QuantLib`. If it says "not found", type `pip install QuantLib`.
4. Type `cd %USERPROFILE%\Documents\RatesDesk\python`.
5. Type `python validate.py`. It should end with "Largest trade difference: 0.004 bp of notional".
   - Then type `python validate.py conventions_export.json`. It should end with "0.000 bp of notional".
6. Check your own book:
   - On the Desk, open **Market data → Checks and export**. Click **Create export**, then **Copy to clipboard**.
   - Open Notepad and paste. Choose *Save As*, pick the `samples` folder and name the file `my_export.json`. Set *Save as type* to "All files" and *Encoding* to "UTF-8".
   - Type `python validate.py my_export.json`.

The report is also saved as `output\validation_report.csv`, which opens in Excel. To read the code, open this folder in VS Code with *File → Open Folder*. `validate.py` is commented section by section.

## 2. Every evening: market data (about 2 minutes)

The nightly digest reaches the Desk by itself: calendar, central banks, news, commentary, auctions outside the US, and EURIBOR and MIBOR fixings. This script adds the exact rates.

1. In Anaconda Prompt, in the `python` folder, type `python fetch_market.py`.
   - It downloads SOFR, euro short-term rate and SONIA fixings and the US Treasury par curve with three years of history (FRED). It also gets gilt par yields (Bank of England), the euro AAA government curve (ECB) and US auctions (TreasuryDirect).
   - Each source is tried on its own. If one fails, the others still arrive, and the file says which failed.
   - It saves `output\market_<today>.json`.
2. On the Desk, open **Market data → Feeds and files**. Click **Choose a file** and pick that file.
3. Tick what you want and click **Apply the ticked items**.
   - Fixings already on the Desk are never overwritten.
   - The ECB curve is only a proxy for Bunds, so it starts unticked.

The same run also downloads end-of-day prices for every US Treasury note and bond (TreasuryDirect FedInvest, after 1 pm New York time) into `output\bonds_<date>.csv`. Paste that file's text under **Strategy → Relative value → Bonds rich and cheap** and click **Fit the bonds**. Add `--no-bonds` to skip it.

If something looks wrong, type `python fetch_market.py --selftest`. It checks the parsers on built-in samples, without the internet.

## 3. Now and then: rate history (about 5 minutes)

1. Type `python fetch_history.py 3 --sofr`. It downloads three years of US Treasury yields and SOFR fixings from FRED, and saves `output\us_treasury_history.csv` and `output\sofr_fixings.csv`.
2. Open `us_treasury_history.csv` in Notepad, select all and copy.
3. On the Desk, choose **USD** and open **Strategy → Relative value**. Paste into the History box and click **Analyse history**.
   - This adds PCA, z-scores and half-lives.
   - **Vol RV** then compares implied with realised volatility.
4. Optional: paste the lines of `sofr_fixings.csv` into **Market data → Curves → Past fixings** (index SOFR). Running SOFR swaps are then valued on real fixings instead of a proxy.

Treasury yields stand in for swap history, because swap-rate history is not free. Spreads and butterflies behave similarly, but they are not identical.

## 4. After the models calibrate: model check (about 5 minutes)

1. On the Desk, open **Market data → Models** and wait for the calibration. Click **Price the book's options**.
2. Open **Market data → Checks and export**. Click **Create export**, then **Copy to clipboard**, and save it as `samples\my_export.json` as in step 1.
3. Type `python models_check.py my_export.json`. Add `--paths 4000000` for a longer simulation.

It compares, at the page's own parameters:

- every G2++ calibration swaption against QuantLib's finite-difference G2 engine (normal vols, bp);
- each book Bermudan under Hull–White σ(t) against QuantLib's `Gsr` model with `Gaussian1dSwaptionEngine`, and under G2++ against `FdG2SwaptionEngine`;
- three BGM swaptions: the frozen-weights formula the page calibrates with, against a full-factor numpy simulation.

The bundled `samples\models_export.json` runs without the Desk. On it (2 Dec 2026): G2++ vols agree within 0.6 bp, the Hull–White σ(t) Bermudan within $2 on $915k, the G2++ Bermudan within about 0.01% of QuantLib's converged grid, and the BGM formula sits about 1% below simulation, which is the approximation the book describes. QuantLib's analytic `G2SwaptionEngine` is not used: on OIS swaps it disagrees with QuantLib's own finite-difference and tree engines.

Results are also saved to `output\models_report.csv`.

## Reading the validation report

- **Curves, `max |dDF|`** is the largest discount-factor difference over 100 dates out to 50 years.
  - About 1e-12 or smaller is a match.
  - With *Monotone convex* interpolation, expect about 1e-4. QuantLib's convex-monotone method is a different variant, not an error.
- **Trades, `difference`** is QuantLib's PV minus the Desk's PV, in the trade's currency.
  - Linear trades should show 0.
  - Bermudans should agree within about 0.05%, because the Desk's tree and QuantLib's finite-difference engine converge from different sides.
- **"not covered by this kit yet"** marks a gap in the kit, not a failure.

## What the check covers

Last run on 3 Dec 2026 with QuantLib 1.44:

- Every curve agrees within 6e-13 in discount factors: SOFR, €STR, EURIBOR 1M, 3M and 6M, SONIA and MIBOR, plus the Treasury, Bund and gilt curves.
- Seasoned OIS and EURIBOR swaps, the European swaption, the SOFR future and the Treasury bond agree to the dollar.
- The 10NC2 Bermudan agrees within $9 on $893k (QuantLib finite differences, 1,600 × 1,200 grid).
- `conventions_export.json` holds 30 trades that use the 2021 ISDA Definitions conventions on the Pricer. All 30 agree within 0.00002 of a currency unit. They cover:
  - compounding and averaging with lookback, observation period shift and lockout;
  - leg overrides (period, day count, payment delay, business day convention);
  - cash-settled swaptions;
  - FRAs on EURIBOR (FRA Discounting and FRA Yield Discounting), two of them already fixed;
  - EURIBOR swaps whose short first period uses the §6.10 Interpolated Rate.
- Where QuantLib has no engine, the kit writes the formula out in Python, on QuantLib's own index, curve and calendar:
  - averaging with lookback, shift or lockout (the ISDA daily formula);
  - the §6.10 Interpolated Rate and broken-period FRAs;
  - Par Yield Curve swaptions, against the cash-annuity formula. The Desk adds a convexity term on top, which QuantLib has no engine for.
- QuantLib counts lockout days differently: a lockout of L days in the Definitions is `lockoutDays = L - 1` in QuantLib. The kit converts it for you.
- EURIBOR 1M and 3M are rebuilt with QuantLib's FRA and swap helpers. They are derived from €STR, EURIBOR 6M and the fixings, not quoted.
- Caps on compounded SOFR: QuantLib's capped overnight coupons with its Black compounding pricer agree to the dollar (both decay the variance to the last fixing date of each period).
- The CMS cap: `cms_check.py` reprices every caplet with QuantLib's SABR smile and adaptive integration and agrees to a hundredth of a cent; with a flat vol, QuantLib's LinearTsrPricer agrees within $28 on $109k (QuantLib's OIS swap index pays without the two-day lag).
- The Bermudan is priced by a Crank–Nicolson PDE (2,401 nodes, 150 steps a year): within $10 of QuantLib's finite-difference engine on a 3,200 × 2,400 grid.

## 5. After a VaR run: VaR check (about 5 minutes)

1. On **Risk → VaR and ES**, run VaR, then press **Check file for Python**. Save the file into `samples`.
2. Type `python var_check.py samples\rates-desk-varcheck-2026-11-30.json ..\data` (the second argument is the site's `data` folder, for the history files).
3. Read the three lines. On 3 Dec 2026, on the sample book over 34 sampled days of 500: the rebuilt shifts matched to 2e-15 bp; QuantLib's change in value matched the Desk's to the cent for every swap, the swaption, the SOFR cap, the future and the bond, and within $5 for the Bermudan on moves up to $274k; VaR and ES matched to the cent. CMS is covered by `cms_check.py`.

## Next on the Python side

- ORE (Open Source Risk Engine, built on QuantLib) as a second check of XVA and SIMM.
- MIBOR OIS history: FBIL has no public download the kit may use, and does not allow commercial use of its website data without written permission. Download it yourself for your own use and load it on VaR and ES.

## Licences and data

- QuantLib is free and open source under a BSD-style licence. ISDA SIMM is licensed by ISDA for commercial use.
- Don't load data from work systems (Bloomberg, internal curves, bank research) into this personal project. Use the free public sources above.
