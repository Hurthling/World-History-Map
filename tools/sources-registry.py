#!/usr/bin/env python3
"""Source registry (item С-20): one row per file in Sources/ -> corrections/sources.tsv.

  python3 tools/sources-registry.py [--max-seconds 150]
      rebuilds the registry. First-page title and year are cached in
      tools/.cache/sources-firstpage.json (pdftotext/pdfinfo, page 1 only - this is a description
      of the file, not reading it). If the time limit is hit, the TSV is still written and the
      script says how many files are left: run it again.
  python3 tools/sources-registry.py --find "karaucak|Missing Links"
      prints registry rows whose path, title or manual columns match (case-insensitive regex) -
      the answer to "do we already have X?".

Manual columns (Автор год (вручную), Удалён, Как скачать заново, Примечание) are kept between
runs, keyed by path. Columns filled by the script are recomputed every time.
"""
import argparse, csv, hashlib, json, os, re, subprocess, sys, time
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'Sources'
OUT = ROOT / 'corrections' / 'sources.tsv'
OPIS = ROOT / 'corrections' / 'source-dates.tsv'
CACHE = ROOT / 'tools' / '.cache' / 'sources-firstpage.json'
OUTPUTS = ROOT / 'Claude outputs'
NEED_FILES = [*(ROOT / 'corrections').glob('queue-*.md')]  # open items name the files they need
MAPS = {'-5k': '5000', '-6k': '6000', '-8k': '8000', '-10k': '10 000'}
PARTS = {'Asia': 'Азия', 'Africa': 'Африка', 'Europe': 'Европа', 'North America': 'Северная Америка',
         'South America': 'Южная Америка', 'Oceania': 'Австралия и Океания', 'Russia': 'Россия и Кавказ',
         'Siberia': 'Сибирь', 'Databases': 'базы дат'}
# keywords -> part of the world, for files in the root of Sources (title + opis region)
KEYS = [
    ('Африка', r'africa|sahara|egypt|nile|sudan|maghreb|morocco|algeri|tunisi|libya|ethiop|kenya|tanzania|congo|cameroon|nigeria|niger\b|mali\b|chad|namibia|botswana|zambia|malawi|zimbabwe|mozambique|madagascar|ghana|senegal|gabon|uganda|rwanda|somalia|south african|cape\b|африк|египет|сахар|судан|кени|танзан|конго|камерун|нигер'),
    ('Азия', r'china|chinese|japan|jomon|korea|india|pakistan|iran|iraq|syria|levant|israel|jordan|anatolia|turkey|arabia|oman|yemen|emirates|gulf|mesopotamia|mongolia|tibet|thailand|vietnam|cambodia|laos|myanmar|burma|turkmen|uzbek|tajik|kazakh|kyrgyz|afghan|nepal|bangladesh|sri lanka|taiwan|xinjiang|yangtze|yellow river|китай|япон|корея|инди|иран|ирак|сири|левант|израил|иордан|анатол|турци|арави|оман|монгол|тибет|таиланд|вьетнам|туркмен|узбек|таджик|казах|киргиз|афган|中国|遗址|考古'),
    ('Россия и Кавказ', r'siberia|russia|baikal|yakutia|amur|kamchatka|chukotka|ural|caucasus|georgia|armenia|azerbaijan|volga|сибир|росси|байкал|якут|амур|камчат|чукот|урал|кавказ|грузи|армени|азербайдж|волг|поволж'),
    ('Европа', r'europe|europ|britain|ireland|france|french|spain|iberia|portugal|italy|greece|balkan|danube|germany|poland|scandinavia|sweden|norway|denmark|finland|baltic|ukrain|hungary|romania|bulgaria|serbia|croatia|alps|mesolithic europe|linearbandkeramik|lbk|европ|франци|испани|итали|греци|балкан|дуна|германи|польш|скандинав|швеци|норвеги|дани|финлян|балти|украин|венгр|румын|болгар'),
    ('Северная Америка', r'north america|united states|canada|alaska|arctic|greenland|mexico|mesoamerica|caribbean|florida|california|texas|ohio|mississippi|great plains|great basin|archaic period|paleoindian|clovis|folsom|yucat|северн\w* америк|канад|аляск|мексик'),
    ('Южная Америка', r'south america|amazon|andes|andean|peru|chile|argentin|patagoni|brazil|colombia|ecuador|venezuela|bolivia|uruguay|paraguay|южн\w* америк|амазон|анд|перу|чили|аргентин|бразил|колумби'),
    ('Австралия и Океания', r'australia|oceania|new guinea|papua|melanesia|polynesia|micronesia|pacific island|sahul|sunda|borneo|sumatra|java|sulawesi|timor|philippin|indonesia|malaysia|new zealand|tasmania|австрал|океани|гвине|индонези|филиппин|суматр|калимантан|сулавеси|тимор'),
]


def first_page(path):
    """Title (pdfinfo or first text line) and a guessed year, page 1 only."""
    title, year, chars = '', '', 0
    if path.suffix.lower() == '.pdf':
        info = subprocess.run(['pdfinfo', str(path)], capture_output=True, text=True, errors='replace', timeout=60).stdout
        m = re.search(r'^Title:\s*(.+)$', info, re.M)
        t = m.group(1).strip() if m else ''
        if len(t) >= 12 and not re.search(r'\.(docx?|indd|pdf|tex)$|^microsoft|^untitled|^document|^\d+$', t, re.I):
            title = t
        text = subprocess.run(['pdftotext', '-l', '1', str(path), '-'], capture_output=True, text=True,
                              errors='replace', timeout=60).stdout
    elif path.suffix.lower() in ('.txt', '.md', '.tsv', '.csv', '.html', '.htm'):
        text = path.read_text(encoding='utf-8', errors='replace')[:6000]
    else:
        return {'title': '', 'year': '', 'chars': 0}
    chars = sum(c.isalpha() for c in text)
    if not title:
        lines = [l.strip() for l in text.splitlines() if sum(c.isalpha() for c in l) >= 12]
        title = ' '.join(lines[:2])[:160]
    years = [y for y in re.findall(r'(?<!\d)(19[5-9]\d|20[0-2]\d)(?!\d)', text)]
    if years:
        year = Counter(years).most_common(1)[0][0]
    return {'title': re.sub(r'\s+', ' ', title)[:160], 'year': year, 'chars': chars}


def need_from_tables():
    """Files the current strike tables still point at: column «Файл в папке» of Suggestions/**/*.xlsx
    and the strike-out archives (lists «скачать»)."""
    out = [f.read_text(encoding='utf-8', errors='replace')
           for f in (ROOT / 'corrections' / 'archive').rglob('*вычёркивание*.md')]
    try:
        import openpyxl
    except ImportError:
        return '\n'.join(out)
    for x in (ROOT / 'Suggestions').rglob('*.xlsx'):
        try:
            wb = openpyxl.load_workbook(x, read_only=True)
        except Exception:
            continue
        for ws in wb.worksheets:
            col = None
            for row in ws.iter_rows(values_only=True):
                if col is None:
                    if row and 'Файл в папке' in [str(c).strip() for c in row if c]:
                        col = [str(c).strip() if c else '' for c in row].index('Файл в папке')
                    continue
                if col < len(row) and row[col]:
                    out.append(str(row[col]))
    return '\n'.join(out)


def md5(path):
    h = hashlib.md5()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def opis_index():
    """file name or Sources path -> [count, last 'Записано', regions]"""
    by_path, by_name = defaultdict(lambda: [0, '', set()]), defaultdict(lambda: [0, '', set()])
    with open(OPIS, encoding='utf-8-sig') as f:
        r = csv.DictReader(f, delimiter='\t')
        for row in r:
            # the source, plus the second publications of the same date («также: …» in «Оценка», item С-30 п. 5)
            src = '; '.join([row.get('Источник') or ''] + [p[7:] for p in (row.get('Оценка') or '').split(' · ') if p.startswith('также: ')])
            for seg in re.split(r'[;()]|, (?=[^,]*\.(?:pdf|txt|docx?|xlsx?|html?|csv)\b)', src):
                seg = seg.strip().strip('`«»"')
                if not re.search(r'\.(pdf|txt|docx?|xlsx?|html?|csv)$', seg, re.I):
                    continue
                full = re.sub(r'^(?:файл\s+|см\.\s+)?(?:Sources/)?', '', seg)
                for key, idx in ((full, by_path), (Path(full).name, by_name)):
                    e = idx[key]
                    e[0] += 1
                    e[1] = max(e[1], row.get('Записано') or '', key=_dkey)
                    e[2].add((row.get('Район') or '')[:60])
    return by_path, by_name


def _dkey(d):
    m = re.match(r'(\d{1,2})\.(\d{1,2})', d or '')
    return (int(m.group(2)), int(m.group(1))) if m else (0, 0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--max-seconds', type=float, default=150)
    ap.add_argument('--find')
    a = ap.parse_args()
    if a.find:
        rx = re.compile(a.find, re.I)
        with open(OUT, encoding='utf-8-sig') as f:
            rows = list(csv.reader(f, delimiter='\t'))
        print('\t'.join(rows[0]))
        for row in rows[1:]:
            if rx.search(' '.join(row)):
                print('\t'.join(row))
        return

    files = sorted(p for p in SRC.rglob('*') if p.is_file() and not p.name.startswith('.'))
    cache = json.loads(CACHE.read_text(encoding='utf-8')) if CACHE.exists() else {}
    t0, left = time.time(), 0
    for p in files:
        rel = p.relative_to(SRC).as_posix()
        st = p.stat()
        sig = f'{st.st_size}:{int(st.st_mtime)}'
        if cache.get(rel, {}).get('sig') == sig:
            continue
        if time.time() - t0 > a.max_seconds:
            left += 1
            continue
        try:
            fp = first_page(p)
        except Exception as e:  # broken PDF, timeout
            fp = {'title': f'(не читается: {type(e).__name__})', 'year': '', 'chars': 0}
        fp['sig'] = sig
        cache[rel] = fp
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=0), encoding='utf-8')

    # duplicates: same size, then same md5
    by_size = defaultdict(list)
    for p in files:
        if p.suffix.lower() in ('.pdf', '.docx', '.doc', '.djvu', '.epub', '.txt', '.html', '.htm', '.xlsx'):
            by_size[p.stat().st_size].append(p)
    by_path, by_name = opis_index()
    name_count = Counter(p.name for p in files)
    dup_of = {}
    for size, group in by_size.items():
        if len(group) < 2 or size == 0:
            continue
        by_hash = defaultdict(list)
        for p in group:
            by_hash[md5(p)].append(p)
        for same in by_hash.values():
            if len(same) < 2:
                continue
            def rank(p):
                rel = p.relative_to(SRC).as_posix()
                return (rel not in by_path, p.parent == SRC, len(rel), rel)
            keep = min(same, key=rank)
            for p in same:
                if p != keep:
                    dup_of[p] = keep.relative_to(SRC).as_posix()

    # excerpts in Claude outputs, matched by file stem
    stems = defaultdict(list)
    for dp, dns, fns in os.walk(OUTPUTS):
        dns[:] = [d for d in dns if d not in ('node_modules', '_to_delete', 'tessdata')]
        for fn in fns:
            if fn.lower().endswith(('.txt', '.md')):
                stems[Path(fn).stem.lower()].append(Path(dp, fn).relative_to(OUTPUTS).as_posix())
    need_text = '\n'.join(f.read_text(encoding='utf-8', errors='replace') for f in NEED_FILES)
    need_text += '\n' + need_from_tables()

    manual = {}
    if OUT.exists():
        with open(OUT, encoding='utf-8-sig') as f:
            for row in csv.DictReader(f, delimiter='\t'):
                manual[row['Путь']] = row
    cols = ['Путь', 'МБ', 'Карта', 'Часть света', 'Название (первая страница)', 'Год?', 'Автор год (вручную)',
            'В описи', 'Выдержки', 'Дубль чего', 'Нужен открытым пунктам', 'Прочитан, можно удалять',
            'Удалён (дата)', 'Как скачать заново', 'Примечание']
    keep_manual = ['Автор год (вручную)', 'Удалён (дата)', 'Как скачать заново', 'Примечание']
    rows = []
    for p in files:
        rel = p.relative_to(SRC).as_posix()
        top = rel.split('/')
        mp = MAPS.get(top[0], '') if len(top) > 1 else ''
        part = PARTS.get(top[1], top[1]) if len(top) > 2 and top[0] in MAPS else (PARTS.get(top[0], '') if len(top) > 1 else '')
        fp = cache.get(rel, {})
        e = by_path.get(rel) or by_path.get('Sources/' + rel)
        if not e and name_count[p.name] == 1:
            e = by_name.get(p.name)
        opis = f'{e[0]} дат, запись {e[1]}' if e else ''
        regions = ' '.join(e[2]) if e else ''
        if not part and not (manual.get(rel) or {}).get('Часть света', '?').startswith('?'):
            part = manual[rel]['Часть света']  # root file, part set by hand (С-20, п. 2)
        if not part:  # root of Sources: guess from title and opis regions
            text = (fp.get('title', '') + ' ' + p.name + ' ' + regions).lower()
            hits = [name for name, rx in KEYS if re.search(rx, text)]
            part = ('? ' + ', '.join(hits)) if hits else '?'
        ex = stems.get(p.stem.lower(), [])
        ex_s = '; '.join(ex[:3]) + (f' (+{len(ex) - 3})' if len(ex) > 3 else '')
        need = 'да' if p.name in need_text else ''
        dup = dup_of.get(p, '')
        can = 'да' if (e and not need) or dup else ''
        row = {'Путь': rel, 'МБ': f'{p.stat().st_size / 1e6:.1f}', 'Карта': mp, 'Часть света': part,
               'Название (первая страница)': fp.get('title', '') or ('(скан, текста нет)' if fp else '(не описан)'),
               'Год?': fp.get('year', ''), 'В описи': opis, 'Выдержки': ex_s, 'Дубль чего': dup,
               'Нужен открытым пунктам': need, 'Прочитан, можно удалять': can}
        for k in keep_manual:
            row[k] = (manual.get(rel) or {}).get(k, '')
        rows.append(row)
    # files listed earlier but gone from disk: keep the row (deleted or moved), so we know we had them
    present = {r['Путь'] for r in rows}
    for rel, old in manual.items():
        if rel not in present:
            old = dict(old)
            if not old.get('Удалён (дата)'):
                old['Удалён (дата)'] = 'нет на диске (' + time.strftime('%d.%m.%Y') + ')'
            rows.append({k: old.get(k, '') for k in cols})
    rows.sort(key=lambda r: r['Путь'])
    with open(OUT, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=cols, delimiter='\t', lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    print(f'{OUT.relative_to(ROOT)}: {len(rows)} строк; описано первых страниц {len(files) - left} из {len(files)}'
          + (f'; осталось {left} — запусти ещё раз' if left else ''))
    print(f'в описи: {sum(1 for r in rows if r["В описи"])}; дублей: {len(dup_of)}; '
          f'«можно удалять»: {sum(1 for r in rows if r["Прочитан, можно удалять"])}; '
          f'корень Sources: {sum(1 for r in rows if "/" not in r["Путь"])}')


if __name__ == '__main__':
    main()
