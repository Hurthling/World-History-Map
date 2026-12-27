# Rebuild lasoles.csv.gz from the Czech radiocarbon database LASOLES (item С-46, 27.12.2026).
#   Source: Tkáč P., Kolář J. 2021, Journal of Open Archaeology Data, doi:10.5334/joad.85;
#   data on Zenodo, doi:10.5281/zenodo.5728242, file LASOLES_14C_database.csv, CC BY 4.0.
#   Run from the project root:
#   python3 tools/c14-data/import-lasoles.py Sources/Databases/LASOLES_14C_database.csv
# Keeps the columns the date scripts need. Repeats of p3k14c are NOT dropped here:
# tools/c14-load.mjs does it at reading (as with the Chinese databank).
# Site name: «parish, local part, site» (a piece already said is not repeated).
# «unpublished» in a cell = no value. Problem: the authors' own remark on a doubtful date.
import csv, gzip, io, os, re, sys
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lasoles.csv.gz')
COLS = ['ID', 'LabID', 'Age', 'Error', 'Material', 'Species', 'Lat', 'Long', 'LocAccuracy', 'SiteID', 'SiteName',
        'District', 'Context', 'Culture', 'CultureCode', 'Problem', 'Reference', 'Source']

def clean(v):
    v = re.sub(r'\s+', ' ', (v or '').replace('\xa0', ' ')).strip()
    return '' if v.lower() in ('unpublished', 'not measurable') else v

def site_name(*parts):
    out = []
    for p in parts:
        if len(p) > 1 and not re.fullmatch('[IVX]+', p) and not any(p.lower() in q.lower() for q in out): out.append(p)   # «IV» alone is no name
    return ', '.join(out)

rows, skipped = [], 0
for r in csv.DictReader(open(sys.argv[1], encoding='utf-8-sig'), delimiter=';'):
    r = {k: clean(v) for k, v in r.items()}
    if not (r['Age14C'].isdigit() and r['SD14C'].isdigit() and int(r['Age14C']) > 0 and int(r['SD14C']) > 0):
        skipped += 1; continue
    problem = (r['Description_of_dating_error'] or 'marked as problematic') if r['Dating_error'] == 'y' else ''
    rows.append([r['ID_Date'], r['Lab_code'], r['Age14C'], r['SD14C'], r['Sample_material'], r['Sample_species'],
                 r['Latitude_WGS84'], r['Longitude_WGS84'], r['Localisation_accuracy'], r['Site_ID'],
                 site_name(r['Civil_parish'], r['Local_part'], r['Site_name']), r['District'], r['Context_name'],
                 r['Context_dating'], r['Contex_dating_AMCR'], problem, r['Primary_Source'], r['Secondary_Source']])
buf = io.StringIO(newline='')
w = csv.writer(buf, lineterminator='\n'); w.writerow(COLS); w.writerows(rows)
with open(OUT, 'wb') as f:      # mtime=0: the same input gives the same file
    with gzip.GzipFile(filename='', mode='wb', fileobj=f, compresslevel=9, mtime=0) as z: z.write(buf.getvalue().encode('utf-8'))
print(len(rows), 'dates written;', skipped, 'rows without 14C age / error skipped')
