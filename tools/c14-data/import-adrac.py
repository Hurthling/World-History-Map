# Rebuild the local file of aDRAC (item С-50, 30.12.2026).
#   Source: Seidensticker D., Hubau W., Jungnickel K., aDRAC — Archive des datations radiocarbones d'Afrique centrale,
#   https://github.com/dirkseidensticker/aDRAC. Licence ODbL («share alike»): the owner decided to keep it LOCAL —
#   the output stays in Sources/Databases/local/ and is not published.
#   python3 tools/c14-data/import-adrac.py [--report FILE]
# Reads aDRAC.csv named in «Исходный файл» of local-bases.tsv; what is dropped and why — local_common.py.
# TL dates and ages without an error («> 35000», 0) are not taken.
# «Культура»: PHASE, LITHICS, POTTERY, IRON; brackets — the authors': the finds are there, the date is not theirs.
# «Оценка»: the authors' CLASS (Seidensticker et al. 2021, table S1); Ic, IIa, III — ⚠. IIb (no archaeological
# context: pollen cores, soil trenches) and the pollen cores of IIIc — natural samples: out of the checks (ref-dates.md, item 20).
import csv, os, re, sys
sys.dont_write_bytecode = True   # no __pycache__ in the project folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from local_common import ROOT, local_bases, write_local
from opis_common import first_part

LABEL = 'aDRAC'
info = {l: r for l, _, r in local_bases()}[LABEL]
COUNTRY = {'CMR': 'Cameroon', 'COD': 'DR Congo', 'COG': 'Congo', 'GAB': 'Gabon', 'CAF': 'Central African Republic', 'GNQ': 'Equatorial Guinea',
           'AGO': 'Angola', 'RWA': 'Rwanda', 'BDI': 'Burundi', 'TCD': 'Chad'}
CLASS = {'Ia': 'связь с находками сильная', 'Ib': 'связь с находками средняя', 'Ic': '⚠ связь с находками слабая', 'Id': 'следы человека, находок нет',
         'IIa': '⚠ слой нарушен', 'IIb': '⚠ без археологического контекста', 'IIc': '⚠ в описании базы такого класса нет', 'IIIa': '⚠ вероятная ошибка лаборатории',
         'IIIb': '⚠ раковина или карбонат, возможен старый углерод', 'IIIc': '⚠ осадок в целом, возможен старый углерод'}
number = lambda v: int(v) if re.fullmatch(r'\d+', v) else 0
rows, tl = [], 0
with open(os.path.join(ROOT, *info['Исходный файл'].split('/')), encoding='utf-8-sig', newline='') as f:
    for r in csv.DictReader(f):
        g = {k: '' if v is None or v.strip() in ('-', 'NA', '?') else re.sub(r'\s+', ' ', v).strip() for k, v in r.items()}
        if g['METHOD'] == 'TL': tl += 1; continue
        name = g['SITE'] or '?'
        if first_part(name) != name: name = re.sub(r',\s*([^,]+)$', r' (\1)', name)     # a comma would end the site's name
        lat, lon = (float(g['LAT']), float(g['LONG'])) if g['LAT'] and g['LONG'] else (None, None)
        c = g['CLASS'].replace('IIB', 'IIb'); text = CLASS.get(c, '')
        core = 'pollencore' in (g['FEATURE'] + g['FEATURE_DESC']).lower()
        note = [('⚠ ' if text.startswith('⚠') else '') + f'{LABEL} {c}: ' + text.lstrip('⚠ ') if text else '', g['REMARK']]
        finds = [g['PHASE']] + [f'{k}: {g[h]}' for k, h in (('камень', 'LITHICS'), ('керамика', 'POTTERY'), ('железо', 'IRON')) if g[h]]
        rows.append(dict(site=name, detail=' '.join(x for x in (g['FEATURE_DESC'], g['FEATURE'], g['DEPTH'] and g['DEPTH'] + ' m') if x),
                         district=(f'({lat:.3f} / {lon:.3f}), ' if lat is not None else '') + COUNTRY[g['COUNTRY']], lab=g['LABNR'], age=number(g['C14AGE']), err=number(g['C14STD']),
                         material=g['MATERIAL'].replace('_', ' '), culture='; '.join(x for x in finds if x), note='; '.join(x for x in note if x),
                         source=g['SOURCE'] or 'ссылки нет', lat=lat, lon=lon, skip='природная проба' if c == 'IIb' or core else ''))
print(f'строк в базе: {len(rows) + tl}; TL — {tl}, не взяты')
rep = sys.argv[sys.argv.index('--report') + 1] if '--report' in sys.argv else None
write_local(LABEL, rows, f'{LABEL}, версия {info["Версия"]}', rep, hints=True)
