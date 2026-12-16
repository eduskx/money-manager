#!/bin/sh
# Measures first-request latency after idle periods (see .github/workflows/latency-probe.yml).
#
# For each round it waits, then requests /api/health and /login once ("first")
# and twice more ("warm"). /api/health reports whether the function instance
# was cold and how long one database round trip took, so a slow first request
# can be split into function cold start vs. database wake-up.
#
# Usage: latency-probe.sh <base-url> <idle-minutes...>
#   e.g. latency-probe.sh https://example.vercel.app 0 6 12
set -eu

BASE="$1"
shift

probe() {
  # $1 = label, $2 = path. Prints one Markdown table row.
  out=$(curl -sS -o /tmp/probe-body -w '%{http_code} %{time_starttransfer} %{time_total}' "$BASE$2")
  code=$(echo "$out" | cut -d' ' -f1)
  ttfb=$(echo "$out" | awk '{printf "%d", $2 * 1000}')
  total=$(echo "$out" | awk '{printf "%d", $3 * 1000}')
  if [ "$2" = "/api/health" ]; then
    info=$(jq -r '"\(.coldInstance) | \(.dbMs // "-") | \(.region // "-") | \(.dbRegion // "-")"' /tmp/probe-body 2>/dev/null || echo "- | - | - | -")
  else
    info="- | - | - | -"
  fi
  echo "| $ROUND | $1 | $2 | $code | $ttfb | $total | $info |"
}

echo "| idle | request | path | status | ttfb ms | total ms | cold instance | db ms | fn region | db region |"
echo "|---|---|---|---|---|---|---|---|---|---|"
for idle in "$@"; do
  ROUND="${idle} min"
  if [ "$idle" -gt 0 ]; then sleep $((idle * 60)); fi
  probe first /api/health
  probe first /login
  for n in 2 3; do
    probe "warm $n" /api/health
    probe "warm $n" /login
  done
done
