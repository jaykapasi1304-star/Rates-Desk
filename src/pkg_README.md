# Rates Desk

Your interest-rate desk: a dashboard that runs inside Claude, plus a Python kit that checks it with QuantLib and feeds it free market data.

**Dashboard link:** https://claude.ai/artifact/RaEYMuWwPG884vPQsgdfut

## What's in this folder

| | |
|---|---|
| `Rates Desk (offline copy).html` | The whole dashboard in one file. Double-click to open it in any browser, even without internet. |
| `python` | The laptop kit. Its `README.md` has the steps. |
| `digests` | The market digest saved as a file, for the offline copy. |

The link and the offline copy have the same tools. Only the link syncs your book to your Claude account, reads the nightly digest by itself and runs Ask Claude. The offline copy keeps its data in that browser. To give it news and the calendar, load a file from `digests` under **Market data → Feeds and files**.

## How the dashboard is organised

| Section | Tabs | Use it to |
|---|---|---|
| **Today** | (one page) | See the next 48 hours, central-bank pricing, rates, your book, news, auctions and open ideas at a glance |
| **Markets** | Calendar, News, Auctions | Follow releases and surprises, central-bank tone and government bond auctions; ask Claude what it means for your book |
| **Strategy** | Signals, Policy path, Carry & roll, Relative value, Vol RV, Ideas | Find, size and track trade ideas. Signals ranks what the models and your history flag as out of line |
| **Trade & risk** | Pricer, Book, Risk, Scenarios, P&L, XVA and margin | Price and book trades (with a model check against a dealer's quote), then watch risk, value at risk and P&L |
| **Market data** | Curves, Vol cube, Models, Feeds and files, Checks and export | Keep curves, vols and fixings up to date, calibrate the models, load files, run self-checks and export for Python |
| **Research** | Bond calculator, Caps and floors, Swaption models, Short-rate models, HJM and BGM, Credit, FX and numéraire; Reference: Textbook curves, Notes vs market, Conventions | Test models on the desk's own curves. A button in the header switches them to the textbook presets |

The currency buttons in the header (USD, INR, EUR, GBP) switch the market on every tab.

## Models

The Models tab calibrates three term-structure models to your curves and vol cube whenever they change: Hull–White with a time-dependent σ, the two-factor Gaussian model (G2++) and the BGM (LIBOR market) model. The methods follow Privault's *An Elementary Introduction to Stochastic Interest Rate Modeling*: fitting the drift to today's curve (§8.2), the two-factor model and the correlation problem (§8.3–8.4), and BGM calibration to the swaption matrix (§10.4). Heavy work runs on background workers using every processor core, and simulations keep adding paths until the error is small.

The vol cube shipped with the Desk is illustrative. Until you load real swaption vols, the vol signals are flagged as illustrative.

## Routines

| When | What | Time |
|---|---|---|
| Each night, automatically | A scheduled task in your Claude account writes the digest at 02:37 IST, Monday to Saturday: calendar with consensus, central-bank meetings and pricing, news, public bank commentary, auctions, and EURIBOR and MIBOR fixings | none |
| Once | Install QuantLib and run `python validate.py` | 15 min |
| Every evening | Run `python fetch_market.py`, then load the file under **Market data → Feeds and files**; paste the bond prices it saves into **Relative value** | 3 min |
| Now and then | Run `python fetch_history.py 3 --sofr`, then paste into **Strategy → Relative value** | 5 min |
| After the models calibrate | Export, then run `python models_check.py my_export.json` | 5 min |

A personal analytics tool, not investment advice.
