#!/usr/bin/env bash
# =============================================================================
# build-local.sh — builds the map data in a work copy of the project (~/mapw),
# not in the project folder itself (С-17, 30.11.2026).
#
# Why: the project folder is a mounted Windows folder; a build there takes more
# than 3 minutes (longer than one shell call may run), and a build in the cloud
# container may download a fresh historical-basemaps (other maps change silently).
# Even in ~/mapw the FULL build takes 4–5 minutes on the owner's machine (2 cores),
# so by default only the maps of the package are built (С-18, 30.11.2026): the years
# go to build-data.mjs as YEARS; the other maps and shared files stay as they are.
#
# Steps:
#   1. copy the project to ~/mapw (without Sources, Suggestions, Claude outputs,
#      .git, _to_delete, *.tgz, *.exe; WITH tools/.cache — otherwise the build downloads
#      a fresh source — but without its parts the build does not read: patched/ (the
#      build writes it), svg/, img/, examples/ of historical-basemaps); later runs copy
#      only what changed. The first copy in a new session (≈ 175 MB, many small files)
#      can take longer than one shell call: the copy stops after COPY_LIMIT seconds and
#      says so — run the same command again, it goes on where it stopped;
#   2. YEARS=<years> node tools/build-data.mjs in ~/mapw (with --full: without YEARS);
#      the full output goes to a log file; a partial build is stopped after BUILD_LIMIT
#      seconds, so that it ends with a clear message inside one shell call;
#   3. data/ back into the project (only files whose content changed);
#   4. git status data/ — which maps changed; with years given, any other changed
#      map is printed as UNEXPECTED.
#
# Usage (from the project root):
#   bash tools/build-local.sh -5000 -6000  — build only these maps (the package's years)
#   bash tools/build-local.sh --full [years] — full build (only when something shared changed:
#                                            palette, map code, rivers); does not fit in one shell
#                                            call on the owner's machine — ask the owner (CLAUDE.md, item 30)
#   bash tools/build-local.sh --copy-only  — only step 1 (e.g. at the start of a session)
# Environment: MAPW — work copy (default ~/mapw);
#              LOG  — build output (default "Claude outputs/build-local/build-<date-time>.log");
#              COPY_LIMIT — seconds for step 1 (default 100);
#              BUILD_LIMIT — seconds for step 2 (partial build: default 165 minus the copy time;
#                            --full: no limit unless set).
# Exit code: 0 — built (warnings may be printed); 1 — build failed or stopped;
#            2 — the copy (step 1) did not finish in time: run the same command again.
# =============================================================================
set -uo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${MAPW:-$HOME/mapw}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
LOG="${LOG:-$SRC/Claude outputs/build-local/build-$STAMP.log}"
COPY_ONLY=0
FULL=0
EXPECTED=()
for a in "$@"; do
  case "$a" in
    --copy-only) COPY_ONLY=1 ;;
    --full) FULL=1 ;;
    *) if [[ "$a" =~ ^-?[0-9]+$ ]]; then EXPECTED+=("$a"); else echo "STOP: unknown argument: $a"; exit 1; fi ;;
  esac
done
if [ $COPY_ONLY -eq 0 ] && [ $FULL -eq 0 ] && [ ${#EXPECTED[@]} -eq 0 ]; then
  echo "STOP: give the years of the package (e.g. bash tools/build-local.sh -5000 -6000),"
  echo "      or --full for the full build (it does not fit in one shell call — CLAUDE.md, item 30)."
  exit 1
fi
COPY_LIMIT="${COPY_LIMIT:-100}"
T0=$(date +%s)

# 0. Never let the build download the source: without the cache it would clone a fresh
#    historical-basemaps and other maps would change unnoticed (stage 56).
if [ ! -d "$SRC/tools/.cache/historical-basemaps/geojson" ]; then
  echo "STOP: no tools/.cache/historical-basemaps/geojson in the project — the build would download a fresh source."
  echo "      Do not build; ask the owner (rule: CLAUDE.md, item 31)."
  exit 1
fi
case "$DEST" in *[!\ -~]*) echo "STOP: work copy path must be Latin only (h5wasm), got: $DEST"; exit 1;; esac

# 1. Copy the project to the work copy
mkdir -p "$DEST"
timeout "$COPY_LIMIT" rsync -a --delete \
  --exclude='/Sources/' --exclude='/Suggestions/' --exclude='/Claude outputs/' \
  --exclude='/.git/' --exclude='/_to_delete/' --exclude='*.tgz' --exclude='*.exe' \
  --exclude='/tools/.cache/patched/' --exclude='/tools/.cache/historical-basemaps/svg/' \
  --exclude='/tools/.cache/historical-basemaps/img/' --exclude='/tools/.cache/historical-basemaps/examples/' \
  "$SRC/" "$DEST/"
RS=$?
T1=$(date +%s)
if [ $RS -eq 124 ]; then
  echo "copy -> $DEST: not finished in $COPY_LIMIT s (first copy of the session). Run the same command again — it goes on where it stopped."
  exit 2
elif [ $RS -ne 0 ]; then
  echo "STOP: copy to $DEST failed (rsync exit code $RS)"; exit 1
fi
echo "copy -> $DEST: $((T1 - T0)) s"
[ $COPY_ONLY -eq 1 ] && exit 0

# 2. Build: only the package's maps (YEARS), or everything with --full
mkdir -p "$(dirname "$LOG")"
if [ $FULL -eq 1 ]; then
  YEARS_ENV=""; LIMIT="${BUILD_LIMIT:-0}"
  echo "build: FULL (every map)"
else
  YEARS_ENV="$(IFS=,; echo "${EXPECTED[*]}")"
  LIMIT="${BUILD_LIMIT:-$((165 - (T1 - T0)))}"; [ "$LIMIT" -lt 30 ] && LIMIT=30
  echo "build: only maps $YEARS_ENV (YEARS), limit $LIMIT s"
fi
( cd "$DEST" && YEARS="$YEARS_ENV" timeout "$LIMIT" node tools/build-data.mjs ) > "$LOG" 2>&1
STATUS=$?
T2=$(date +%s)
echo "build: $((T2 - T1)) s, exit code $STATUS; full output: ${LOG#$SRC/}"
if [ $STATUS -eq 124 ]; then
  echo "--- last lines of the build output ---"; tail -n 10 "$LOG"
  echo "STOP: the build did not finish in $LIMIT s; data/ in the project is unchanged."
  echo "      Do not retry the same way twice (stop rule, CLAUDE.md item 31) — ask the owner."
  exit 1
fi
if [ $STATUS -ne 0 ]; then
  echo "--- last lines of the build output ---"; tail -n 25 "$LOG"
  echo "STOP: the build failed; data/ in the project is unchanged."
  exit 1
fi
# Short summary: warnings and the check lines (the full text is in the log)
echo "--- build checks (from the log) ---"
grep -E "^ *(colour |hash colour|! |registry|Done:|Partial build)" "$LOG" | sed 's/^ *//' | awk '
  /^colour / {c++} /^hash colour/ {h++} {lines[++n]=$0}
  END { for (i=1;i<=n;i++) if (lines[i] !~ /^colour / && lines[i] !~ /^hash colour/) print lines[i];
        printf "colour warnings (reviewed maps built now): %d; hash colour: %d — per map see the log\n", c, h }'

# 3. data/ back into the project: only files whose content changed
rsync -rc "$DEST/data/" "$SRC/data/" || { echo "STOP: copying data/ back failed"; exit 1; }
STALE=$(comm -23 <(cd "$SRC/data" && find . -type f | sort) <(cd "$DEST/data" && find . -type f | sort))
if [ -n "$STALE" ]; then
  echo "NOTE: files in data/ of the project that the build no longer makes (delete them, needs delete permission):"
  echo "$STALE" | sed 's/^\./  data/'
fi
T3=$(date +%s)
echo "copy back: $((T3 - T2)) s; total: $((T3 - T0)) s"

# 4. Which maps changed
cd "$SRC"
CHANGED=$(git status --porcelain -- data/ | sed 's/^...//')
if [ -z "$CHANGED" ]; then echo "data/: no changes"; exit 0; fi
echo "--- data/ changed ---"
echo "$CHANGED" | sed 's/^/  /'
if [ ${#EXPECTED[@]} -gt 0 ]; then
  UNEXP=""
  while IFS= read -r f; do
    y=$(echo "$f" | sed -nE 's#^data/(borders/world|coast/[a-z_]+)_(-?[0-9]+)\.json$#\2#p')
    [ -z "$y" ] && continue
    ok=0; for e in "${EXPECTED[@]}"; do [ "$y" = "$e" ] && ok=1; done
    [ $ok -eq 0 ] && UNEXP="$UNEXP  $f"$'\n'
  done <<< "$CHANGED"
  if [ -n "$UNEXP" ]; then
    echo "UNEXPECTED: maps outside the package (${EXPECTED[*]}) changed — find out why before the version:"
    printf "%s" "$UNEXP"
  else
    echo "only the expected maps changed (${EXPECTED[*]})"
  fi
fi
exit 0
