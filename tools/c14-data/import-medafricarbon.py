# Rebuild medafricarbon.tsv from the MedAfriCarbon database (item С-49, 30.12.2026).
#   Source: Lucarini G., Wilkinson T., Crema E.R., Palombini A., Bevan A., Broodbank C. 2020, The MedAfriCarbon
#   radiocarbon database and web application, Journal of Open Archaeology Data 8: 1, doi:10.5334/joad.60;
#   Zenodo, doi:10.5281/zenodo.3630619, version 1.0.3 (27.02.2020). CC BY 4.0: the output is on GitHub.
#   python3 tools/c14-data/import-medafricarbon.py [--report FILE]
# Reads the folder named in «Исходный файл» of local-bases.tsv; what is dropped and why — local_common.py.
# Lab number: «UClAMS» = UCIAMS (typed with a small L); «Lab_ID Other_Lab_ID» when there are two (Gueldaman: Gif + SacA);
#   «P1065 (Locean)» — «Locean P1065» (P is the code of Philadelphia); a laboratory without a number = no number.
# Material: «eggshell» — ostrich egg, not a mollusc: c14.mjs takes any «shell» for a shell.
# «Оценка»: ⚠ — the authors' «Problems»; then their notes; ΔR of a marine sample (the age is NOT corrected).
# Point: Location_Quality C (± 1 km, from a map) and D (the nearest town) — «место — приблизительно».
# Site_Type «Natural terrace» — a natural section, not a site: out of the checks (ref-dates.md, item 20).
# Source: the first of the publications the authors give for the date itself (ContentType D) and how many more.
import collections, csv, os, re, sys, unicodedata
sys.dont_write_bytecode = True   # no __pycache__ in the project folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from local_common import ROOT, local_bases, write_local
from opis_common import first_part

LABEL = 'MedAfriCarbon'
info = {l: r for l, _, r in local_bases()}[LABEL]
SRC = os.path.join(ROOT, *info['Исходный файл'].split('/'))
def table(name):
    with open(os.path.join(SRC, name + '.csv'), encoding='utf-8-sig', newline='') as f:
        return [{k: ('' if v in (None, 'NULL') else re.sub(r'\s+', ' ', v).strip()) for k, v in r.items()} for r in csv.DictReader(f)]
COUNTRY = {'DZ': 'Algeria', 'EG': 'Egypt', 'ES': 'Spain', 'LY': 'Libya', 'MA': 'Morocco', 'TN': 'Tunisia'}

# ---------- the bibliography (BibTeX): key -> (year, «Authors year. Title. Journal volume») ----------
ACC = {'"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', 'c': '\u0327', 'v': '\u030c', '=': '\u0304', '.': '\u0307', 'u': '\u0306', 'H': '\u030b', 'k': '\u0328', 'r': '\u030a'}
def tex(s):
    s = re.sub(r'\{?\\([\'"`^~=.])\s*\{?\\?([A-Za-z])\}?\}?', lambda m: m[2] + ACC[m[1]], s)
    s = re.sub(r'\{?\\([cvuHkr])[\s{]+([A-Za-z])\}?\}?', lambda m: m[2] + ACC[m[1]], s)
    for a, b in ((r'\\cc(?=[a-z]|\W)', 'ç'), (r'\\aa(?=[a-z]|\W)', 'å'), (r'\\AA(?=[a-z]|\W)', 'Å'), (r'\\o\b', 'ø'), (r'\\O\b', 'Ø'), (r'\\ss\b', 'ß'), (r'\\ae\b', 'æ'), (r'\\l\b', 'ł'), (r'\\i\b', 'i'), (r'\\textendash', '–'), ('--', '–')): s = re.sub(a, b, s)
    return unicodedata.normalize('NFC', re.sub(r'\s+', ' ', re.sub(r'[{}]|\\(?=\W)', '', s))).strip().rstrip('.')
def value(e, i):
    if e[i:i + 1] == '"': return e[i + 1:e.find('"', i + 1)]
    if e[i:i + 1] != '{': return re.match(r'[^,}\n]*', e[i:])[0]
    d = 0
    for j in range(i, len(e)):
        d += (e[j] == '{') - (e[j] == '}')
        if not d: return e[i + 1:j]
    return e[i + 1:]
refs = {}
for e in re.split(r'\n(?=@)', open(os.path.join(SRC, 'bibliography.bib'), encoding='utf-8').read()):
    m = re.match(r'@\w+\s*\{\s*([^,\s]+)\s*,', e)
    if not m: continue
    f = {}
    for x in re.finditer(r'[,\n]\s*([A-Za-z-]+)\s*=\s*', e): f.setdefault(x[1].lower(), tex(value(e, x.end())))
    who = [w for w in re.split(r' and ', f.get('author') or f.get('editor') or '') if w]
    who = [w.split(',')[0].strip() if ',' in w else w.split(' ')[-1] for w in who]
    who = who[0] + ' et al.' if len(who) > 2 else ' & '.join(who)
    where = f.get('journal') and (f['journal'] + ' ' + f.get('volume', '')).strip() or f.get('booktitle') or f.get('publisher') or f.get('school') or ''
    refs[m[1]] = (f.get('year', ''), '. '.join(x for x in (f'{who} {f.get("year", "")}'.strip(), f.get('title', ''), where) if x))

sites = {s['Site_ID']: s for s in table('siteTable')}
culture, pubs = collections.defaultdict(list), collections.defaultdict(list)
for c in table('cultureLink'):
    if c['Culture_ID'] not in culture[c['Date_ID']]: culture[c['Date_ID']].append(c['Culture_ID'])
for x in table('dateRefLink'): pubs[x['Date_ID']].append((x['BibTexKey'], x['ContentType']))
missing = set()
def source(i):
    p = list(dict.fromkeys([k for k, t in pubs[i] if t == 'D'] or [k for k, _ in pubs[i]]))
    missing.update(k for k in p if k not in refs)
    p.sort(key=lambda k: refs.get(k, ('',))[0] or '9999')
    return (refs.get(p[0], ('', p[0]))[1] + (f' (и ещё публикаций: {len(p) - 1})' if len(p) > 1 else '')) if p else 'ссылки нет'
def lab(d):
    a = [re.sub('^UClAMS', 'UCIAMS', x) for x in (d['Lab_ID'], d['Other_Lab_ID']) if re.search(r'\d', x)]
    return ' '.join(re.sub(r'^(P\d+) \(Locean\)$', r'Locean \1', x) for x in a)
number = lambda v: int(v) if re.fullmatch(r'\d+', v) else 0

rows = []
for d in table('dateTable'):
    s = sites[d['Site_ID']]; name = s['Site_Name']
    if first_part(name) != name: name = re.sub(r',\s*([^,]+)$', r' (\1)', name)     # a comma would end the site's name
    lat, lon = float(s['Decimal_Degrees_Lat']), float(s['Decimal_Degrees_Long'])
    problem = '' if d['Problems'] in ('', 'NoLabID') else d['Problems']
    note = [f'⚠ {LABEL}: ' + ' — '.join(x for x in (problem, d['Notes']) if x) if problem else f'{LABEL}: {d["Notes"]}' if d['Notes'] else '']
    if d['Calibration_Curve'].startswith('Marine'): note.append(f'морская проба, ΔR {d["Local_Reservoir_14Cyr"] or "?"} ± {d["Local_Reservoir_14Cyr_Error"] or "?"}')
    q = s['Location_Quality']
    rows.append(dict(site=name, detail='; '.join(x for x in (d['Site_Context'], 'sample ' + d['Sample_ID'] if d['Sample_ID'] else '') if x),
                     district=f'{s["Admin_Region"]} ({lat:.4f} / {lon:.4f}), {COUNTRY[s["Country"]]}'.strip(), lab=lab(d), age=number(d['CRA']), err=number(d['Error']),
                     material=', '.join(x for x in (re.sub('^eggshells?', 'ostrich egg', d['Material']), d['Species']) if x),
                     culture=' / '.join(culture[d['Date_ID']]), note='; '.join(x for x in note if x), source=source(d['Date_ID']), lat=lat, lon=lon,
                     place_note=f'место — приблизительно ({LABEL} {q})' if q in ('C', 'D') else '',
                     skip='природный разрез' if s['Site_Type'] == 'Natural terrace' else ''))
print(f'строк в базе: {len(rows)}; с культурой: {sum(bool(r["culture"]) for r in rows)}; ссылок без описания в bibliography.bib: {len(missing)}')
rep = sys.argv[sys.argv.index('--report') + 1] if '--report' in sys.argv else None
write_local(LABEL, rows, f'{LABEL}, версия {info["Версия"]}', rep, hints=True)
