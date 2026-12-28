# Rebuild arch14cz.csv.gz from the Czech radiocarbon database Arch14CZ (item С-47, 28.12.2026).
#   Source: Vondrovský V., Demján P., Dreslerová D. 2023, Arch14CZ — Czech Archaeological Radiocarbon
#   Database, https://arch14.aiscr.cz (paper: doi:10.35686/AR.2023.6), CC BY 4.0.
#   The table — https://arch14.aiscr.cz/export.php?excel (downloaded in a browser).
#   Run from the project root (--dry: only the report, nothing is written):
#   python3 tools/c14-data/import-arch14cz.py Sources/Databases/arch14cz.xlsx [--dry]
# When arch14cz.csv.gz is already there, the script also lists what the new table adds, changes and
# drops, by the base's permanent number «Arch14CZ ID».
# Keeps the columns the date scripts need. Repeats of p3k14c are NOT dropped here:
# tools/c14-load.mjs does it at reading (as with the Chinese databank).
# Lab number: «CRL-18_092» = «CRL-18092» (the underscore after the year is dropped, a second one stays);
#   «unpublished» in any form («Poz-unpublished_1», «unpublished-1272») = no number.
# Site name: «cadastre, site» (the site alone when the cadastre is already in its name).
# Problem: the authors' «Reliability» when it is not «no problems declared», with their note.
# Source: where the authors took the record from (C14.sk, LASOLES …), the first line of their cell.
# The base's own calibrated ranges are not taken: the 14C age is calibrated by our scripts.
import csv, gzip, io, os, re, sys
import openpyxl
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'arch14cz.csv.gz')
COLS = ['ID', 'LabID', 'Age', 'Error', 'Material', 'Species', 'Lat', 'Long', 'SiteName', 'District', 'Context',
        'Culture', 'Problem', 'Reference', 'Source']
args = [a for a in sys.argv[1:] if not a.startswith('--')]
if len(args) != 1: sys.exit('usage: python3 tools/c14-data/import-arch14cz.py Sources/Databases/arch14cz.xlsx [--dry]')

def clean(v):
    v = re.sub(r'\s+', ' ', str(v if v is not None else '').replace('\xa0', ' ').replace('\xad', '-')).strip()
    return '' if v.lower() == 'unpublished' else v
def number(v):
    try: n = round(float(v))
    except (TypeError, ValueError): return 0
    return n if n > 0 else 0
def lab(v):
    v = clean(v)
    return '' if re.search('unpublished', v, re.I) else re.sub(r'(?<=\d)_(?=\d)', '', v, count=1)
def coords(v):
    m = re.fullmatch(r'\s*(-?[\d.]+)\s*N\s*,\s*(-?[\d.]+)\s*E\s*', str(v or '').replace('\xa0', ' '))
    return (m[1], m[2]) if m else None

table = openpyxl.load_workbook(args[0], read_only=True).active.iter_rows(values_only=True)
H = list(next(table))
need = ['Arch14CZ ID', 'Lab Code', '14C Activity', '14C Uncertainty', 'Reliability', 'Reliability Notes', 'District', 'Cadastre',
        'Site', 'Coordinates', 'Feature', 'Context Name', 'Published Relative Dating', 'Material', 'Material Notes', 'Source']
absent = [c for c in need if c not in H]
if absent: sys.exit('STOP: the table has no column ' + ', '.join(absent) + ' — nothing written')
rows, skipped = [], []
for t in table:
    r = dict(zip(H, t))
    if not r['Arch14CZ ID']: continue
    age, err, at = number(r['14C Activity']), number(r['14C Uncertainty']), coords(r['Coordinates'])
    if not (age and err and at):
        skipped.append(f"{clean(r['Lab Code'])} ({clean(r['Site'])}): " + ('no coordinates' if age and err else 'no error' if age else 'no age')); continue
    cadastre, site = clean(r['Cadastre']), clean(r['Site'])
    context = clean(r['Context Name'])          # «Bylany, feature 378» — the site is already in the name
    if context.lower().startswith(site.lower()): context = context[len(site):].lstrip(' ,')
    context = ', '.join(x for x in (clean(r['Feature']), '' if context == 'unspecified' else context) if x)
    ok = clean(r['Reliability']) in ('', 'no problems declared')
    problem = '' if ok else ': '.join(x for x in (clean(r['Reliability']), clean(r['Reliability Notes'])) if x)
    first, _, ref = str(r['Source'] or '').partition('\n')
    rows.append([clean(r['Arch14CZ ID']), lab(r['Lab Code']), str(age), str(err), clean(r['Material']), clean(r['Material Notes']), at[0], at[1],
                 site if cadastre.lower() in site.lower() else cadastre + ', ' + site, clean(r['District']), context,
                 clean(r['Published Relative Dating']), problem, clean(ref) or clean(first), clean(first) if ref else ''])
ids = [r[0] for r in rows]
if len(set(ids)) != len(ids): sys.exit('STOP: «Arch14CZ ID» repeats — nothing written')

# ---------- what has changed since the last import ----------
if os.path.exists(OUT):
    old = {r['ID']: r for r in csv.DictReader(gzip.open(OUT, 'rt', encoding='utf-8'))}
    new = {r[0]: dict(zip(COLS, r)) for r in rows}
    show = lambda r: f"{r['LabID'] or 'no number'}: {r['Age']} ± {r['Error']}, {r['SiteName']}"
    add, gone = [i for i in new if i not in old], [i for i in old if i not in new]
    diff = [(i, [c for c in COLS if old[i].get(c, '') != new[i][c]]) for i in new if i in old]
    diff = [(i, c) for i, c in diff if c]
    print(f'against the present file: added {len(add)}, changed {len(diff)}, dropped {len(gone)}')
    for i in add: print('  + ' + i + ' ' + show(new[i]))
    for i, c in diff: print('  ~ ' + i + ' ' + show(new[i]) + ' · ' + '; '.join(f'{x}: «{old[i].get(x, "")}» → «{new[i][x]}»' for x in c))
    for i in gone: print('  - ' + i + ' ' + show(old[i]))

print(len(rows), 'dates;', sum(not r[1] for r in rows), 'without a lab number;', sum(bool(r[12]) for r in rows), 'with the authors\' doubt;', len(skipped), 'rows skipped:')
for s in skipped: print('  ' + s)
if '--dry' in sys.argv: sys.exit('dry run: nothing written')
buf = io.StringIO(newline='')
w = csv.writer(buf, lineterminator='\n'); w.writerow(COLS); w.writerows(rows)
with open(OUT, 'wb') as f:      # mtime=0: the same input gives the same file
    with gzip.GzipFile(filename='', mode='wb', fileobj=f, compresslevel=9, mtime=0) as z: z.write(buf.getvalue().encode('utf-8'))
print('written: tools/c14-data/arch14cz.csv.gz')
