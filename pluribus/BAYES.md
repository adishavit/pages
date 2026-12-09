# Experimental Bayesian tracking

Expand the sheet, choose Tracking → Bayesian and tap a bus. The map shows the densest 50% (indigo) and 90% (blue) of predicted positions along the route. Choose selected, all or off. The last report dot can be hidden separately. The arrival range spans the 10th through 90th percentiles. “Already reached” estimates the probability of having reached the stop by now, including buses that may have left it.

Classic remains the default and the fallback for missing, stale or unusable observations. Preferences stay on the device. Computation runs in a browser worker using the same feed. No driver identity, additional polling or server-side training is needed.

## Update

The state is route progress × one of seven persistent motion modes. Progress is discretized in seconds of expected travel through the current congestion profile, including dwell. A given step covers fewer metres through a jam. The filter stores joint probability mass on the grid and can retain several peaks.

For each distinct report at its measurement time, propagate the preceding posterior with the motion transition, mix in 0.8% broad recovery mass, multiply each cell by its observation likelihood and normalize. Restart after a gap over five minutes. The likelihood combines a heavy-tailed along-route residual with soft station evidence. On observed 484 reports the monitored call behaved like the last reached stop despite the legacy field name next_stop_code. It can lag. Ambiguous repeated stops contribute no station evidence unless order resolves them. GPS and station evidence can be correlated.

The browser replays up to twelve minutes in timestamp order using the latest road profile throughout that window. A late correction can move the estimate back. Extrapolation to the present can cross stops again. A projected crossing alone does not establish observed passage.

512 reproducible forward trajectories approximate median position and first arrival times. Position regions use smoothed 35 m bins ranked by density and can be disconnected. Display bands crossfade. The median can fall between peaks. Transition rates, likelihood scales and recovery weights are provisional. Ranges condition on today's estimated road profile and omit uncertainty in that profile.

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
