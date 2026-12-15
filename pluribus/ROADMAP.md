# pluribus – roadmap and parked ideas

## Passenger experience

Product direction agreed 2026-12-09. Proposed behavior, not a release checklist.
Assume GPS is available, with manual selection when it is unavailable or ambiguous.
Walking navigation is outside scope.

**Success test.** A regular commuter opens Pluribus, gets the answer in two seconds
and closes it without touching anything.

### One trip, three views

| View | Organize by | Passenger question |
| --- | --- | --- |
| Board | Time | What can I catch here? Which gets me there first? |
| Journey | Stop sequence and progress | Has it passed? When do I board, arrive or get off? |
| Map | Geography | Where am I, my stop and my bus? Where is the delay? |

Keep boarding stop, direction, vehicle trip, destination and tracking state across
views and reopening. A line is not a particular bus. A tracked bus is not necessarily
the bus the passenger boarded. Make either choice easy to correct.

Suggest the useful view on entry. Respect the user's choice thereafter. The following
are situations, not five tabs.

**Iron rule.** No jitter, sudden jumps, involuntary mode changes or camera grabs.
Animate intentional transitions smoothly, including recentering. Preserve selection,
scroll position and manual map exploration as reports arrive. Respect reduced motion.

### Passenger stories

1. **Nearby.** Infer a likely boarding stop and direction. Make the opposite side
   easy to select. Show all relevant lines, destinations and next departures.
   Prioritize familiar services without hiding alternatives. Tap a departure to track it.
2. **Waiting.** Show countdown, clock time, stops away, approach or last known
   movement, and the following bus. Distinguish passed, missing and delayed.
   For “when should I leave?” and “can I catch it?”, compare the arrival range
   with a personal time-to-stop allowance if known. Do not promise a connection.
3. **Riding.** Match successive GPS observations to vehicle trajectories and stop
   order. Nearby buses can move together. Suggest a match, allow confirmation or
   correction, and retain manual “I’m on this bus”. Keep destination ETA, next stop,
   stops remaining and an optional get-off alert prominent. Resume after reopening.
4. **Exploring.** Preserve the full map, line and direction selection, all buses,
   stop inspection, vehicle tracking, congestion and local delay estimates.
   Let riders inspect why their ETA changed and return to the same journey.
5. **My commute.** Remember frequent origin, destination and time locally, with
   easy correction and removal. Compare eligible direct rides by destination arrival,
   showing boarding time too. A later departure may arrive first. Flag overlapping
   uncertainty rather than claiming a clear winner.

### What makes the prediction useful

- Label observed, predicted, scheduled, stale and unavailable information distinctly.
  Expose observation age. Never interpret missing vehicles as proof the bus passed.
- Track the predicted **clock time** since selection. A falling countdown alone
  says nothing about improvement. Show meaningful drift against that baseline.
- Attribute delay only when supported. Explain the impact on the remaining ride.
  Traffic already included in the ETA must never be added twice.
- Carry the rider from waiting to boarding to arrival. On signal loss keep the
  selected trip identifiable. Offer alternatives without silently switching vehicles.
- Test a missed bus, two plausible vehicles, a stale feed, a changed destination,
  a later faster service and reopening mid-ride. Check comprehension and corrections.

### Built so far (v283–v297, 2026-12-14)

- **Search (v283–v290).** Line numbers, stops by name, city or sign code, and trips to
  a stop, direct or with one change. One row per line with a ⇄ direction switch.
  Same-number lines are grouped by operator, with city or end points, trips today and
  distance, closest first.
- **Home (v293–v294).** An empty search box is home: saved lines and saved stops with
  next departures, up to 4 stops within 1 km, recent lines. A saved line keeps its
  direction and, if saved from the map, the boarding stop, but no destination. Saved
  items live in that browser only. An icon added from the bare address opens home.

### Lessons from an outside review (2026-12-15)

Source: a Moovit teardown Adi shared, based on Moovit's Hebrew and English docs, its
Israeli route pages and Israeli store reviews. Not verified by us. Reviews show
failure modes, not how often they happen.

- **Save the ride, not the line.** Direction, boarding stop and destination together,
  reopened in one tap: 484 toward Mevaseret, from Carlebach, to Harel.
- **Evidence beside each ETA.** For example "6 min · GPS 24 s ago", "Scheduled 18:42 ·
  no bus seen", "Last seen 7 min ago near Hemed". GPS freshness and ETA accuracy are
  different questions, and one colour (Moovit's green to black) merges them. Show a
  range such as 5–8 min only once replay shows what it covers. Known confusion: the bus
  tag shows minutes to the bus's next stop beside the trip's departure time, and
  "22:36" next to "<1′" was read as a 17-minute-old report (2026-12-14).
- **Keep the chosen bus.** If it goes silent, deviates or is overtaken, keep it visible
  with its last position and time, show the new next arrival separately and say what
  changed. Never switch silently.
- **Same-number lines.** Dan's 19 (Tel Aviv–Rishon LeZion) and Egged's Jerusalem 19
  (five patterns) must be told apart in the result itself. Grouping by operator with
  city or ends is built. Open: a recognisable stop in the result, and whether each
  pattern reaches my destination when one is set. Location may rank, but distant
  lines stay findable for return trips.
- **Bus on the ordered stop list.** "Three stops upstream" reads faster on a list than
  on a map. Pluribus's strip does this; keep it first while waiting.
- **Starting a ride.** It should not require knowing which marker is yours. Transit's
  GO detects boarding even when the rider picked the wrong departure.
- **Failure modes from reviews.** A "live" bus that never comes (cancellation, signal
  loss and a revised prediction look alike at the curb). Something covering the answer
  at the moment of need. A location default that is hard to override. Tracking that
  stops near the destination.
- **Test.** At Carlebach: has my 484 passed, is it still coming, or do we genuinely not
  know? Answer fast and honestly on a bad-data day.

### Open feedback (Adi, 2026-12-15)

- **Bus selection is awful.** The card that opens is surprising and unexpected. Which
  card and what to change are not settled yet.
- **Riders' own GPS as evidence.** Pluribus never uses the rider's GPS, or other
  riders', to validate and improve predictions. Today it only scores itself against
  the government feed. Not designed. Own phone: log where the bus actually was at each
  stop during a ride and score predictions on the phone. Other riders: needs consent,
  privacy rules, a server store and a way to tell who is really aboard. Web GPS works
  only while the app is open.

### Lock Screen options on iPhone

**Parked, 2026-12-09. Reconfirmed by Adi 2026-12-15: Pluribus stays web-only.**
No native app, TestFlight, App Store or Live Activities. The outside review above
recommended Live Activities as the defining feature; declined. The persistent card
below is kept as a record only. Web Push remains a separate, unplanned idea.

What Web Push would take, checked in the code at v297:
- The `pluribus-snapshots` Worker computes a line's positions, operator ETAs,
  congestion and classic predictions, but only on demand: while someone reads the
  line, and not after 180 s without a read (tools/snapshots/README.md). Alerts with
  the phone locked need the server to keep a tracked trip alive with no reader and
  detect events itself.
- The Bayesian model runs only in the browser (bayes.js in a Web Worker). Server
  alerts would use classic predictions unless it is ported.
- Nothing stores subscriptions or sends pushes, and there is no service worker. The
  manifest has `display: browser`, while iOS sends Web Push only to a web app added
  to the Home Screen.

Web-only limit: iOS stops a web page's location when the phone locks or the page goes
to the background. Ride detection and get-off alerts from the rider's own GPS work
only with Pluribus open on screen. Shared bus observations have no such limit.

Offer tracking explicitly for one trip. Tapping should reopen that trip. End tracking
on cancellation, arrival or expiry. Keep habitual journeys and passenger GPS local.
For server updates associate only the necessary trip, stop and delivery token with
an expiring subscription. Use shared bus observations while the phone is locked.

- **Web alerts.** Support Home Screen web app installation (currently browser
  display mode), request notification permission on user action, subscribe to Web
  Push and send sparse events from the backend. Examples include approaching,
  material delay and get off soon. Deduplicate and expire alerts. Delivery can lag.
- **Persistent card.** A small native iOS app can reuse the web UI and add an
  ActivityKit Live Activity with a WidgetKit extension. Show boarding ETA while
  waiting, then destination ETA, next stop and stops left aboard. Use system timers
  between APNs updates. Mark stale data, update on meaningful changes, and end
  the activity. Support Dynamic Island where available. No continuous phone GPS
  required once the vehicle is confirmed. Verify on a locked physical device.

References and inspiration

- [Moovit favorite stations](https://support.moovitapp.com/hc/en-us/articles/213040745-Easily-View-Your-Favorite-Stations)
- [Moovit get-off alerts](https://support.moovitapp.com/hc/en-us/articles/211392929-Live-Directions-Get-Off-Alerts)
- [Transit GO](https://help.transitapp.com/article/90-does-transit-work-offline)
- [Citymapper Lock Screen navigation](https://citymapper.com/news/2553/citymapper-introduces-ios-lock-screen-navigation)
- [WebKit Home Screen push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- [Apple Live Activities](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities)

---

Earlier notes from 2026-11-24 (v53)

## Parked: better predictions (revisit later)

Goal: know how wrong our arrival predictions are, and learn to make them better.

### What exists (v53)
- Per bus, predictions for every station ahead. Methods: operator ETA (curlbus / Ministry of Transport), congestion model
  (speeds from all buses, adaptive smoothing), the bus's own speed, timetable plus current delay. Best method by measured error.
- Self-check while the page is open: when a bus passes a stop, earlier predictions are scored
  (⚙︎ › Diagnostics: error per method by how far ahead). Only learns while a phone has the page open, so data is sparse.

### Plan, in order
1. **Backtest lab.** Replay past days from the Open Bus archive (all positions are kept). At each minute use only the
   data that existed then, *including the 3–15 min reporting lag*. Predict downstream stops, compare with actual pass
   times (interpolated from the same positions). Report error by horizon (5/15/45 min), time of day, method.
   Benchmarks: timetable, historical average.
   - The operator ETAs are not archived, so that method can't be backtested. Option: have the relay start recording them
     (Cloudflare KV).
   - The workspace can't reach the Open Bus API, so run it in a browser (hidden lab page).
2. **Historical prior.** Usual section travel time by hour × weekday, saved as a small JSON the page loads.
3. **Kalman-style blend** of live congestion with the historical prior; tune the few hundred parameters by minimising
   backtest error with simple search, testing on held-out weeks. Keep it only if it beats step 1's baseline.
4. **"I'm on this bus" mode** (see below).

### Prior art
- Dailey, Wall et al., Seattle (1999/2001): Kalman filter on AVL + historical statistics, up to 1 h ahead.
- Cathey & Dailey, "A prescription for transit arrival/departure prediction using AVL data", Transp. Res. C 11 (2003).
- Crudden & Berrebi, "An Open-Source Framework to Implement Kalman Filter Bus Arrival Predictions" (TheTransitClock,
  Minneapolis–St. Paul), Netw. Spat. Econ. 2023, doi:10.1007/s11067-021-09541-w.
- Survey: "Survey of ETA prediction methods in public transport networks", arXiv:1904.05037 (comparisons in the field
  are often not like-for-like; always benchmark).
- Usual Kalman setup = previous bus on the same segment; weak for hourly lines. Our edge: probe speeds from all lines.

### "Waze for my bus" (explored 2026-11-24)
- Pick my bus (tap; later auto via location once HTTPS) + destination → live ETA from bus position + live section
  speeds (+ operator ETA when available); timetable only if clearly labelled. Share via WhatsApp/SMS link
  (works on http; Web Share API needs HTTPS); the recipient's link shows the bus moving and the ETA updating, then "arrived".
- Findings (line 480, 23:48):
  - curlbus returned HTTP 500 for every 480 stop tested (Karliback fine), so the operator ETA is a bonus, not the backbone.
  - Express-vs-local bias: city-section probe speeds come from local buses (21–39 km/h at the Jerusalem entrance) and
    understate an express bus; the timetable assumes ~90 km/h right into the station.
    23:20 bus predictions: timetable 00:04, own speed 00:10, congestion model 00:22 (outcome check scheduled).
  - Trips appear in the feed exactly 5 min before their scheduled departure, already at the first station
    (3 trips on 480). Nothing earlier, so positions on the way to the first station aren't visible. Verify across lines in the backtest lab.

### Data check, 20 lines × 06:00–11:00 on 2026-11-24 (Open Bus archive, 41k positions, 427 trips)
**When trips appear:** 81% first appear exactly 5 min before scheduled departure (hard cap: none ≥9 min); 12% appear
only after scheduled departure; 1/427 seen moving >300 m before departure → the drive to the first station is not
visible. 484: both morning trips appeared 13 min *after* scheduled departure.

**Arrival prediction replay** (360 complete trips; prediction made at 10/20/30 min before actual arrival at the last stop,
with a simulated 1 min data lag; fair test: only trips finished before the prediction moment):

| method | MAE 10 min | 20 min | 30 min | bias |
|---|---|---|---|---|
| recent trips (last 3 finished trips: time from this point to the end) | **2.1** | **3.0** | **4.3** | ~0 |
| bus's own speed, last 10 min | 4.7 | 10.2 | 14.5 | +3…+11 (too late) |
| timetable-like (scheduled departure + usual trip length) | 11.1 | 11.9 | 13.0 | −6…−8 (too early) |

Takeaways:
- "Recent trips" (the classic previous-bus Kalman input) wins clearly on frequent lines, no bias.
- Own-speed extrapolation is poor and biased late (it includes stops and lights); our "est" method should drop in rank.
- Caveats: frequent urban lines dominate the sample; the hourly 484/480 have few trips, and their "last 3 trips" are
  1–3 h old, so they need cross-line probes (our congestion model, untested here) or same-time-yesterday history.
  "Timetable-like" is a proxy, not the published timetable. One morning only.
- The archive's `distance_from_journey_start` is populated (0 nulls), so replay doesn't need map matching.

### Congestion-model replay (the app's own model, 2026-11-24, 06:00–21:00)
Method: for each completed trip, at 10/20/30 min before its actual arrival at the last stop, the app's congestion
profile is rebuilt from *only* the positions of all buses along the route in the preceding ~20 min, available by then
(each record's feed-snapshot time + publishing delay of 1 or 6 min), and arrival is predicted. Same moments for the
other methods. "Corrected" = constant offset learned from the *other* trips of the line (leave-one-out, fair).

Average error, minutes, 1 min delay (positive bias = predicted too late):

| line | trips | congestion model | bias | **corrected** | recent trips | timetable pace (corrected) |
|---|---|---|---|---|---|---|
| 480 TLV→Jerusalem express, 63 km | 9 | 5.5 / 5.3 / 6.2 | +5…+6 | **1.4 / 2.3 / 2.1** | 2.6 / 5.2 / 4.4 | 3.2 / 6.8 / 10.6 (1.4 / 3.1 / 5.8) |
| 484 TLV→Mevaseret, hourly, 58 km | 10 | 4.5 / 4.8 / 4.4 | +3…+5 | **2.2 / 2.2 / 3.7** | 2.7 / 5.2 / 13.1 | 1.3 / 5.4 / 10.1 |
| 19 Jerusalem city, 17 km, 45 stops | 13 | 3.2 / 6.0 / 7.6 | +3…+8 | **1.6 / 2.9 / 3.2** | 2.0 / 3.2 / 6.0 | 3.7 / 8.1 / 13.3 (1.2 / 2.5 / 3.8) |

Findings:
- The congestion model is consistently **too late**, but its error is mostly a stable offset. Once corrected, it's the
  best or close to it, and stays good at 30 min out where recent trips (hourly lines) and the timetable fall apart.
- Two probable sources of the offset: (a) city sections are measured from local buses (slower than an express);
  (b) the fixed 20 s stop allowance per intermediate station double-counts on many-stop lines (line 19: bias grows with
  stops ahead).
- Next: per-line/per-section correction learned from replays (the "learning" step), and test DWELL=0 / dwell only at
  stops where this line actually stops; prefer probes of similar buses (same line/express) in city sections.
- Raw own-speed extrapolation is unusable beyond ~10 min (484: 52 min average error at 30 min).
- The publishing delay (1 vs 6 min) mattered little for the congestion model (5.3 vs 6.0 at 20 min on 480).
- The government feed's own delay: median ~30 s from GPS time to feed snapshot (90%: 2 min, 99%: 4 min).
- Archive API quirk: limit=20000 (and 5000 on box queries) is rejected as a network error; use limit=1000 + offset.

### Resilience found 2026-11-25 00:00
- Open Bus hadn't published 25 Nov's timetable at midnight (0 routes for any line). v54: fall back to the latest
  comparable day (Sun–Thu ↔ Sun–Thu; Fri/Sat ↔ a week earlier), shifted, labelled in the status line.

## Other open items
- HTTPS for videocortex.io (unblocks 📍 and alerts; main security gap). Since v294 the
  Home Screen address is adishavit.github.io/pages/pluribus/; whether it is served over
  HTTPS end to end was not rechecked on 2026-12-15.
- Relay v7 is written (tools/curlbus-relay-worker.js) but needs a manual paste into Cloudflare.
- Perf: cache the timetable and stop lookups per day (7 requests per load); a single relay call for all traffic probes.
- #14 saved line+stop pairs (partly done in v293, see Save the ride); Hebrew wording on the board; #5 ETA ranges once Diagnostics has ~30 samples per column.

## Deferred: rename to "Pluribus" + own repo (decided 2026-11-27)
- New repo `adishavit/pluribus` with GitHub Pages → served at `videocortex.io/pluribus/` (project repos inherit the
  user site's custom domain, as `pages` does today). Same origin, so localStorage (saved stops, recent lines, traffic
  cache) carries over; no migration needed.
- Rename in the app: `<title>`, header/About text, manifest/home-screen name if any. Keep `pluribus/` as a redirect
  stub (meta refresh + JS that keeps the query string) so bookmarks and home-screen icons keep working.
- Name clash to accept: Apple TV+ series "Pluribus" (2025) dominates search results.
- HTTPS is a separate fix (domain level, not repo level): see below.

## HTTPS for videocortex.io (user action)
- Moving to its own repo does NOT change HTTPS: every repo under videocortex.io shares the domain's certificate.
- Fix: DNS of videocortex.io must point only to GitHub Pages (apex A 185.199.108–111.153, optional AAAA,
  `www` CNAME → adishavit.github.io; no extra/parking A records, no CAA blocking Let's Encrypt), then
  adishavit.github.io repo → Settings → Pages → Enforce HTTPS (cert can take up to 24 h).
- Unblocks: geolocation ("nearest stop" pin, hidden today), service worker/offline, PWA install.
- Does not by itself fix the live relay being blocked on some networks (that's the workers.dev domain).

## Code review follow-up (2026-11-27)
Done: push guard (tests/pluribus/check.sh as pre-push hook + GitHub Actions), dead code removed (v148), shared
predictions memoised per second (v149), duplicated helpers merged (v150), long-session pruning (v151-152).
Open, only if measured slow on a phone:
- Lens frames rebuild the whole strip (desktop: ~4 ms/frame for 34 stations, full render ~13 ms). Move existing
  elements instead of re-rendering if the lens janks on the phone.
- Traffic model: probe positions are snapped twice per run (ASM.iter=2) and on every own-line refresh; snap once per
  probe run and reuse. Optional grid index for snapping.
- advance()/travelTime: precompute cumulative running time per route cell (binary search); keep the +/-30 m station
  edge behaviour; compare old vs new on random inputs before switching.
- Parallel fetches on load (twins, stop zones per city, tomorrow, fallback days); cache the day's timetable.
Decided: stay buildless, single file. If modules are ever wanted, bundle back into one versioned file (esbuild) so
the ?v= update check keeps working.

## Prediction fixes (v158, 2026-11-28)
Two independent agent reviews found the "3-8 min late bias" was mostly a replay artifact: the feed stops reporting
0.2-2.1 km before the last stop on 484 (480 too; 19 reaches the terminus), and the replay booked that unseen tail as
lateness. Corrected replay (/tmp/delay/diag3.js: score where the bus was last seen, no window-cut trips), 4 weekdays
23-26 Nov, 32 trips/line, MAE min at 10/20/30 ahead, as built -> v158:
  484 1.6/1.7/3.0 -> 1.5/1.6/1.9   480 2.1/2.3/2.9 -> 1.5/1.9/2.5   19 3.6/5.8/6.0 -> 1.7/2.5/3.7
v158: DWELL_MEASURED=0 (no stop allowance where the pace is measured: stops are already in it), parked/laid-over probe
vehicles dropped (>180 s within 30 m), countdown uses the congestion model first (operator ETA as fallback, shown as
"MoT ~hh:mm" when it differs), a silent bus counts as finished once it should have reached the end (feed stops early).
Open: 480 still ~+1.1 min late (express vs local probes?); true arrivals in the unseen last km; nightly replay job.
