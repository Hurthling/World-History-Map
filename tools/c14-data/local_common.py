# =============================================================================
# local_common.py — what the import scripts of the LISTED bases share (items С-45, С-49, С-50).
# The list — local-bases.tsv next to this file. Two kinds, by its column «Открытая»:
#   нет — a local base, without an open licence: its dates stay on the owner's computer
#         (Sources/Databases/local/, not in git, not on GitHub);
#   да  — an open one (MedAfriCarbon): its file is here, in tools/c14-data/, on GitHub too.
#
# A new base = import-<name>.py (its table -> rows, see write_local) + a line in
# local-bases.tsv; tools/c14-load.mjs does not change.
#
# write_local(label, rows): keeps only the dates p3k14c, NERD, the Chinese
# databank and Arch14CZ do not have, calibrates them (IntCal20, south of the equator
# SHCal20; tools/c14.mjs --test) and writes
# the file named in local-bases.tsv with the columns of corrections/source-dates.tsv.
#   rows: dicts with site, detail (level, context), district («…, Country» — the
#   country last), lab, age, err, material, culture, note, source; optional lat, lon;
#   place_note — a remark on the base's own point (new dates only); skip — why the date
#   must stay out of the checks (a natural sample): «не в проверки: …» in «Оценка».
# write_local(…, hints=True): a date the open bases have is written too, as «= база: <base>
#   <lab number>» in «В базе», when this base tells its culture or a remark: c14-load.mjs does
#   not count it, it shows the culture and the remark at the date that is there already.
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
    """{(age, err, "N" or "S"): (old … young, median, windows)} in calendar years, BC negative."""
    stamp = [round(os.stat(os.path.join(ROOT, p)).st_mtime) for p in ('tools/c14.mjs', 'tools/c14-data/intcal20.14c', 'tools/c14-data/shcal20.14c')]
    try: cal = json.load(open(CAL_F, encoding='utf-8'))
    except (OSError, ValueError): cal = {}
    if cal.get('stamp') != stamp: cal = {'stamp': stamp}
    def one(p):
        t = subprocess.run(['node', os.path.join(ROOT, 'tools/c14.mjs'), '--test', f'{p[0]},{p[1]}' + (',S' if p[2] == 'S' else '')], capture_output=True, text=True, encoding='utf-8').stdout
        m = re.search(r'95 %: (.+?); медиана (\d+)', t)
        if not m: return '', '', ''
        v = [int(x) for x in re.findall(r'\d+', m.group(1))]
        a, b = 1950 - max(v), 1950 - min(v)
        return f'{a} … {b}', str(1950 - int(m.group(2))), ', '.join(map(str, windows_of(a, b)))
    todo = [p for p in sorted(set(pairs)) if ','.join(map(str, p)) not in cal]
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        for p, v in zip(todo, ex.map(one, todo)): cal[','.join(map(str, p))] = v
    os.makedirs(os.path.dirname(CAL_F), exist_ok=True)
    json.dump(cal, open(CAL_F, 'w', encoding='utf-8'))
    return {p: cal[','.join(map(str, p))] for p in set(pairs)}

def write_local(label, rows, stamp, report=None, hints=False):
    path = {l: f for l, f, _ in local_bases()}[label]      # the file named in local-bases.tsv
    clean = lambda s: re.sub(r'\s+', ' ', str(s if s is not None else '').replace('\u00a0', ' ')).strip()
    places, stat, log = site_coords(label), collections.Counter(), []
    base = open_bases()
    byLab, byAge = collections.defaultdict(list), collections.defaultdict(list)
    for b in base:
        for k in b['keys']: byLab[k].append(b)
        byAge[round(b['age'])].append(b)
    own = {k for r in rows for k in lab_keys(clean(r['lab']))}
    if hints: own |= {re.sub('-[A-Z]$', '', k) for k in own}      # the base's «OxA-15980c» is OxA-15980 of p3k14c, not a twin for another number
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
        def known(b):      # an open base has the date: written only for what this base adds to it
            if hints and (r['culture'] or r['note']): r['base'] = f'= база: {b["base"]} {b["labs"][0] if b["labs"] else "без номера"}'; keep.append(r)
        same = [b for b in hits if abs(b['age'] - r['age']) <= 1]
        if same: stat['есть в открытых базах (номер)'] += 1; known(same[0]); continue
        r['base'] = 'нет'
        if hits:
            r['base'] = 'расхождение с базой: ' + '; '.join(dict.fromkeys(map(what, hits))); stat['номер тот же, возраст другой'] += 1
            log.append(('номер тот же, возраст другой', r, r['base']))
        else:
            cand = [b for a in (-1, 0, 1) for b in byAge.get(r['age'] + a, []) if abs(b['age'] - r['age']) <= 1 and abs(b['err'] - r['err']) <= 1
                    and near(b) and not own & set(b['keys'])]
            odd = r['age'] % 10 and r['err'] % 5
            nums = {tuple(b['keys'][:1]) for b in cand if b['keys']}
            close = not hints or any(alike(b['site'], r['site']) or at and km(*at, b['lat'], b['lon']) <= 3 for b in cand)      # no number: the place must be the same (as Arch14CZ)
            if cand and (not keys and close or keys and len(nums) <= 1 and (not nums or odd or any(numbers_alike(r['lab'], l) for b in cand for l in b['labs']))):
                stat['есть в открытых базах (возраст ± погрешность и место)'] += 1; log.append(('слито по возрасту', r, '; '.join(dict.fromkeys(map(what, cand))))); known(cand[0]); continue
            if cand:
                r['base'] = 'возможно, та же дата: ' + '; '.join(dict.fromkeys(map(what, cand[:3]))) + ' — не слито'; stat['возможно, та же дата — не слито'] += 1
                log.append(('не слито', r, r['base']))
        r['note'] = '; '.join(x for x in ('не в проверки: ' + r['skip'] if r.get('skip') else '', r['note'], r.get('place_note')) if x)
        if r.get('skip'): stat['не в проверки'] += 1
        if r['age'] > 50000: r['note'] = '; '.join(x for x in ('не в проверки: возраст вне калибровочной кривой, похоже на опечатку', r['note']) if x); stat['вне кривой'] += 1
        keep.append(r)
    south = lambda r: 'S' if (places.get(r['site']) or (r.get('lat') or 0,))[0] < 0 else 'N'
    new = [r for r in keep if not r['base'].startswith('= база')]
    cal = calibrate([(r['age'], r['err'], south(r)) for r in new if r['age'] <= 50000])
    lines = ['\t'.join(COLUMNS)]
    for r in keep:
        c = ('', '', '') if r['base'].startswith('= база') else cal.get((r['age'], r['err'], south(r)), ('', '', ''))
        v = {'Источник': r['source'], 'Стоянка, слой': r['site'] + (', ' + r['detail'] if r['detail'] else ''), 'Район': r['district'],
             'Дата как в источнике': f'{r["age"]} ± {r["err"]}', 'Лаб. номер': r['lab'], 'Материал': r['material'], 'Калиброванная, до н. э.': c[0], 'Медиана': c[1],
             'Окна карт': c[2], 'Культура': r['culture'], 'Оценка': r['note'], 'В базе': r['base'], 'Записано': stamp}
        lines.append('\t'.join(v.get(h, '') for h in COLUMNS))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'w', encoding='utf-8', newline='').write('\n'.join(lines) + '\n')
    for k, v in stat.items(): print(f'{k}: {v}')
    sites = {r['site'] for r in new}
    print(f'записано: {len(new)} дат, {len(sites)} стоянок (с координатами: {len({r["site"] for r in new if r["site"] in places or r.get("lat") is not None})}) → {os.path.relpath(path, ROOT)}'
          + (f'; культура и замечания к датам открытых баз: {len(keep) - len(new)}' if hints else ''))
    if report:
        with open(report, 'w', encoding='utf-8') as f:
            for kind, r, t in log: f.write(f'{kind}\t{r["site"]}\t{r["lab"]}\t{r["age"]} ± {r["err"]}\t{t}\n')
    return keep
