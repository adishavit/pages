# All station pairs replay

Run experiment.py with Python, NumPy, SciPy and scikit-learn from a working directory containing raw/ and pred/. Extract the raw and out-* artifacts respectively from adishavit/pages Actions run 46133308868. The script computes and caches a peer traffic index locally. No live APIs or credentials are needed during training.

Train November 22–24, test November 25–26, 2026. One row per scoreable observed station origin and downstream destination within the archive’s 90-minute horizon. The target is the interpolated passage time. The replay conditions on knowing which station the bus has reached. It does not test live station detection. All models share the same eligible rows. Training and scoring weight trips equally. The paired bootstrap resamples rides within these two test days. These dates were also used in the previous exploratory experiment.

The archived ETA is the congestion-model forecast reconstructed to five-second precision. It does not reproduce current production method selection. Independent congestion features use earlier moving GPS fixes from other lines, matched approximately to the corridor and direction. No operator or fleet identity is a learned feature. Completed-pair features summarize ratios of observed to typical travel times plus prior forecast errors where ETA is enabled. The trees are frozen at inference; the features update each station. Each destination is predicted separately and timetable ordering is not enforced.

See scores.txt for ride-balanced absolute error and comparisons. No deployment workflow is involved.
