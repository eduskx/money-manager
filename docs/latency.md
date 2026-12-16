# First-load latency after idle

Measured with the manual **Latency probe** workflow (`.github/workflows/latency-probe.yml`),
which calls `/api/health` and `/login` on production after a given idle time.
Runners are in the US, so every request carries about 280 to 300 ms of network
round trip; compare the rows with each other, not with what a phone in Germany sees.

## Neon vs Supabase (2026-12-16)

| Scenario | Neon (run 49826321126) | Supabase (run 49849731854) |
|---|---|---|
| Warm `/api/health`, total | ~320 ms | ~300 ms |
| Warm DB query (`dbMs`) | ~20 ms | ~20 ms |
| 6 min idle, `/api/health` total (cold function) | 2070 ms | 1345 ms |
| 6 min idle, DB part (`dbMs`) | 810 ms (compute waking up) | 197 ms (new pooler connection) |
| 6 min idle, `/login` total | ~2200 ms | ~1980 ms |

## Findings

- **The database wake-up is gone.** Neon's scale-to-zero cost about 600 ms on the
  first query after idle; Supabase does not sleep (it only pauses after 7 days
  without activity, which the keepalive prevents).
- **What remains is the Vercel cold start** of the serverless function (about
  0.8 to 1 s here, including the US round trip). `/login` was still about 2 s,
  because the root layout made every page dynamic. PR #26 (merged after this
  run) serves `/login` and `/register` statically, which removes the function
  from that path.
- Re-run the probe after larger changes to the server bundle; keep this table updated.
