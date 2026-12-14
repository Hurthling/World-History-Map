#!/usr/bin/env python3
# =============================================================================
# pkg-close.py — close an applied package in the queues (item С-27 п. 2(в),
# owner 13.12.2026; applied 14.12, stage 75).
#
# Only the items named on the command line are closed (the list from «Как
# применено»): by the stop rule (docs/procedures/apply.md п. 31) a package may be
# applied only in part, so the script never closes «the whole section».
#
# In every corrections/queue-*.md, inside «## Ждут «применяй»», for each named item:
#   - its line (and its continuation lines) is removed from the queue;
#   - a group heading in bold («**Азия, чат 3 (…)**») with no items left is removed;
#   - one line «(Прежнее: <group> — <items> — применены <date>, этап N; «Как
#     применено» — `<report>`.)» is put above the older «(Прежнее: …)» lines;
#     an empty section gets «— пусто.»;
#   - the removed lines are appended to the «Как применено» file under
#     «## Строки очередей до закрытия (tools/pkg-close.py)» — so they move from
#     the queue to the archive, nothing is lost.
# Items of «С-N» (corrections/queue-site.md) are not touched: their status is
# written by hand in the record of the item. Items found only outside «Ждут
# «применяй»», or not found at all, are listed — nothing is done with them.
#
# Usage (run from the project folder):
#   python3 tools/pkg-close.py --stage N --report "archive/…/<Как применено>.md"
#                              [--date YYYY-MM-DD] [--write] [--queues-dir D] ITEMS…
#     ITEMS   «5000bc-222», «6-455», «3-364», «231» (a plain number only matches a
#             plain number), ranges «5000bc-222..229» or «6-455..6-458»
#     --report  path of the «Как применено» file, relative to corrections/
#     without --write: shows what would change; writes nothing
# =============================================================================
import argparse, datetime, glob, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ID_RE = r'(?:\d{1,4}bc-\d+|[СC]-\d+|\d+-\d+|\d{1,4})'
SECTION_RE = re.compile(r'^##\s+Ждут\s+«применяй»')
OLD_RE = re.compile(r'^\((Прежнее|Применено|Раньше)\b')

ap = argparse.ArgumentParser()
ap.add_argument('items', nargs='+'); ap.add_argument('--stage', required=True)
ap.add_argument('--report', required=True)
ap.add_argument('--date', default=datetime.date.today().isoformat())
ap.add_argument('--write', action='store_true')
ap.add_argument('--queues-dir', default=os.path.join(ROOT, 'corrections'))
a = ap.parse_args()

def expand(tok):
    m = re.fullmatch(r'(.*?)(\d+)\.\.(?:\1)?(\d+)', tok)
    if not m: return [tok]
    pre, x, y = m.group(1), int(m.group(2)), int(m.group(3))
    if y < x or y - x > 200: sys.exit(f'STOP: bad range {tok}')
    return [f'{pre}{i}' for i in range(x, y + 1)]

wanted = []
for t in a.items:
    for x in expand(t.strip(',')):
        if x not in wanted: wanted.append(x)
site = [x for x in wanted if re.match(r'[СC]-\d+$', x)]
wanted = [x for x in wanted if x not in site]

def item_id(line):
    # «- 5000bc-222 — …» or «- **6-455** — …» → id
    m = re.match(r'^-\s+\**(' + ID_RE + r')\**(?=[\s—:.,(*]|$)', line)
    return m.group(1) if m else None

def compress(ids):
    # «5000bc-222, 5000bc-223, 5000bc-224» → «5000bc-222 … 224»
    out, i = [], 0
    def split(x):
        m = re.match(r'^(.*?)(\d+)$', x); return m.group(1), int(m.group(2))
    while i < len(ids):
        p, n = split(ids[i]); j = i
        while j + 1 < len(ids) and split(ids[j + 1]) == (p, split(ids[j])[1] + 1): j += 1
        out.append(ids[i] if j == i else f'{ids[i]} … {split(ids[j])[1]}' if j > i + 1 else f'{ids[i]}, {split(ids[j])[1]}')
        i = j + 1
    return ', '.join(out)

d = datetime.date.fromisoformat(a.date)
stamp = f'применены {d:%d.%m.%Y}, этап {a.stage}; «Как применено» — `{a.report}`.'
found, moved_lines, changes = {}, [], {}
elsewhere = {}

for qf in sorted(glob.glob(os.path.join(a.queues_dir, 'queue-*.md'))):
    raw = open(qf, encoding='utf-8').read()
    nl = '\r\n' if '\r\n' in raw else '\n'
    L = raw.replace('\r\n', '\n').split('\n')
    # items outside «Ждут «применяй»» — only to report
    in_sec = False
    for ln in L:
        if SECTION_RE.match(ln): in_sec = True; continue
        if re.match(r'^##\s', ln): in_sec = False
        i = item_id(ln) if not in_sec else None
        if i in wanted: elsewhere.setdefault(i, os.path.basename(qf))
    out, i, touched = [], 0, False
    while i < len(L):
        ln = L[i]
        if not SECTION_RE.match(ln):
            out.append(ln); i += 1; continue
        # the section: from its heading to the next «## »
        j = i + 1
        while j < len(L) and not re.match(r'^##\s', L[j]): j += 1
        sec = L[i + 1:j]
        # parse: groups (bold heading lines), item blocks, old lines, other
        blocks, k = [], 0          # each: (kind, lines, id)
        while k < len(sec):
            s = sec[k]
            iid = item_id(s)
            if iid:
                b = [s]; k += 1
                while k < len(sec) and sec[k].strip() and not sec[k].startswith(('- ', '(', '**', '#', '— ')):
                    b.append(sec[k]); k += 1
                blocks.append(('item', b, iid)); continue
            if re.match(r'^\*\*[^*].*\*\*\s*$', s.strip()) or (s.startswith('**') and not s.startswith('- ')):
                blocks.append(('group', [s], None))
            elif OLD_RE.match(s) or s.startswith('— пусто'):
                blocks.append(('old', [s], None))
            else:
                blocks.append(('other', [s], None))
            k += 1
        closed = [b for b in blocks if b[0] == 'item' and b[2] in wanted]
        if not closed:
            out.append(ln); out.extend(sec); i = j; continue
        touched = True
        for b in closed: found[b[2]] = os.path.basename(qf)
        # group names whose items all go
        groups, cur = [], None
        for b in blocks:
            if b[0] == 'group': cur = [b, []]; groups.append(cur)
            elif b[0] == 'item' and cur is not None: cur[1].append(b)
            elif b[0] == 'old': cur = None
        dead_groups = [g for g in groups if g[1] and all(x[2] in wanted for x in g[1])]
        gname = '; '.join(re.sub(r'\s*\(.*$', '', g[0][1][0].strip().strip('*')).strip() for g in dead_groups)
        drop = {id(b) for b in closed} | {id(g[0]) for g in dead_groups}
        moved_lines.append((os.path.basename(qf), [l for b in blocks if id(b) in drop for l in b[1]]))
        keep = [b for b in blocks if id(b) not in drop]
        left_items = [b for b in keep if b[0] == 'item']
        ids = sorted((b[2] for b in closed), key=lambda x: (re.sub(r'\d+$', '', x), int(re.search(r'\d+$', x).group())))
        newline = f'(Прежнее: {gname + " — " if gname else ""}{compress(ids)} — {stamp})'
        # rebuild: everything before the first «old» line, then the new line, then the old lines
        body = [l for b in keep if b[0] != 'old' for l in b[1]]
        olds = [b for b in keep if b[0] == 'old']
        while body and not body[-1].strip(): body.pop()
        while body and not body[0].strip(): body.pop(0)
        sec_new = ['']
        if not left_items:
            body = [l for l in body if l.strip()]   # nothing waits: drop leftovers of spacing
            sec_new += ['— пусто.']
        else:
            sec_new += body
        old_texts = []
        for b in olds:
            t = b[1][0]
            if t.startswith('— пусто.'):
                rest = t[len('— пусто.'):].strip()
                if rest: old_texts.append(rest)
            else: old_texts.append(t)
        sec_new += ['', newline] + [x for t in old_texts for x in ('', t)] + ['']
        out.append(ln); out.extend(sec_new)
        changes.setdefault(os.path.basename(qf), []).append((ids, newline, len(left_items)))
        i = j
    if touched and a.write:
        open(qf, 'w', encoding='utf-8', newline='').write('\n'.join(out).replace('\n', nl))

# ---- report ----
for q, ch in changes.items():
    for ids, nlx, left in ch:
        print(f'{q}: closed {len(ids)} — {compress(ids)}; still waiting there: {left}')
        print(f'    + {nlx[:200]}')
missing = [x for x in wanted if x not in found]
for x in missing:
    print(f'NOT CLOSED: {x} — ' + (f'found only outside «Ждут «применяй»» ({elsewhere[x]})' if x in elsewhere else 'not found in any queue'))
for x in site:
    print(f'BY HAND: {x} — status in the record of the item (corrections/queue-site.md)')
rep = os.path.join(a.queues_dir, a.report)
if not changes:
    print('nothing to close'); sys.exit(1 if missing else 0)
if not a.write:
    print(f'dry run: nothing written (add --write); the removed lines would go to {a.report}' + ('' if os.path.exists(rep) else ' — ⚠ file does not exist yet'))
    sys.exit()
if os.path.exists(rep):
    with open(rep, 'a', encoding='utf-8') as f:
        f.write(f'\n\n## Строки очередей до закрытия (tools/pkg-close.py, {d:%d.%m.%Y})\n')
        for q, lines in moved_lines:
            f.write(f'\n`corrections/{q}`:\n\n' + '\n'.join(lines) + '\n')
    print(f'written: queues ({", ".join(changes)}); removed lines → {a.report}')
else:
    print(f'written: queues ({", ".join(changes)}); ⚠ {a.report} not found — removed lines are printed below:')
    for q, lines in moved_lines: print(f'--- {q}'); print('\n'.join(lines))
