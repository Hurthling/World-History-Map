# =============================================================================
# opis_common.py — what opis-add.py and opis-find.py share (item С-30, owner
# 16.12.2026). THE ONE PLACE with the list of map windows of the date inventory:
# a new map (−4000 and on) — add its year to WINDOWS below, nothing else. Old rows
# need no recount: opis-find.py computes the windows from «Калиброванная, до н. э.»,
# the column «Окна карт» is only for the eye (it keeps what was known when the row
# was written). The check of a map (tools/c14.mjs) does not use the windows at all.
# =============================================================================
import re

WINDOWS = (-10000, -8000, -6000, -5000)   # map dates with an inventory window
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
