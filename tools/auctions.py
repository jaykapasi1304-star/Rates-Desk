# Rates Desk: government bond auctions from official sites. python3 auctions.py run|base > out.json
import html, io, json, re, sys, time, datetime as dt, urllib.request
UA = {"User-Agent": "Mozilla/5.0 (rates-desk auctions)"}
MODE = sys.argv[1] if len(sys.argv) > 1 else "run"
TODAY = dt.date.today()
BACK = 90 if MODE == "base" else 4
AHEAD = 28 if MODE == "base" else 14
LO, HI = (TODAY - dt.timedelta(days=BACK)).isoformat(), (TODAY + dt.timedelta(days=AHEAD)).isoformat()
out = {"v": 1, "kind": "auct", "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "items": [], "err": [], "ok": {}}
def get(url, data=None, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=60) as r: return r.read()
        except Exception as e:
            err = e; time.sleep(2 + 3 * k)
    raise err
def txt(b): return b.decode("utf-8", "ignore")
def cells(row): return [" ".join(html.unescape(re.sub(r"<[^>]+>", " ", c)).split()) for c in re.findall(r"<t[hd][^>]*>.*?</t[hd]>", row, re.S)]
def rows(tab): return [cells(r) for r in re.findall(r"<tr.*?</tr>", tab, re.S)]
def tables(s): return re.findall(r"<table.*?</table>", s, re.S)
def f(x, k=4):
    try: v = float(str(x).replace(",", "").replace("%", "").replace("₹", "").strip())
    except (TypeError, ValueError): return None
    return round(v, k)
def add(c, ccy, d, sec, ident, ty, tn, st, amt=None, alc=None, btc=None, y=None, yk=None, px=None, src="", lo=None):
    if not d or not ((lo or LO) <= d <= HI): return
    if st == "res" and d > TODAY.isoformat(): return
    it = {"id": f"{c}-{re.sub(r'[^A-Za-z0-9]+', '', ident or sec)[:24]}-{d}", "c": c, "ccy": ccy, "d": d, "sec": sec[:70], "isin": ident or "", "ty": ty, "st": st}
    for k, v in (("tn", tn), ("amt", amt), ("alc", alc), ("btc", btc), ("y", y), ("px", px)):
        v = None if v is None else round(float(v), 4)
        if v is not None: it[k] = v
    if yk and "y" in it: it["yk"] = yk
    it["src"] = src
    out["items"].append(it)
def yrs(a, b):
    try: return round((dt.date.fromisoformat(b[:10]) - dt.date.fromisoformat(a[:10])).days / 365.25, 2)
    except ValueError: return None
def run(name, fn):
    n = len(out["items"])
    try: fn(); out["ok"][name] = len(out["items"]) - n
    except Exception as e: out["err"].append(f"{name}: {type(e).__name__}: {str(e)[:120]}"); out["ok"][name] = -1
def us():
    src = "https://www.treasurydirect.gov/auctions/auction-query/"
    def one(x, st):
        d = (x.get("auctionDate") or x.get("competitiveAuctionCloseDate") or "")[:10]
        t, desc = x.get("securityType", ""), (x.get("securityDescription") or "") + " " + (x.get("type") or "")
        ty = "linker" if "TIPS" in desc else "frn" if x.get("floatingRate") == "Yes" or "FRN" in desc else "bill" if t == "Bill" else "bond"
        sec = f"{x.get('securityTerm', '')} {'CMB' if x.get('cashManagementBill') == 'Yes' else t}{' (reopening)' if x.get('reopening') == 'Yes' else ''}"
        y = f(x.get("highYield")) if t != "Bill" else f(x.get("investmentRate"))
        term = x.get("securityTerm", ""); wk = re.search(r"(\d+)-Week", term); yr = re.search(r"(\d+)-Year", term); mo = re.search(r"(\d+)-Month", term)
        tn = round(int(wk.group(1)) / 52, 3) if wk else round((int(yr.group(1)) if yr else 0) + (int(mo.group(1)) / 12 if mo else 0), 3)
        add("US", "USD", d, sec, x.get("cusip"), ty, tn, st,
            amt=(f(x.get("offeringAmount"), 0) or 0) / 1e9 or None, btc=f(x.get("bidToCoverRatio")), y=y, yk="high" if y is not None else None, px=f(x.get("highPrice"), 6), src=src)
    for x in json.loads(get(f"https://www.treasurydirect.gov/TA_WS/securities/auctioned?format=json&days={BACK + 2}")): one(x, "res")
    for x in json.loads(get("https://www.treasurydirect.gov/TA_WS/securities/upcoming?format=json")): one(x, "sch")
def uk():
    import os
    s = open(os.environ["DMO_FILE"], encoding="utf-8").read() if os.environ.get("DMO_FILE") else txt(get("https://www.dmo.gov.uk/data/XmlDataReport?reportCode=D2.1E"))
    if "<View_Gilt_Issuance_History" not in s: raise RuntimeError("DMO answered with a bot check instead of data")
    for r in re.findall(r"<View_Gilt_Issuance_History ([^>]*)/>", s):
        x = dict(re.findall(r'(\w+)="([^"]*)"', r)); kind = x.get("ISSUANCE_TYPE")
        if kind not in ("Outright", "Syndication"): continue
        d, name = x["ACTUAL_DATE"][:10], html.unescape(x["INSTRUMENT_NAME"])
        m = re.search(r"(20\d\d|19\d\d)\s*$", name.strip())
        add("UK", "GBP", d, name + (" (syndication)" if kind == "Syndication" else ""), x.get("ISIN_CODE"), "linker" if "Index-linked" in name else "bond",
            (int(m.group(1)) - int(d[:4])) if m else None, "res", amt=(f(x.get("NOMINAL_ISSUED")) or 0) / 1000 or None,
            y=f(x.get("ISSUE_YIELD")), yk="avg", px=f(x.get("ISSUE_CLEAN_PRICE")), src="https://www.dmo.gov.uk/data/gilt-market/")
def de():
    base = "https://www.deutsche-finanzagentur.de/en/federal-securities/issuances/"
    rr = rows(tables(txt(get(base + "issuance-results")))[0])
    for i, c in enumerate(rr):
        if len(c) < 7 or not re.match(r"\d\d\.\d\d\.\d{4}$", c[0]): continue
        d = dt.datetime.strptime(c[0], "%d.%m.%Y").date().isoformat(); det = " ".join(rr[i + 1]) if i + 1 < len(rr) else ""
        isin = (re.search(r"DE[0-9A-Z]{10}", c[1]) or [""])[0]; name = re.sub(r"DE[0-9A-Z]{10}", "", c[1]).strip()
        seg = re.match(r"([\d.]+)\s*([YM])", c[3].replace(" ", "")); tn = (float(seg.group(1)) / (12 if seg.group(2) == "M" else 1)) if seg else None
        num = lambda lab: f((re.search(lab + r"\s*:?\s*([\d,.]+)", det) or [None, None])[1])
        vol, alc = num(r"Issuance volume"), None
        m = re.search(r"Retention quote\s*:?\s*([\d,.]+)\s*€\s*mn", det); alc = f(m.group(1)) if m else None
        add("DE", "EUR", d, f"{name} {c[2] if c[2] != '-' else ''}".strip(), isin, "bill" if "Bubill" in name else "linker" if "€i" in name or "inflation" in name.lower() else "bond", tn, "res",
            amt=(vol or 0) / 1000 or None, alc=(alc or 0) / 1000 or None, btc=num(r"Bid-to-Cover ratio"), y=f(c[6]), yk="avg", px=f(c[5]), src=base + "issuance-results")
    for t in tables(txt(get(base + "issuance-calendar"))):
        for c in rows(t):
            if len(c) >= 5 and re.match(r"\d\d\.\d\d\.\d{4}$", c[0]):
                d = dt.datetime.strptime(c[0], "%d.%m.%Y").date().isoformat(); isin = (re.search(r"DE[0-9A-Z]{10}", c[1]) or [""])[0]
                name = re.sub(r"DE[0-9A-Z]{10}", "", c[1]).strip(); mat = re.match(r"(\d\d)\.(\d\d)\.(\d{4})", c[4])
                add("DE", "EUR", d, name, isin, "bill" if "Bubill" in name else "bond", yrs(d, f"{mat.group(3)}-{mat.group(2)}-{mat.group(1)}") if mat else None, "sch",
                    amt=f((re.search(r"([\d.,]+)\s*€\s*bn", c[2]) or [None, None])[1]), src=base + "issuance-calendar")
def jp():
    import xlrd
    b = xlrd.open_workbook(file_contents=get("https://www.mof.go.jp/english/policy/jgbs/auction/past_auction_results/Auction_Results_for_JGBs.xls"))
    base, lo = dt.date(1899, 12, 30), (TODAY - dt.timedelta(days=max(BACK, 45))).isoformat()
    for sh in b.sheets():
        head = [str(x) for x in sh.row_values(3)] if sh.nrows > 4 else []
        title = " ".join(str(x) for x in sh.row_values(0)); m = re.search(r"[(（]([^)）]+)[)）]", title)
        if "Auction Date" not in head or not m: continue
        col = lambda *names: next((i for i, h in enumerate(head) for n in names if h.strip().startswith(n)), None)
        iy, ip = col("Highest Accepted Yield", "Yield at the Lowest Accepted Price"), col("Price at the Highest Accepted Yield", "Lowest Accepted Price")
        for i in range(5, sh.nrows):
            r = sh.row_values(i)
            if not isinstance(r[1], float): continue
            d = (base + dt.timedelta(days=int(r[1]))).isoformat()
            if d < lo: continue
            mat = (base + dt.timedelta(days=int(r[3]))).isoformat() if isinstance(r[3], float) else d
            bid, acc = f(r[6]), f(r[7]); lab = m.group(1).replace("-year", "Y").replace("year", "Y")
            nm = f"JGB {lab} #{int(r[0]) if isinstance(r[0], float) else r[0]}"
            add("JP", "JPY", d, nm, nm, "linker" if "Inflation" in title or "物価" in sh.name else "bond", yrs(d, mat), "res", amt=(f(r[5]) or 0) / 10 or None, alc=(acc or 0) / 10 or None,
                btc=round(bid / acc, 2) if bid and acc else None, y=f(r[iy]) if iy is not None else None, yk="high", px=f(r[ip]) if ip is not None else None,
                src="https://www.mof.go.jp/english/policy/jgbs/auction/past_auction_results/index.html", lo=lo)
def es():
    root = "https://www.tesoro.es/en/deuda-publica/subastas/resultado-ultimas-subastas/"
    for kind, url in (("bill", root + "letras-del-tesoro"), ("bond", root + "bonos-del-estado"), ("bond", root + "obligaciones-del-estado"), ("linker", root + "bonos-y-obligaciones-indexados")):
        try: ts = tables(txt(get(url, tries=2)))
        except Exception as e: out["err"].append(f"ES {url.rsplit('/', 1)[1]}: {e}"); continue
        for t in ts:
            rr = {c[0].lower(): c[1:] for c in rows(t) if c}; head = next(iter(rr.items()))[1] if rr else []
            g = lambda lab: next((v for k, v in rr.items() if k.startswith(lab)), [])
            ad, bid, alc, px, y = g("auction date"), g("nominal bid amount"), g("nominal allotted amount"), g("weighted average price"), g("weighted average rate")
            for j, h in enumerate(head):
                if j >= len(ad): break
                try: d = dt.datetime.strptime(ad[j], "%m/%d/%Y").date().isoformat()
                except ValueError: continue
                b, a = f(bid[j]) if j < len(bid) else None, f(alc[j]) if j < len(alc) else None
                tm = re.match(r"(\d+)\s*(MONTH|YEAR)", h.upper()); tn = (int(tm.group(1)) / (12 if tm.group(2) == "MONTH" else 1)) if tm else None
                add("ES", "EUR", d, {"bill": "Letras ", "bond": "Bono/Obligación ", "linker": "Indexed "}[kind] + h.title(), "", kind, tn, "res", alc=(a or 0) / 1000 or None,
                    btc=round(b / a, 2) if b and a else None, y=f(y[j]) if j < len(y) else None, yk="avg", px=f(px[j]) if j < len(px) else None, src=url)
def india():
    lst = txt(get("https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx"))
    items = re.findall(r"href=BS_PressReleaseDisplay\.aspx\?prid=(\d+)>([^<]+)<", lst)
    url = lambda p: "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=" + p
    def page(p):
        s = txt(get(url(p))); m = re.search(r"Date\s*:\s*([A-Z][a-z]{2} \d\d, \d{4})", s)
        return s, (dt.datetime.strptime(m.group(1), "%b %d, %Y").date().isoformat() if m else None)
    crore = lambda v: None if v is None else v / 100
    for p, title in items:
        t = title.strip()
        if t in ("Treasury Bills: Full Auction Result", "Government Stock - Full Auction Results"):
            s, d = page(p); rr = rows(max(tables(s), key=len)); bill = t.startswith("Treasury")
            head = next((c for c in rr if c and c[0] == "Auction Results"), None)
            if not head: continue
            secs = head[1:]; lab = {}
            for k, c in enumerate(rr):
                key = " ".join(c[:2]).lower() if c and re.match(r"^[IVX]+\.$", c[0]) else None
                if key: lab[key] = k
            def row_after(word, sub):  # the '(ii) Amount' row under a heading
                k = next((v for kk, v in lab.items() if word in kk), None)
                if k is None: return []
                for c in rr[k + 1:k + 4]:
                    if c and c[0].startswith(sub): return c[1:]
                return []
            notified = next((rr[v][2:] for kk, v in lab.items() if "notified" in kk), [])
            bids, acc = row_after("competitive bids received", "(ii)"), row_after("competitive bids accepted", "(ii)")
            kc = next((v for kk, v in lab.items() if "cut-off" in kk), None)
            cut, ytm = (rr[kc][2:], rr[kc + 1]) if kc is not None else ([], [])
            for j, sname in enumerate(secs):
                yv = f((re.search(r"([\d.]+)%", ytm[j]) or [None, None])[1]) if j < len(ytm) else None
                n_, b_ = f(notified[j]) if j < len(notified) else None, f(bids[j]) if j < len(bids) else None
                tn = (int(re.match(r"(\d+)", sname).group(1)) / 364) if bill else (int((re.search(r"(20\d\d)", sname) or [0, d[:4]])[1]) - int(d[:4]))
                add("IN", "INR", d, f"{sname} T-bill" if bill else sname, sname, "bill" if bill else "bond", round(tn, 2), "res", amt=crore(n_),
                    alc=crore(f(acc[j]) if j < len(acc) else None), btc=round(b_ / n_, 2) if b_ and n_ else None, y=yv, yk="cutoff", px=f(cut[j]) if j < len(cut) else None, src=url(p))
        elif t == "Result of Yield/Price Based Auction of State Government Securities":
            s, d = page(p); rr = rows(max(tables(s), key=len)); tot_n = tot_a = 0; ys = []
            for c in rr:
                nums = c[-4:] if len(c) >= 4 else []
                if len(nums) == 4 and f(nums[0]) is not None:
                    n_, a_ = f(nums[0]), f(nums[1]); yv = f(nums[2].split("/")[-1])
                    tot_n += n_ or 0
                    if a_ and yv: tot_a += a_; ys.append((a_, yv))
            if tot_n:
                wy = sum(a * y for a, y in ys) / sum(a for a, y in ys) if ys else None
                add("IN", "INR", d, f"State government securities ({len(ys)} accepted, yields {min(y for a, y in ys):.2f}-{max(y for a, y in ys):.2f}%)" if ys else "State government securities",
                    "SGS", "sdl", 10, "res", amt=crore(tot_n), alc=crore(tot_a), y=round(wy, 4) if wy else None, yk="avg", src=url(p))
        elif t == "Auction of Government of India Dated Securities":
            s, _ = page(p); ad = None   # only the first security's row carries the auction date; the rest share it
            for c in rows(max(tables(s), key=len)):
                a = next((x for x in c if re.match(r"[A-Z][a-z]+ \d\d, \d{4} \(", x)), None)
                if a: ad = dt.datetime.strptime(a.split(" (")[0], "%B %d, %Y").date().isoformat()
                sec = next((x for x in c if re.search(r"GS \d{4}|SGrB", x)), None)
                if sec and ad:
                    amt = next((f(x) for x in c if re.match(r"^\d{1,3}(,\d{3})+$|^\d+$", x) and x != c[0]), None)
                    add("IN", "INR", ad, sec, sec, "bond", int(re.search(r"(20\d\d)", sec).group(1)) - int(ad[:4]), "sch", amt=crore(amt), src=url(p))
        time.sleep(0.3)
for name, fn in (("US", us), ("UK", uk), ("DE", de), ("JP", jp), ("ES", es), ("IN", india)): run(name, fn)
seen, items = set(), []
for it in sorted(out["items"], key=lambda x: (x["d"], x["c"], x["id"])):
    if it["id"] in seen: continue
    seen.add(it["id"]); items.append(it)
out["src"] = {}; out["ccy"] = {}
for it in items:
    out["src"].setdefault(it["c"], it.pop("src")); out["ccy"].setdefault(it["c"], it.pop("ccy"))
    it.pop("id")
    if it.get("isin") in ("", it["sec"]): it.pop("isin")
    it.pop("src", None)
out["items"] = items
vals = [v for it in items for k in ("tn", "amt", "alc", "btc", "y", "px") for v in [it.get(k)] if v is not None]
out["ck"] = {"s": sum(round(v * 1e4) for v in vals), "n": len(vals)}
json.dump(out, sys.stdout, separators=(",", ":"), ensure_ascii=False)
