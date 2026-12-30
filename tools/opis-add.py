# =============================================================================
# opis-add.py — append dates read in a chat to the date inventory
# (corrections/source-dates.tsv), checking each one against p3k14c and NERD
# (tools/c14-data/nerd.csv.gz, item С-21: a NERD date counts only when p3k14c has
# no such lab number; the verdict then says «[NERD]») by lab number.
# Item С-10 (owner 24.11.2026, variant a): new rows; old rows are not touched —
# except one case (item С-30 п. 5, owner 16.12.2026): THE SAME DATE FROM A SECOND
# PUBLICATION gets no new row, it is added to the old one:
#   - the same lab number in the inventory — by itself: empty cells of the old row are
#     filled (district, material, culture, calibration …), «Оценка» gets «также:
#     <source>» (with the source's own number when the date differs, and its own remark),
#     «Записано» — «· дописано <stamp>». What is filled is never overwritten; cells that
#     differ are listed. The same source again — nothing to add, the row is skipped;
#   - no lab number on one of the two sides, but the same age ± error (or the same ready
#     calibrated range) and the same place (≤ 30 km or a similar name; not asked when the
#     age and the error are both not round, «6797 ± 71») — only shown:
#     «похоже на строку N». Opus decides in the input column «Строка»: N — add to line N
#     of source-dates.tsv, «новая» — a new row. Undecided rows stop the writing.
#   Before old rows are changed, the inventory is copied to tools/.cache/source-dates.bak.tsv.
# Place (item С-22, owner 08.12): give «Район» with «(lat / lon)» when the source
# or a quick web search gives it — inventory dates with coordinates take part in
# the gap check and the reverse check (tools/c14.mjs, tools/zone-dates.mjs).
#
# Usage:
#   python3 tools/opis-add.py <input.tsv> "<stamp>" [--dry] [--force]
#     <input.tsv>  UTF-8, tab-separated, header row with these columns
#                  (order free; extra columns ignored):
#                    Источник, Стоянка, Дата, Лаб. номер, Культура, Оценка, Учтено
#                  optional: Район, Материал, Кривая (N / S / нет), Калиброванная,
#                  В базе, Строка (N / новая — see above)
#                  «Калиброванная» (item С-28 п. 1(а), owner 14.12.2026): a ready
#                  calibrated range from the source — written as given, NOT
#                  calibrated again: BC («-5550 … -5050», «5740–5460 cal BC»,
#                  «… до н. э.») as it is, cal BP («6800–6700 кал. л. н.», «7830–7685
#                  cal BP») turned into BC (1950 − x); written in the inventory's form
#                  «-A … -B» (a note in brackets after the range is kept); the median
#                  is the author's one when it stands in brackets between the ends
#                  («6340 (6030) 5730 до н. э.»), else the middle of the range; the
#                  map windows as usual. A range the
#                  script cannot read is written as given and listed at the end.
#                  Half-life 5730 (item С-28 п. 1(б)): «Дата» like «6045 ± 90 (5730)»
#                  or «… период 5730» — age and error are divided by 1.03 before
#                  calibration; «Дата» is written as «5870 ± 90 (в источнике 6045 ± 90,
#                  период 5730)». Against the base: the base has the 5568 value (± 10
#                  years — labs round to tens) — «= база», its numbers are used; the
#                  base has the source's 5730 number (± 1) — «= база — период 5730»
#                  (the base keeps the 5730 value; calibrated is the 5568 one).
#                  A «Дата» already in that form («… (в источнике …, период 5730)») is
#                  taken as it is (the first number is the 5568 one).
#                  («В базе» may carry a verdict made by Claude by the rule of
#                  item С-14: «ошибка базы: …» replaces the automatic
#                  «расхождение с базой», «место неточно: …» is added to it;
#                  «= база — <reason>» (item С-27, 14.12.2026: not a discrepancy,
#                  the reason is known — δ13C normalisation, calibrated vs not,
#                  rounding) replaces the automatic «расхождение с базой»; the
#                  base's value is kept in brackets: «= база — … (база A ± E)»)
#     <stamp>      text for the column «Записано», e.g. "25.11 (чат 7)"
#     --dry        show what would be written, write nothing. Short form (item
#                  С-25 п. 2, owner 12.12.2026): each source once («И1 = …»); rows
#                  grouped by site — a line «стоянка · район · культура · И1»,
#                  then «№. дата | номер | калибровка (медиана; окна) | В базе |
#                  учтено» per date. Shown in FULL: rows without coordinates (none
#                  in «Район» and none from the base; the rule of tools/c14-load.mjs)
#                  — материал and оценка at each date; rows with a discrepancy with
#                  the base, «ошибка базы» or «место неточно» — also «В базе» as
#                  written (and материал, оценка). Ends
#                  with a summary («итог»).
#     --full       with --dry: the old output — every row exactly as written (tab-separated)
#     --force      write even if rows with this stamp are already in the inventory
#
# For each row with a lab number and an age "A ± E":
#   - the number is in p3k14c and age and error agree (±1): a short row —
#     «В базе» = «= база»; district, material and the curve come from the base
#     (unless given), calibration and map windows by tools/c14.mjs;
#   - the number is in p3k14c, but the age or error differ: a full row —
#     «В базе» = «расхождение с базой: база A ± E (site; reference) [ссылка
#     базы — …]», calibrated as in the source. The hint compares the base's
#     reference with our source (first author and year): «та же, что наш
#     источник» / «другая» / «нет». The script never writes «ошибка базы» by
#     itself: that is Claude's call by the rule (docs/procedures/ref-dates.md
#     п. 20, item С-14), given in the input column «В базе». The row is listed at the end —
#     put it into the chat write-up (into the item, if it bears on one);
#   - the number is not in p3k14c: as before — «В базе» = «нет».
#   - the number already has «ошибка базы» or «место неточно» in the inventory
#     (the register of the base's errors, item С-14): the same note is added
#     and listed at the end.
#   - the number is in a local base (tools/c14-data/local-bases.tsv, item С-45): a hint
#     at the end, «есть в [14SEA]: …». Only a hint: nothing of it is written — the inventory
#     is public. The date itself goes in when it decides an item (ref-dates.md п. 20).
# Rows without a lab number are written as given (Claude checks by hand only
# the dates that decide an item). Curve: «Кривая» if given (нет = do not
# calibrate: marine shell etc.), else SHCal20 south of the equator (base
# latitude), else IntCal20.
# =============================================================================
import csv, difflib, gzip, json, math, os, re, shutil, subprocess, sys, time, collections
sys.dont_write_bytecode = True   # no __pycache__ in the project folder
from opis_common import WINDOWS, coords_of, cal_range, windows_of, lab_keys, local_bases, read_tsv, lab_norm as norm   # map windows — one place (item С-30 п. 4)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INV = os.path.join(ROOT, 'corrections', 'source-dates.tsv')

args = [a for a in sys.argv[1:] if not a.startswith('--')]
if len(args) != 2:
    sys.exit(__doc__ or 'usage: python3 tools/opis-add.py <input.tsv> "<stamp>" [--dry] [--force]')
SRC, STAMP = args
DRY, FORCE, FULL = '--dry' in sys.argv, '--force' in sys.argv, '--full' in sys.argv

base = collections.defaultdict(list)
for r in csv.DictReader(gzip.open(os.path.join(ROOT, 'tools/c14-data/p3k14c.csv.gz'), 'rt', encoding='utf-8')):
    try:
        base[norm(r['LabID'])].append(dict(age=float(r['Age']), err=float(r['Error']), lat=float(r['Lat'] or 0), lon=float(r['Long'] or 0),
                                           site=r['SiteName'], ref=r['Reference'], mat=r['Material'], country=r['Country'], prov=r['Province']))
    except ValueError:
        pass
# NERD (item С-21): only lab numbers p3k14c does not have
for r in csv.DictReader(gzip.open(os.path.join(ROOT, 'tools/c14-data/nerd.csv.gz'), 'rt', encoding='utf-8')):
    k = norm(r['LabID'])
    if not re.search(r'\d', k) or k in base: continue
    try:
        base.setdefault('N:' + k, []).append(dict(age=float(r['CRA']), err=float(r['Error']), lat=float(r['Latitude']), lon=float(r['Longitude']),
                                           site=r['SiteName'], ref=r['Source'], mat=r['Material'], country=r['Country'], prov='', nerd=True))
    except ValueError:
        pass
for k in [k for k in base if k.startswith('N:')]:
    base.setdefault(k[2:], base.pop(k))

KINDS = ('= база', 'нет', 'ошибка базы:', 'расхождение с базой:', 'место неточно:')
def parts(cell):
    return [p for p in (cell or '').split(' · ') if p]

def ref_hint(src, ref):
    # Is the base's reference our source? First author's surname and year.
    if not ref or ref.strip() in ('', 'NA'): return 'ссылки в базе нет'
    m = re.match(r'\s*([A-Za-zÀ-ž\'\-]+)', src); y = re.search(r'(1[89]\d\d|20\d\d)', src)
    if m and y and m.group(1).lower() in ref.lower() and y.group(1) in ref: return 'ссылка базы — та же, что наш источник'
    return 'ссылка базы — другая'

def age_err(text):
    m = re.search(r'(\d[\d\s  ]*)\s*±\s*(\d+)', text)
    if not m: return None
    return float(re.sub(r'\D', '', m.group(1))), float(m.group(2))

# calibrated dates are kept in tools/.cache/cal.json (item С-32): ≈ 4 dates a second, a table of
# 1300 dates does not fit into one run of 180 s; --dry fills the file, the writing run reads it
CAL_F = os.path.join(ROOT, 'tools/.cache/cal.json')
CAL_STAMP = [round(os.stat(os.path.join(ROOT, p)).st_mtime) for p in ('tools/c14.mjs', 'tools/c14-data/intcal20.14c', 'tools/c14-data/shcal20.14c')]
try: CAL = json.load(open(CAL_F, encoding='utf-8'))
except (OSError, ValueError): CAL = {}
if CAL.get('stamp') != CAL_STAMP: CAL = {'stamp': CAL_STAMP}
T0 = time.time()
def cal_save():
    os.makedirs(os.path.dirname(CAL_F), exist_ok=True)
    json.dump(CAL, open(CAL_F, 'w', encoding='utf-8'))
def calibrate(age, err, south):
    k = f'{age:.0f},{err:.0f},{"S" if south else "N"}'
    if k not in CAL:
        if time.time() - T0 > 140:
            cal_save(); sys.exit(f'калибровка не закончена (готово {len(CAL) - 1}) — запустить ту же команду ещё раз; ничего не записано')
        CAL[k] = calibrate_one(age, err, south)
    return tuple(CAL[k])
def calibrate_one(age, err, south):
    out = subprocess.run(['node', os.path.join(ROOT, 'tools/c14.mjs'), '--test', f'{age:.0f},{err:.0f}' + (',S' if south else '')],
                         capture_output=True, text=True).stdout.strip().split('\n')[-1]
    m = re.search(r'95 %: (.+?); медиана (\d[\d ]*)', out)
    if not m: return '', '', ''
    nums = [int(x.replace(' ', '')) for x in re.findall(r'\d[\d ]*\d|\d', m.group(1))]
    a, b, med = -(max(nums) - 1950), -(min(nums) - 1950), -(int(m.group(2).replace(' ', '')) - 1950)
    wins = ', '.join(map(str, windows_of(a, b)))
    return f'{a} … {b}', str(med), wins

# ---------- item С-28: a ready calibrated range, half-life 5730 ----------
BP_UNIT = re.compile(r'кал\.?\s*(?:л\.\s*н|bp|ap)|cal\.?\s*(?:bp|ap)|\bbp\b|л\.\s*н\.', re.I)
AD_UNIT = re.compile(r'(?<!до )н\.\s*э\.|\bAD\b|\bCE\b|\bn\.\s*Chr', re.I)
NUM = re.compile(r'([-−]?)(\d{1,3}(?:[  ]\d{3})+(?!\d)|\d+)')

def given_cal(text):
    """A ready calibrated range (column «Калиброванная») -> (cell «-A … -B[ note]», median, windows),
    or None when no range can be read. BC as it is, cal BP -> BC (1950 − x), AD positive."""
    t = (text or '').strip()
    if not t: return None
    # «6340 (6030) 5730 до н. э.» — the author's median in brackets between the ends
    mid = re.search(r'(\d)\s*\(\s*(\d[\d  ]*)\s*\)\s*(?=[-−–…]?\s*\d)', t)
    med_given = None
    if mid:
        med_given = int(re.sub(r'\D', '', mid.group(2)))
        t = t[:mid.start()] + mid.group(1) + ' – ' + t[mid.end():]
    main, note =(t.split('(', 1)[0], '(' + t.split('(', 1)[1]) if '(' in t else (t, '')
    nums = []
    for m in NUM.finditer(main):
        v = int(re.sub(r'\D', '', m.group(2)))
        before = main[:m.start()].rstrip()
        # a minus is a sign only when no digit stands right before it («5740-5460» is a range)
        neg = bool(m.group(1)) and not (before and before[-1].isdigit())
        nums.append(-v if neg else v)
    if not nums: return None
    if BP_UNIT.search(main):
        if any(v < 0 for v in nums): return None
        conv = lambda v: 1950 - v
    elif AD_UNIT.search(main) and not re.search(r'до\s*н\.\s*э|BC|BCE|v\.\s*Chr', main, re.I):
        conv = lambda v: v
    else:   # BC: «-5550 … -5050», «5740–5460 cal BC», «… до н. э.»
        conv = lambda v: v if v < 0 else -v
    ys = [conv(v) for v in nums]
    a, b = min(ys), max(ys)
    med = conv(med_given) if med_given is not None and a <= conv(med_given) <= b else round((a + b) / 2)
    wins = ', '.join(map(str, windows_of(a, b)))
    return f'{a} … {b}' + (' ' + note.strip() if note.strip() else ''), str(med), wins

P5730 = re.compile(r'±\s*\d+\s*(?:BP|л\.\s*н\.)?\s*\(\s*5730\s*\)|период\w*\s+(?:полураспада\s+)?5730|half[- ]?life\s+(?:of\s+)?5730|T\s*1/2\s*=?\s*5730', re.I)
def strip5730(text):
    # the source's own text without the half-life mark: «6045 ± 90 (5730)» -> «6045 ± 90»
    t = re.sub(r'\(\s*5730\s*\)|[,;]?\s*\(?\s*(?:период\w*\s+(?:полураспада\s+)?|half[- ]?life\s+(?:of\s+)?|T\s*1/2\s*=?\s*)5730\s*\)?', '', text, flags=re.I)
    return re.sub(r'\s+', ' ', t).strip(' ,;')

inv_text = open(INV, encoding='utf-8-sig').read()
header = inv_text.split('\n')[0].rstrip('\r').split('\t')
H = {h: i for i, h in enumerate(header)}
# Register of the base's errors (item С-14) — the inventory itself: lab number -> notes
KNOWN = collections.defaultdict(dict)
for l in inv_text.split('\n')[1:]:
    f = l.rstrip('\r').split('\t')
    if len(f) <= H['В базе'] or not f[H['Лаб. номер']].strip(): continue
    for p in parts(f[H['В базе']]):
        for k in ('ошибка базы:', 'место неточно:'):
            if p.startswith(k): KNOWN[norm(f[H['Лаб. номер']])].setdefault(k, p)
stamps = {x.removeprefix('дописано ') for l in inv_text.split('\n')[1:] if l.count('\t') >= H['Записано']
          for x in l.rstrip('\r').split('\t')[H['Записано']].split(' · ')}
if STAMP in stamps and not FORCE:
    sys.exit(f'rows with the stamp "{STAMP}" are already in the inventory (use --force to add more)')

rows_in = list(csv.DictReader(open(SRC, encoding='utf-8-sig'), delimiter='\t'))
out, diffs, stat = [], [], collections.Counter()
GIVEN = set()   # row numbers (from 1) with a ready calibrated range (item С-28)
for x in rows_in:
    g = lambda k: (x.get(k) or '').strip()
    row = [''] * len(header)
    row[H['Источник']] = g('Источник'); row[H['Стоянка, слой']] = g('Стоянка'); row[H['Район']] = g('Район')
    row[H['Дата как в источнике']] = g('Дата'); row[H['Лаб. номер']] = g('Лаб. номер'); row[H['Материал']] = g('Материал')
    row[H['Культура']] = g('Культура'); row[H['Оценка']] = g('Оценка'); row[H['Учтено']] = g('Учтено'); row[H['Записано']] = STAMP
    curve = g('Кривая').upper()
    ae = age_err(g('Дата'))
    hits = base.get(norm(g('Лаб. номер')), []) if g('Лаб. номер') else []
    south = None
    # half-life 5730 (item С-28 п. 1(б)): the 5568 age is what gets calibrated and compared
    # already converted («5870 ± 90 (в источнике 6045 ± 90, период 5730)» — by hand or by this script): as it is
    p57 = bool(ae and P5730.search(g('Дата')) and not re.search(r'в источнике[^)]*5730', g('Дата')))
    same57 = []
    if p57:
        src57 = strip5730(g('Дата'))
        conv = (round(ae[0] / 1.03), round(ae[1] / 1.03))
        stat['half-life 5730'] += 1
        same = [b for b in hits if abs(b['age'] - ae[0] / 1.03) <= 10 and ae[1] / 1.03 - 1 <= b['err'] <= ae[1] + 1]
        same57 = [b for b in hits if abs(b['age'] - ae[0]) <= 1 and abs(b['err'] - ae[1]) <= 1]
        ae = (same[0]['age'], same[0]['err']) if same else conv
        row[H['Дата как в источнике']] = f'{ae[0]:.0f} ± {ae[1]:.0f} (в источнике {src57}, период 5730)'
    if not g('Лаб. номер') or not ae:
        row[H['В базе']] = g('В базе'); stat['no lab number or no age'] += 1
    elif not hits:
        row[H['В базе']] = g('В базе') or 'нет'; stat['not in base'] += 1
    elif same57 and not [b for b in hits if abs(b['age'] - ae[0]) <= 1 and abs(b['err'] - ae[1]) <= 1]:
        # the base keeps the source's 5730 number: not a discrepancy, the reason is known
        b = same57[0]; south = b['lat'] < 0
        row[H['В базе']] = '= база — период 5730' + (' [NERD]' if b.get('nerd') else '') + f' (база {b["age"]:.0f} ± {b["err"]:.0f})'
        stat['= base (half-life 5730)'] += 1
        diffs.append(f'  {g("Стоянка")} {g("Лаб. номер")}: источник {g("Дата")} — в базе то же число с периодом 5730 ({b["age"]:.0f} ± {b["err"]:.0f}); калибруется {ae[0]:.0f} ± {ae[1]:.0f}')
        if not row[H['Район']]:
            row[H['Район']] = ', '.join(v for v in (b['prov'], b['country']) if v) + f' ({b["lat"]:.2f} / {b["lon"]:.2f})'
        if not row[H['Материал']]: row[H['Материал']] = b['mat']
    else:
        same = [b for b in hits if abs(b['age'] - ae[0]) <= 1 and abs(b['err'] - ae[1]) <= 1]
        b = (same or hits)[0]
        south = b['lat'] < 0
        if same:
            row[H['В базе']] = '= база' + (' [NERD]' if b.get('nerd') else ''); stat['= base'] += 1
            if not row[H['Район']]:
                row[H['Район']] = ', '.join(v for v in (b['prov'], b['country']) if v) + f' ({b["lat"]:.2f} / {b["lon"]:.2f})'
            if not row[H['Материал']]: row[H['Материал']] = b['mat']
        else:
            eq = [p for p in parts(g('В базе')) if re.match(r'= база\s*[—–-]', p)]
            if eq:
                # Claude's verdict «not a discrepancy, known reason» (item С-14 / С-27)
                row[H['В базе']] = eq[0] + ' (база ' + '; '.join(f'{h["age"]:.0f} ± {h["err"]:.0f}' for h in hits[:3]) + ')'
                stat['= base (known reason)'] += 1
                diffs.append(f'  {g("Стоянка")} {g("Лаб. номер")}: источник {g("Дата")} — принято: {row[H["В базе"]]}')
            else:
                row[H['В базе']] = 'расхождение с базой' + (' [NERD]' if b.get('nerd') else '') + ': база ' + '; '.join(f'{h["age"]:.0f} ± {h["err"]:.0f} ({h["site"]}; {h["ref"]})' for h in hits[:3]) + f' [{ref_hint(g("Источник"), b["ref"])}]'
                stat['discrepancy'] += 1
                diffs.append(f'  {g("Стоянка")} {g("Лаб. номер")}: источник {g("Дата")} — {row[H["В базе"]]}')
    cal_in = g('Калиброванная') or g('Калиброванная, до н. э.')
    if cal_in:
        # a ready calibrated range (item С-28 п. 1(а)): no second calibration
        gc = given_cal(cal_in)
        stat['calibrated range given'] += 1; GIVEN.add(len(out) + 1)
        if gc:
            row[H['Калиброванная, до н. э.']], row[H['Медиана']], row[H['Окна карт']] = gc
        else:
            row[H['Калиброванная, до н. э.']] = cal_in; stat['calibrated range not read'] += 1
            diffs.append(f'  {g("Стоянка")} {g("Лаб. номер")}: калиброванная «{cal_in}» не разобрана — записана как есть, окна не посчитаны')
    elif ae and curve not in ('НЕТ', 'NO'):
        s = {'S': True, 'N': False}.get(curve, south if south is not None else False)
        row[H['Калиброванная, до н. э.']], row[H['Медиана']], row[H['Окна карт']] = calibrate(*ae, s)
    # Claude's verdict by the rule (input column «В базе»), then the register in the inventory
    given = [p for p in parts(g('В базе')) if p.startswith(('ошибка базы:', 'место неточно:'))]
    have = parts(row[H['В базе']])
    if g('Лаб. номер') and hits:
        known = KNOWN.get(norm(g('Лаб. номер')), {})
        for k in ('ошибка базы:', 'место неточно:'):
            if k in known and not any(p.startswith(k) for p in given):
                given.append(known[k]); stat['known: ' + k.rstrip(':')] += 1
                diffs.append(f'  {g("Стоянка")} {g("Лаб. номер")}: уже в описи — {known[k]}')
    if any(p.startswith('ошибка базы:') for p in given):
        have = [p for p in have if not p.startswith(('расхождение с базой:', '= база'))]
    for p in given:
        if p not in have: have.append(p)
    if given: row[H['В базе']] = ' · '.join(sorted(have, key=lambda p: next((i for i, k in enumerate(KINDS) if p.startswith(k)), 9)))
    out.append(row)

cal_save()

# ---------- the same date from a second publication (item С-30 п. 5) ----------
INV_LINES = [l.rstrip('\r') for l in inv_text.split('\n')]
OLD = {n: f for n, f in ((n, l.split('\t')) for n, l in enumerate(INV_LINES[1:], 2)) if len(f) == len(header)}
lab_key = lambda s: norm(s) if re.search(r'\d', s or '') and not re.search(r'[;…&]|,\s', s) else ''   # one number, not a list
OLD_LAB, OLD_AGE, OLD_CAL = (collections.defaultdict(list) for _ in range(3))
for n, f in OLD.items():
    if lab_key(f[H['Лаб. номер']]): OLD_LAB[lab_key(f[H['Лаб. номер']])].append(n)
    v = age_err(f[H['Дата как в источнике']])
    if v: OLD_AGE[round(v[0])].append((n, v))
    elif cal_range(f[H['Калиброванная, до н. э.']]): OLD_CAL[cal_range(f[H['Калиброванная, до н. э.']])].append(n)
TR = dict(zip('абвгдеёжзийклмнопрстуфхцчшщъыьэюя', 'a b v g d e e zh z i i k l m n o p r s t u f kh ts ch sh sh  y  e iu ia'.split(' ')))
def words(s):   # a site's name as Latin words of 4+ letters (Cyrillic — transliterated)
    s = ''.join(TR.get(c, c) for c in (s or '').split(',')[0].lower())
    return [w for w in re.findall(r'[^\W\d_]+', s) if len(w) >= 4]
def same_place(a, b):
    p, q = coords_of(a[H['Район']]), coords_of(b[H['Район']])
    if p and q:
        r = math.pi / 180
        h = math.sin((q[0] - p[0]) * r / 2) ** 2 + math.cos(p[0] * r) * math.cos(q[0] * r) * math.sin((q[1] - p[1]) * r / 2) ** 2
        if 12742 * math.asin(math.sqrt(h)) <= 30: return True
    return any(difflib.SequenceMatcher(None, u, v).ratio() >= 0.75 for u in words(a[H['Стоянка, слой']]) for v in words(b[H['Стоянка, слой']]))
def look_alike(row):
    """Lines of the inventory that look like this row: no lab number on one side at least."""
    v = age_err(row[H['Дата как в источнике']]); r = cal_range(row[H['Калиброванная, до н. э.']])
    if v: cand = [n for d in (-1, 0, 1) for n, w in OLD_AGE.get(round(v[0]) + d, []) if abs(w[0] - v[0]) <= 1 and abs(w[1] - v[1]) <= 1]
    else: cand = OLD_CAL.get(r, []) if r else []
    k = lab_key(row[H['Лаб. номер']])
    # «6797 ± 71»: neither number is round — an exact match is no accident, the spelling of the site may differ
    odd = v and v[0] % 10 and v[1] % 5
    return [n for n in cand if not (k and lab_key(OLD[n][H['Лаб. номер']])) and (odd or same_place(row, OLD[n]))]
files_of = lambda s: {m.strip().lower() for m in re.findall(r'[^/\\;()]+\.(?:pdf|docx?|xlsx?|html?|txt)\b', s or '', re.I)}
def same_source(f, src):
    """Is src already the source of this old row — its own or an added one («также: …»)? By the text or the file name."""
    have = [f[H['Источник']]] + [p[7:] for p in f[H['Оценка']].split(' · ') if p.startswith('также: ')]
    return any(h == src or h.startswith(src + ' — ') or files_of(h) & files_of(src) for h in have)
def other_age(f, row):
    a, b = age_err(f[H['Дата как в источнике']]), age_err(row[H['Дата как в источнике']])
    return bool(b) and (not a or abs(a[0] - b[0]) > 1 or abs(a[1] - b[1]) > 1)
def merge(n, row):
    """Add a row to line n: (filled cells, differing cells, the old row changed?)."""
    f = OLD[n]; filled, differ = [], []
    note = f[H['Оценка']]
    if same_source(f, row[H['Источник']]): return [], [], False
    other = other_age(f, row)
    if other: differ.append(f'дата: «{f[H["Дата как в источнике"]]}» / «{row[H["Дата как в источнике"]]}»')
    for c in ('Район', 'Лаб. номер', 'Материал', 'Культура', 'В базе', 'Учтено'):
        x, y = f[H[c]].strip(), row[H[c]].strip()
        if y and not x: f[H[c]] = y; filled.append(f'{c} = {y}')
        elif c == 'Лаб. номер':
            if y and norm(x) != norm(y): differ.append(f'{c}: «{x}» / «{y}»')
        elif c == 'Район' or (c == 'Учтено' and y.startswith('не ')): pass   # the place — by coordinates, below; «не сверено …» says nothing new
        elif y and x != y: differ.append(f'{c}: «{x}» / «{y}»')
    p, q = coords_of(f[H['Район']]), coords_of(row[H['Район']])
    if p and q and not same_place(f, row): differ.append(f'место: {p} / {q}')
    if q and not p and row[H['Район']] != f[H['Район']]: differ.append('координаты есть только у второй публикации — дописать в «Район» руками')
    if not f[H['Калиброванная, до н. э.']].strip() and row[H['Калиброванная, до н. э.']] and not other:
        for c in ('Калиброванная, до н. э.', 'Медиана', 'Окна карт'): f[H[c]] = row[H[c]]
        filled.append(f'Калиброванная = {row[H["Калиброванная, до н. э."]]}')
    own = row[H['Оценка']].replace(' · ', '; ')
    if re.search('не в проверки', own, re.I):
        differ.append(f'оценка «{own}» — в старую строку не перенесена, решить руками'); own = ''
    tail = '; '.join(x for x in ((f'там: {row[H["Дата как в источнике"]]}' if other else ''), own) if x)
    f[H['Оценка']] = ' · '.join(x for x in (note, f'также: {row[H["Источник"]]}' + (f' — {tail}' if tail else '')) if x)
    f[H['Записано']] += f' · дописано {STAMP}'
    return filled, differ, True

merged, skipped_same, alike, MERGED, new_out, new_given = [], [], [], set(), [], set()
for i, (x, row) in enumerate(zip(rows_in, out), 1):
    want = (x.get('Строка') or '').strip()
    k = lab_key(row[H['Лаб. номер']])
    n = None
    if re.fullmatch(r'\d+', want):
        n = int(want)
        if n not in OLD: sys.exit(f'вход, строка {i}: «Строка» = {want} — такой строки в описи нет')
    elif not want and k and OLD_LAB.get(k):
        # several old rows with this number (before С-30): the one with the same age, else the first
        v = age_err(row[H['Дата как в источнике']])
        n = min(OLD_LAB[k], key=lambda m: (not (v and (w := age_err(OLD[m][H['Дата как в источнике']])) and abs(w[0] - v[0]) <= 1), m))
        # one source, one number, two different dates (two fractions, a misprint): a row of its own, as before С-30
        if same_source(OLD[n], row[H['Источник']]) and other_age(OLD[n], row): n = None
    elif want and not re.match('нов', want, re.I):
        sys.exit(f'вход, строка {i}: «Строка» = «{want}» — нужно число или «новая»')
    if n is not None:
        filled, differ, changed = merge(n, row)
        if changed:
            MERGED.add(n)
            merged.append((n, row, filled, differ, [m for m in OLD_LAB.get(k, []) if m != n] if k else []))
        else: skipped_same.append((n, row))
        continue
    new_out.append(row)
    if i in GIVEN: new_given.add(len(new_out))
    if not want:
        hit = look_alike(row)
        if hit: alike.append((i, row, hit))
ALL_IN, out, GIVEN = len(out), new_out, new_given

def old_rows_report():
    short = lambda r: f'{r[H["Стоянка, слой"]][:50]} | {r[H["Дата как в источнике"]][:40]} | {r[H["Лаб. номер"]] or "—"}'
    if merged:
        print(f'Дописать в старые строки — {len(merged)} (новых строк для них нет; «!» — поля расходятся, старое оставлено):')
        for n, row, filled, differ, more in merged:
            print(f'{"!" if differ else " "} строка {n}: {OLD[n][H["Стоянка, слой"]][:50]} ← {short(row)}')
            if filled: print('       заполнено: ' + '; '.join(filled))
            if differ: print('       расходится (в описи / во входе): ' + '; '.join(differ))
            if more: print(f'       тот же номер ещё в строках {", ".join(map(str, more))} — не тронуты')
    if skipped_same:
        print(f'Уже в описи из этого же источника — {len(skipped_same)}, пропущены: ' + ', '.join(f'{r[H["Лаб. номер"]] or "без номера"} (строка {n})' for n, r in skipped_same))
    if alike:
        print(f'Похоже на строки описи — {len(alike)}, решить (столбец «Строка»: номер — дописать туда, «новая» — завести):')
        for i, row, hit in alike:
            print(f'? вход {i}: {short(row)}')
            for n in hit[:4]: print(f'       похоже на строку {n}: {short(OLD[n])} | {OLD[n][H["Источник"]][:60]}')
def local_report():
    """Lab numbers of the input that a base of the list local-bases.tsv has too (items С-45, С-49, С-50) — a hint, nothing is written."""
    for label, path, _ in local_bases():
        if not os.path.exists(path): continue
        have = collections.defaultdict(list)
        for r in read_tsv(path):
            if r['В базе'].startswith('= база'): continue      # p3k14c or NERD has it: compared above (items С-49, С-50)
            for k in lab_keys(r['Лаб. номер']): have[k].append(r)
        hits = []
        for x in rows_in:
            lab, date = (x.get('Лаб. номер') or '').strip(), (x.get('Дата') or '').strip()
            for r in {id(r): r for k in lab_keys(lab) for r in have.get(k, [])}.values():
                a, b = age_err(date), age_err(r['Дата как в источнике'])
                same = a and b and abs(a[0] - b[0]) <= 1 and abs(a[1] - b[1]) <= 1
                hits.append(f'  {(x.get("Стоянка") or "?")[:50]} {lab}: {date} — ' + ('то же число' if same else f'там {r["Дата как в источнике"]}')
                            + f' ({r["Стоянка, слой"][:60]}; {r["Источник"].split(" — ")[0]})')
        if hits: print(f'есть в [{label}] — {len(hits)} (подсказка, в опись не пишется):'); print('\n'.join(hits))
def old_rows_summary():
    return f'старые строки: дописано {len(merged)}, пропущено (тот же источник) {len(skipped_same)}, похожих без решения {len(alike)}; всего во входе {ALL_IN}'

# ---------- output ----------
def summary(rows):
    # «итог»: verdicts, rows without coordinates, map windows, sources
    c = collections.Counter()
    for r in rows:
        v = r[H['В базе']]
        c['= база' if v.startswith('= база') else 'нет' if v == 'нет' else
          'расхождение' if 'расхождение с базой' in v else 'ошибка базы' if 'ошибка базы' in v else 'без сверки' if not v else 'прочее'] += 1
        if 'место неточно' in v: c['место неточно'] += 1
        if not coords_of(r[H['Район']]): c['без координат'] += 1
        for w in r[H['Окна карт']].split(', '):
            if w: c['окно ' + w] += 1
    head = ', '.join(f'{k} {c[k]}' for k in ('= база', 'нет', 'расхождение', 'ошибка базы', 'место неточно', 'без сверки', 'прочее') if c[k])
    wins = ', '.join(f'{w} — {c["окно " + str(w)]}' for w in WINDOWS if c['окно ' + str(w)]) or 'ни в одном'
    extra = ''   # item С-28
    if GIVEN: extra += f'; калибровка дана источником — {len(GIVEN)}'
    n57 = stat['half-life 5730']
    if n57: extra += f'; период 5730 пересчитан — {n57}'
    return (f'итог: строк {len(rows)}; в базе: {head or "—"}; без координат {c["без координат"]}; '
            f'в окнах карт (±250): {wins}; источников {len({r[H["Источник"]] for r in rows})}' + extra)

if not DRY or FULL:
    for k, v in sorted(stat.items()): print(f'{k}: {v}')
    if diffs:
        print('discrepancies with p3k14c (put them into the chat write-up):'); print('\n'.join(diffs))
if DRY and FULL:
    for r in out: print('\t'.join(r))
    for n, *_ in merged: print(f'[строка {n}]\t' + '\t'.join(OLD[n]))
    old_rows_report(); local_report()
    print(summary(out)); print(old_rows_summary())
    sys.exit()
if DRY:
    srcs = {}
    for r in out: srcs.setdefault(r[H['Источник']], f'И{len(srcs) + 1}')
    print('Источники:')
    for s, n in srcs.items(): print(f'  {n} = {s or "(пусто)"}')
    # rows grouped by site (стоянка + район + культура + источник, in input order): the group line
    # once, then one line per date; «!» — the group or the row is shown in full
    groups = {}
    for i, r in enumerate(out, 1):
        groups.setdefault((r[H['Стоянка, слой']], r[H['Район']], r[H['Культура']], r[H['Источник']]), []).append((i, r))
    print('Строки по стоянкам: стоянка · район · культура · источник, затем «№. дата | номер | калибровка, до н. э. | в базе | учтено»;')
    print('«!» — полностью (расхождение с базой, ошибка базы, место неточно, без координат):')
    for (site, district, culture, src), rows in groups.items():
        place = coords_of(district)
        head = [site or '?', (district or '—') + ('' if place else ' [без координат]')]
        if culture: head.append(culture)
        head.append(srcs[src])
        print(('! ' if not place else '') + ' · '.join(head))
        for i, r in rows:
            v = r[H['В базе']]
            why = [w for w, hit in (('расхождение с базой', 'расхождение с базой' in v), ('ошибка базы', 'ошибка базы' in v),
                                    ('место неточно', 'место неточно' in v)) if hit]
            full = bool(why) or not place
            cal = r[H['Калиброванная, до н. э.']]
            if cal and r[H['Медиана']]: cal += f' (мед. {r[H["Медиана"]]}' + (f'; окна {r[H["Окна карт"]]}' if r[H['Окна карт']] else '') + ')'
            elif cal: cal += ' (НЕ РАЗОБРАНА — как есть, окон нет)'
            if i in GIVEN: cal += ' [дана источником]'
            cells = [r[H['Дата как в источнике']] or '—', r[H['Лаб. номер']] or '—', cal or 'не калибр.',
                     ('[' + ', '.join(why) + '] — ниже') if why else (v or '—')]
            if r[H['Учтено']]: cells.append('учтено: ' + r[H['Учтено']])
            if full: cells += [f'{k}: {r[H[c]]}' for k, c in (('материал', 'Материал'), ('оценка', 'Оценка')) if r[H[c]]]
            print(('  ! ' if why else '    ') + f'{i}. ' + ' | '.join(cells))
            if why: print(f'       в базе: {v}')
    old_rows_report(); local_report()
    print(summary(out)); print(old_rows_summary())
    sys.exit()
if alike:
    old_rows_report()
    sys.exit('НЕ ЗАПИСАНО: у похожих строк нет решения — заполни во входе столбец «Строка» (номер строки описи или «новая»)')
raw = open(INV, encoding='utf-8', newline='').read()   # with the BOM and line ends as they are
NL = '\r\n' if '\r\n' in raw else '\n'
if MERGED:
    os.makedirs(os.path.join(ROOT, 'tools', '.cache'), exist_ok=True)
    shutil.copyfile(INV, os.path.join(ROOT, 'tools', '.cache', 'source-dates.bak.tsv'))
    lines = raw.split('\n')
    for n in MERGED: lines[n - 1] = '\t'.join(OLD[n]) + ('\r' if lines[n - 1].endswith('\r') else '')
    raw = '\n'.join(lines)
if out:
    if not raw.endswith('\n'): raw += NL
    raw += NL.join('\t'.join(r) for r in out) + NL
if MERGED:
    with open(INV, 'w', encoding='utf-8', newline='') as f: f.write(raw)
elif out:
    with open(INV, 'a', encoding='utf-8', newline='') as f:
        if not inv_text.endswith('\n'): f.write(NL)
        f.write(NL.join('\t'.join(r) for r in out) + NL)
print(f'written: {len(out)} rows → corrections/source-dates.tsv')
old_rows_report(); local_report()
print(summary(out)); print(old_rows_summary())
