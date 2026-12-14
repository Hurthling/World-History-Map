#!/usr/bin/env python3
# =============================================================================
# journal-rotate.py — rotate the project journal after a stage (item С-27
# п. 2(б), owner 13.12.2026; applied 14.12, stage 75). The rule: CLAUDE.md п. 5.
#
# What it does (the text of the new record is written by the model):
#   1. The current record of «Текущее состояние» in PROGRESS.md (the text
#      between the heading and «**Открыто:**») goes to the top of «Журнал
#      состояний» in docs/HISTORY.md as «- <date, time> — <record>».
#   2. The new record (--entry FILE) takes its place; the script adds the tail
#      «- **Предыдущая запись (<bold lead of the old record>)** — в
#      `docs/HISTORY.md`, «Журнал состояний».» and updates the heading
#      «## Текущее состояние (обновлено: <date> — <--title>)».
#   3. «Сделано (по этапам)»: the new stage (--stage FILE, a block that starts
#      with «### Этап N — …») goes on top; if more than three stages are left,
#      the oldest go to the top of «## Этапы 40 и дальше» in docs/HISTORY.md,
#      and the line «Этапы 1–K — в `docs/HISTORY.md` …» gets the new K.
#   «Открыто» and «Следующие шаги» are not touched (the model edits them).
#
# Usage (run from the project folder):
#   python3 tools/journal-rotate.py --entry FILE --title "этап 75: …"
#                                   [--stage FILE] [--date YYYY-MM-DD]
#                                   [--when "YYYY-MM-DD, HH:MM"] [--write]
#                                   [--progress P] [--history H]
#     without --write: shows what would move where and the sizes; writes nothing
#     --when   date and time of the OLD record in the journal of states (default:
#              the date of its heading and the time PROGRESS.md was last saved,
#              if that was the same day)
#     --progress / --history  other files (for a test on copies)
# Stops without writing if a part is not found or the stage is already in
# HISTORY.md.
# =============================================================================
import argparse, datetime, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument('--entry', required=True); ap.add_argument('--title', required=True)
ap.add_argument('--stage'); ap.add_argument('--date', default=datetime.date.today().isoformat())
ap.add_argument('--when'); ap.add_argument('--write', action='store_true')
ap.add_argument('--progress', default=os.path.join(ROOT, 'PROGRESS.md'))
ap.add_argument('--history', default=os.path.join(ROOT, 'docs', 'HISTORY.md'))
a = ap.parse_args()

def stop(msg): sys.exit('STOP: ' + msg + ' — nothing written')

P = open(a.progress, encoding='utf-8').read()
H = open(a.history, encoding='utf-8').read()
NL = '\r\n' if '\r\n' in P else '\n'
P = P.replace('\r\n', '\n'); H_nl = '\r\n' if '\r\n' in H else '\n'; H = H.replace('\r\n', '\n')

# ---- 1. the current record ----
m = re.search(r'^## Текущее состояние \(обновлено: ([^\n]*)\)\n', P, re.M)
if not m: stop('heading «## Текущее состояние (обновлено: …)» not found in PROGRESS.md')
o = P.find('\n**Открыто:**', m.end())
if o < 0: stop('«**Открыто:**» not found after «Текущее состояние»')
old = P[m.end():o].strip()
if not old: stop('the current record is empty')
old_one = ' '.join(l.strip() for l in old.split('\n') if l.strip())
lead = re.match(r'\*\*(.+?)\*\*', old_one)
lead = lead.group(1) if lead else old_one[:80]

if a.when: when = a.when
else:
    d = re.match(r'(\d{4}-\d{2}-\d{2})(?:,\s*(\d{1,2}:\d{2}))?', m.group(1))
    if not d: stop('no date in the heading; give --when')
    when = d.group(1)
    if d.group(2): when += ', ' + d.group(2)
    else:
        mt = datetime.datetime.fromtimestamp(os.path.getmtime(a.progress))
        if mt.date().isoformat() == d.group(1): when += mt.strftime(', %H:%M')

new = open(a.entry, encoding='utf-8').read().strip()
if not new: stop('the new record is empty')
new = new + f' - **Предыдущая запись ({lead})** — в `docs/HISTORY.md`, «Журнал состояний».'
heading = f'## Текущее состояние (обновлено: {a.date} — {a.title})\n'
P2 = P[:m.start()] + heading + '\n' + new + '\n' + P[o:]

# ---- journal of states in HISTORY.md ----
j = re.search(r'^## Журнал состояний[^\n]*\n', H, re.M)
if not j: stop('«## Журнал состояний» not found in HISTORY.md')
first = re.search(r'^- ', H[j.end():], re.M)
if not first: stop('no record «- …» under «Журнал состояний»')
ins = j.end() + first.start()
H2 = H[:ins] + f'- {when} — {old_one}\n' + H[ins:]

# ---- 2. «Сделано»: new stage on top, more than three — the oldest to HISTORY ----
s = re.search(r'^## Сделано[^\n]*\n', P2, re.M)
nx = re.search(r'^## ', P2[s.end():], re.M) if s else None
if not s or not nx: stop('section «## Сделано …» not found')
sec_start, sec_end = s.end(), s.end() + nx.start()
sec = P2[sec_start:sec_end]
blocks = re.split(r'(?m)^(?=### Этап \d+)', sec)
intro, stages = blocks[0], [b for b in blocks[1:]]
if a.stage:
    st = open(a.stage, encoding='utf-8').read().strip()
    if not re.match(r'### Этап \d+', st): stop('--stage must start with «### Этап N — …»')
    stages.insert(0, st + '\n\n')
num = lambda b: int(re.match(r'### Этап (\d+)', b).group(1))
if len({num(b) for b in stages}) < len(stages): stop('the stage from --stage is already in «Сделано»')
num = lambda b: int(re.match(r'### Этап (\d+)', b).group(1))
keep, move = stages[:3], stages[3:]
for b in move:
    if re.search(rf'^### Этап {num(b)}\b', H2, re.M): stop(f'«### Этап {num(b)}» is already in HISTORY.md')
if move:
    k = min(num(b) for b in keep) - 1
    intro2, n = re.subn(r'Этапы 1–\d+', f'Этапы 1–{k}', intro, count=1)
    if not n: stop('line «Этапы 1–K — в `docs/HISTORY.md` …» not found in «Сделано»')
    e = re.search(r'^## Этапы 40 и дальше[^\n]*\n', H2, re.M)
    if not e: stop('«## Этапы 40 и дальше» not found in HISTORY.md')
    f2 = re.search(r'^### Этап ', H2[e.end():], re.M)
    pos = e.end() + (f2.start() if f2 else 0)
    H2 = H2[:pos] + ''.join(b.rstrip('\n') + '\n\n' for b in move) + H2[pos:]
else:
    intro2 = intro
P3 = P2[:sec_start] + intro2 + ''.join(b.rstrip('\n') + '\n\n' for b in keep) + P2[sec_end:]

# ---- report ----
print(f'old record → HISTORY.md «Журнал состояний»: «- {when} — {old_one[:90]}…» ({len(old_one)} chars)')
print(f'new record: {len(new)} chars' + ('  ⚠ longer than ≈ 15 lines (CLAUDE.md п. 5)' if len(new) > 2400 else ''))
print(f'heading: {heading.strip()}')
print('«Сделано»: ' + ', '.join(f'этап {num(b)}' for b in keep) + (f'; → HISTORY.md «Этапы 40 и дальше»: ' + ', '.join(f'этап {num(b)}' for b in move) + f'; «Этапы 1–{k}»' if move else '; nothing moved'))
print(f'PROGRESS.md: {len(P)} → {len(P3)} chars; HISTORY.md: {len(H)} → {len(H2)} chars')
if not a.write:
    print('dry run: nothing written (add --write)'); sys.exit()
open(a.progress, 'w', encoding='utf-8', newline='').write(P3.replace('\n', NL))
open(a.history, 'w', encoding='utf-8', newline='').write(H2.replace('\n', H_nl))
print('written: PROGRESS.md, docs/HISTORY.md')
