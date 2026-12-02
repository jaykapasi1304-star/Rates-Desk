RATES DESK ON YOUR LAPTOP
=========================
This folder turns your Windows laptop into the server for Rates Desk. Open http://localhost:8787 and
everything works, including what used to need the Claude version: your private book and closes, Claude's
trade ideas and the News page questions (through Claude Code on your Claude plan, no API key), the ORE
independent revaluation, and the nightly digest, ideas and official data. Only this laptop can reach it.

ONE-TIME SETUP (about 10 minutes)
1. Put this folder somewhere permanent, for example Documents\RatesDesk.
2. Python: you already have it for the QuantLib kit. If not, install Python 3.12 or 3.13 from python.org
   and tick "Add python.exe to PATH".
3. Claude Code: open PowerShell and run
      irm https://claude.ai/install.ps1 | iex
   then type  claude  and log in with your Claude account (choose your Claude subscription, not a
   Console/API account). Type /exit when you are in. Installing Git for Windows is optional.
4. ORE (optional, for the independent revaluation): in PowerShell run
      py -m pip install open-source-risk-engine
5. Check everything: in this folder run   py rdserver.py check

EVERY DAY
- Double-click "Start Rates Desk.bat". Your browser opens http://localhost:8787. Keep the black window
  open while you work; closing it stops the server.
- Or run "Start with Windows.bat" once, so the server starts quietly whenever you log in. Then just
  open http://localhost:8787 (bookmark it).

NIGHTLY JOBS (on the laptop, Monday to Saturday)
At 02:37 IST, or as soon as the laptop wakes if it was asleep, the server:
- downloads the latest Rates Desk page from GitHub,
- refreshes the official data (FRED, NY Fed, ECB, auctions, Treasury prices),
- runs ORE on the book you sent at your last end-of-day close,
- asks Claude Code to write the market digest (with web search) and the morning trade ideas.
Run it any time with:   py rdserver.py nightly
The digest and ideas use your Claude plan's usage limits, like the cloud job did.

YOUR DATA
Everything private (book, closes, ideas, ORE results, digest) is in the "private" folder on this laptop.
It never goes to GitHub. Back it up by copying that folder. To bring your book over from the Claude
version: there, open Markets > Feeds and files > "Download desk backup"; here, use "Choose a backup to restore".

IF SOMETHING GOES WRONG
- "Claude Code not found": repeat step 3, then close and reopen the Rates Desk window.
- Port already in use: Rates Desk is already running; just open http://localhost:8787.
- Logs are in private\logs.
