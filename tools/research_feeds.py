# Public research and central-bank feeds for the laptop's research engine (RSS 2.0, RSS 1.0/RDF, Atom and the arXiv API).
# Prints JSON {"at", "items": [...], "health": [...]}. Items keep the title, link, date, authors and the publisher's short
# description only on the laptop, for Claude to read; the app shows Claude's own summaries and the links, never the text.
# SSRN papers come from the RSS feeds SSRN publishes on its author and rankings pages (Top 10 lists), which you add on
# the Library page; the nightly research also finds SSRN papers through web search. SSRN's site is never crawled here.
# Usage: python3 tools/research_feeds.py                   (fetch all sources)
#        python3 tools/research_feeds.py --extra FILE      (also the feeds listed in FILE: [{"id","name","url","ccys"}])
#        python3 tools/research_feeds.py selftest          (check the parser on built-in samples)
import datetime as dt, email.utils, hashlib, html, json, re, sys, urllib.request
import xml.etree.ElementTree as ET

# (id, name, kind, url, currencies). Kinds: cb = central-bank communication, paper = research papers and staff notes,
# bank = public bank research, data = official data. Public pages only; nothing behind a login or a paywall.
ARXIV = ('https://export.arxiv.org/api/query?search_query=%28cat:q-fin.PR+OR+cat:q-fin.RM+OR+cat:q-fin.TR+OR+cat:q-fin.GN%29+AND+'
         '%28all:%22interest+rate%22+OR+all:swaption+OR+all:%22yield+curve%22+OR+all:treasury+OR+all:%22term+structure%22%29'
         '&sortBy=submittedDate&sortOrder=descending&max_results=25')
SOURCES = [
    ('fed-press', 'Federal Reserve press releases', 'cb', 'https://www.federalreserve.gov/feeds/press_all.xml', ['USD']),
    ('fed-speech', 'Federal Reserve speeches', 'cb', 'https://www.federalreserve.gov/feeds/speeches.xml', ['USD']),
    ('feds-notes', 'FEDS Notes, Federal Reserve Board', 'paper', 'https://www.federalreserve.gov/feeds/feds_notes.xml', ['USD']),
    ('nyfed-lse', 'Liberty Street Economics, New York Fed', 'paper', 'https://libertystreeteconomics.newyorkfed.org/feed/', ['USD']),
    ('ecb-press', 'ECB press releases', 'cb', 'https://www.ecb.europa.eu/rss/press.html', ['EUR']),
    ('ecb-wp', 'ECB working papers', 'paper', 'https://www.ecb.europa.eu/rss/wppub.html', ['EUR']),
    ('boe-news', 'Bank of England news', 'cb', 'https://www.bankofengland.co.uk/rss/news', ['GBP']),
    ('boe-pubs', 'Bank of England publications and working papers', 'paper', 'https://www.bankofengland.co.uk/rss/publications', ['GBP']),
    ('boe-blog', 'Bank Underground, Bank of England staff blog', 'paper', 'https://bankunderground.co.uk/feed/', ['GBP']),
    ('rbi-press', 'RBI press releases', 'cb', 'https://www.rbi.org.in/pressreleases_rss.xml', ['INR']),
    ('bis-wp', 'BIS working papers', 'paper', 'https://www.bis.org/doclist/wppubls.rss', ['USD', 'EUR', 'GBP', 'INR']),
    ('nber', 'NBER new working papers', 'paper', 'https://back.nber.org/rss/new.xml', ['USD']),
    ('arxiv', 'arXiv quantitative finance: rates', 'paper', ARXIV, ['USD', 'EUR', 'GBP', 'INR']),
    ('ing-think', 'ING THINK (public bank research)', 'bank', 'https://think.ing.com/rss/', ['USD', 'EUR', 'GBP']),
]
UA = 'RatesDesk/1.0 (personal research reader)'
NS = {'atom': 'http://www.w3.org/2005/Atom', 'rss1': 'http://purl.org/rss/1.0/', 'dc': 'http://purl.org/dc/elements/1.1/',
      'content': 'http://purl.org/rss/1.0/modules/content/', 'rdf': 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'}
XMLENT = {'amp', 'lt', 'gt', 'quot', 'apos'}
RATES = re.compile(r'\b(rate|rates|yield|yields|inflation|monetary|policy|treasur|bond|bonds|gilt|bund|swap|swaps|curve|term premium|duration|'
                   r'liquidity|repo|balance sheet|QT|tightening|easing|fiscal|debt|auction|sofr|ester|€str|sonia|mibor|fed|ecb|boe|rbi|central bank|'
                   r'interest|deposit|money market|funding|volatility|option|futures|basis|spread|fx|currenc|growth|labou?r|wage|gdp|cpi|pce)', re.I)


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5'})
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read()


def clean_xml(b):
    s = b.decode('utf-8', errors='replace')
    s = re.sub(r'^\s*<\?xml[^>]*\?>', '', s)  # the declaration may name another encoding; the text is already decoded
    # HTML entities such as &nbsp; are not defined in XML: replace each with its character, escaped where needed
    def ent(m):
        if m.group(1) in XMLENT:
            return m.group(0)
        ch = html.unescape(m.group(0))
        return ch if ch != m.group(0) else '&amp;' + m.group(1) + ';'
    s = re.sub(r'&([A-Za-z][A-Za-z0-9]{1,31});', ent, s)
    return re.sub(r'&(?!(?:[A-Za-z][A-Za-z0-9]{1,31}|#\d+|#x[0-9A-Fa-f]+);)', '&amp;', s)


def plain(s, n=400):
    s = html.unescape(re.sub(r'<[^>]+>', ' ', s or ''))
    s = re.sub(r'\s+', ' ', s).strip()
    return s if len(s) <= n else s[:n - 1].rsplit(' ', 1)[0] + '…'


def day(s):
    s = (s or '').strip()
    if not s:
        return None
    try:
        return email.utils.parsedate_to_datetime(s).date().isoformat()
    except (TypeError, ValueError, IndexError):
        pass
    m = re.match(r'(\d{4})-(\d{2})-(\d{2})', s)
    if m:
        return '-'.join(m.groups())
    m = re.match(r'(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})', s)  # 02 Dec 2026
    if m:
        try:
            return dt.datetime.strptime(f'{m.group(1)} {m.group(2)} {m.group(3)}', '%d %b %Y').date().isoformat()
        except ValueError:
            return None
    return None


def txt(el, *paths):
    for p in paths:
        x = el.find(p, NS)
        if x is not None and (x.text or '').strip():
            return x.text.strip()
    return ''


def parse(b):
    root = ET.fromstring(clean_xml(b))
    out = []
    entries = root.findall('.//atom:entry', NS)
    if entries:  # Atom (and the arXiv API)
        for e in entries:
            link = ''
            for l in e.findall('atom:link', NS):
                if l.get('rel') in (None, 'alternate') and l.get('href'):
                    link = l.get('href')
                    break
            out.append({'title': plain(txt(e, 'atom:title'), 300), 'url': link or txt(e, 'atom:id'), 'date': day(txt(e, 'atom:published', 'atom:updated')),
                        'authors': ', '.join(plain(a.findtext('atom:name', '', NS), 60) for a in e.findall('atom:author', NS))[:200],
                        'desc': plain(txt(e, 'atom:summary', 'atom:content'))})
        return out
    items = root.findall('.//item') or root.findall('.//rss1:item', NS)
    for it in items:  # RSS 2.0 and RSS 1.0 (RDF)
        link = txt(it, 'link', 'rss1:link') or it.get('{%s}about' % NS['rdf']) or ''
        out.append({'title': plain(txt(it, 'title', 'rss1:title', 'dc:title'), 300), 'url': link.strip(),
                    'date': day(txt(it, 'pubDate', 'dc:date', 'rss1:date')), 'authors': plain(txt(it, 'dc:creator', 'author'), 200),
                    'desc': plain(txt(it, 'description', 'rss1:description', 'content:encoded'))})
    return out


SSRN = re.compile(r'^https://([a-z0-9-]+\.)*ssrn\.com/', re.I)


def extra_sources(path):
    """Feeds the user added (SSRN author or Top 10 RSS links only), as (id, name, kind, url, ccys, keep_all) rows."""
    try:
        with open(path, encoding='utf-8') as f:
            rows = json.load(f)
    except (OSError, ValueError):
        return []
    out = []
    for i, r in enumerate(rows if isinstance(rows, list) else []):
        url = str((r or {}).get('url', '')).strip()
        if not SSRN.match(url):
            continue
        ccys = [c for c in (r.get('ccys') or []) if c in ('USD', 'EUR', 'GBP', 'INR')] or ['USD', 'EUR', 'GBP', 'INR']
        sid = re.sub(r'[^a-z0-9-]', '-', str(r.get('id') or f'ssrn-{i + 1}').lower())[:30]
        out.append((sid, str(r.get('name') or 'SSRN feed')[:80], 'paper', url, ccys, True))
    return out


def fetch_all(days=21, per=25, extra=()):
    cut = (dt.date.today() - dt.timedelta(days=days)).isoformat()
    cut_mine = (dt.date.today() - dt.timedelta(days=90)).isoformat()  # an SSRN Top 10 list covers papers from the last 60 days
    items, health, seen = [], [], set()
    for src in list(SOURCES) + list(extra):
        sid, name, kind, url, ccys = src[:5]
        keep_all = len(src) > 5 and src[5]
        try:
            body = get(url)
            if keep_all and re.match(rb'\s*(<!doctype html|<html)', body[:300], re.I):
                raise ValueError('this link is a web page, not a feed: use the link behind the RSS icon on the SSRN page')
            got = [x for x in parse(body) if x['title'] and x['url'].startswith('http')]
            fresh = [x for x in got if not x['date'] or x['date'] >= (cut_mine if keep_all else cut)]
            if kind in ('paper', 'bank') and not keep_all:  # keep what touches rates, money or macro; feeds you chose are kept whole
                fresh = [x for x in fresh if RATES.search(x['title'] + ' ' + x['desc'])]
            n = 0
            for x in fresh[:per]:
                if x['url'] in seen:
                    continue
                seen.add(x['url'])
                items.append({'id': f"{sid}-{hashlib.sha1(x['url'].encode()).hexdigest()[:10]}", 'src': sid, 'source': name, 'kind': kind, 'ccys': ccys, **x, **({'mine': True} if keep_all else {})})
                n += 1
            health.append({'id': sid, 'name': name, 'kind': kind, 'ok': True, 'items': n, 'seen': len(got), **({'mine': True} if keep_all else {})})
        except Exception as e:  # one feed failing leaves the rest
            health.append({'id': sid, 'name': name, 'kind': kind, 'ok': False, 'items': 0, 'err': str(e)[:160], **({'mine': True} if keep_all else {})})
    items.sort(key=lambda x: x.get('date') or '', reverse=True)
    return {'v': 1, 'kind': 'rsraw', 'at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'items': items, 'health': health}


def selftest():
    rss2 = b'''<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>T</title>
      <item><title>Rates Spark: curve &amp; carry&nbsp;now</title><link>https://example.org/a</link><dc:date>2026-12-02T16:49:00+00:00</dc:date>
      <description>&lt;p&gt;Yields &amp; the curve&lt;/p&gt;</description></item>
      <item><title>Old one</title><link>https://example.org/b</link><pubDate>Wed, 25 Nov 2026 20:45:00 GMT</pubDate></item></channel></rss>'''
    a = parse(rss2)
    assert a[0]['title'] == 'Rates Spark: curve & carry now' and a[0]['date'] == '2026-12-02' and a[0]['desc'] == 'Yields & the curve', a[0]
    assert a[1]['date'] == '2026-11-25', a[1]
    rdf = b'''<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <item rdf:about="https://www.bis.org/publications/wp-1403"><title>Monetary policy in a world of high debt</title><link>https://www.bis.org/publications/wp-1403</link>
      <dc:date>2026-12-02T00:00:00Z</dc:date><description>Balance sheets</description></item></rdf:RDF>'''
    b = parse(rdf)
    assert b[0]['url'].endswith('wp-1403') and b[0]['date'] == '2026-12-02', b
    atom = b'''<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2612.00001v1</id><published>2026-12-01T18:00:00Z</published>
      <title>Swaption smiles under rough volatility</title><summary>We price swaptions.</summary><author><name>A. Author</name></author>
      <link href="http://arxiv.org/abs/2612.00001v1" rel="alternate" type="text/html"/></entry></feed>'''
    c = parse(atom)
    assert c[0]['url'] == 'http://arxiv.org/abs/2612.00001v1' and c[0]['authors'] == 'A. Author' and c[0]['date'] == '2026-12-01', c
    assert day('02 Dec 2026') == '2026-12-02' and day('') is None
    import os, tempfile
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f:
        json.dump([{'id': 'SSRN FEN', 'name': 'SSRN top 10', 'url': 'https://papers.ssrn.com/sol3/x.cfm?y=1', 'ccys': ['USD', 'XXX']},
                   {'name': 'not ssrn', 'url': 'https://example.org/feed'}, {'name': 'plain http', 'url': 'http://papers.ssrn.com/feed'}], f)
    ex = extra_sources(f.name)
    os.unlink(f.name)
    assert ex == [('ssrn-fen', 'SSRN top 10', 'paper', 'https://papers.ssrn.com/sol3/x.cfm?y=1', ['USD'], True)], ex
    real = globals()['get']
    try:
        globals()['get'] = lambda u: b'<!DOCTYPE html><html><body>SSRN page</body></html>'
        r = fetch_all(extra=ex)
        h = [x for x in r['health'] if x['id'] == 'ssrn-fen'][0]
        assert not h['ok'] and 'RSS icon' in h['err'] and h.get('mine'), h
    finally:
        globals()['get'] = real
    print('research_feeds selftest ok')


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'selftest':
        selftest()
    else:
        ex = extra_sources(sys.argv[sys.argv.index('--extra') + 1]) if '--extra' in sys.argv[:-1] else []
        print(json.dumps(fetch_all(extra=ex), separators=(',', ':'), ensure_ascii=False))
