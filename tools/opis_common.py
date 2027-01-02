# =============================================================================
# opis_common.py — what opis-add.py and opis-find.py share (item С-30, owner
# 16.12.2026). THE ONE PLACE with the list of map windows of the date inventory:
# a new map (−4000 and on) — add its year to WINDOWS below, nothing else. Old rows
# need no recount: opis-find.py computes the windows from «Калиброванная, до н. э.»,
# the column «Окна карт» is only for the eye (it keeps what was known when the row
# was written). The check of a map (tools/c14.mjs) does not use the windows at all.
# =============================================================================
import os, re

WINDOWS = (-10000, -8000, -6000, -5000, -4000)   # map dates with an inventory window
HALF = 250                                # ± years

COORD = re.compile(r'([−-]?\d{1,3}[.,]\d+)\s*/\s*([−-]?\d{1,3}[.,]\d+)')   # as coordsOf() in tools/c14-load.mjs
def coords_of(text):
    """«(lat / lon)» in «Район» -> (lat, lon) or None."""
    m = COORD.search(text or '')
    if not m: return None
    lat, lon = (float(v.replace('−', '-').replace(',', '.')) for v in m.groups())
    return (lat, lon) if abs(lat) <= 90 and abs(lon) <= 180 else None

def cal_range(text):
    """«Калиброванная, до н. э.» -> (old, young), a single year -> (y, y), else None.
    The same reading as calOf() in tools/c14-load.mjs."""
    t = (text or '').replace('−', '-')
    m = re.search(r'(-?\d+)\s*…\s*(-?\d+)', t)
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        return min(a, b), max(a, b)
    m = re.match(r'\s*[≈~]?\s*(-?\d{1,6})\s*$', t)
    return (int(m.group(1)),) * 2 if m else None

def windows_of(a, b):
    """Map years whose window (±HALF) the range a … b touches."""
    return [y for y in WINDOWS if a <= y + HALF and b >= y - HALF]

# Lab numbers as a key for comparing (item С-32): letters and digits only; a Russian lab code is
# read as Latin («Ле-5387» = «Le-5387», «ГИН-6177» = «GIN-6177»). Only a cell that IS one lab
# number is transliterated («Beta (погр. …)» stays as before). A code that mixes both alphabets has
# look-alike letters typed by mistake («Тln-546» = «Tln-546»). The same reading — normLab() in tools/c14-load.mjs.
CYR = dict(zip('АБВГДЕЁЖЗИІЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'A B V G D E E ZH Z I I I K L M N O P R S T U F KH TS CH SH SH  Y  E IU IA'.split(' ')))
LOOK = dict(zip('АВЕКМНОРСТУХІ', 'ABEKMHOPCTYXI'))
ONE_LAB = re.compile(r'\s*[A-ZА-ЯЁІ][A-ZА-ЯЁІ.\s/–—-]{0,14}\d+[\s–—-]*[A-ZА-ЯЁІ]?\s*')
def lab_norm(s):
    s = (s or '').upper()
    if re.search('[А-ЯЁІ]', s) and ONE_LAB.fullmatch(s):
        t = LOOK if re.search('[A-Z]', re.match(r'\D*', s).group(0)) else CYR
        s = ''.join(t.get(c, CYR.get(c, c)) for c in s)
    return re.sub(r'[^A-Z0-9]', '', s)

# ---------- local bases (item С-45): dates without an open licence, Sources/Databases/local/ ----------
# The list — tools/c14-data/local-bases.tsv (no dates in it); a base's file has the columns of the
# date inventory. Coordinates — tools/c14-data/site-coords.tsv. The same reading — tools/c14-load.mjs.
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL_LIST = os.path.join(ROOT, 'tools', 'c14-data', 'local-bases.tsv')
SITE_COORDS = os.path.join(ROOT, 'tools', 'c14-data', 'site-coords.tsv')

def lab_keys(s):
    """Keys of ONE lab number written in several ways: «Lyon-7652 SacA-22613» -> LYON-7652 and SACA-22613,
    «ZK-0952» -> ZK-952. «A=B» (a repeated measurement) — only A; «A + B» (a combined date), a number with
    «?» or «*», no digits — no key. The same — labKeys() in tools/c14-load.mjs."""
    s = re.sub('[‐‑–—−]', '-', (s or '').upper().replace('\u00a0', ' ')).strip()
    s = re.split(r'\s*\(?=', s)[0]
    if '+' in s or '?' in s or '*' in s: return []
    out = []
    for c in [s] + re.split(r'[,;/()]|\s+(?=[A-ZА-ЯЁІ]{2,})', s):
        if re.search('[А-ЯЁІ]', c) and ONE_LAB.fullmatch(c):
            t = LOOK if re.search('[A-Z]', re.match(r'\D*', c).group(0)) else CYR
            c = ''.join(t.get(x, CYR.get(x, x)) for x in c)
        g = re.findall(r'[A-Z]+|\d+', c)
        if any(x.isdigit() for x in g) and any(not x.isdigit() for x in g):
            out.append('-'.join(str(int(x)) if x.isdigit() else x for x in g))
    return list(dict.fromkeys(out))

def first_part(s):
    """«Стоянка, слой» -> the site: up to the first comma outside brackets. The same — firstPart() in tools/c14-load.mjs."""
    depth = 0
    for i, c in enumerate(s):
        if c in '([': depth += 1
        elif c in ')]' and depth: depth -= 1
        elif c == ',' and not depth: return s[:i]
    return s.split(',')[0] if depth else s

def read_tsv(path):
    """A table with a header -> list of dicts; lines that start with «#» and empty lines are skipped."""
    ls = [l.rstrip('\r') for l in open(path, encoding='utf-8-sig').read().split('\n')]
    ls = [l for l in ls if l.strip() and not l.startswith('#')]
    h = ls[0].split('\t')
    return [dict(zip(h, l.split('\t') + [''] * len(h))) for l in ls[1:]]

def local_bases():
    """[(label, path of its file, its row of the list)] — the file may be absent (another computer)."""
    if not os.path.exists(LOCAL_LIST): return []
    return [(r['Метка'], os.path.join(ROOT, *r['Файл'].split('/')), r) for r in read_tsv(LOCAL_LIST)]

def site_coords(label):
    """{site: (lat, lon)} of one local base."""
    if not os.path.exists(SITE_COORDS): return {}
    return {r['Стоянка']: (float(r['Широта']), float(r['Долгота'])) for r in read_tsv(SITE_COORDS)
            if r['База'] == label and r['Широта'] and r['Долгота']}
