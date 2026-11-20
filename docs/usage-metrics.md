# Automatic webMARS statistics

## Session reports (schema v4)

The browser accumulates fixed counters and millisecond durations locally. It
sends one JSON report to `/_metrics/events` after the app has started
successfully, one report for each subsequent hour of the session, and a final
report on `pagehide`. Actions, errors, trusted input, window changes and tab
visibility changes do not trigger network requests. The separate heartbeat is
disabled. A normal visit shorter than an hour produces two reports.

A reload continues the same logical session, including counters and the current
session's transmission journal. A verified automatic build-update navigation
also continues it. A later navigation, a new tab or a return through the browser's
back/forward cache starts a new session, including returns on the same day.
Authentication changes do not create extra app sessions. These are browser visits,
not exact unique people or cross-device identities.
Account association uses a separate rotating token, so switching accounts does
not reuse a token already owned by another account or split the app visit.
The build updater hands its verified arrival marker to the deferred metrics
script before cleaning the URL; readiness is tested with the real script order.

The first report requires both runtime readiness and successful module loading.
An explicitly failed startup can be reported in a close-only record with
`ready=false`; it is excluded from the main successful-app-session count. Simply
abandoning startup is not labelled a software failure.
Bootstrap network errors, JavaScript exceptions and unhandled startup promise
rejections also set an early bounded failure flag, including errors occurring
before the deferred metrics script has loaded. Error text is never transmitted.

Reports carry cumulative totals. A missed start or hourly report can therefore
be recovered by a later report without replaying an event history. The pair
`session` / `seq` makes retries idempotent; a conflicting body with the same pair
is rejected. Older sequences cannot replace a newer state. Every accepted report
creates one small receipt record, and updates one session summary. Nested action
counters never become separate rows in the legacy event table.

Reports are placed in a persistent pending queue before transport. HTTP 204
acknowledges the exact transmitted sequence; a late acknowledgement cannot erase
a newer report. Failed or unconfirmed reports can accompany the next ordinary
start/hour/close request as `{v:5,reports:[...]}`. This adds no retry timer and
keeps the usual two network requests per short successful visit. Envelopes are
limited to 48 KiB; the browser includes at most eight reports. A mixed HTTP 200
response acknowledges valid reports individually and quarantines permanent
invalid reports, so one invalid record cannot block the current visit.

The pending queue retains up to 20 visits / 512 KiB for at most 35 days.
Blocked storage limits recovery to the surviving page's memory. A crash before
any final report was constructed cannot recover unsent activity from a later
browser visit; the system does not invent a close record for that case.

Closing is best effort: the client uses fetch with `keepalive`, or beacon where
needed. Browsers can terminate without delivering a close. A beacon accepted
into the browser queue has no observable server response and is labelled as such.
The dashboard distinguishes close received from close not received; neither is
an estimate of who is online. A reload may itself produce a close report before
the next page resumes the same session.
If that reload prevents the previous document from observing its HTTP response,
Sent metrics shows "Server response unavailable", not an error or a confirmed
delivery. Known HTTP responses and real transport failures remain visible;
missing durations are not estimated and no confirmation requests are added.

## Collected data

Only these bounded groups leave the browser:

- Session metadata: temporary random session ID, report sequence and phase,
  startup/report timestamps, build label, language, coarse input device, source,
  returning-visit category, app/manual surface, traffic context, automation flag
  and whether trusted input was seen.
- Total visible time and interaction time in milliseconds. Interaction requires
  a focused page and trusted input within the preceding minute. A local five
  second sampler caps suspension gaps; it does not make network requests.
- Counts of compilation, assembly, execution and account outcomes; fixed
  categories of errors, features, shipped tools and example lessons.
- Visible time for fixed window categories. Concurrent visible windows can
  overlap; their times must not be added as a session-duration measure.
- Manual chapter counts, startup duration/bands, operation count/total/maximum
  duration, and attempted/completed automatic build updates.

All transmitted durations are integers in **milliseconds**, including visible,
interaction and window time. The UI may format usage totals as hours/minutes;
operation, startup and request timing remains available in milliseconds. Startup
bands are `[0,1000[`, `[1000,2000[`, through `[7000,8000[`, then `>=8000 ms`.

There are no click sequences, per-minute activity arrays, editor contents,
filenames, source text, free-form error messages, emails or account IDs. Report
keys and values are allowlisted on both sides. Reports are limited to 48 KiB;
the Nginx route has a 64 KiB envelope. Legacy v1/v2/v3 events retain their 2 KiB
collector limit.

The Manual iframe forwards chapter counts to the parent app's session and sends
no separate requests. A standalone Manual visit has its own session, contributes
to the Manual tab, and is excluded from primary app-session counts. Other public
landing pages do not create v4 app telemetry sessions.

## Dashboard interpretation

All nine tabs are retained: Overview, Analysis, Diagnostics, Resources, Builds,
Manual, Cloud, Sent metrics and Processing. The aggregate endpoint is
BackMars `/api/statistics/metrics?window=7d&audience=public&part=sessions`.
It requires an authenticated statistics administrator and returns schema 4,
without session identifiers or individual reports.

The selected period describes **activity reported to the server in that period**,
including sessions begun earlier. The collector stores one compact counter delta
with each newly accepted report, calculated against the previous cumulative
summary. Retries and old sequences cannot count the same growth again. Timelines
attribute this growth to receipt time, not the unknown exact time of each action.
Short periods use hours; 7/30 days use Lisbon calendar days with DST boundaries.
Sessions with reports and sessions first observed in the period are distinct
counts. Interaction is based on newly reported interaction, not an old lifetime
trusted-input flag. A received close does not establish that a reloaded visit
has ended. Unrecoverable maxima are displayed as unknown.

Only v4 reports enter these statistics. Coverage begins with the earliest
retained v4 observation and is displayed in the window. Legacy records remain
available through the older API, but are never mixed into the new counts or
silently reconstructed as session summaries. Historical comparisons across the
collection change would be misleading.
Earlier v4 receipts have no saved counter delta. Migration preserves them and
displays `activity_since` and `missing_delta_reports`; it does not fabricate
historical activity or present an incomplete interval as complete zero usage.

Overview focuses on sessions, interaction, visible usage, errors and collection
coverage. Analysis uses four simple population breakdowns. Diagnostics retains
startup bands/durations, operation durations and fixed error categories.
Resources shows tool/feature/example use and visible window time. Builds counts
sessions and sessions with a confirmed update on the latest reported build.
Manual shows chapter adoption. CSV exports aggregate values for the selection.

Cloud calls the separate BackMars `/api/statistics` endpoint only when its tab
is selected. Its account counts and supported periods are independent of app
sessions. There are no automatic Web-log queries when opening the window or
changing its period. Cloud statistics also require administrator access.
The account with immutable ID **1** is the administrator regardless of its username
or email; renaming it preserves access, and the same name on another ID grants no
permission. The internal-use marker does not grant access.
The menu is hidden for other accounts, and logout or session revocation aborts
requests and clears cached values and rendered data. The old Internet-facing
`/_metrics/public` route returns 403; the collector GET is loopback-only without
an Origin. No browser cookie is forwarded to the collector.

Sent metrics shows only this browser's **current logical session**: destination,
content, time, duration and response when observable. Reloads preserve this
journal; a new visit clears it. It is bounded to 100 entries / 256 KiB and is not
uploaded as a second telemetry stream.
An envelope sent in this visit can include recovery data from previous visits;
the journal shows the actual request body, not their previous transmission logs.

Processing shows bounded server reception/query/retention measurements and work
performed by the open statistics window. It records durations, row counts, cache
reuse and failures, never payloads, IDs, SQL or exception messages. A separate
SQLite processing database keeps 24 hours of detailed operations and 35 days of
hourly counters, separated by engine. Server totals cover the last 24 hours and
survive restart; 200 recent operations are returned per page, with earlier pages
available on demand. The browser retains up to 2,000 loaded server details and
100 local details. Local work covers the statistics window's lifetime.
Reading this tab does not recursively record itself. The old in-memory history
cannot be reconstructed after installation of the persistent history.

Collector rejections count failed HTTP validation and database errors. Nginx
separately records only failed metrics requests, covering size and rate-limit
rejections before the collector. These logs contain fixed route, status, time
and size only, without identity or request content. The two sources can overlap
and must not be added. Missing or truncated proxy logs and failed diagnostic
persistence are explicitly unknown, not reported as a clean zero.

## Classification and performance

Classification prioritizes internal/test markers, automation evidence, trusted
input, then unknown. `public` contains probable humans and unknown sessions;
`human` requires trusted input. Merely running JavaScript is insufficient.
These are statistical signals, not bot-proof authentication. User-Agent is
reduced in memory to a bot flag and never stored by the collector.

The internal browser marker persists locally and can propagate between tabs.
Once internal, the current logical visit remains internal on the server; removing
the marker takes full effect for the next visit. A BackMars internal-account
association overrides browser classification. No account identity enters the
metrics report. Test deployments cannot be relabelled public by client controls.

The server reads compact report deltas on demand. It does not calculate
dashboards in a background loop. Queries are coalesced and cached for 30 seconds
per period/audience; changed accepted reports invalidate the v4 cache. Duplicate
reports do not. The browser also reuses recently requested period/audience data.
The legacy Web-log analyzer runs in a separate, lower-priority process when the
loopback legacy API explicitly requests it, avoiding contention with session
queries. Legacy query cache lifetime is five minutes; anonymous Internet clients
can no longer keep that query path running through the old dashboard endpoint.

The optional legacy packed read model remains disabled by default. Its earlier
benchmark showed no advantage for the retained sample. New v4 counters are
compact at ingestion and need no such expansion or event compaction.

The [reproducible session comparison](session-metrics-performance.json) uses
1,000 synthetic completed visits of 5–15 minutes on the development PC, without
HTTP. It produces 47,465 legacy bodies versus 2,000 v4 bodies, and 14.35 MB versus
1.22 MB of JSON. Comparable session, usage, run and error totals agree. Median
30-day query time is 250 ms versus 23 ms in this fixture. These are local
controlled measurements, not production Raspberry Pi latency or a reconstruction
of historical events. This fixture measured the initial v4 implementation before
the subsequent recovery, access-control and period-interpretation corrections.

## Hosting, migration and verification

The standard-library Python/SQLite service listens on loopback port 8766.
Systemd isolates its private state. Raw legacy rows, v4 states and receipts have
35-day retention with hourly pruning. Migration only adds tables and indexes;
it does not delete old data to create an artificial performance improvement.

The collector sources under `ops/raspberry-pi` are maintained outside the public
tree. For installations using the preceding patches, apply in this order:
[build update](patches/webmars-build-update-metrics.patch),
[Manual](patches/webmars-manual-metrics.patch),
[updated sessions](patches/webmars-build-updated-sessions.patch),
[diagnostic coverage](patches/webmars-diagnostics-coverage.patch),
[milliseconds](patches/webmars-milliseconds.patch), then the complete
[processing/session pipeline](patches/webmars-processing-pipeline.patch).
Use `git apply --check --ignore-space-change` before applying each patch.
Apply the separate [BackMars reliability/access patch](patches/backmars-metrics-reliability.patch)
from the BackMars repository root; its paths target that repository.

Back up the database and installed collector components. Install the collector
and its sibling helpers first, update the Nginx event-body envelope, validate
Nginx, install the BackMars permission/proxy update and verify account ID 1, then
publish the frontend. Old open clients can still submit legacy
telemetry, while statistics reads require the new authenticated endpoint.
Successful telemetry POSTs create no access-log records. Rejections create only
the identity-free operational fields above; no IP/Cookie/referrer headers are
forwarded to the collector. Ordinary site access logs remain a separate system.

After the additive receipt migration, code rollback must keep a schema-compatible
ingester: the previous helper's positional seven-column INSERT needs an explicit
column list. Do not restore an old database over new reports. Frontend rollback
can keep the upgraded collector, which accepts legacy and v4 clients.

Run the isolated suites and the disposable-database benchmark:

```sh
python -B -m unittest discover -s ops/raspberry-pi -p 'test_*.py'
npm run test:metrics
python -B ops/raspberry-pi/benchmark_session_metrics.py --help
```

Verify a successful visit sends start, actions create no requests, an hour adds
one cumulative report, close adds one final report, reload preserves the ID and
a later navigation creates a new ID. Confirm 204 responses, duplicate handling,
origin rejection, all tabs and period changes against a disposable database.
Synthetic traffic must never be sent to the public production audience.
