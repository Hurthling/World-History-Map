#!/usr/bin/env python3
# =============================================================================
# sources-fill.py — fill the manual columns of the source registry
# corrections/sources.tsv from what the project already knows (item С-27
# п. 2(д), owner 17.12.2026). Only empty cells are filled (a note of another
# chat is appended); «Автор год» stays with the model — the script prints a hint.
#
#   python3 tools/sources-fill.py <part> <chat> [--date DD.MM] [--write]
#       e.g. as-5000 7 — the files read in that chat (same names as start-chat.py,
#       settings tools/start-chat/<part>.json):
#         «Примечание»          — «<part>-<map>, чат N (<date>): <items, zone keys>»,
#         «Как скачать заново»  — the link of the source in the table.
#       A file counts as read if its text is in <out>/chat<N>/ (any depth), or the
#       date inventory has its rows stamped «<part>-<map>, чат N».
#       Items and keys: «Учтено» of those rows; sections of the chat's archive
#       (corrections/archive/<map>/<part>/… чат N …) that name the file.
#   python3 tools/sources-fill.py --links [--max-seconds 80] [--write]
#       «Как скачать заново» for every file of the registry. Page 1 of the files is
#       cached (tools/.cache/sources-page1.json); time is up — run it again.
#
# Link rule — only a certain link is written, in this order:
#   1. the DOI printed on page 1 of the file, if it is the only one there (17.12: the same
#      as the links written by hand in 30 cases of 30). Page 1 read by a command is a
#      description of the file, not reading it (CLAUDE.md п. 7);
#   2. a link of the table (Suggestions/**/*.xlsx: «Файл в папке», «Источник», «Ссылка»,
#      the same numbers «1) … 2) …») that contains the file name.
# A table link with only the same number is NOT certain — the tables come from models: 14 of
# their 67 DOIs named another paper (Mulazzani, Belachak) or belonged to another file of the
# same name («file.pdf»). It goes, with everything else, to the list «?» for the model. researchgate.net, search pages and
# bare site addresses are never taken.
#
# Run after tools/sources-registry.py (it adds the rows of new files).
# =============================================================================
import argparse, csv, json, re, subprocess, sys, time, unicodedata, warnings
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
REG = ROOT / 'corrections' / 'sources.tsv'
OPIS = ROOT / 'corrections' / 'source-dates.tsv'
C_AUTH, C_LINK, C_NOTE = 'Автор год (вручную)', 'Как скачать заново', 'Примечание'
csv.field_size_limit(10 ** 9)
warnings.filterwarnings('ignore')

EXT = r'(?:pdf|txt|docx?|xlsx?|rar|zip|7z|djvu|html?|epub|mhtml)'
ITEM = re.compile(r'(?<![\w-])(?:5000bc|[136])-\d{1,3}(?!\d)')
BAD_LINK = re.compile(r'researchgate\.net|scholar\.google|worldcat\.org/search|[?&](?:q|query|search)=|/search[/?]|google\.[a-z.]+/search', re.I)


def norm(s):
    s = unicodedata.normalize('NFKD', (s or '').lower().replace('ё', 'е'))
    return re.sub(r'[\W_]+', '', ''.join(c for c in s if not unicodedata.combining(c)))


def numbered(cell):
    """«1) a ; 2) b» -> ({1: 'a', 2: 'b'}, text before the first number)"""
    parts = re.split(r'(?:(?<=^)|(?<=[\s;,.]))(\d{1,2})\s*\)\s*', (cell or '').strip())
    out = defaultdict(str)
    for i in range(1, len(parts) - 1, 2):
        out[int(parts[i])] = (out[int(parts[i])] + ' ' + parts[i + 1]).strip(' ;,\n')
    return dict(out), parts[0].strip(' ;,\n')


def files_of(text):
    """file names as the owner writes them: one per line or after a comma; a comment may follow"""
    out = []
    for chunk in re.split(r'\n+|;', text or ''):
        while True:
            m = re.match(r'^(.*?\.' + EXT + r')(?=$|[\s,])(.*)$', chunk.strip(' ,'), re.I | re.S)
            if not m:
                break
            out.append(m.group(1).strip(' ,')); chunk = m.group(2)
            if re.match(r'^\s+[-—]\s', chunk):
                break
    return out


def names(nm, text):
    """the file name stands in the text as a whole name («4.pdf» is not «lee2014.pdf»)"""
    return nm in text and re.search(r'(?:^|[\s/«»()\[\];,`"|])' + re.escape(nm), text) is not None


def urls_of(text):
    u = [x.rstrip('.,;)»') for x in re.findall(r'https?://[^\s;<>«»]+', text or '')]
    return [x for x in u if not BAD_LINK.search(x) and len(re.sub(r'^https?://[^/]+/?', '', x)) > 3]


def table_links():
    """normalized file name -> {'sure': {url: (why, source text)}, 'maybe': {url}, 'src': source text}"""
    import openpyxl
    res = defaultdict(lambda: {'sure': {}, 'maybe': set(), 'src': ''})
    for x in sorted((ROOT / 'Suggestions').rglob('*.xlsx')):
        if x.name.startswith('~$'):
            continue
        wb = openpyxl.load_workbook(x, read_only=True, data_only=True)
        for ws in wb.worksheets:
            col = None
            for row in ws.iter_rows(values_only=True):
                cells = [str(v).strip() if v is not None else '' for v in row]
                if col is None:
                    if 'Файл в папке' in cells:
                        f = lambda w: next((i for i, c in enumerate(cells) if c.startswith(w)), None)
                        col = (cells.index('Файл в папке'), f('Источник'), f('Ссылка'))
                        if None in col: break
                    continue
                get = lambda i: cells[i] if i < len(cells) else ''
                if not get(col[0]):
                    continue
                fnum, ffree = numbered(get(col[0])); snum, sfree = numbered(get(col[1])); lnum, lfree = numbered(get(col[2]))
                named = [(n, nm) for n, t in fnum.items() for nm in files_of(t)] + [(None, nm) for nm in files_of(ffree)]
                everything = [u for t in [*lnum.values(), lfree] for u in urls_of(t)]
                for n, nm in named:
                    e = res[norm(nm)]
                    stem = norm(re.sub(r'\.' + EXT + '$', '', nm, flags=re.I))
                    inside = [u for u in everything if len(stem) >= 8 and stem in norm(unquote(u))]
                    same = urls_of(lnum.get(n, '')) if n else []
                    one = everything if len(named) == 1 and len(everything) == 1 and len(snum) <= 1 else []
                    src = snum.get(n, '') if n else (snum.get(1, '') if len(snum) == 1 else sfree)
                    if inside: e['sure'][inside[0]] = ('имя файла в ссылке', src)
                    elif len(same) == 1: e['sure'].setdefault(same[0], (f'номер {n}', src))
                    elif one: e['sure'].setdefault(one[0], ('один источник', src))
                    else: e['maybe'].update(same or everything)
                    if src and not e['src']: e['src'] = re.sub(r'\s+', ' ', re.sub(r'\[[^\]]*\]', '', src)).strip()[:110]
    return res


DOI = re.compile(r'10\.\d{4,5}/[^\s"<>,;]+')
def dois(text):
    out = []
    for d in DOI.findall(text or ''):
        d = d.rstrip('.,;:)]»*').lower()
        if re.search(r'\d', d.split('/', 1)[1]) and d not in out: out.append(d)  # «10.20891/clio» — a torn one
    return out


class Page1:
    """text of page 1 (first 6000 characters), cached by size and time of the file"""
    def __init__(self, limit):
        self.f = ROOT / 'tools' / '.cache' / 'sources-page1.json'
        self.c = json.loads(self.f.read_text(encoding='utf-8')) if self.f.exists() else {}
        self.t0, self.limit, self.left, self.dirty = time.time(), limit, 0, False

    def get(self, rel):
        """text, '' (no text layer, not a PDF, gone) or None — no time left"""
        p = ROOT / 'Sources' / rel
        if p.suffix.lower() != '.pdf' or not p.exists(): return ''
        st = p.stat(); sig = f'{st.st_size}:{int(st.st_mtime)}'
        if self.c.get(rel, {}).get('sig') != sig:
            if time.time() - self.t0 > self.limit: self.left += 1; return None
            try: text = subprocess.run(['pdftotext', '-l', '1', str(p), '-'], capture_output=True, text=True, errors='replace', timeout=40).stdout
            except subprocess.TimeoutExpired: text = ''
            self.c[rel] = {'sig': sig, 'text': text[:6000]}; self.dirty = True
        return self.c[rel]['text']

    def save(self):
        if self.dirty:
            self.f.parent.mkdir(parents=True, exist_ok=True)
            self.f.write_text(json.dumps(self.c, ensure_ascii=False), encoding='utf-8')


def pick_link(e, text, unique):
    """(link, why) — certain, or (None, what is known — for the model)"""
    d = dois(text); sure = dict(e['sure']) if e and unique else {}
    tab = {x for u in sure for x in dois(u)}
    if len(d) == 1:
        longer = [x for x in tab if x.startswith(d[0]) and x != d[0]]       # torn at the end of a line on page 1
        if longer: return None, f'DOI на с. 1 — {d[0]}, в таблице — {longer[0]}'
        return 'https://doi.org/' + d[0], 'DOI на с. 1'
    inside = [u for u, (why, _) in sure.items() if why == 'имя файла в ссылке']
    if inside and len({norm(u) for u in inside}) == 1: return inside[0], 'имя файла в ссылке таблицы'
    return None, ' | '.join((['DOI на с. 1: ' + ', '.join(d[:3])] if d else []) + sorted(set(e['sure']) | e['maybe'])[:3] if e else d[:3])


def read_reg():
    with open(REG, encoding='utf-8-sig', newline='') as f:
        r = csv.DictReader(f, delimiter='\t')
        return list(r.fieldnames), list(r)


def write_reg(cols, rows):
    with open(REG, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=cols, delimiter='\t', lineterminator='\n')
        w.writeheader(); w.writerows(rows)


def chat_notes(part, chat, rows, date):
    """{path: (note or None, head of a note)} for the files read in the chat; the label;
    files only named in the archive of the chat (read or not — the model knows)"""
    p = ROOT / 'tools' / 'start-chat' / f'{part}.json'
    if not p.exists():
        sys.exit(f'нет настроек {p.relative_to(ROOT)} (те же, что у start-chat.py)')
    cfg = json.loads(p.read_text(encoding='utf-8'))
    label = cfg['label'].split('-')[0] + str(cfg['year'])            # «Азия-5000»
    out = ROOT / cfg['out'] / f'chat{chat}'
    arch_dir = ROOT / 'corrections' / 'archive' / str(abs(cfg['year'])) / cfg['part']
    arch = [f for f in arch_dir.glob('*.md') if re.search(r', чат ' + re.escape(chat) + r'(?![\w])', f.name)]
    if not out.is_dir() and not arch:
        sys.exit(f'чата {chat} нет: ни {out.relative_to(ROOT)}, ни архива «… чат {chat} …» в {arch_dir.relative_to(ROOT)}')
    if not date and arch:
        m = re.match(r'\d{4}-(\d\d)-(\d\d)', arch[0].name)
        date = f'{m.group(2)}.{m.group(1)}' if m else ''
    # texts of the chat; copies of registries and queues kept in «before» are not sources
    stems = {norm(f.stem) for f in out.rglob('*') if f.suffix.lower() in ('.txt', '.md') and 'before' not in f.parts} if out.is_dir() else set()
    keys = {l.split('\t', 1)[0] for l in (ROOT / 'corrections' / 'zones.tsv').read_text(encoding='utf-8-sig').splitlines()[1:]}
    name_count = defaultdict(int)
    for r in rows: name_count[Path(r['Путь']).name] += 1
    stamp = re.compile(re.escape(label) + r',? чат ' + re.escape(chat) + r'(?![\w])')
    opis = []
    with open(OPIS, encoding='utf-8-sig', newline='') as f:
        for o in csv.DictReader(f, delimiter='\t', quoting=csv.QUOTE_NONE):
            if stamp.search(o.get('Записано') or ''): opis.append(((o.get('Источник') or '') + ' ' + (o.get('Оценка') or ''), o.get('Учтено') or ''))
    sections = []
    for f in arch:
        for s in re.split(r'(?m)^(?=#{2,4} )', f.read_text(encoding='utf-8')):
            head = s.split('\n', 1)[0]
            if ITEM.search(head): sections.append((ITEM.findall(head), s))
    res = {}
    for r in rows:
        path = Path(r['Путь']); nm = path.name
        mine = [u for src, u in opis if ('Sources/' + r['Путь']) in src or (name_count[nm] == 1 and names(nm, src))]
        # a short file name («1.pdf») is not enough to call a text of the chat its text
        if not mine and not (norm(path.stem) in stems and len(norm(path.stem)) >= 5 and name_count[nm] == 1): continue
        found, zk = [], []
        for u in mine:
            found += ITEM.findall(u); zk += [k for k in re.findall(r'[a-z0-9]+(?:-[a-z0-9]+)*', u) if k in keys]
        for its, s in sections:
            if names(nm, s): found += its
        order = lambda i: (not i.startswith('5000bc'), i.split('-')[0], int(i.split('-')[1]))
        what = sorted(set(found), key=order) + sorted(set(zk))
        head = f'{label}, чат {chat}' + (f' ({date})' if date else '')
        res[r['Путь']] = (f'{head}: {", ".join(what)}' if what else None, head)
    text = '\n'.join(f.read_text(encoding='utf-8') for f in arch)
    named = [r['Путь'] for r in rows if r['Путь'] not in res and len(norm(Path(r['Путь']).stem)) >= 5
             and name_count[Path(r['Путь']).name] == 1 and names(Path(r['Путь']).name, text)]
    return res, label, named


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('part', nargs='?'); ap.add_argument('chat', nargs='?')
    ap.add_argument('--links', action='store_true'); ap.add_argument('--date', default='')
    ap.add_argument('--max-seconds', type=float, default=80); ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    if not a.links and not (a.part and a.chat):
        ap.error('нужно: <часть> <чат> (например, as-5000 7) или --links')
    cols, rows = read_reg()
    links, page1 = table_links(), Page1(a.max_seconds)
    count = Counter(Path(r['Путь']).name for r in rows if not r['Дубль чего']); why_n = Counter()
    notes, label, named = ({}, '', []) if a.links else chat_notes(a.part, a.chat, rows, a.date)
    done_l = done_n = 0; ask, show, no_auth = [], [], []
    for r in rows:
        if not a.links and r['Путь'] not in notes: continue
        e = links.get(norm(Path(r['Путь']).name)); new = []
        if not r[C_LINK]:
            text = page1.get(r['Путь'])
            u, why = pick_link(e, text, count[Path(r['Путь']).name] <= 1) if text is not None else (None, '')
            if u: r[C_LINK] = u; done_l += 1; why_n[why] += 1; new.append(f'ссылка {u} ({why})')
            elif why: ask.append(f'{r["Путь"]}: ссылка — {why}')
            elif not a.links: ask.append(f'{r["Путь"]}: ссылки нет ни на с. 1, ни в таблицах')
        if not a.links:
            note, head = notes[r['Путь']]
            if any(re.search(r'чат\w* ' + re.escape(a.chat) + r'(?!\w)', s) and (label[:3] in s or not re.search(r'[А-Я][а-я]+[-–]\d{4}', s))
                   for s in re.split(r' \| ', r[C_NOTE])): pass
            elif note: r[C_NOTE] = (r[C_NOTE] + ' | ' if r[C_NOTE] else '') + note; done_n += 1; new.append('примечание ' + note)
            else: ask.append(f'{r["Путь"]}: пунктов и зон не нашлось — «{head}: …» дописать')
            if not r[C_AUTH]: no_auth.append(f'{r["Путь"]} — с. 1: {r["Название (первая страница)"][:90]} [{r["Год?"]}]' + (f'; таблица: {e["src"]}' if e and e['src'] else ''))
        if new and not a.links: show.append(f'+ {r["Путь"]}: ' + '; '.join(new))
    has_note = re.compile(r'чат\w* ' + re.escape(a.chat or '') + r'(?!\w)')
    by = {r['Путь']: r for r in rows}
    ask += [f'{p}: назван в архиве чата, но ни выдержки, ни дат этого чата нет — читался?' for p in named if not has_note.search(by[p][C_NOTE])]
    if show: print('\n'.join(show))
    if no_auth: print('«Автор год» — вписать модели:\n  ' + '\n  '.join(no_auth))
    if ask: print(f'? не решено скриптом ({len(ask)}):\n  ' + '\n  '.join(ask[:40]) + (f'\n  … ещё {len(ask) - 40}' if len(ask) > 40 else ''))
    print(f'итог: {"файлов реестра " + str(len(rows)) if a.links else "файлов чата " + str(len(notes))}; ссылок {done_l}, примечаний {done_n}, без «Автор год» {len(no_auth)}')
    if why_n: print('ссылки: ' + ', '.join(f'{k} — {n}' for k, n in why_n.most_common()))
    page1.save()
    if page1.left: print(f'не уложилось по времени: осталось файлов {page1.left} — запусти ту же команду ещё раз')
    if a.write and (done_l or done_n): write_reg(cols, rows); print('записано: corrections/sources.tsv')
    elif not a.write: print('пробный прогон — ничего не записано; записать: та же команда с --write')


if __name__ == '__main__':
    main()
