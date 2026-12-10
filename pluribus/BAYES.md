# Experimental Bayesian tracking

Expand the sheet, choose Tracking → Bayesian and tap a bus. Since v267, the ribbon shows relative position density along the route. Darker means more likely for this bus at this instant. Colors cannot be compared across buses or read as coverage percentages. Choose selected, all or off. The last report dot can be hidden separately. The arrival range spans the 10th through 90th percentiles. “Already reached” estimates the probability of having reached the stop by now, including buses that may have left it.

Classic remains the default and the fallback for missing, stale or unusable observations. Preferences stay on the device. Computation runs in a browser worker using the same feed. No driver identity, additional polling or server-side training is needed.

## Update

The state is route progress × one of seven persistent motion modes. Progress is discretized in seconds of expected travel through the current congestion profile, including dwell. A given step covers fewer metres through a jam. The filter stores joint probability mass on the grid and can retain several peaks.

For each distinct report at its measurement time, propagate the preceding posterior with the motion transition, mix in 0.8% broad recovery mass, multiply each cell by its observation likelihood and normalize. Restart after a gap over five minutes. The likelihood combines a heavy-tailed along-route residual with soft station evidence. On observed 484 reports the monitored call behaved like the last reached stop despite the legacy field name next_stop_code. It can lag. Ambiguous repeated stops contribute no station evidence unless order resolves them. GPS and station evidence can be correlated.

The browser replays up to twelve minutes in timestamp order using the latest road profile throughout that window. A late correction can move the estimate back. Extrapolation to the present can cross stops again. A projected crossing alone does not establish observed passage.

The browser propagates all grid states directly for position. Every eight seconds of forecast time it integrates the mass into 10 m road bins. Three reflected box filters smooth the display with a radius of 7.5% of the central 80% span, bounded to 30–180 m. The map interpolates 32 density contours between frames and blends corrections. Smoothing does not affect arrival estimates. First arrivals use 2,048 reproducible trajectories. Historical lab comparisons retain the v265 sampled baseline. The median can fall between peaks. Transition rates, likelihood scales and recovery weights are provisional. Ranges condition on today's estimated road profile and omit uncertainty in that profile.

## Exploratory replay

Mean absolute error, congestion-only projection → Bayesian. Coverage is empirical for nominal 90% position regions and 80% arrival intervals.

|Line|Trips|Positions|Metres|Coverage|ETAs|Seconds|Coverage|
|---|---:|---:|---:|---:|---:|---:|---:|
|19|25|849|139 → 152|86%|16,287|173 → 165|85%|
|480|20|72|616 → 574|75%|100|158 → 171|86%|
|484|3|12|263 → 261|92%|30|56 → 59|97%|

November 2026 development samples, inspected during tuning. The archive lacks monitored calls. Traffic profiles were rounded, publication lag approximated at one minute, and truth interpolated between GPS fixes. Crossing-based samples are correlated and favor observable arrivals. The baseline omits the full Classic method selector. These results cannot establish calibration or overall superiority. Test on untouched days at regular wall-clock times before changing defaults.

With the usual replay archive and dependencies, set BAYES_CASES to a fresh file when running tools/replay/replay.js with line, route reference and days. It appends one JSON object per forecast time with route, trip, at (ms), legs, stops, fixes, actual and classic positions (m), and targets (stop index i, truth and baseline seconds remaining). Run from repository root with:

    node tools/replay/score-bayes.cjs < cases.jsonl
    node tests/pluribus/t265.js
    node tests/pluribus/t265ui.js

New replay exports use the current profile implementation and can differ from the historical development sample.

See the [particle comparison and release gates](../tools/replay/tracker/README.md).

## Zoom regression check

Select a bus with a visible ribbon on a bend. Pinch in, hold both fingers down for one second, then release. Repeat outward. The ribbon must stay on the bend throughout both gestures and resume forecast updates after release. Checking only after release misses the v267 bug.

## Forward minute marks (v269)

For the selected bus with uncertainty visible, +k minutes marks the median distance along the route at now + 60k seconds, for k = 1 through 5. The worker propagates the entire joint position and motion distribution, starting at the last observation. This includes persistent holds, release, traffic and the existing stop dwell profile. The client includes report age and interpolates medians between four-second steps. Forecasts extend five minutes past the maximum usable report age.

The ribbon describes current position only. Marks are future medians, which can lie between modes. Their spacing does not measure confidence. A held bus can have several overlapping marks. Hide collisions and marks at the terminus. Never shift them down the road. Negative marks would require reconstructing past positions and are omitted.
