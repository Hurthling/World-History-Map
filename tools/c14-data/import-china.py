# Rebuild china.csv.gz from the Chinese radiocarbon databank (item С-24, 09.12.2026).
#   Source: "Chronology of early China: A radiocarbon databank for Chinese archaeology",
#   Scientific Data 12:1665 (2025), doi:10.1038/s41597-025-05956-z; data on Zenodo,
#   doi:10.5281/zenodo.17107786, record v4 (13.09.2025), file "... v2023.4.xlsx", CC BY 4.0.
#   pip install openpyxl
#   python import-china.py "Sources/Databases/Radiocarbon databank for Chinese archaeology v2023.4.xlsx"
# Keeps the columns the date scripts need (5 regional sheets; the DOI of the original
# publication is looked up in the "Data Source" sheet). The databank's own calibrated
# ranges (cal BP) are kept for checking only: tools/c14-load.mjs calibrates the 14C age itself.
import sys, re, csv, gzip, openpyxl

def val(v):
    """Cell value; a few coordinates are formulas like '=75+27/60+45.41/3600'."""
    if isinstance(v, str):
        s = v.strip().replace('\xa0', ' ')
        if s.startswith('=') and re.fullmatch(r'=[\d.+\-*/ ()]+', s):
            return eval(s[1:])          # digits and + - * / only (checked above)
        return '' if s in ('-', '—') else s
    return '' if v is None else v

wb = openpyxl.load_workbook(sys.argv[1], read_only=True)
doi = {}
for i, r in enumerate(wb['Data Source'].iter_rows(values_only=True)):
    if i and r[0]:
        doi[re.sub(r'\s+', ' ', str(r[0]).replace('\xa0', ' ')).strip()] = val(r[3])
OUT = ['Sheet', 'SiteName', 'Byname', 'ChineseName', 'Province', 'County', 'Lat', 'Long', 'Material', 'Species',
       'LabID', 'Technique', 'Context', 'Age', 'Error', 'd13C', 'Era', 'Culture', 'CalFrom', 'CalTo',
       'OrigPub', 'OrigDOI', 'RecordSource']
rows, skipped = [], 0
for ws in wb.worksheets[:5]:
    it = ws.iter_rows(values_only=True); next(it); H = [str(h or '').strip() for h in next(it)]
    c = {h: i for i, h in enumerate(H)}
    for r in it:
        if not any(x not in (None, '') for x in r): continue
        g = lambda h: val(r[c[h]])
        age, err, lat, lon = g('14C age (BP)'), g('Uncertainty (yr)'), g('Latitude (°N)'), g('Longitude (°E)')
        if not all(isinstance(x, (int, float)) for x in (age, err, lat, lon)) or age <= 0 or err <= 0:
            skipped += 1; continue
        pub = re.sub(r'\s+', ' ', str(g('Original Publication'))).strip()
        rows.append([ws.title, g('Site Name'), g('Byname'), g('Chinese Name'), g('Province'), g('County'),
                     round(lat, 6), round(lon, 6), str(g('Dating Material')).strip(), g('Species/Description'),
                     g('Lab Code'), g('Technique'), g('Archaeological Context'), age, err, g('δ13C (‰)'), g('Era'),
                     str(g('Cultural Association')).strip(), g('95.4% from (cal BP)'), g('95.4% to (cal BP)'),
                     pub, doi.get(pub, ''), g('Record Source')])
with gzip.open('china.csv.gz', 'wt', encoding='utf-8', newline='', compresslevel=9) as f:
    w = csv.writer(f); w.writerow(OUT); w.writerows(rows)
print(len(rows), 'dates written;', skipped, 'rows without 14C age / error / coordinates skipped')
