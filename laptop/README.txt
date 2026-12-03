RATES DESK ON YOUR LAPTOP
=========================
This folder turns your Windows laptop into the server for Rates Desk. Open http://localhost:8787 and
everything works, including what used to need the Claude version: your private book and closes, Claude's
trade ideas and the Research section (through Claude Code on your Claude plan, no API key), the ORE
independent revaluation, and the nightly digest, research, ideas and official data. Only this laptop can reach it.

ONE-TIME SETUP (about 10 minutes)
1. Put this folder somewhere permanent, for example Documents\RatesDesk.
2. Python: you already have it for the QuantLib kit. If not, install Python 3.12 or 3.13 from python.org
   and tick "Add python.exe to PATH".
3. Claude Code: open PowerShell and run
      irm https://claude.ai/install.ps1 | iex
   then type  claude  and log in with your Claude account (choose your Claude subscription, not a
   Console/API account). Type /exit when you are in. Installing Git for Windows is optional.
4. ORE (optional, for the independent revaluation). ORE's Windows packages are x64 only.
   - On an x64 laptop: in PowerShell run   py -m pip install open-source-risk-engine
   - On an ARM laptop with Anaconda: if  python -c "import platform; print(platform.machine())"  in the
     Anaconda (base) prompt prints AMD64, just run  python -m pip install open-source-risk-engine  there.
   - On an ARM laptop without an x64 Python (the check above prints ARM64):
     a. From python.org/downloads/windows, download "Windows installer (64-bit)" for Python 3.13.
     b. Run it, untick "Add python.exe to PATH" (so your normal Python stays the default), click Install Now.
     c. In PowerShell run:
        & "$env:LOCALAPPDATA\Programs\Python\Python313\python.exe" -m pip install open-source-risk-engine
     The server finds that Python by itself and uses it only for ORE.
5. Check everything: in this folder run   py rdserver.py check

EVERY DAY
- Double-click "Start Rates Desk.bat". Your browser opens http://localhost:8787. Keep the black window
  open while you work; closing it stops the server.
- Or run "Start with Windows.bat" once, so the server starts quietly whenever you log in. Then just
  open http://localhost:8787 (bookmark it).
- After an update to rdserver.py, or if Rates Desk seems stuck, double-click "Restart Rates Desk.bat":
  it stops the server that is running (only Python processes running rdserver.py) and starts it again
  quietly. The page and tools update themselves from GitHub each night; rdserver.py does not.

NIGHTLY JOBS (on the laptop, Monday to Saturday)
At 02:37 IST, or as soon as the laptop wakes if it was asleep, the server:
- downloads the latest Rates Desk page from GitHub,
- refreshes the official data (FRED, NY Fed, ECB, auctions, Treasury prices, CFTC futures positioning),
- runs ORE on the book you sent at your last end-of-day close,
- reads the public research feeds (Fed, New York Fed, ECB, Bank of England, RBI, BIS, NBER, arXiv,
  ING THINK),
- asks Claude Code to write the market digest, then the research (morning note, a dossier for each
  currency you trade, new library entries and measurable views, with web search of public sources only),
  then the morning trade ideas, which now use the research.
Run it any time with:   py rdserver.py nightly
The digest, research and ideas use your Claude plan's usage limits, like the cloud job did. On the
Research pages, "Write it now", "Refresh this dossier" and "Ask" run Claude Code on demand.

YOUR DATA
Everything private (book, closes, ideas, ORE results, digest, research) is in the "private" folder on this laptop.
It never goes to GitHub. Back it up by copying that folder. To bring your book over from the Claude
version: there, open Markets > Feeds and files > "Download desk backup"; here, use "Choose a backup to restore".

IF SOMETHING GOES WRONG
- "Claude Code not found": repeat step 3, then close and reopen the Rates Desk window.
- Port already in use: Rates Desk is already running; just open http://localhost:8787.
- Logs are in private\logs.
