#!/usr/bin/env python3
# =============================================================================
# journal-rotate.py — write the project journal after a stage or a chat.
# The rule: CLAUDE.md п. 5 (PROGRESS.md holds only the present state; what was
# done goes straight to docs/HISTORY.md).
#
# What it does (the texts are written by the model):
#   1. --entry FILE  the full record of the chat → top of «Журнал состояний» in
#                    docs/HISTORY.md as «- <date, time> — <record>».
#   2. --stage FILE  a block that starts with «### Этап N — …» → top of
#                    «## Этапы 40 и дальше» in docs/HISTORY.md.
#   3. --state FILE  2–4 lines «where the project is now» → replaces the text of
#                    «Текущее состояние» in PROGRESS.md (up to «**Открыто:**»).
#                    Without --state the text stays as it is.
#   The heading «## Текущее состояние (обновлено: <date> — <--title>)» is always
#   updated. «Открыто» and «Следующие шаги» are not touched (the model edits them).
#
# Usage (run from the project folder):
#   python3 tools/journal-rotate.py --entry FILE --title "этап 88: …"
#                                   [--stage FILE] [--state FILE]
#                                   [--when "YYYY-MM-DD, HH:MM"] [--write]
#                                   [--progress P] [--history H]
#     without --write: shows what would go where and the sizes; writes nothing
#     --when   date and time of the record (default: now)
#     --progress / --history  other files (for a test on copies)
# Stops without writing if a part is not found, or the record or the stage is
# already in HISTORY.md.
# =============================================================================
import argparse, datetime, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument('--entry', required=True); ap.add_argument('--title', required=True)
ap.add_argument('--stage'); ap.add_argument('--state')
ap.add_argument('--when', default=datetime.datetime.now().strftime('%Y-%m-%d, %H:%M'))
ap.add_argument('--write', action='store_true')
ap.add_argument('--progress', default=os.path.join(ROOT, 'PROGRESS.md'))
ap.add_argument('--history', default=os.path.join(ROOT, 'docs', 'HISTORY.md'))
a = ap.parse_args()

def stop(msg): sys.exit('STOP: ' + msg + ' — nothing written')
def read(p): return open(p, encoding='utf-8', newline='').read()

day = re.match(r'\d{4}-\d{2}-\d{2}', a.when)
if not day: stop('--when must start with YYYY-MM-DD')

P = read(a.progress); H = read(a.history)
P_nl = '\r\n' if '\r\n' in P else '\n'; P = P.replace('\r\n', '\n')
H_nl = '\r\n' if '\r\n' in H else '\n'; H = H.replace('\r\n', '\n')

# ---- 1. the full record → «Журнал состояний» ----
entry = ' '.join(l.strip() for l in read(a.entry).splitlines() if l.strip())
if not entry: stop('the record is empty')
if entry in H: stop('this record is already in HISTORY.md')
j = re.search(r'^## Журнал состояний[^\n]*\n', H, re.M)
if not j: stop('«## Журнал состояний» not found in HISTORY.md')
first = re.search(r'^- ', H[j.end():], re.M)
if not first: stop('no record «- …» under «Журнал состояний»')
ins = j.end() + first.start()
H2 = H[:ins] + f'- {a.when} — {entry}\n' + H[ins:]

# ---- 2. the stage → «Этапы 40 и дальше» ----
stage_no = None
if a.stage:
    st = read(a.stage).replace('\r\n', '\n').strip()
    n = re.match(r'### Этап (\d+)', st)
    if not n: stop('--stage must start with «### Этап N — …»')
    stage_no = n.group(1)
    if re.search(rf'^### Этап {stage_no}\b', H2, re.M): stop(f'«### Этап {stage_no}» is already in HISTORY.md')
    e = re.search(r'^## Этапы 40 и дальше[^\n]*\n', H2, re.M)
    if not e: stop('«## Этапы 40 и дальше» not found in HISTORY.md')
    f = re.search(r'^### Этап ', H2[e.end():], re.M)
    pos = e.end() + (f.start() if f else 0)
    H2 = H2[:pos] + st + '\n\n' + H2[pos:]

# ---- 3. the state in PROGRESS.md ----
m = re.search(r'^## Текущее состояние \(обновлено: [^\n]*\)\n', P, re.M)
if not m: stop('heading «## Текущее состояние (обновлено: …)» not found in PROGRESS.md')
o = P.find('\n**Открыто:**', m.end())
if o < 0: stop('«**Открыто:**» not found after «Текущее состояние»')
state = P[m.end():o].strip()
if a.state:
    state = read(a.state).replace('\r\n', '\n').strip()
    if not state: stop('the state is empty')
heading = f'## Текущее состояние (обновлено: {day.group(0)} — {a.title})'
P2 = P[:m.start()] + heading + '\n\n' + state + '\n' + P[o:]

# ---- report ----
print(f'HISTORY.md «Журнал состояний»: «- {a.when} — {entry[:90]}…» ({len(entry)} chars)')
print('HISTORY.md «Этапы 40 и дальше»: ' + (f'этап {stage_no}' if stage_no else 'no stage'))
print(f'PROGRESS.md: {heading}')
print(f'state: {len(state)} chars' + (' (new)' if a.state else ' (unchanged)')
      + ('  ⚠ longer than ≈ 4 lines (CLAUDE.md п. 5)' if len(state) > 700 else ''))
print(f'PROGRESS.md: {len(P)} → {len(P2)} chars; HISTORY.md: {len(H)} → {len(H2)} chars')
if not a.write:
    print('dry run: nothing written (add --write)'); sys.exit()
open(a.progress, 'w', encoding='utf-8', newline='').write(P2.replace('\n', P_nl))
open(a.history, 'w', encoding='utf-8', newline='').write(H2.replace('\n', H_nl))
print('written: PROGRESS.md, docs/HISTORY.md')
