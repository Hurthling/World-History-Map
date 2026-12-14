# =============================================================================
# opis-add.py — append dates read in a chat to the date inventory
# (corrections/source-dates.tsv), checking each one against p3k14c and NERD
# (tools/c14-data/nerd.csv.gz, item С-21: a NERD date counts only when p3k14c has
# no such lab number; the verdict then says «[NERD]») by lab number.
# Item С-10 (owner 24.11.2026, variant a): new rows only; old rows are not touched.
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
#                  В базе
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
# Rows without a lab number are written as given (Claude checks by hand only
# the dates that decide an item). Curve: «Кривая» if given (нет = do not
# calibrate: marine shell etc.), else SHCal20 south of the equator (base
# latitude), else IntCal20.
# =============================================================================
import csv, gzip, os, re, subprocess, sys, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INV = os.path.join(ROOT, 'corrections', 'source-dates.tsv')
WINDOWS = (-10000, -8000, -6000, -5000)   # map dates with an inventory window (±250)

args = [a for a in sys.argv[1:] if not a.startswith('--')]
if len(args) != 2:
    sys.exit(__doc__ or 'usage: python3 tools/opis-add.py <input.tsv> "<stamp>" [--dry] [--force]')
SRC, STAMP = args
DRY, FORCE, FULL = '--dry' in sys.argv, '--force' in sys.argv, '--full' in sys.argv

norm = lambda s: re.sub(r'[^A-Z0-9]', '', s.upper())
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

def calibrate(age, err, south):
    out = subprocess.run(['node', os.path.join(ROOT, 'tools/c14.mjs'), '--test', f'{age:.0f},{err:.0f}' + (',S' if south else '')],
                         capture_output=True, text=True).stdout.strip().split('\n')[-1]
    m = re.search(r'95 %: (.+?); медиана (\d[\d ]*)', out)
    if not m: return '', '', ''
    nums = [int(x.replace(' ', '')) for x in re.findall(r'\d[\d ]*\d|\d', m.group(1))]
    a, b, med = -(max(nums) - 1950), -(min(nums) - 1950), -(int(m.group(2).replace(' ', '')) - 1950)
    wins = ', '.join(str(y) for y in WINDOWS if a <= y + 250 and b >= y - 250)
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
    wins = ', '.join(str(y) for y in WINDOWS if a <= y + 250 and b >= y - 250)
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
stamps = {l.rstrip('\r').split('\t')[H['Записано']] for l in inv_text.split('\n')[1:] if l.count('\t') >= H['Записано']}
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

# ---------- output ----------
# Coordinates in «Район»: the same rule as coordsOf() in tools/c14-load.mjs
COORD = re.compile(r'([−-]?\d{1,3}[.,]\d+)\s*/\s*([−-]?\d{1,3}[.,]\d+)')
def coords_of(text):
    m = COORD.search(text or '')
    if not m: return None
    lat, lon = (float(v.replace('−', '-').replace(',', '.')) for v in m.groups())
    return (lat, lon) if abs(lat) <= 90 and abs(lon) <= 180 else None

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
    print(summary(out))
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
    print(summary(out))
    sys.exit()
NL = '\r\n' if '\r\n' in inv_text else '\n'
with open(INV, 'a', encoding='utf-8', newline='') as f:
    if not inv_text.endswith(('\n', '\r\n')): f.write(NL)
    f.write(NL.join('\t'.join(r) for r in out) + NL)
print(f'written: {len(out)} rows → corrections/source-dates.tsv')
print(summary(out))
