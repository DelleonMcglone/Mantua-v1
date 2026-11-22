#!/usr/bin/env bash
# Task 001 follow-up — dump one season of the historical odds tables from a
# database as gzipped NDJSON, one file per table, for `npm run odds:restore`.
#
#   server/scripts/odds-dump.sh <source-database-url> <season> <out-dir>
#
# A season's odds are the rows with as_of from March 1 of the season year to
# March 1 of the next (the provider's historical snapshots; live rows of the
# following season fall outside). Read-only on the source.
set -euo pipefail
src="$1"; season="$2"; out="$3"
from="${season}-03-01"; to="$((season + 1))-03-01"
mkdir -p "$out"
dump() { # table, where
  psql "$src" -v ON_ERROR_STOP=1 -At -c "select row_to_json(t) from $1 t where $2" | gzip -9 > "$out/$1.ndjson.gz"
  echo "$1: $(gzip -dc "$out/$1.ndjson.gz" | wc -l | tr -d ' ') rows"
}
dump canonical_games "season = ${season}"
dump odds_snapshot_fetches "mode = 'historical' and requested_at >= '${from}' and requested_at < '${to}'"
dump raw_odds_snapshots "as_of >= '${from}' and as_of < '${to}'"
dump no_vig_probabilities "as_of >= '${from}' and as_of < '${to}'"
dump consensus_probabilities "as_of >= '${from}' and as_of < '${to}'"
