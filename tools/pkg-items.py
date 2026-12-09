#!/usr/bin/env python3
# =============================================================================
# pkg-items.py — print only the parts of the archives that an «apply» package
# needs (item С-23, part 1; owner 09.12.2026).
#
# The package is the list of items in the sections «Ждут «применяй»» of all
# corrections/queue-*.md. For each item the script prints
#   - the queue line (decision, archive link);
#   - the owner's decision rows: table rows whose first cell is the item number
#     (the main table and every «Круг N» table of the archive file);
#   - the item's section of the archive file: from the heading «## <number>»
#     up to the next heading of the same or a higher level.
# The archive is not printed as a whole. If an item has no section, the script
# says so: that is an error of the record (ask the owner or postpone the item;
# do not read neighbouring sections to fill the gap).
#
# Usage (run from the project folder):
#   python3 tools/pkg-items.py                  # the whole package from the queues
#   python3 tools/pkg-items.py --list           # only the list: number, archive, size
#   python3 tools/pkg-items.py 3-360 6-447 230  # these items (queues first, then archive search)
#   options: --queues-dir D (default corrections), --archive-dir D (default <queues-dir>/archive),
#            --no-rows (skip decision rows), --no-queue (skip queue lines)
#
# An item number is «3-360», «6-447», «5000bc-194», «1-28» or a plain «230».
# Bullets of the section whose bold lead is not a number (e.g. «Кюльтепе I»)
# are printed as they are, with the «Круг N» intro section the line points to.
# =============================================================================
import argparse, glob, os, re, sys

ID_RE = r'(?:\d{1,4}bc-\d+|[СC]-\d+|\d+-\d+|\d{1,4})'
SECTION_RE = re.compile(r'^##\s+Ждут\s+«применяй»')
BULLET_RE = re.compile(r'^-\s+\*\*(.+?)\*\*')
PATH_RE = re.compile(r'`((?:corrections/)?archive/[^`]+?\.md)`')
HEAD_RE = re.compile(r'^(#{1,6})\s+(.*)$')
KRUG_RE = re.compile(r'«?(Круг\s+\d+)»?')


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read().split('\n')


def norm_archive(p, qdir):
    p = p.replace('corrections/', '', 1) if p.startswith('corrections/') else p
    return os.path.join(qdir, p)


def package_from_queues(qdir):
    """Return list of entries {id, label, line, queue, archive}."""
    entries = []
    for qf in sorted(glob.glob(os.path.join(qdir, 'queue-*.md'))):
        lines = read(qf)
        in_sec, default_arch, prev_arch, i = False, None, None, 0
        while i < len(lines):
            ln = lines[i]
            if SECTION_RE.match(ln):
                in_sec, default_arch, prev_arch = True, None, None
                i += 1
                continue
            if in_sec and re.match(r'^##\s', ln):
                in_sec = False
            if in_sec:
                m = BULLET_RE.match(ln)
                h = HEAD_RE.match(ln)
                if m:
                    block = [ln]
                    j = i + 1
                    while j < len(lines) and lines[j].strip() and not lines[j].startswith('- ') and not lines[j].startswith('('):
                        block.append(lines[j]); j += 1
                    text = '\n'.join(block)
                    lead = m.group(1).strip()
                    idm = re.match(r'^(' + ID_RE + r')\b', lead)
                    pm = PATH_RE.search(text)
                    if pm:
                        arch = norm_archive(pm.group(1), qdir)
                    elif 'там же' in text and prev_arch:
                        arch = prev_arch      # «там же» = the archive of the previous bullet
                    else:
                        arch = default_arch
                    prev_arch = arch or prev_arch
                    entries.append(dict(id=idm.group(1) if idm else None, label=lead,
                                        line=text, queue=qf, archive=arch))
                    i = j
                    continue
                if h and len(h.group(1)) >= 3:
                    idm = re.match(r'^(' + ID_RE + r')[.\s—:]', h.group(2) + ' ')
                    if idm:
                        entries.append(dict(id=idm.group(1), label=idm.group(1), line=ln,
                                            queue=qf, archive=qf))
                elif not ln.startswith('(') and ln.strip():
                    pm = PATH_RE.search(ln)
                    if pm:
                        default_arch = norm_archive(pm.group(1), qdir)
            i += 1
    return entries


def find_section(lines, item_id):
    """Section of «## <id>.» (level 2..4) up to the next heading of same or higher level."""
    pat = re.compile(r'^(#{2,4})\s+' + re.escape(item_id) + r'(?=[.\s—:(])')
    for i, ln in enumerate(lines):
        m = pat.match(ln)
        if m:
            level = len(m.group(1))
            j = i + 1
            while j < len(lines):
                h = HEAD_RE.match(lines[j])
                if h and len(h.group(1)) <= level:
                    break
                j += 1
            return i, j
    return None


def find_krug(lines, krug):
    for i, ln in enumerate(lines):
        h = HEAD_RE.match(ln)
        if h and h.group(2).startswith(krug):
            level = len(h.group(1))
            j = i + 1
            while j < len(lines):
                h2 = HEAD_RE.match(lines[j])
                if h2 and len(h2.group(1)) <= level + 1 and not (h2.group(1) == '#' * (level + 1) and False):
                    # stop at the next heading of the same level or an item heading
                    if len(h2.group(1)) <= level:
                        break
                j += 1
            return i, j
    return None


def decision_rows(lines, item_id):
    rows, head = [], ''
    cell = re.compile(r'^\|\s*(?:\*\*)?(?:' + re.escape(item_id) + r')(?:\*\*)?\s*\|')
    for ln in lines:
        h = HEAD_RE.match(ln)
        if h:
            head = h.group(2)
        if cell.match(ln):
            rows.append((head, ln))
    return rows


def search_archive(adir, item_id):
    """Find archive files that contain a «## <id>» section heading."""
    pat = re.compile(r'^#{2,4}\s+' + re.escape(item_id) + r'(?=[.\s—:(])')
    hits = []
    files = sorted(glob.glob(os.path.join(os.path.dirname(adir), 'queue-*.md')))
    files += sorted(glob.glob(os.path.join(adir, '**', '*.md'), recursive=True))
    for f in files:
        if os.path.basename(f) == 'README.md':
            continue
        try:
            for ln in read(f):
                if pat.match(ln):
                    hits.append(f); break
        except OSError:
            pass
    return hits


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('ids', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--queues-dir', default='corrections')
    ap.add_argument('--archive-dir')
    ap.add_argument('--no-rows', action='store_true')
    ap.add_argument('--no-queue', action='store_true')
    a = ap.parse_args()
    qdir = a.queues_dir
    adir = a.archive_dir or os.path.join(qdir, 'archive')

    entries = package_from_queues(qdir)
    if a.ids:
        by_id = {e['id']: e for e in entries if e['id']}
        sel = []
        for i in a.ids:
            if i in by_id:
                sel.append(by_id[i])
            else:
                hits = search_archive(adir, i)
                sel.append(dict(id=i, label=i, line='', queue=None,
                                archive=hits[0] if hits else None,
                                note=('не в разделах «Ждут «применяй»»; раздел найден поиском (очереди, затем архив)' if hits
                                      else 'не в разделах «Ждут «применяй»» и нет раздела ни в очередях, ни в архиве')))
        entries = sel

    if not entries:
        print('Пакет пуст: в разделах «Ждут «применяй»» нет пунктов.')
        return 0

    cache, given, total_arch = {}, 0, 0
    seen_arch = set()
    problems = []

    def lines_of(p):
        if p not in cache:
            cache[p] = read(p)
        return cache[p]

    if a.list:
        for e in entries:
            size = ''
            if e['archive'] and os.path.exists(e['archive']):
                size = ' (%d КБ)' % (os.path.getsize(e['archive']) // 1024)
            print('%s\t%s%s' % (e['label'], e['archive'] or '— нет ссылки —', size))
        return 0

    for e in entries:
        item = e['id']
        print('=' * 78)
        print('# %s' % e['label'])
        if e.get('note'):
            print('(%s)' % e['note'])
        if e['line'] and not a.no_queue:
            print('Очередь (%s):' % os.path.basename(e['queue']))
            print(e['line'])
        arch = e['archive']
        if not arch or not os.path.exists(arch):
            problems.append('%s: нет файла архива (%s)' % (e['label'], arch))
            print('!! Нет файла архива — ошибка записи: вопрос владельцу или «отложено».')
            continue
        print('Архив: %s' % arch)
        if arch not in seen_arch:
            seen_arch.add(arch)
            total_arch += os.path.getsize(arch)
        lines = lines_of(arch)
        if item:
            if not a.no_rows:
                for head, row in decision_rows(lines, item):
                    given += len(row)
                    print('Строка решения [%s]:' % head)
                    print(row)
            sec = find_section(lines, item)
            if sec:
                text = '\n'.join(lines[sec[0]:sec[1]]).rstrip()
                given += len(text.encode())
                print('--- раздел пункта ---')
                print(text)
            else:
                problems.append('%s: нет раздела «## %s» в архиве' % (item, item))
                print('!! Раздела «## %s» в архиве нет — ошибка записи: вопрос владельцу или «отложено» '
                      '(соседние разделы не читать).' % item)
        else:
            km = KRUG_RE.search(e['line'])
            sec = find_krug(lines, km.group(1)) if km else None
            if sec:
                text = '\n'.join(lines[sec[0]:sec[1]]).rstrip()
                given += len(text.encode())
                print('--- введение «%s» ---' % km.group(1))
                print(text)
            else:
                problems.append('%s: нет номера и ссылки на раздел «Круг N»' % e['label'])
                print('!! У строки нет номера и ссылки на «Круг N» — ошибка записи.')
    print('=' * 78)
    print('Итого выдано ≈ %.1f КБ; архивы целиком — %.1f КБ.' % (given / 1024, total_arch / 1024))
    if problems:
        print('ОШИБКИ ЗАПИСИ (%d):' % len(problems))
        for p in problems:
            print('  - ' + p)
    return 1 if problems else 0


if __name__ == '__main__':
    sys.exit(main())
