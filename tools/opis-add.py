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
#                  optional: Район, Материал, Кривая (N / S / нет), В базе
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
#     itself: that is Claude's call by the rule (corrections/README.md, item
#     С-14), given in the input column «В базе». The row is listed at the end —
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
    if not g('Лаб. номер') or not ae:
        row[H['В базе']] = g('В базе'); stat['no lab number or no age'] += 1
    elif not hits:
        row[H['В базе']] = g('В базе') or 'нет'; stat['not in base'] += 1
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
    if ae and curve not in ('НЕТ', 'NO'):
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
    return (f'итог: строк {len(rows)}; в базе: {head or "—"}; без координат {c["без координат"]}; '
            f'в окнах карт (±250): {wins}; источников {len({r[H["Источник"]] for r in rows})}')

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
            if cal: cal += f' (мед. {r[H["Медиана"]]}' + (f'; окна {r[H["Окна карт"]]}' if r[H['Окна карт']] else '') + ')'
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
