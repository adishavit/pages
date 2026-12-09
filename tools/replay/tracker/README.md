# Tracking experiment, 9 December 2026

**Hold passenger rollout.** Classic is still the default. The v265 grid remains selectable. The particle model runs in the [tracking lab](https://videocortex.io/pages/pluribus/lab.html) and in a bounded server comparison. Neither path supplies passenger estimates.

Add `&debug` to a route URL, select a bus and expand Diagnostics → Inspect current bus. This opens a frozen copy in the same tab. Its reports remain in session storage until overwritten or the tab closes. The lab shows motion modes, disjoint density regions, the last route match, the posterior median, a 50-dot arrival distribution, report age, sensor coefficients, effective sample size, restarts and the grid estimate. Each dot represents equal probability. Percentages describe the model.

The three incident fixtures omit vehicle identifiers. The December 9 jam uses the raw minute files and the fixed 17:21 traffic picture. The December 2 drive-in and overshoot use Stride rides 155605703 and 155669141 with timetable speeds. Publication times are approximated at file minute +25 s. The green cross interpolates subsequent GPS for comparison only. These are regression examples, not historical reproductions of the entire app.

## Results

Paired exploratory samples on November 27, 29 and 30. The 80% columns measure actual coverage of nominal central 80% intervals. Position uses the median. Lower arrival CRPS is better.

|Line|Trips / minutes|Within 300 m, traffic / grid / particles|Position 80%|Arrival 80%|Arrival CRPS seconds, grid / particles|
|---|---:|---:|---:|---:|---:|
|19|57 / 2709|94.7 / 93.2 / 91.5%|59.9%|86.4%|127 / 139|
|480|25 / 348|71.3 / 71.8 / 66.7%|63.2%|79.7%|106 / 139|
|484|3 / 31|77.4 / 80.6 / 67.7%|45.2%|88.9%|66 / 80|

The particle median beat its densest-bin marker on each direction. The queue example improved after conditioning residual hold time on survival. Position intervals are too narrow. Thirty complete forecasts took a median 184 ms locally, above the 50 ms target. Phone and Cloudflare batch timing remain unverified.

[Full results](results.jsonl) include schedule, delay persistence, traffic-only projection, grid, particles, peak and leave-one-feature-out comparisons. The stop ablation is uninformative in these old extracts, which omit monitored calls and operator IDs. Zero coverage for deterministic ETA baselines is a zero-width interval. The traffic-only baseline omits Classic's production method selection. Live shadow compares against the actual snapshot predictions.

The available archive covers three directions. These development days were inspected during tuning. Cases are sampled on minute boundaries with a recent historical traffic profile (up to 180 s old), GPS publication approximated at file minute +60 s, and interpolation between later GPS reports at most 150 s apart. The profiles came from crossing-based replays, so availability is selective. Repeated observations are correlated. Only observable future crossings are scored. The same timetable offsets are used throughout a direction. The archive cannot establish broad calibration or performance by operator.

## Inference

A seeded 300-particle approximation tracks progress, relative speed, motion mode and residual waiting time. Congestion changes the mapping from travel seconds to route distance. A queue can creep. Its remaining time is sampled conditional on time already held, using empirical durations and a provisional Pareto tail. Stops have a mixture of skipped, short and long dwell with a mean constrained by the existing profile dwell budget. Departure uses observed approach distance and schedule. A return toward the origin after an off-route zero can still be a drive-in even with positive feed distance.

Reports are ordered and deduplicated by measurement time. The last 30 minutes are replayed with a fixed current profile. GPS uses a heavy-tailed likelihood across plausible route matches. Odometer, velocity and monitored stop evidence only modulate it. Successive GPS speed checks velocity reliability. A lagging call never caps progress. Weak support triggers a restart around the report. Otherwise an importance-weighted broad recovery component protects against overshoot. Systematic resampling bounds population size. Individual forward trajectories cross stops in order. Posterior corrections can move backward.

This is an approximate filter. Restart proposals are observation-centered, sensor weights are heuristic, the tail and speed dynamics need independent fitting, and minute sampling misses short dwell. The model does not infer the cause of a hold. It uses the shared congestion profile for other buses and does not independently weight a specific leader. No driver identity is needed.

## Sensor evidence and reproducibility

[motion.json](../../../pluribus/motion.json) contains route priors fitted on November 22–26. The median absolute distance discrepancy against snapped GPS was 35 m on 19, 1006 m on 480 and 105 m on 484. Zero occurred after apparent departure on all three. The departure test itself is a proxy. Retain the existing passenger departure logic until independently validated. Velocity errors compare instantaneous readings to interval averages. New raw exports retain operator, call and order for further checks.

Use Node 22+ and Python with NumPy and SciPy. From tools/replay, follow the existing archive setup. For each route and day, use fresh output paths. The cases file appends.

    BAYES_GEOMETRY=geo.json BAYES_CASES=profiles.jsonl node replay.js 484 19094 2026-11-29
    python tracker/fit.py 19094 geo.json prior.json raw/2026-11-2{2,3,4,5,6}.jsonl.gz
    python tracker/cases.py 19094 geo.json profiles.jsonl raw/2026-11-29.jsonl.gz > cases.jsonl
    node tracker/score.cjs < cases.jsonl > scores.jsonl
    node tracker/gate.cjs scores.jsonl
    node tracker/bench.cjs

The scorer loads the checked-in priors keyed by direction. Replace that entry deliberately when evaluating a new fit. Historical raw files and profile archives are external. New generations may differ. The gate exits nonzero on insufficient evidence or regression. Never promote automatically. Require untouched days, paired Classic results, queue slices, timing on target devices and independent review of position and arrival quality before switching either.

## Operations

The shared producer advertises the next minute publication deadline. A visible client asks near that boundary and briefly retries an old answer. The server coalesces concurrent reads and backs off missing files. An idle line still makes no requests. Existing shared live stop measurements are included. This cannot guarantee a maximum age when publishers or the network lag.

Shadow samples at most one active bus per trained direction per minute after a full refresh. It makes no upstream requests. Per-trip pending comparisons are private in the existing Durable Object cache, logically expiring after 90 minutes. Daily aggregate sums, grouped by scoring day UTC, expire seven days after the last write. Physical cleanup occurs on subsequent cache sweeps. The public aggregate endpoint is /shadow/v1/{ref}. Unmatched or censored trips can bias results. No background collection occurs without route demand. The 96-direction archive, operator-stratified validation and several days of live evidence are outstanding.
