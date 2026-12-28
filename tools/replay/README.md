# Every-station replay

Tests the pluribus arrival predictions against what buses really did, using the app's own code (`pluribus/index.html` and the `js/` files it loads, inlined by `tools/pluribus-page.js`).

1. `fetchraw.py <days>`: downloads Hasadna's raw per-minute feed (kept ~7 days) and keeps the TLV-Jerusalem corridor.
2. `replay.js <line> <line_ref> <days>`: for each trip, as the bus passes each station (and the midpoint of stretches over 3 km), rebuilds the traffic profile from what was published
   by then (1 min delay) and predicts arrival at every later station and midpoint. Truth = the time
   the bus passed, interpolated between its own reports (only where two reports <= 3 min apart bracket the point).
3. `score.py`: average error and bias by how far ahead, by stretch, hour and day; model vs timetable pace vs timetable.
4. `whatif.js <line> <line_ref> <days>` + `score-whatif.py <DATA> [line ...]`: buses with no live data.
   *pre*: a trip not yet left its first station, predicted at 0/10/20/30 min before its scheduled start (timetable vs
   start + `travelTime` on the profile of that moment, plus departure-delay shifts). *quiet*: a bus that stops reporting
   after a fix; at 5/10/15 min of silence (profile rebuilt without its later reports), timetable + delay vs traffic from
   the fix vs traffic from now. Same truth as replay.js. Needs `ttfetch.py` files for the timetable columns.
   `cd tools/replay && npm install && mkdir -p $D && (cd $D && python3 /path/to/fetchraw.py <days> && python3 /path/to/ttfetch.py 484 19094 <days>)`
   then `NODE_USE_ENV_PROXY=1 DATA=$D node whatif.js 484 19094 <days>` and `python3 score-whatif.py $D`.
   ~30 s a trip on 484; `MAXTRIPS` (per day) for frequent lines.

The replay uses the production probe window, vehicle merge, deduplication and profile builder. Its archive simulates publishing lag. It measures the congestion method in isolation. It does not recreate relay outages, cached profiles, operator ETAs or the rider-facing method selection.

Runs on GitHub Actions (`.github/workflows/replay.yml`), triggered by editing `RUN`.

## Findings log (Nov 2026 research round; replay of 22-26 Nov, local runs, MAXTRIPS 8-14 per day)

Traffic model vs the bare timetable (MAE minutes by minutes ahead; "tt-pace" = timetable pace from where the bus is):
- Lines 14 TLV (both dirs), 19 JLM (both dirs), 484 and 480 (return dirs): the model beats tt-pace from ~5 min ahead, 2-4x at 30 min+.
  14: 0-5 min 0.9-1.1, 20-30 min 3.0, 45-60 min 6.4-6.5. 19: 1.0-1.3 / 3.5-4.1 / 6.8-7.0.
- Bias differs by line and sign (14: -2..-6 min at long range; 19: +0.5..+2), so a single global correction does not work.
  A flat +4-5% on predicted time >10 min gains ~3% overall (~20% at 45-60 min only).
- The bare per-trip schedule is real-late, not a matching bug (checked): about -1..-2 min at km 0-2 on 19/484, growing with distance (19: -9 at 10 km, -24 at 16 km) and by hour
  (fine at 05-06h and at night, -17..-29 min at midday). Line 14 shows the same (per-trip median -10 min at short horizons). The timetable is a poor midday baseline on all of them.

Tried and dropped:
- DWELL_MEASURED=1 (add the stop dwell at measured stops): worse at every horizon up to 45 min (bias goes from -2..-6 to +2..+5). Not the missing piece.
- Forecast (forecast.py): history per cell x 30-min time-of-day bin from the other days, blended with the live ratio (decay tau 15/30/60 min).
  Gain 2-5% at <=30 min, none or worse beyond; a same-day oracle only reaches ~8% at 45-60 min. The residual long-range error is systematic lateness,
  not traffic level. Not worth building. Untested on lines other than 14.
- Operator ETAs (D): not pursued (owner does not rely on them).

Congestion marks (v168): red needs >=3 distinct buses within 200 m and the planned speed is capped for the jam test (MIN_JAM_BUSES, PLAN_V_MAX);
planned speeds from timetable stop offsets can imply 100-200 km/h on short gaps. diag.js rebuilds the picture for any window from Stride.
Possible next: judge "jam" against the usual speed for that cell and hour (history) instead of the timetable.

## Findings log (Dec 2026: buses with no live data, whatif.js; 22/23/24/27 Dec, 484 + 480 + 19, 91/278/119 trips)
- The GTFS stop offsets of 484, 480 and 19 are the same for every trip, all day, every day: the per-station schedule is a fixed run time,
  17-25 min too early at 45+ min ahead (24-30 min at 15-19 h).
- Before departure: scheduled start + travelTime(first stop -> station) beats the schedule at every horizon (all leads 0-30 min: MAE 5-7 vs 11),
  once the first ~1 km out of the terminal is taken at timetable pace (480's termini have probe pace ~12 km/h there: +6..+9 min).
  Median departure delay (other days) helps only 484 TLV->Mevaseret (median +4.3 min).
- Quiet bus en route, silent 5-15 min: t0 + travelTime(X -> station) (profile of now) MAE 3.3-5.3, bias ~0; timetable + delay at the last fix
  10-13, bias -10..-12; traffic counted from now adds ~G of lateness. Never at the first stop: leaves at max(last fix, scheduled start).
