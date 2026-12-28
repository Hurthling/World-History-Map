# =============================================================================
# local_common.py — what the import scripts of LOCAL bases share (item С-45).
# A local base = radiocarbon dates without an open licence: they stay on the
# owner's computer (Sources/Databases/local/, not in git, not on GitHub); the list
# of the bases — local-bases.tsv next to this file.
#
# A new base = import-<name>.py (its table -> rows, see write_local) + a line in
# local-bases.tsv; tools/c14-load.mjs does not change.
#
# write_local(label, rows): keeps only the dates p3k14c, NERD, the Chinese
# databank and Arch14CZ do not have, calibrates them (IntCal20, tools/c14.mjs --test) and writes
# the file named in local-bases.tsv with the columns of corrections/source-dates.tsv.
#   rows: dicts with site, detail (level, context), district («…, Country» — the
#   country last), lab, age, err, material, culture, note, source; optional lat, lon.
# What is dropped:
#   - no age or error; the same number and age twice in the base itself;
#   - the same lab number (opis_common.lab_keys) with the same age ± 1 in an open base;
#   - no common number: ONE date of an open base with the same age ± 1 and error ± 1 at
#     the same place (≤ 30 km, or a similar site name), whose own number the local base
#     does not have — and one of the two has no number, or the numbers are alike
#     (GrA-30500 / GrN-30500, DEM-150-160 / DEM-160), or the values are not round
#     (6963 ± 43). Otherwise the date stays with «возможно, та же дата: …» in «В базе».
# The same number with another age stays («расхождение с базой»), c14-load.mjs shows ⚠.
# The inventory is checked by c14-load.mjs, at every reading (it grows).
# =============================================================================
import collections, concurrent.futures, csv, difflib, gzip, json, math, os, re, subprocess, sys, unicodedata
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from opis_common import ROOT, lab_keys, local_bases, site_coords, windows_of, CYR

COLUMNS = open(os.path.join(ROOT, 'corrections', 'source-dates.tsv'), encoding='utf-8-sig').readline().rstrip('\r\n').split('\t')
GENERIC = set('cave tell hoyuk huyuk tepe magoula magula pestera peshtera grad gradina ostrov ostrovul site north south east west cemetery'.split())
def words(s):
    s = ''.join(CYR.get(c, c) for c in (s or '').upper()).lower().replace('ı', 'i')
    s = ''.join(c for c in unicodedata.normalize('NFKD', s) if not unicodedata.combining(c))
    return [w for w in re.findall('[a-z]{4,}', s) if w not in GENERIC]
def alike(a, b): return any(difflib.SequenceMatcher(None, u, v).ratio() >= 0.75 for u in words(a) for v in words(b))
def km(a, b, c, d):
    r = math.pi / 180
    return 12742 * math.asin(math.sqrt(math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2))
def numbers_alike(a, b):
    """The digits of two lab numbers: one contains the other, or one digit differs, or two are swapped."""
    x, y = re.findall(r'\d+', a), re.findall(r'\d+', b)
    if not x or not y: return False
    if set(x) <= set(y) or set(y) <= set(x) or ''.join(x) == ''.join(y): return True
    x, y = x[-1], y[-1]
    return len(x) == len(y) >= 4 and (sum(p != q for p, q in zip(x, y)) == 1 or sorted(x) == sorted(y) and sum(p != q for p, q in zip(x, y)) == 2)

def open_bases():
    out = []
    for f, labs, a, e, la, lo, n, o in (('p3k14c.csv.gz', ('LabID',), 'Age', 'Error', 'Lat', 'Long', 'SiteName', 'p3k14c'),
                                        ('nerd.csv.gz', ('LabID', 'OthLabID'), 'CRA', 'Error', 'Latitude', 'Longitude', 'SiteName', 'NERD'),
                                        ('china.csv.gz', ('LabID',), 'Age', 'Error', 'Lat', 'Long', 'SiteName', 'China'),
                                        ('arch14cz.csv.gz', ('LabID',), 'Age', 'Error', 'Lat', 'Long', 'SiteName', 'Arch14CZ')):
        for r in csv.DictReader(gzip.open(os.path.join(HERE, f), 'rt', encoding='utf-8')):
            try: d = dict(age=float(r[a]), err=float(r[e]), lat=float(r[la]), lon=float(r[lo]), site=r[n], base=o)
            except ValueError: continue
            d['labs'] = [r[l] for l in labs if r[l]]
            d['keys'] = [k for l in d['labs'] for k in lab_keys(l)]
            out.append(d)
    return out

# ---------- calibration: the same cache as tools/opis-add.py ----------
CAL_F = os.path.join(ROOT, 'tools/.cache/cal.json')
def calibrate(pairs):
    """{(age, err): (old, young, median)} in calendar years, BC negative."""
    stamp = [round(os.stat(os.path.join(ROOT, p)).st_mtime) for p in ('tools/c14.mjs', 'tools/c14-data/intcal20.14c', 'tools/c14-data/shcal20.14c')]
    try: cal = json.load(open(CAL_F, encoding='utf-8'))
    except (OSError, ValueError): cal = {}
    if cal.get('stamp') != stamp: cal = {'stamp': stamp}
    def one(p):
        t = subprocess.run(['node', os.path.join(ROOT, 'tools/c14.mjs'), '--test', f'{p[0]},{p[1]}'], capture_output=True, text=True, encoding='utf-8').stdout
        m = re.search(r'95 %: (.+?); медиана (\d+)', t)
        if not m: return '', '', ''
        v = [int(x) for x in re.findall(r'\d+', m.group(1))]
        a, b = 1950 - max(v), 1950 - min(v)
        return f'{a} … {b}', str(1950 - int(m.group(2))), ', '.join(map(str, windows_of(a, b)))
    todo = [p for p in sorted(set(pairs)) if f'{p[0]},{p[1]},N' not in cal]
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        for p, v in zip(todo, ex.map(one, todo)): cal[f'{p[0]},{p[1]},N'] = v
    os.makedirs(os.path.dirname(CAL_F), exist_ok=True)
    json.dump(cal, open(CAL_F, 'w', encoding='utf-8'))
    return {p: cal[f'{p[0]},{p[1]},N'] for p in set(pairs)}

def write_local(label, rows, stamp, report=None):
    path = {l: f for l, f, _ in local_bases()}[label]      # the file named in local-bases.tsv
    clean = lambda s: re.sub(r'\s+', ' ', str(s if s is not None else '').replace('\u00a0', ' ')).strip()
    places, stat, log = site_coords(label), collections.Counter(), []
    base = open_bases()
    byLab, byAge = collections.defaultdict(list), collections.defaultdict(list)
    for b in base:
        for k in b['keys']: byLab[k].append(b)
        byAge[round(b['age'])].append(b)
    own = {k for r in rows for k in lab_keys(clean(r['lab']))}
    seen, keep = set(), []
    for r in rows:
        r = {k: (clean(v) if k not in ('age', 'err', 'lat', 'lon') else v) for k, v in r.items()}
        if not r['age'] or not r['err']: stat['без возраста'] += 1; continue
        keys = lab_keys(r['lab'])
        if keys and (keys[0], r['age']) in seen: stat['повтор внутри базы'] += 1; continue
        if keys: seen.add((keys[0], r['age']))
        at = places.get(r['site']) or ((r['lat'], r['lon']) if r.get('lat') else None)
        near = lambda b: alike(b['site'], r['site']) or (at and km(*at, b['lat'], b['lon']) <= 30)
        what = lambda b: f'{b["base"]} {b["labs"][0] if b["labs"] else "без номера"} {b["age"]:.0f} ± {b["err"]:.0f} ({b["site"]})'
        hits = [b for k in keys for b in byLab.get(k, [])]
        if any(abs(b['age'] - r['age']) <= 1 for b in hits): stat['есть в открытых базах (номер)'] += 1; continue
        r['base'] = 'нет'
        if hits:
            r['base'] = 'расхождение с базой: ' + '; '.join(dict.fromkeys(map(what, hits))); stat['номер тот же, возраст другой'] += 1
            log.append(('номер тот же, возраст другой', r, r['base']))
        else:
            cand = [b for a in (-1, 0, 1) for b in byAge.get(r['age'] + a, []) if abs(b['age'] - r['age']) <= 1 and abs(b['err'] - r['err']) <= 1
                    and near(b) and not own & set(b['keys'])]
            odd = r['age'] % 10 and r['err'] % 5
            nums = {tuple(b['keys'][:1]) for b in cand if b['keys']}
            if cand and (not keys or len(nums) <= 1 and (not nums or odd or any(numbers_alike(r['lab'], l) for b in cand for l in b['labs']))):
                stat['есть в открытых базах (возраст ± погрешность и место)'] += 1; log.append(('слито по возрасту', r, '; '.join(dict.fromkeys(map(what, cand))))); continue
            if cand:
                r['base'] = 'возможно, та же дата: ' + '; '.join(dict.fromkeys(map(what, cand[:3]))) + ' — не слито'; stat['возможно, та же дата — не слито'] += 1
                log.append(('не слито', r, r['base']))
        if r['age'] > 50000: r['note'] = '; '.join(x for x in ('не в проверки: возраст вне калибровочной кривой, похоже на опечатку', r['note']) if x); stat['вне кривой'] += 1
        keep.append(r)
    cal = calibrate([(r['age'], r['err']) for r in keep if r['age'] <= 50000])
    lines = ['\t'.join(COLUMNS)]
    for r in keep:
        c = cal.get((r['age'], r['err']), ('', '', ''))
        v = {'Источник': r['source'], 'Стоянка, слой': r['site'] + (', ' + r['detail'] if r['detail'] else ''), 'Район': r['district'],
             'Дата как в источнике': f'{r["age"]} ± {r["err"]}', 'Лаб. номер': r['lab'], 'Материал': r['material'], 'Калиброванная, до н. э.': c[0], 'Медиана': c[1],
             'Окна карт': c[2], 'Культура': r['culture'], 'Оценка': r['note'], 'В базе': r['base'], 'Записано': stamp}
        lines.append('\t'.join(v.get(h, '') for h in COLUMNS))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w', encoding='utf-8', newline='').write('\n'.join(lines) + '\n')
    for k, v in stat.items(): print(f'{k}: {v}')
    sites = {r['site'] for r in keep}
    print(f'записано: {len(keep)} дат, {len(sites)} стоянок (с координатами: {len(sites & set(places))}) → {os.path.relpath(path, ROOT)}')
    if report:
        with open(report, 'w', encoding='utf-8') as f:
            for kind, r, t in log: f.write(f'{kind}\t{r["site"]}\t{r["lab"]}\t{r["age"]} ± {r["err"]}\t{t}\n')
    return keep
