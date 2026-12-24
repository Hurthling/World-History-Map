#!/usr/bin/env bash
# =============================================================================
# build-local.sh — builds the map data in a work copy of the project (~/mapw),
# not in the project folder itself (С-17, С-18 — 30.11.2026; С-19 — 07.12.2026).
#
# Why: the project folder is a mounted Windows folder; a build there takes more
# than 3 minutes (longer than one shell call may run), and a build in the cloud
# container may download a fresh historical-basemaps (other maps change silently).
# One shell call may run at most 3 minutes. Since С-19 (07.12.2026) finished zones are
# remembered between builds (tools/zone-cache.mjs), so a package of 4 maps takes ≈ 30 s
# and all 55 maps ≈ 25 s; if a build still does not fit (many new zones), the zones made
# so far are kept and the script ends with code 2 — run the same command again.
#
# Steps:
#   1. copy the project to ~/mapw (without Sources, Suggestions, Claude outputs,
#      .git, _to_delete, *.tgz, *.exe; WITH tools/.cache — otherwise the build downloads
#      a fresh source — but without its parts the build does not read: patched/ (the
#      build writes it), svg/, img/, examples/ of historical-basemaps). The big parts
#      that change rarely — node_modules and the source cache (historical-basemaps, etopo,
#      natural-earth) — are copied only when their stamp changed (package-lock.json, the
#      source's git commit and file list): checking them file by file on the mounted
#      folder took ≈ 25 of ≈ 27 s (С-19). --copy-all copies them anyway.
#      The first copy in a new session (≈ 175 MB) can take longer than one call: the copy
#      stops after COPY_LIMIT seconds — run the same command again;
#   2. YEARS=<years> node tools/build-data.mjs in ~/mapw, all maps of the package in one
#      process (with --full: without YEARS — every map and the shared files); the full output
#      goes to a log file; the build is stopped when the time of this call is nearly up:
#      then only the zone cache goes back into the project, and the code is 2 (run again);
#   3. data/ and the zone cache back into the project (only files whose content changed);
#   4. git status data/ — which maps changed; with years given, any other changed
#      map is printed as UNEXPECTED.
#
# Usage (from the project root):
#   bash tools/build-local.sh -5000 -6000  — build only these maps (the package's years, any number)
#   bash tools/build-local.sh --full       — full build: every map and the shared files (when
#                                            something shared changed: palette, map code, rivers)
#   bash tools/build-local.sh --historical — only the historical maps (tools/historical/), when their
#                                            periods are in corrections/historical/publish.json
#   bash tools/build-local.sh --copy-only  — only step 1 (e.g. at the start of a session)
#   --no-cache  — build without the zone cache (to check that it gives the same files)
#   --copy-all  — copy node_modules and the source cache even if their stamp is the same
# Environment: MAPW — work copy (default ~/mapw);
#              LOG  — build output (default "Claude outputs/build-local/build-<date-time>.log");
#              COPY_LIMIT — seconds for step 1 (default 100);
#              CALL_LIMIT — seconds for the whole call (default 165; one shell call ≤ 180 s).
# Exit code: 0 — built (warnings may be printed); 1 — build failed or stopped (stop rule);
#            2 — not finished in this call (copy or maps): run the same command again.
# =============================================================================
set -uo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${MAPW:-$HOME/mapw}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
LOG="${LOG:-$SRC/Claude outputs/build-local/build-$STAMP.log}"
COPY_ONLY=0; FULL=0; HIST=0; NOCACHE=0; COPY_ALL=0
EXPECTED=()
for a in "$@"; do
  case "$a" in
    --copy-only) COPY_ONLY=1 ;;
    --full) FULL=1 ;;
    --historical) HIST=1 ;;
    --no-cache) NOCACHE=1 ;;
    --copy-all) COPY_ALL=1 ;;
    *) if [[ "$a" =~ ^-?[0-9]+$ ]]; then EXPECTED+=("$a"); else echo "STOP: unknown argument: $a"; exit 1; fi ;;
  esac
done
if [ $HIST -eq 1 ] && { [ $FULL -eq 1 ] || [ ${#EXPECTED[@]} -gt 0 ]; }; then echo "STOP: --historical goes alone (--full makes the historical maps too)"; exit 1; fi
if [ $COPY_ONLY -eq 0 ] && [ $FULL -eq 0 ] && [ $HIST -eq 0 ] && [ ${#EXPECTED[@]} -eq 0 ]; then
  echo "STOP: give the years of the package (e.g. bash tools/build-local.sh -5000 -6000),"
  echo "      or --full for the full build (every map and the shared files)."
  exit 1
fi
COPY_LIMIT="${COPY_LIMIT:-100}"
CALL_LIMIT="${CALL_LIMIT:-165}"
T0=$(date +%s)
elapsed() { echo $(( $(date +%s) - T0 )); }

# 0. Never let the build download the source: without the cache it would clone a fresh
#    historical-basemaps and other maps would change unnoticed (stage 56).
if [ ! -d "$SRC/tools/.cache/historical-basemaps/geojson" ]; then
  echo "STOP: no tools/.cache/historical-basemaps/geojson in the project — the build would download a fresh source."
  echo "      Do not build; ask the owner (rule: CLAUDE.md, item 31)."
  exit 1
fi
case "$DEST" in *[!\ -~]*) echo "STOP: work copy path must be Latin only (h5wasm), got: $DEST"; exit 1;; esac

# 1. Copy the project to the work copy
#    Stamp of the big, rarely changed parts (read from a few files only — fast on the mount)
heavy_stamp() {
  {
    md5sum "$SRC/package-lock.json" 2>/dev/null | cut -d' ' -f1
    git -C "$SRC/tools/.cache/historical-basemaps" rev-parse HEAD 2>/dev/null
    ls -l --time-style=+%s "$SRC/tools/.cache/historical-basemaps/geojson" "$SRC/tools/.cache/etopo" "$SRC/tools/.cache/natural-earth" 2>/dev/null
  } | md5sum | cut -d' ' -f1
}
mkdir -p "$DEST"
HSTAMP="$(heavy_stamp)"
SKIP_HEAVY=()
if [ $COPY_ALL -eq 0 ] && [ -d "$DEST/node_modules" ] && [ -f "$DEST/.heavy-stamp" ] && [ "$(cat "$DEST/.heavy-stamp")" = "$HSTAMP" ]; then
  SKIP_HEAVY=(--exclude='/node_modules/' --exclude='/tools/.cache/historical-basemaps/' \
              --exclude='/tools/.cache/etopo/' --exclude='/tools/.cache/natural-earth/')
fi
timeout "$COPY_LIMIT" rsync -a --delete \
  --exclude='/Sources/' --exclude='/Suggestions/' --exclude='/Claude outputs/' \
  --exclude='/.git/' --exclude='/_to_delete/' --exclude='*.tgz' --exclude='*.exe' \
  --exclude='/tools/.cache/patched/' --exclude='/tools/.cache/historical-basemaps/svg/' \
  --exclude='/tools/.cache/historical-basemaps/img/' --exclude='/tools/.cache/historical-basemaps/examples/' \
  --exclude='/.heavy-stamp' --exclude='/.build-state' \
  "${SKIP_HEAVY[@]}" "$SRC/" "$DEST/"
RS=$?
T1=$(date +%s)
if [ $RS -eq 124 ]; then
  echo "copy -> $DEST: not finished in $COPY_LIMIT s (first copy of the session). Run the same command again — it goes on where it stopped."
  exit 2
elif [ $RS -ne 0 ]; then
  echo "STOP: copy to $DEST failed (rsync exit code $RS)"; exit 1
fi
[ ${#SKIP_HEAVY[@]} -eq 0 ] && echo "$HSTAMP" > "$DEST/.heavy-stamp"
echo "copy -> $DEST: $((T1 - T0)) s$([ ${#SKIP_HEAVY[@]} -gt 0 ] && echo ' (node_modules and source cache unchanged, not checked)')"
[ $COPY_ONLY -eq 1 ] && exit 0

mkdir -p "$(dirname "$LOG")"
NC_ENV=""; [ $NOCACHE -eq 1 ] && NC_ENV=1

# The zone cache back into the project (also after a stopped build: nothing made is lost)
copy_back_cache() {
  [ -d "$DEST/tools/.cache/zone-clips" ] || return 0
  mkdir -p "$SRC/tools/.cache/zone-clips"
  rsync -rc --delete "$DEST/tools/.cache/zone-clips/" "$SRC/tools/.cache/zone-clips/" \
    || echo "NOTE: the zone cache was not copied back (the next build is slower, nothing else)"
}
# data/ and the zone cache back into the project: only changed files
copy_back() {
  rsync -rc "$DEST/data/" "$SRC/data/" || { echo "STOP: copying data/ back failed"; exit 1; }
  copy_back_cache
}

# Short summary of the build output: checks per map and the global ones (the full text is in the log)
summary() {
  awk '/^ +-?[0-9]+ +[0-9]+ shapes/ {y=$1; order[++n]=y}
       /^ *colour / {c[y]++} /^ *hash colour/ {h[y]++}
       /^ *zone cache: / {r+=$3; m+=$5}
       END { for (i=1;i<=n;i++) { y=order[i]; if (c[y]+h[y]) printf "map %s: colour warnings %d, hash colour %d\n", y, c[y], h[y] }
             printf "maps built: %d (the others have no colour checks or no warnings); zone cache: %d reused, %d made\n", n, r, m }' "$1"
  grep -E "^ *(! |registry|Done:|Partial build)" "$1" | sed 's/^ *//'
}

# 2. Build: all maps of the package in one process (С-19). Finished zones come from the zone
#    cache, so a package of 4 maps takes ≈ 30 s and all 55 maps ≈ 25 s (07.12.2026).
#    If the time of this call is up (many new zones, the cache is empty or the coast of a year
#    changed), the zones made so far are kept in the cache, data/ in the project stays as it
#    was, and the script ends with code 2: run the same command again — it is faster each time.
#    Two stops in a row without new zones in the cache — STOP (stop rule).
FP=$(cd "$DEST" && { cat .heavy-stamp 2>/dev/null; echo "nocache=$NOCACHE full=$FULL hist=$HIST"; find corrections tools src translations package.json -type f ! -path 'tools/.cache/*' -print0 | sort -z | xargs -0 md5sum; } | md5sum | cut -d' ' -f1)
ARGS="${EXPECTED[*]} full=$FULL hist=$HIST"
STATE="$DEST/.build-state"
STOPS=0; LASTZONES=-1
if [ -f "$STATE" ] && [ "$(sed -n 1p "$STATE")" = "$ARGS" ] && [ "$(sed -n 2p "$STATE")" = "$FP" ]; then
  STOPS="$(sed -n 3p "$STATE")"; LASTZONES="$(sed -n 4p "$STATE")"
fi
count_zones() { cat "$DEST"/tools/.cache/zone-clips/*.json 2>/dev/null | grep -o '"[0-9a-f]\{40\}":' | wc -l; }
LEFT=$(( CALL_LIMIT - $(elapsed) )); [ $LEFT -lt 20 ] && LEFT=20
if [ $FULL -eq 1 ]; then YEARS_ENV=""; echo "build: FULL (every map and the shared files), limit $LEFT s"
elif [ $HIST -eq 1 ]; then YEARS_ENV=""; echo "build: historical maps only, limit $LEFT s"
else YEARS_ENV="$(IFS=,; echo "${EXPECTED[*]}")"; echo "build: maps $YEARS_ENV, limit $LEFT s"; fi
( cd "$DEST" && HISTORICAL="$HIST" YEARS="$YEARS_ENV" NO_ZONE_CACHE="$NC_ENV" timeout -k 5 "$LEFT" node tools/build-data.mjs ) > "$LOG" 2>&1
STATUS=$?
T2=$(date +%s)
echo "build: $((T2 - T1)) s, exit code $STATUS; full output: ${LOG#$SRC/}"
if [ $STATUS -eq 124 ] || [ $STATUS -eq 143 ]; then
  copy_back_cache
  Z=$(count_zones)
  echo "--- last lines of the build output ---"; tail -n 5 "$LOG"
  echo "not finished in $LEFT s; zones in the cache: $Z (before: $([ "$LASTZONES" -ge 0 ] && echo "$LASTZONES" || echo '—')); data/ in the project is unchanged."
  if [ "$STOPS" -ge 1 ] && [ "$Z" -le "$LASTZONES" ]; then
    rm -f "$STATE"
    echo "STOP: stopped again without new zones in the cache — stop rule (CLAUDE.md item 31): ask the owner."
    exit 1
  fi
  { echo "$ARGS"; echo "$FP"; echo $((STOPS + 1)); echo "$Z"; } > "$STATE"
  echo "NOT FINISHED (code 2, not a failure): run the same command again — the zones made so far are kept."
  exit 2
fi
rm -f "$STATE"
if [ $STATUS -ne 0 ]; then
  echo "--- last lines of the build output ---"; tail -n 25 "$LOG"
  echo "STOP: the build failed; data/ in the project is unchanged."
  exit 1
fi
echo "--- build checks (from the log) ---"
summary "$LOG"

# 3. data/ and the zone cache back into the project: only files whose content changed
copy_back
STALE=$(comm -23 <(cd "$SRC/data" && find . -type f | sort) <(cd "$DEST/data" && find . -type f | sort))
if [ -n "$STALE" ]; then
  echo "NOTE: files in data/ of the project that the build no longer makes (delete them, needs delete permission):"
  echo "$STALE" | sed 's/^\./  data/'
fi
echo "copy back: $(( $(date +%s) - T2 )) s; total: $(elapsed) s"

# 4. Which maps changed
cd "$SRC"
CHANGED=$(git status --porcelain -- data/ | sed 's/^...//')
if [ -z "$CHANGED" ]; then echo "data/: no changes"; exit 0; fi
echo "--- data/ changed ---"
echo "$CHANGED" | sed 's/^/  /'
[ $FULL -eq 1 ] && exit 0
if [ $HIST -eq 1 ]; then
  # Years before the published periods must not change in a build of historical maps
  FROM=$(node -e 'console.log(Math.min(...JSON.parse(require("fs").readFileSync("data/index.json","utf8")).years.filter(e=>e.historical).map(e=>e.year)))')
  while IFS= read -r f; do
    y=$(echo "$f" | sed -nE 's#^data/(borders/world|coast/[a-z_]+)_(-?[0-9]+)\.json$#\2#p')
    [ -n "$y" ] && [ "$y" -lt "$FROM" ] && echo "UNEXPECTED: $f changed — find out why before the version"
  done <<< "$CHANGED"
  exit 0
fi
UNEXP=""
while IFS= read -r f; do
  y=$(echo "$f" | sed -nE 's#^data/(borders/world|coast/[a-z_]+)_(-?[0-9]+)\.json$#\2#p')
  [ -z "$y" ] && continue
  ok=0; for e in "${EXPECTED[@]}"; do [ "$y" = "$e" ] && ok=1; done
  [ $ok -eq 0 ] && UNEXP="$UNEXP  $f"$'\n'
done <<< "$CHANGED"
if [ -n "$UNEXP" ]; then
  echo "UNEXPECTED: maps outside the package (${EXPECTED[*]}) changed — find out why before the version"
  echo "            (or they are from an earlier build not yet saved as a version):"
  printf "%s" "$UNEXP"
else
  echo "only the expected maps changed (${EXPECTED[*]})"
fi
exit 0
