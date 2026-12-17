#!/usr/bin/env python3
# =============================================================================
# start-chat.py — «старт чата» разбора одной командой (item С-25 п. 1, owner
# 12.12.2026) instead of 20–30 small commands at the start of a chat.
#
#   python3 tools/start-chat.py <part> <chat> [--parts АБВГДЕ] [--subs 9,10]
#                               [--outside FILE] [--screen 60]
#   e.g.  python3 tools/start-chat.py as-5000 5
#
# <part> — settings file tools/start-chat/<part>.json (table, sheet, columns,
# subregion grid, chats, queues, words; see the «_about» there). <chat> — chat
# number from «chats», may carry a letter (5а, 5б — a split chat; queue tails
# of «чат 5» go to both); --subs overrides the subregions (then <chat> only names
# the output folder; «-» = folder start-<subs>).
#
# Parts (each can be run alone: --parts Г; Latin A B V G D E also accepted):
#   А  rows of the table (struck-out rows are not on the sheet) of the chat's
#      subregions — row number, culture, «Файл в папке», everything else in the file
#   Б  files named in «Файл в папке»: found / not found in the sources folders,
#      pages, kind, weight (tools/vyderzhki.py rules: already in the date
#      inventory — 0; a file shared by rows counts once), «вес чата»
#   В  queue tails of the chat and its subregions («в ОБЯЗАТЕЛЬНО чата N»,
#      «к чату N — файл X»): item numbers and one line; crossed-out text skipped
#   Г  registry: zones of the current and previous maps that touch the
#      subregions (key, dates, status; ends near the map year flagged), records
#      «на проверку / между картами / на будущую карту» found by words or links
#   Д  date inventory within ±opis_range years of the map year: rows with
#      coordinates in the subregions, rows without coordinates by the sites of
#      the table rows or by the subregion words — in the short form of
#      tools/opis-find.py (С-25 п. 2)
#   Е  base: not recomputed — the ready «outside zones» list of the part-of-world
#      prep (С-25 п. 6; settings «outside» or --outside), its points in the
#      subregions and whether a zone of the built map covers them now
#
# Output: full text of every part — <out>/chat<N>/start-А.txt … start-Е.txt;
# on screen — a summary of at most --screen lines (default 60). This is a list
# to start from, not a verdict: base coordinates are sometimes a district
# centre, every point is still checked against its source.
# =============================================================================
import argparse, collections, json, os, re, subprocess, sys, tempfile, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True          # no tools/__pycache__ in the project folder
sys.path.insert(0, str(ROOT / 'tools'))
LETTERS = 'АБВГДЕ'
LATIN = dict(zip('ABVGDE', LETTERS))

ap = argparse.ArgumentParser(description='«Старт чата» разбора (С-25 п. 1)')
ap.add_argument('part'); ap.add_argument('chat')
ap.add_argument('--parts', default=LETTERS); ap.add_argument('--subs')
ap.add_argument('--outside'); ap.add_argument('--screen', type=int, default=60)
a = ap.parse_args()

cfg_path = ROOT / 'tools' / 'start-chat' / f'{a.part}.json'
if not cfg_path.exists():
    sys.exit(f'нет настроек {cfg_path.relative_to(ROOT)}; есть: ' +
             ', '.join(p.stem for p in (ROOT / 'tools' / 'start-chat').glob('*.json')))
cfg = json.loads(cfg_path.read_text(encoding='utf-8'))
YEAR, PREV, RANGE = cfg['year'], cfg.get('prev'), cfg.get('opis_range', 1000)
if a.subs: SUBS = [int(v) for v in a.subs.split(',')]
elif a.chat in cfg['chats']: SUBS = cfg['chats'][a.chat]
else: sys.exit(f'чата {a.chat} нет в «chats» настроек ({", ".join(cfg["chats"])}); укажи --subs')
PARTS = [LATIN.get(c, c) for c in a.parts.upper().replace('Ё', 'Е')]
if set(PARTS) - set(LETTERS): sys.exit('--parts: буквы А Б В Г Д Е')
SUBNAME = {n: cfg['label'].format(n=n) + ' ' + cfg['subregions'][str(n)]['name'] for n in SUBS}
CHATNUM = int(re.match(r'\d+', a.chat).group()) if re.match(r'\d+', a.chat) else None  # «5а» -> 5
OUT = ROOT / cfg['out'] / (f'chat{a.chat}' if a.chat != '-' else 'start-' + '-'.join(map(str, SUBS)))
OUT.mkdir(parents=True, exist_ok=True)
rel = lambda p: str(Path(p).relative_to(ROOT))

def fold(s):
    s = unicodedata.normalize('NFKD', (s or '').lower().replace('ё', 'е'))
    return ''.join(c for c in s if not unicodedata.combining(c))
WORDS = {n: re.compile('|'.join(fold(w) for w in cfg['subregions'][str(n)].get('words', [])) or r'(?!)')
         for n in SUBS}
def words_hit(text):
    t = fold(text)
    return [n for n in SUBS if WORDS[n].search(t)]
def short(s, n):
    s = re.sub(r'\s+', ' ', str(s or '')).strip()
    return s if len(s) <= n else s[:n - 1] + '…'

def geo(req):
    req = dict(req, grid=cfg['grid'], subs=SUBS, part=cfg.get('part'), boxes=cfg.get('boxes'))
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8') as f:
        json.dump(req, f); name = f.name
    try:
        r = subprocess.run(['node', str(ROOT / 'tools' / 'start-chat-geo.mjs'), name], cwd=ROOT,
                           capture_output=True, text=True, encoding='utf-8')
    finally:
        os.unlink(name)
    if r.returncode: sys.exit('start-chat-geo.mjs: ' + r.stderr[-2000:])
    return json.loads(r.stdout)

def tsv(path):
    lines = (ROOT / path).read_text(encoding='utf-8-sig').split('\n')
    h = lines[0].rstrip('\r').split('\t')
    rows = []
    for n, l in enumerate(lines[1:], 2):
        f = l.rstrip('\r').split('\t')
        if len(f) < 2: continue
        rows.append(dict(zip(h, f + [''] * (len(h) - len(f))), _line=n))
    return rows

screen = {}          # letter -> summary lines
def save(letter, lines):
    p = OUT / f'start-{letter}.txt'
    p.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    return p

head = (f'{cfg["title"]} — чат {a.chat}: ' + ', '.join(SUBNAME[n] for n in SUBS) +
        f'. Карта {YEAR}, окно ±250 = {YEAR - 250} … {YEAR + 250}.')

# ---------- А: table rows ----------
table_rows = []
def load_table():
    import openpyxl
    t = cfg['table']
    wb = openpyxl.load_workbook(ROOT / t['file'], read_only=True, data_only=True)
    if t['sheet'] not in wb.sheetnames: sys.exit(f'в таблице нет листа «{t["sheet"]}»: {wb.sheetnames}')
    rows = list(wb[t['sheet']].iter_rows(values_only=True))
    hdr = [str(c or '').strip() for c in rows[t['header_row'] - 1]]
    for key in ('region', 'name', 'file_col', 'sites'):
        if t[key] not in hdr: sys.exit(f'нет столбца «{t[key]}» ({key}); столбцы: {hdr}')
    lab = re.compile(r'^\s*' + re.escape(cfg['label']).replace(re.escape('{n}'), r'(\d+)') + r'\b')
    for i, r in enumerate(rows[t['header_row']:], t['header_row'] + 1):
        cells = {h: ('' if v is None else str(v).strip()) for h, v in zip(hdr, r) if h}
        m = lab.match(cells.get(t['region'], ''))
        if m and int(m.group(1)) in SUBS:
            table_rows.append(dict(row=i, sub=int(m.group(1)), cells=cells))
    return hdr

if {'А', 'Б', 'Г', 'Д'} & set(PARTS):
    HDR = load_table()
    T = cfg['table']
if 'А' in PARTS:
    full = [head, f'Таблица: {T["file"]}, лист «{T["sheet"]}» — строк {len(table_rows)}.', '']
    for r in table_rows:
        full.append(f'=== строка {r["row"]} — {r["cells"][T["region"]]}')
        full += [f'{h}: {v}' for h, v in r['cells'].items() if v and h != T['region']]
        full.append('')
    save('А', full)
    s = [f'А. Строки таблицы ({T["sheet"]}): {len(table_rows)} — ' +
         ', '.join(f'{SUBNAME[n].split()[0]}: {sum(r["sub"] == n for r in table_rows)}' for n in SUBS)]
    for r in table_rows:
        fc = r['cells'].get(T['file_col'], '')
        s.append(f'  {r["row"]}. {short(r["cells"][T["name"]], 75)} | файл: {short(fc, 45) or "—"}')
    screen['А'] = s

# ---------- Б: files of «Файл в папке» ----------
EXT = r'(?:pdf|txt|docx?|xlsx?|rar|zip|7z|djvu|html?|png|jpe?g|tiff?|tsv|csv|epub|mhtml)'
def parse_file_cell(cell):
    """«Файл в папке» as the owner writes it: «1) a.pdf, 2) b.pdf», «a.pdf, b.pdf - комментарий»,
    «1 - не нашел. 3) c.pdf», «2 ) d.pdf», a comment only («Не ставим: …»). -> (names, notes, numbers)"""
    names, notes, nums = [], [], []
    for chunk in re.split(r'\n+|(?:(?<=[\s,;.]))(?=\d{1,2}\s*\)\s?)', cell or ''):
        chunk = chunk.strip(' ,;')
        if not chunk: continue
        m = re.match(r'^((?:\d{1,2}\s*\)\s*,?\s*)+)(.*)$', chunk, re.S)
        lead, rest = (m.group(1).strip(), m.group(2).strip()) if m else ('', chunk)
        while True:
            fm = re.match(r'^(.*?\.' + EXT + r')(?=$|[\s;,])(.*)$', rest, re.I | re.S)
            if not fm: break
            names.append(fm.group(1).strip(' ,;')); rest = fm.group(2)
            if not re.match(r'^\s*[,;]?\s*(?!-\s)\S.*\.' + EXT + r'(?=$|[\s;,])', rest, re.I | re.S) or re.match(r'^\s+-\s', rest):
                break
            rest = rest.strip(' ,;')
        rest = rest.strip(' ,;—-')
        if rest: notes.append(((lead + ' ') if lead and not names else '') + rest)
        elif lead and not names: nums.append(lead)
    return names, notes, nums

if 'Б' in PARTS:
    from vyderzhki import page_count, pdf_text, kind_of, weight
    index = {}
    for d in cfg['sources']:
        for dp, _, fs in os.walk(ROOT / d):
            for f in fs:
                L = index.setdefault(f.casefold(), [])
                if Path(dp) / f not in L: L.append(Path(dp) / f)
    norm = lambda s: re.sub(r'[\W_]+', '', fold(s))
    by_norm = {}
    for k, ps in index.items(): by_norm.setdefault(norm(k), ps)
    opis_text = (ROOT / 'corrections' / 'source-dates.tsv').read_text(encoding='utf-8-sig')
    seen, total, full, rows_out, miss, found_n, named, notes_out = {}, 0.0, [head, ''], [], [], 0, 0, []
    for r in table_rows:
        names, notes, nums = parse_file_cell(r['cells'].get(T['file_col'], ''))
        full.append(f'=== строка {r["row"]}: {short(r["cells"][T["name"]], 100)}')
        if nums: full.append(f'  номера источников без имени файла: {", ".join(nums)} — искать по «Источник» / «Ссылка» строки')
        for note in notes:
            full.append(f'  комментарий владельца: {note}'); notes_out.append((r['row'], note))
        if not (names or notes or nums): full.append('  графа пуста — файлов нет')
        for nm in names:
            named += 1
            ps = index.get(nm.casefold()) or by_norm.get(norm(nm))
            how = 'найден'
            if not ps:
                n0 = norm(nm)
                cand = [p for k, pl in by_norm.items() for p in pl if len(n0) >= 12 and (k.startswith(n0[:-4]) or n0.startswith(k[:-4]) and len(k) >= 16)]
                if cand: ps, how = cand[:1], 'похоже'
            if not ps:
                miss.append((r['row'], nm)); full.append(f'  НЕТ В ПАПКЕ: {nm}'); continue
            p = ps[0]; found_n += 1
            extra = f' (ещё {len(ps) - 1} с тем же именем)' if len(ps) > 1 else ''
            if p in seen:
                full.append(f'  {how}: {rel(p)} — уже посчитан (строка {seen[p][0]}), вес 0{extra}')
                rows_out.append((r['row'], p.name, 0, 'общий файл')); continue
            if p.suffix.lower() == '.pdf':
                n = page_count(p); kind = kind_of(pdf_text(p, 1, min(n, 15)) if n else '', min(n, 15))
                in_opis = p.name in opis_text and len(ps) == 1
                w = 0 if in_opis else weight(kind, n)
                desc = f'{n} с., {kind}' + (', уже в описи' if in_opis else '') + (
                    f'; имя есть в {len(ps)} папках — «в описи» по имени не проверить' if len(ps) > 1 else '')
            else:
                w, desc = None, f'не PDF ({p.suffix or "без расширения"}) — вес на глаз'
            seen[p] = (r['row'], w)
            total += w or 0
            full.append(f'  {how}: {rel(p)} — {desc}; вес {w if w is not None else "?"}{extra}')
            rows_out.append((r['row'], p.name, w, desc + ('' if how == 'найден' else '; имя в таблице: ' + nm)))
        full.append('')
    chats = max(1, round(total / 8))
    full.append(f'Итого: названо файлов {named}, найдено {found_n}, нет в папке {len(miss)}; '
                f'вес чата {round(total, 1)} (≈ 8 на чат → чатов: {chats}). Вес — tools/vyderzhki.py: '
                f'статья ≈ 25 с. = 1, скан и плохой слой ×2,5, файл из описи — 0.')
    save('Б', full)
    s = [f'Б. Файлы: названо {named}, найдено {found_n}, нет {len(miss)}; вес чата {round(total, 1)} (≈ 8 на чат)']
    for row, nm, w, desc in rows_out:
        s.append(f'  {row}. {short(nm, 55)} — {desc}; вес {w if w is not None else "?"}')
    for row, nm in miss: s.append(f'  {row}. НЕТ: {short(nm, 70)}')
    for row, note in notes_out: s.append(f'  {row}. комментарий: {short(note, 90)}')
    screen['Б'] = s

# ---------- В: queue tails ----------
if 'В' in PARTS:
    PW = cfg['part_words']
    lab_re = re.compile(r'(?:' + PW + r')-(\d+(?:\s*(?:,|и|…|\.\.\.)\s*\d+)*)')
    chat_re = re.compile(r'чат(?:а|у|ом|е|ы|ов|ам)?\s+(\d+(?:\s*(?:,|и|…|–|-)\s*\d+)*)', re.I)
    pw_re = re.compile(PW)
    def nums(s):
        out, prev, rng = set(), None, False
        for tok in re.findall(r'\d+|…|\.\.\.|–|-', s):
            if tok in ('…', '...', '–', '-'): rng = True; continue
            v = int(tok)
            if rng and prev is not None and v > prev: out.update(range(prev, v + 1))
            out.add(v); prev, rng = v, False
        return out
    item_re = re.compile(r'(?<![\w-])(?:5000bc-\d+|[1-9]-\d+|С-\d+)')
    tails, mentions = [], []
    for q in cfg['queues']:
        path = ROOT / q
        if not path.exists(): continue
        heading = ''
        for ln, line in enumerate(path.read_text(encoding='utf-8').split('\n'), 1):
            if line.startswith('#'): heading = line.strip('# ').strip(); continue
            clean = re.sub(r'~~.*?~~', '', line)
            segs = re.split(r'(?<=[;.])\s+(?=[\(«*~\w-])', clean) if len(clean) > 400 else [clean]
            for seg in segs:
                hit = set()
                for m in lab_re.finditer(seg): hit |= nums(m.group(1)) & set(SUBS)
                if a.chat != '-' and (pw_re.search(seg) or pw_re.search(heading)):
                    for m in chat_re.finditer(seg):
                        if CHATNUM is not None and CHATNUM in nums(m.group(1)): hit.add('чат')
                if not hit: continue
                tail = bool(re.search(r'ОБЯЗАТЕЛЬНО|к чату|ждать таблицу|в добивк|отложено', seg, re.I))
                items = sorted(set(item_re.findall(seg)))
                rec = (q.split('/')[-1], ln, heading, items, seg.strip(), tail)
                (tails if tail else mentions).append(rec)
    full = [head, 'Хвосты («ОБЯЗАТЕЛЬНО», «к чату», «ждать таблицу», добивка, отложено) — затем прочие упоминания чата и субрегионов; зачёркнутое (~~…~~) пропущено.', '']
    for title, L in (('ХВОСТЫ', tails), ('УПОМИНАНИЯ', mentions)):
        full.append(f'== {title}: {len(L)}')
        for f, ln, h, it, seg, _ in L:
            full.append(f'{f}:{ln} [{short(h, 60)}]' + (f' пункты: {", ".join(it)}' if it else ''))
            full.append('  ' + seg); full.append('')
    save('В', full)
    s = [f'В. Очереди: хвостов {len(tails)}, прочих упоминаний {len(mentions)}']
    for f, ln, h, it, seg, _ in tails:
        s.append(f'  {f}:{ln}' + (f' [{", ".join(it[:4])}]' if it else '') + ' ' + short(seg, 120))
    screen['В'] = s

# ---------- Г: registry ----------
def num(v):
    try: return int(str(v).replace('−', '-').strip())
    except ValueError: return None
if 'Г' in PARTS:
    zones = {z['key']: z for z in tsv('corrections/zones.tsv')}
    zmap = tsv('corrections/zone-maps.tsv')
    by_map_name = collections.defaultdict(set)
    for r in zmap: by_map_name[(num(r['Карта']), r['NAME'])].add(r['key'])
    years = [YEAR] + ([PREV] if PREV else [])
    g = geo({'maps': years})['maps']
    def flags(z):
        b, e = num(z.get('Начало')), num(z.get('Конец'))
        f = []
        if e is None: f.append('конец неизвестен')
        elif e < YEAR - 250: f.append('конец раньше окна')
        elif e <= YEAR + 250: f.append('конец в окне ±250')
        if b is not None and b > YEAR + 250: f.append('начало позже окна')
        elif b is not None and b >= YEAR - 250: f.append('начало в окне ±250')
        return f
    def zline(feat, keys):
        subs = ', '.join(f'{SUBNAME[int(k)].split()[0]}' for k in sorted(feat['subs'], key=int))
        where = f'{subs}; ~{feat["share"]}% точек' + (f'; центр {feat["centre"][0]} / {feat["centre"][1]}' if feat['centre'] else '')
        if not keys:
            return (f'{feat["NAME"]}' + (f' — {feat["AREA"]}' if feat['AREA'] else '') +
                    f' — нет записи в реестре на этой карте (зона исходника?) [{where}]'), ['нет в реестре']
        out, fl = [], []
        for k in sorted(keys):
            z = zones.get(k, {})
            f = flags(z) if z else ['нет строки в zones.tsv']; fl += f
            out.append(f'{k} — {short(z.get("Русское") or feat["NAME"], 70)} | {z.get("Начало", "?")} … {z.get("Конец", "?")}'
                       f' ({z.get("Конец — надёжность", "")}) | {z.get("Статус", "?")} | пункты: {short(z.get("Пункты", ""), 50) or "—"}'
                       + (f' | ! {", ".join(f)}' if f else ''))
        return '; '.join(out) + f' [{where}]', fl
    full, s = [head, ''], []
    cur_keys = set()
    if g.get(str(YEAR)) is None: full.append(f'нет собранной карты data/borders/world_{YEAR}.json')
    cur = g.get(str(YEAR)) or []
    full.append(f'== Зоны карты {YEAR} в субрегионах: {len(cur)}')
    edge, done_cur = [], set()
    for feat in sorted(cur, key=lambda x: x['NAME']):
        keys = by_map_name.get((YEAR, feat['NAME']), set()); cur_keys |= keys
        line, fl = zline(feat, keys)
        ident = tuple(sorted(keys)) or feat['NAME']
        if ident in done_cur: continue
        done_cur.add(ident); full.append('  ' + line)
        if fl: edge.append(line)
    full.append('')
    prev_open, prev_done, done_prev = [], [], set()
    if PREV:
        for feat in sorted(g.get(str(PREV)) or [], key=lambda x: x['NAME']):
            keys = by_map_name.get((PREV, feat['NAME']), set())
            if keys and keys <= cur_keys: continue
            if not keys and any(c['NAME'] == feat['NAME'] for c in cur): continue
            line, fl = zline(feat, keys)
            ident = tuple(sorted(keys)) or feat['NAME']
            if ident in done_prev: continue
            done_prev.add(ident)
            ends = [num(zones.get(k, {}).get('Конец')) for k in keys]
            (prev_done if ends and all(e is not None and e < YEAR - 250 for e in ends) else prev_open).append(line)
        full.append(f'== Зоны карты {PREV} в субрегионах, не перенесённые на {YEAR}: конец неизвестен или в окне и позже — {len(prev_open)}')
        full += ['  ' + l for l in prev_open]
        full.append(f'== … кончились раньше окна — {len(prev_done)}')
        full += ['  ' + l for l in prev_done]; full.append('')
    prev_keys = {k for feat in (g.get(str(PREV)) or []) for k in by_map_name.get((PREV, feat['NAME']), set())} if PREV else set()
    near = cur_keys | prev_keys
    table_text = ' '.join(' '.join(r['cells'].values()) for r in table_rows)
    in_table = {k for k in zones if len(k) > 3 and re.search(r'(?<![\w-])' + re.escape(k) + r'(?![\w-])', table_text)}
    recs = []
    for k, z in zones.items():
        if z['Статус'] not in ('на проверку', 'между картами', 'на будущую карту'): continue
        why = []
        hs = words_hit(' '.join((z['Название'], z['Русское'], z['Примечание'], z['Источник дат'])))
        if hs: why.append('слова: ' + ', '.join(SUBNAME[n].split()[0] for n in hs))
        links = {t for t in re.split(r'[\s,;/]+', z['Предшественник'] + ' ' + z['Преемник']) if t} & near
        if links: why.append('связь: ' + ', '.join(sorted(links)))
        if k in in_table: why.append('ключ в таблице')
        if why: recs.append((z, why))
    full.append(f'== Записи «на проверку / между картами / на будущую карту» по словам субрегионов и связям: {len(recs)}')
    for z, why in sorted(recs, key=lambda x: (x[0]['Статус'], x[0]['key'])):
        full.append(f'  {z["key"]} | {z["Статус"]} | {short(z["Русское"] or z["Название"], 80)} | {z["Начало"] or "?"} ({z["Начало — надёжность"]}) … '
                    f'{z["Конец"] or "?"} ({z["Конец — надёжность"]}) | пункты: {short(z["Пункты"], 40) or "—"} | {"; ".join(why)}')
        if z['Примечание']: full.append('      прим.: ' + short(z['Примечание'], 300))
    save('Г', full)
    st = collections.Counter(z['Статус'] for z, _ in recs)
    s.append(f'Г. Реестр: зон на {YEAR} — {len(cur)} (с пометкой — {len(edge)}); не перенесены с {PREV}: открытых {len(prev_open)}, '
             f'кончились раньше {len(prev_done)}; записей без карт — {len(recs)} (' + ', '.join(f'{k} {v}' for k, v in st.items()) + ')')
    s += ['  ' + short(l, 150) for l in edge]
    s += ['  не перенесена: ' + short(l, 135) for l in prev_open]
    screen['Г'] = s

# ---------- Д: date inventory ----------
if 'Д' in PARTS:
    import importlib.util
    COORD = re.compile(r'([−-]?\d{1,3}[.,]\d+)\s*/\s*([−-]?\d{1,3}[.,]\d+)')
    def coords_of(text):
        m = COORD.search(text or '')
        if not m: return None
        lat, lon = (float(v.replace('−', '-').replace(',', '.')) for v in m.groups())
        return (lat, lon) if abs(lat) <= 90 and abs(lon) <= 180 else None
    def cal_range(text):
        n = [int(v.replace('−', '-')) for v in re.findall(r'[−-]?\d+', text or '')]
        return (min(n[:2]), max(n[:2])) if len(n) >= 2 else None
    STOP = {'стоянка', 'стоянки', 'пещера', 'пещеры', 'поселение', 'могильник', 'слой', 'слои', 'район', 'долина',
            'грот', 'навес', 'нижний', 'верхний', 'средний', 'ранний', 'поздний', 'нижние', 'верхние', 'другие', 'местные',
            'крайние', 'главные', 'памятники', 'культура', 'неолит', 'эпоха', 'период', 'фаза', 'этап', 'north', 'south',
            'site', 'cave', 'layer', 'upper', 'lower', 'tepe', 'тепе', 'хуюк', 'телль', 'tell', 'озеро', 'река',
            'низовья', 'периферия', 'северная', 'южная', 'западная', 'восточная', 'вариант', 'микрорайон', 'впадины'}
    STOP = {fold(w) for w in STOP}
    toks = set()
    for r in table_rows:
        for piece in re.split(r'[;,\n]|\s+и\s+|\s+/\s+', re.sub(r'\([^)]*\)', ' ', r['cells'].get(T['sites'], ''))):
            words = [w for w in re.findall(r'[\w-]+', fold(piece)) if w not in STOP and not w.isdigit()]
            t = ' '.join(words)
            if len(t) >= 4 and len(words) <= 3: toks.add(t[:-1] if len(t) > 5 and t[-1] in 'аяыиеоу' else t)
    # a site name from its first letter, with at most two vowel letters of an ending after it («Джебела» finds
    # «Джебел», but «Джебел» does not find «Джебель-Файя»)
    tok_re = re.compile(r'(?<!\w)(?:' + '|'.join(map(re.escape, sorted(toks, key=len, reverse=True))) +
                        r')[аяыиеоуюй]{0,2}(?!\w)') if toks else None
    rows = tsv('corrections/source-dates.tsv')
    pick, pts, why = [], [], collections.Counter()
    for r in rows:
        cr = cal_range(r['Калиброванная, до н. э.'])
        if cr and (cr[1] < YEAR - RANGE or cr[0] > YEAR + RANGE): continue
        p = coords_of(r['Район'])
        if p: pts.append((r, p)); continue
        site = fold(r['Стоянка, слой'])
        if tok_re and tok_re.search(site): pick.append(r['_line']); why['без координат — по стоянкам таблицы'] += 1
        elif words_hit(r['Район'] + ' ' + r['Культура']): pick.append(r['_line']); why['без координат — по словам субрегиона'] += 1
    subs_of = geo({'points': [list(p) for _, p in pts]})['points'] if pts else []
    nocal = 0
    for (r, _), sb in zip(pts, subs_of):
        if sb in SUBS:
            pick.append(r['_line']); why['с координатами в субрегионах'] += 1
            if not cal_range(r['Калиброванная, до н. э.']): nocal += 1
    pick.sort()
    if pick:
        o = subprocess.run([sys.executable, str(ROOT / 'tools' / 'opis-find.py'), '--lines', ','.join(map(str, pick)),
                            '--max', '100000'], cwd=ROOT, capture_output=True, text=True, encoding='utf-8')
        body = o.stdout.rstrip('\n').split('\n')
    else: body = ['итог: найдено строк 0']
    intro = (f'Опись (corrections/source-dates.tsv): калиброванная дата в пределах ±{RANGE} лет от {YEAR} '
             f'(строки без калиброванной даты — тоже); ' + '; '.join(f'{k} — {v}' for k, v in why.items()) +
             (f'; из них без калиброванной даты {nocal}' if nocal else '') + '.')
    save('Д', [head, intro, f'Имена стоянок из таблицы ({len(toks)}): ' + ', '.join(sorted(toks)), ''] + body)
    s = [f'Д. Опись (±{RANGE} от {YEAR}): строк {len(pick)} — ' + '; '.join(f'{k} {v}' for k, v in why.items())]
    s.append('  ' + short(body[-1], 300))
    screen['Д'] = s

# ---------- Е: ready «outside zones» list ----------
if 'Е' in PARTS:
    src = a.outside or cfg.get('outside')
    if not src:
        msg = ('Е. База: готового списка «вне зон» в настройках нет («outside») — его делает подготовка части света '
               '(part-prep.md, шаг 0 (г); С-25 п. 6): сделать и вписать путь в настройки до шага 4 разбора.')
        save('Е', [head, msg]); screen['Е'] = [msg]
    else:
        out = geo({'outside': src, 'year': YEAR})['outside']
        still = [o for o in out if not o['now']]
        full = [head, f'Готовый список «вне зон»: {src} — точек в субрегионах {len(out)}, '
                      f'из них теперь внутри зоны карты {YEAR}: {len(out) - len(still)}.', '']
        for o in out:
            full.append(f'{SUBNAME[o["sub"]].split()[0]}\t{o["lat"]},{o["lon"]}\t{o["name"]}\t{o["verdict"]}\t{o["near"]}'
                        + (f'\tТЕПЕРЬ ВНУТРИ: {" + ".join(o["now"])}' if o['now'] else ''))
        save('Е', full)
        s = [f'Е. База (готовый список {Path(src).name}): точек {len(out)}, всё ещё вне зон {len(still)}']
        s += [f'  {o["lat"]},{o["lon"]} {short(o["name"], 40)} — {short(o["verdict"], 60)}' for o in still]
        screen['Е'] = s

# ---------- screen ----------
lines = [head]
budget = a.screen - 2 - len(screen)
per = max(3, budget // max(1, len(screen)))
for L in LETTERS:
    if L not in screen: continue
    S = screen[L]
    if len(S) > per: S = S[:per - 1] + [f'  … ещё {len(S) - per + 1} — в start-{L}.txt']
    lines += S
lines.append('Полный вывод: ' + rel(OUT) + '/start-' + ','.join(L for L in LETTERS if L in screen) + '.txt')
print('\n'.join(lines[:a.screen]))
