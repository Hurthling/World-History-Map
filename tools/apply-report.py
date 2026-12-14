#!/usr/bin/env python3
# =============================================================================
# apply-report.py — draft of the «Как применено» record (item С-27 п. 2(а),
# owner 13.12.2026; applied 14.12, stage 75).
#
# The «honest report» rule (item С-16, docs/procedures/apply.md п. 31): the
# checks go into the record word for word, from the latest build, not retold.
# This script copies them from the build log and adds what git says changed,
# so the model only writes «Что вошло» and «Сам выбрал».
#
# Usage (run from the project folder, after the last build of the package):
#   python3 tools/apply-report.py [--log FILE] [--years "-5000 -6000"]
#                                 [--stage N] [--title "…"] [--out FILE]
#     --log    build log (default: the newest Claude outputs/build-local/build-*.log)
#     --years  years of the package: maps changed outside them are marked UNEXPECTED
#              (the same test as tools/build-local.sh)
#     --stage, --title  go into the heading
#     --out    write the draft to this file (default: print it)
#
# What it prints, word for word from the log:
#   - per map: number of «colour …» and «hash colour …» warnings
#     (tools/check-colors.mjs), and the «hash colour» names themselves;
#   - every line «! …» (colors.json keys that match no zone, «stale map» …),
#     «registry: …» (tools/check-zones.mjs), «registry colour: …»
#     (tools/check-registry-colors.mjs), «Partial build …», «Done: …».
# From git (against the last version): `git diff --stat`, new files, and which
# map files in data/ changed. A warning is printed when data/ changed after the
# log was written (the log is then not from the last build).
# Nothing in the project is changed (with --out only that file is written).
# =============================================================================
import argparse, datetime, glob, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGDIR = os.path.join(ROOT, 'Claude outputs', 'build-local')

ap = argparse.ArgumentParser()
ap.add_argument('--log'); ap.add_argument('--years', default='')
ap.add_argument('--stage', default='N'); ap.add_argument('--title', default='…')
ap.add_argument('--out')
a = ap.parse_args()

log = a.log or max(glob.glob(os.path.join(LOGDIR, 'build-*.log')), key=os.path.getmtime, default=None)
if not log or not os.path.exists(log):
    sys.exit('no build log found (Claude outputs/build-local/build-*.log); give --log')
text = open(log, encoding='utf-8', errors='replace').read().split('\n')

# ---- checks from the log ----
MAP = re.compile(r'^ +(-?\d+) +\d+ shapes')
order, col, hsh, names, glob_lines = [], {}, {}, {}, []
y = None
for l in text:
    m = MAP.match(l)
    if m:
        y = m.group(1); order.append(y); col[y] = hsh[y] = 0; names[y] = []; continue
    s = l.strip()
    if s.startswith('hash colour'):
        hsh[y] = hsh.get(y, 0) + 1; names.setdefault(y, []).append(s)
    elif s.startswith('colour '):
        col[y] = col.get(y, 0) + 1
    elif re.match(r'(! |registry|Done:|Partial build)', s):
        glob_lines.append(s)

def git(*args):
    return subprocess.run(['git', '-c', 'core.quotepath=off', *args], cwd=ROOT, capture_output=True, text=True).stdout.rstrip('\n')

stat = git('diff', '--stat', 'HEAD')
porc = [l for l in git('status', '--porcelain', '--untracked-files=all').split('\n') if l]
new = [l[3:] for l in porc if l.startswith('??')]
data_changed = [l[3:] for l in git('status', '--porcelain', '--', 'data/').split('\n') if l]
years = [x for x in a.years.split() if x]
unexp = []
for f in data_changed:
    m = re.match(r'^data/(?:borders/world|coast/[a-z_]+)_(-?\d+)\.json$', f.strip('"'))
    if m and years and m.group(1) not in years: unexp.append(f)

# Is the log from the last build? data/ files newer than the log mean it is not.
log_t = os.path.getmtime(log)
newer = [f for f in data_changed if os.path.exists(os.path.join(ROOT, f.strip('"')))
         and os.path.getmtime(os.path.join(ROOT, f.strip('"'))) > log_t + 120]

rel = os.path.relpath(log, ROOT)
when = datetime.datetime.fromtimestamp(log_t).strftime('%Y-%m-%d %H:%M')
out = []
P = out.append
P(f'# Как применено — этап {a.stage} ({a.title})')
P('')
P(f'Заготовка — `tools/apply-report.py` ({datetime.date.today():%Y-%m-%d}). Команда владельца: «…» (дописать).')
P('')
P('## Что вошло')
P('')
P('(дописать по пунктам: что сделано, какие файлы)')
P('')
P('## Сам выбрал')
P('')
P('(дописать; только то, что есть в `git diff` — список файлов ниже)')
P('')
P('## Проверки — дословно из лога сборки (С-16)')
P('')
P(f'Лог: `{rel}` ({when}).')
if newer:
    P('')
    P(f'**⚠ Лог не от последней сборки:** файлы `data/` новее лога ({len(newer)}: {", ".join(newer[:5])}{" …" if len(newer) > 5 else ""}). Пересобрать или указать `--log`.')
P('')
P('```text')
for yy in order:
    P(f'map {yy}: colour warnings {col.get(yy, 0)}, hash colour {hsh.get(yy, 0)}')
for s in glob_lines: P(s)
P('```')
if any(names.get(yy) for yy in order):
    P('')
    P('«hash colour» — зоны проверенных карт с цветом по хэшу имени (С-16 ч. 3):')
    P('')
    P('```text')
    for yy in order:
        for s in names.get(yy, []): P(f'{yy}: {s}')
    P('```')
P('')
P('## Изменённые файлы (git, против последней версии)')
P('')
P('```text')
P(stat or '(в отслеживаемых файлах изменений нет)')
P('```')
if new:
    P('')
    P('Новые файлы:')
    for f in new: P(f'- `{f.strip(chr(34))}`')
P('')
if data_changed:
    P('Карты и файлы `data/`: ' + ', '.join(f'`{f}`' for f in data_changed) + '.')
else:
    P('`data/` не менялась.')
if years and data_changed:
    P('')
    P(('**UNEXPECTED:** изменились карты вне пакета (' + ' '.join(years) + '): ' + ', '.join(f'`{f}`' for f in unexp) + ' — выяснить до версии.')
      if unexp else f'Изменились только карты пакета ({" ".join(years)}).')

doc = '\n'.join(out) + '\n'
if a.out:
    open(a.out, 'w', encoding='utf-8').write(doc)
    print(f'written: {a.out}')
    print('\n'.join(l for l in out if l.startswith(('map ', 'registry', '! ', 'Done:', '**'))))
else:
    print(doc, end='')
