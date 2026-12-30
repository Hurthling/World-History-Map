# =============================================================================
# opis-find.py — short search in the date inventory (corrections/source-dates.tsv)
# instead of awk / grep with the full reference on every line (item С-25 п. 2,
# owner 12.12.2026: «стоянка | дата | номер | калибровка | учтено»; rows with a
# discrepancy with the base and rows without coordinates — always in full; a
# summary at the end).
#
# Usage (all filters together = AND):
#   python3 tools/opis-find.py "Kairshak|Каиршак"           site, district or culture
#   python3 tools/opis-find.py --year -5000 --box 50,35,90,56
#   python3 tools/opis-find.py --lab Ki-1600
#   python3 tools/opis-find.py джангар --window -6000
# Options:
#   TEXT          words to find in «Стоянка, слой», «Район», «Культура»; «|» —
#                 alternatives; several words in one alternative — all of them.
#                 Case, «ё/е» and diacritics are ignored.
#   --lab N       lab number (letters and digits only are compared, part of it is enough)
#   --src T       text in «Источник» (author, year, file name) — or in «также: <source>»
#                 of «Оценка»: the same date read in a second publication (item С-30 п. 5)
#   --uchteno T   text in «Учтено» (item number, registry key)
#   --stamp T     text in «Записано», e.g. "11.12 (Азия-5000, чат 4)"
#   --year Y      the calibrated range («Калиброванная, до н. э.») comes within
#                 --range years of Y (default 1000; rows without a range — not shown)
#   --window Y    the calibrated range comes within ±250 years of the map date Y — computed
#                 from «Калиброванная, до н. э.», not from the column «Окна карт» (item С-30
#                 п. 4), so any year works; a row without a range — by the column; the windows shown are computed the same way for
#                 the years of WINDOWS in tools/opis_common.py
#   --box W,S,E,N coordinates in «Район» inside the box (rows without coordinates —
#                 not shown, counted in the summary)
#   --lines N,N…  only these line numbers of source-dates.tsv (header = line 1);
#                 used by tools/start-chat.py, part Д (С-25 п. 1)
#   --local       search the local bases too (tools/c14-data/local-bases.tsv, item С-45): the same
#                 filters, a list of its own after the inventory; the row number is [label]N — the
#                 line of the base's file; «уже в описи: строка N» — the same number is in the inventory
#   --max N       print at most N rows (default 150); the summary counts all
#   --full        every found row exactly as in the inventory (tab-separated)
#
# Output: each source once («И1 = …»); rows grouped by site — a line «стоянка ·
# район · культура · И1», then «№ строки. дата | номер | калибровка (медиана;
# окна) | в базе | учтено» per date (№ — line number in source-dates.tsv, the
# header is line 1). In FULL («!»): rows without coordinates (the rule of
# tools/c14-load.mjs: «(lat / lon)» in «Район») — материал and оценка at each date;
# rows with «расхождение с базой», «ошибка базы» or «место неточно» — also «В базе»
# as written. This is a list, not a verdict: the verdict near a map date —
# tools/c14.mjs (it reads the inventory too).
# =============================================================================
import os, re, sys, unicodedata, collections
sys.dont_write_bytecode = True   # no __pycache__ in the project folder
from opis_common import WINDOWS, HALF, coords_of, cal_range, windows_of, lab_norm as norm_lab, lab_keys, local_bases, site_coords, first_part

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INV = os.path.join(ROOT, 'corrections', 'source-dates.tsv')

# ---------- arguments ----------
opt, words = {}, []
argv = sys.argv[1:]
i = 0
while i < len(argv):
    a = argv[i]
    if a in ('--full', '--local'): opt[a[2:]] = True
    elif a.startswith('--'):
        if i + 1 >= len(argv): sys.exit(f'{a}: value missing')
        opt[a[2:]] = argv[i + 1]; i += 1
    else: words.append(a)
    i += 1
known = {'lab', 'src', 'uchteno', 'stamp', 'year', 'range', 'window', 'box', 'lines', 'max', 'full', 'local'}
if set(opt) - known: sys.exit('unknown option: ' + ', '.join('--' + k for k in set(opt) - known))
if not words and not set(opt) - {'max', 'full', 'range', 'local'}:
    sys.exit('usage: python3 tools/opis-find.py [TEXT] [--lab N] [--src T] [--uchteno T] [--stamp T] '
             '[--year Y [--range 1000]] [--window Y] [--box W,S,E,N] [--lines N,N] [--max 150] [--full] [--local]')

def fold(s):
    s = unicodedata.normalize('NFKD', (s or '').lower().replace('ё', 'е'))
    return ''.join(c for c in s if not unicodedata.combining(c))
def wins_of(cell, column=''):
    """Map years, as text: from «Калиброванная, до н. э.»; no range there — what the column
    «Окна карт» says (old summary rows: the windows were written by hand)."""
    r = cal_range(cell)
    return [str(y) for y in windows_of(*r)] if r else re.findall(r'-\d{4,}', (column or '').replace('−', '-'))
def also(note):      # «также: <source>» parts of «Оценка» (item С-30 п. 5)
    return ' '.join(p for p in (note or '').split(' · ') if p.startswith('также: '))

alts = [fold(a).split() for a in ' '.join(words).split('|') if a.strip()]
year = int(opt['year']) if 'year' in opt else None
rng = int(opt.get('range', 1000))
window = int(opt['window'].replace('−', '-')) if 'window' in opt else None
box = [float(v) for v in opt['box'].split(',')] if 'box' in opt else None
if box and len(box) != 4: sys.exit('--box W,S,E,N')
MAX = int(opt.get('max', 150))
only = {int(v) for v in opt['lines'].split(',') if v.strip()} if 'lines' in opt else None

# ---------- search ----------
lines = open(INV, encoding='utf-8-sig').read().split('\n')
header = lines[0].rstrip('\r').split('\t')
H = {h: k for k, h in enumerate(header)}
def search(lines, places=None):
    """Rows that pass the filters: [(line number, fields)], what was left out. places — coordinates by the site's name."""
    found, skipped = [], collections.Counter()
    for n, l in enumerate(lines[1:], 2):
        f = l.rstrip('\r').split('\t')
        if len(f) < 2: continue
        f += [''] * (len(header) - len(f))
        if places and not coords_of(f[H['Район']]):
            p = places.get(first_part(f[H['Стоянка, слой']]).strip())
            if p: f[H['Район']] += f' ({p[0]:.3f} / {p[1]:.3f})'
        g = lambda c: f[H[c]]
        if only is not None and n not in only: continue
        if alts:
            hay = fold(' '.join((g('Стоянка, слой'), g('Район'), g('Культура'))))
            if not any(all(w in hay for w in alt) for alt in alts): continue
        if 'lab' in opt and norm_lab(opt['lab']) not in norm_lab(g('Лаб. номер')): continue
        if 'src' in opt and fold(opt['src']) not in fold(g('Источник')) and fold(opt['src']) not in fold(also(g('Оценка'))): continue
        if 'uchteno' in opt and fold(opt['uchteno']) not in fold(g('Учтено')): continue
        if 'stamp' in opt and opt['stamp'] not in g('Записано'): continue
        if window is not None:
            r = cal_range(g('Калиброванная, до н. э.'))
            if r is None:
                if str(window) not in wins_of('', g('Окна карт')): skipped['без калиброванной даты (--window)'] += 1; continue
            elif r[0] > window + HALF or r[1] < window - HALF: continue
        if year is not None:
            r = cal_range(g('Калиброванная, до н. э.'))
            if not r: skipped['без калиброванной даты (--year)'] += 1; continue
            if r[1] < year - rng or r[0] > year + rng: continue
        if box:
            p = coords_of(g('Район'))
            if not p: skipped['без координат (--box)'] += 1; continue
            if not (box[0] <= p[1] <= box[2] and box[1] <= p[0] <= box[3]): continue
        found.append((n, f))
    return found, skipped

# ---------- output ----------
def show(found, skipped, tag='', known=None):
    """tag — «[14SEA]» for a local base; known(lab) — its line in the inventory or None."""
    if opt.get('full'):
        for n, f in found[:MAX]: print(f'{tag}{n}\t' + '\t'.join(f))
    else:
        shown = found[:MAX]
        srcs = {}
        for _, f in shown: srcs.setdefault(f[H['Источник']], f'И{len(srcs) + 1}')
        if shown: print('Источники:')
        for s, k in srcs.items(): print(f'  {k} = {s or "(пусто)"}')
        groups = {}
        for n, f in shown:
            groups.setdefault((f[H['Стоянка, слой']], f[H['Район']], f[H['Культура']], f[H['Источник']]), []).append((n, f))
        if shown:
            print('Строки по стоянкам: стоянка · район · культура · источник, затем «№ строки. дата | номер | калибровка, до н. э. | в базе | учтено»;')
            print('«!» — полностью (расхождение с базой, ошибка базы, место неточно, без координат):')
        for (site, district, culture, src), rows in groups.items():
            place = coords_of(district)
            head = [site or '?', (district or '—') + ('' if place else ' [без координат]')]
            if culture: head.append(culture)
            head.append(srcs[src])
            print(('! ' if not place else '') + ' · '.join(head))
            for n, f in rows:
                v = f[H['В базе']]
                why = [w for w in ('расхождение с базой', 'ошибка базы', 'место неточно') if w in v]
                cal = f[H['Калиброванная, до н. э.']]
                w = ', '.join(wins_of(cal, f[H['Окна карт']]))
                if cal: cal += f' (мед. {f[H["Медиана"]]}' + (f'; окна {w}' if w else '') + ')'
                cells = [f[H['Дата как в источнике']] or '—', f[H['Лаб. номер']] or '—', cal or 'не калибр.',
                         ('[' + ', '.join(why) + '] — ниже') if why else (v or '—')]
                if f[H['Учтено']]: cells.append('учтено: ' + f[H['Учтено']])
                if known and known(f[H['Лаб. номер']]): cells.append(f'уже в описи: строка {known(f[H["Лаб. номер"]])}')
                if why or not place:
                    cells += [f'{k}: {f[H[c]]}' for k, c in (('материал', 'Материал'), ('оценка', 'Оценка')) if f[H[c]]]
                print(('  ! ' if why else '    ') + f'{tag}{n}. ' + ' | '.join(cells))
                if why: print(f'       в базе: {v}')

    c = collections.Counter()
    for _, f in found:
        v = f[H['В базе']]
        c['= база' if v.startswith('= база') else 'нет' if v == 'нет' else 'расхождение' if 'расхождение с базой' in v
          else 'ошибка базы' if 'ошибка базы' in v else 'без сверки' if not v else 'прочее'] += 1
        if 'место неточно' in v: c['место неточно'] += 1
        if not coords_of(f[H['Район']]): c['без координат'] += 1
        for w in wins_of(f[H['Калиброванная, до н. э.']], f[H['Окна карт']]): c['окно ' + w] += 1
    head = ', '.join(f'{k} {c[k]}' for k in ('= база', 'нет', 'расхождение', 'ошибка базы', 'место неточно', 'без сверки', 'прочее') if c[k])
    wins = ', '.join(f'{w} — {c["окно " + str(w)]}' for w in WINDOWS if c['окно ' + str(w)]) or 'ни в одном'
    more = f' (показано {MAX}; ещё {len(found) - MAX} — сузь запрос или --max N)' if len(found) > MAX else ''
    skip = ''.join(f'; не отобрано {k}: {v}' for k, v in skipped.items())
    print(f'итог: найдено строк {len(found)}{more}; стоянок {len({f[H["Стоянка, слой"]] for _, f in found})}; '
          f'в базе: {head or "—"}; без координат {c["без координат"]}; в окнах карт (±250): {wins}; '
          f'источников {len({f[H["Источник"]] for _, f in found})}{skip}')

show(*search(lines))
if opt.get('local'):
    in_opis = {}
    for n, l in enumerate(lines[1:], 2):
        f = l.rstrip('\r').split('\t')
        if len(f) > H['Лаб. номер']:
            for k in lab_keys(f[H['Лаб. номер']]): in_opis.setdefault(k, n)
    for label, path, info in local_bases():
        print(f'\nОткрытая база [{label}]:' if info.get('Открытая') == 'да' else f'\nМестная база [{label}] (не публикуется; в опись — только даты, решающие пункт: ref-dates.md п. 20):')
        if not os.path.exists(path): print('  файла нет на этом компьютере — ' + os.path.relpath(path, ROOT)); continue
        show(*search(open(path, encoding='utf-8-sig').read().split('\n'), site_coords(label)), tag=f'[{label}]',
             known=lambda lab: next((in_opis[k] for k in lab_keys(lab) if k in in_opis), None))
