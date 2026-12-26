# Rebuild the local file of 14SEA (item С-45, owner 26.12.2026).
#   Source: A. Reingruber, L. Thissen, "The 14SEA Project: a 14C database for Southeast Europe
#   and Anatolia (10,000–3000 calBC)", www.14sea.org, version 29.01.2017. All rights reserved:
#   the dates are used here, but NOT published — the output stays in Sources/Databases/local/.
#   pip install openpyxl
#   python3 tools/c14-data/import-14sea.py [--report FILE]
# Reads the .xlsx named in the column «Исходный файл» of local-bases.tsv (it is not changed);
# what is dropped and why — local_common.py. The base's own calibrated ranges are not taken.
# Comments of the base go to «Оценка»: «FRE-corrected» / «MRE-corrected» = the age is already
# corrected for the freshwater / marine reservoir effect, so p3k14c may have another age.
import os, re, sys, openpyxl
sys.dont_write_bytecode = True   # no __pycache__ in the project folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from local_common import ROOT, local_bases, write_local

LABEL = '14SEA'
info = {l: r for l, _, r in local_bases()}[LABEL]
wb = openpyxl.load_workbook(os.path.join(ROOT, *info['Исходный файл'].split('/')), read_only=True, data_only=True)
table = lambda sheet, cols: [r for r in wb[sheet].iter_rows(max_col=cols, values_only=True) if any(v is not None for v in r)]
txt = lambda v: re.sub(r'\s+', ' ', str(v if v is not None else '').replace('\u00a0', ' ')).strip()

refs = {}
for r in table('References', 4)[1:]:
    refs[txt(r[0]).lower()] = '. '.join(x.rstrip('.') for x in map(txt, r[1:4]) if x)
def source(short):   # «Karul & Avci 2011: 6» -> the same + the full reference
    full = refs.get(re.split(r':', short)[0].strip().lower())
    return short + (f' — {full}' if full else '')
def number(v):
    s = txt(v); return int(s) if re.fullmatch(r'\d+', s) else 0

data = table('14C Dates', 19)
H = {txt(h): i for i, h in enumerate(data[0])}
rows, full = [], 0
for r in data[1:]:
    g = lambda c: txt(r[H[c]])
    dash = lambda s: '' if s.lower() in ('-', 'nd', 'nn', 'n/a') else s
    src = [g(f'Reference {i}') for i in range(1, 5) if dash(g(f'Reference {i}'))]
    first = source(src[0]) if src else 'ссылки нет'
    full += ' — ' in first
    # a comma would end the site's name (the inventory: «Стоянка, слой»): «Hotnica, Tell» -> «Hotnica (Tell)»
    site = re.sub(r',\s*([^,]+)$', r' (\1)', g('Site'))
    mat = dash(g('Material'))
    if re.search(r'patella|monodonta', mat, re.I) and 'MRE-corrected' not in g('Comment'): mat += ' (marine shell)'
    note = g('Comment')
    if re.search(r'outlier|too old|too young|intrus|contamin|correction required', note, re.I): note = '⚠ ' + LABEL + ': ' + note
    rows.append(dict(site=site, detail='; '.join(x for x in (dash(g('Level')), dash(g('Provenance'))) if x), district=f'{g("Subregion")}, {g("Country")}',
                     lab=dash(g('Lab. no.')), age=number(r[H['Date BP']]), err=number(r[H['±']]), material=mat, culture=dash(g('Period')), note=note,
                     source='; '.join([first] + src[1:])))
print(f'строк в базе: {len(rows)}; полная ссылка найдена: {full}')
rep = sys.argv[sys.argv.index('--report') + 1] if '--report' in sys.argv else None
write_local(LABEL, rows, f'{LABEL}, версия {info["Версия"]}', rep)
