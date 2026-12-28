#!/usr/bin/env python3
"""Score whatif.js output (<DATA>/whatif/*.jsonl): MAE and bias (minutes, + = predicted too late) by horizon (minutes from the
prediction moment to the true passing) and by hour band, for the methods below. Every prediction is clamped to >= the moment.
Prints markdown tables. Usage: score-whatif.py <DATA dir> [line ...]

pre (trip not left its first station; moment T = scheduled start - L):
  sched      the trip's own GTFS time at the station (borrowed by time of day if Stride had none that day)
  off        start + the app's stop offset (the app's 'tt': one mid-day ride's offsets for every trip)
  traffic    start + app travelTime(first stop -> station) on the profile published by T
  *+dep      shifted by the median departure delay of the same direction on the OTHER days (fair)
  traffic,term  the same, but the first 1 km out of the first stop at the timetable's pace (whatif.js TERM_M)
  *+realdep  shifted by this trip's real departure delay (oracle: what is left is the running-time error)
quiet (bus silent after its fix t0 at X; moment T = t0 + G):
  sched+delay  station's GTFS time + (t0 - GTFS time at X), delay >= 0 while still at the first station
  traffic@fix  t0 + travelTime(X -> station) on the profile published by T (other buses still report)
  traffic@go   same, but a bus still at the first station leaves at max(t0, scheduled start)
  traffic@now  T + travelTime(X -> station)      traffic@now,go  max(T, start if at first station) + travelTime
  sched        the station's GTFS time
  blend        mean of sched+delay and traffic@go;  switch15  traffic@go if it says < 15 min, else sched+delay
"""
import json, glob, sys, os, statistics as stt, collections

DATA = sys.argv[1]; LINES = set(sys.argv[2:])
HB = [(0, 5), (5, 15), (15, 30), (30, 45), (45, 999)]
HOURS = [(5, 7), (7, 9), (9, 15), (15, 19), (19, 24)]
def hb(h):
    for a, b in HB:
        if a <= h < b: return f"{a}-{b}" if b < 999 else f"{a}+"
def hrb(x):
    for a, b in HOURS:
        if a <= x < b: return f"{a:02d}-{b:02d}"
    return "00-05"
def agg(xs):
    xs = [x for x in xs if x is not None]
    if not xs: return None
    return (len(xs), sum(abs(x) for x in xs) / len(xs), sum(xs) / len(xs))
def cell(a, trips=None):
    if not a: return "-"
    return f"{a[1]:.1f} ({a[2]:+.1f})"
def pct(xs, p): xs = sorted(xs); return xs[min(len(xs) - 1, int(p * (len(xs) - 1) + .5))]

R = []
for f in sorted(glob.glob(os.path.join(DATA, "whatif", "*.jsonl"))):
    for l in open(f):
        r = json.loads(l)
        if LINES and r["line"] not in LINES: continue
        R.append(r)
if not R: sys.exit("no rows")
M = 60e3

# ---------- departure delay ----------
trips = {}
for r in R: trips[(r["ref"], r["day"], r["trip"])] = r
depd = collections.defaultdict(list)   # (ref, day) -> delays
for (ref, day, _), r in trips.items():
    if r.get("dep") is not None: depd[(ref, day)].append((r["dep"] - r["s0"]) / M)
def med_other(ref, day):
    xs = [x for (rf, d), v in depd.items() if rf == ref and d != day for x in v]
    return stt.median(xs) if xs else 0.0
print("# What-if replay:", ", ".join(sorted({f'{r["line"]}/{r["ref"]}' for r in R})), "days", ", ".join(sorted({r["day"] for r in R})))
print(f"\ntrips with any scored station: {len(trips)}; with a seen departure: {sum(len(v) for v in depd.values())}")
borrowed = sorted({(r['day'], r['ttBorrowed']) for r in R if r.get('ttBorrowed')})
if borrowed: print("timetable borrowed (day <- from):", borrowed)

print("\n## Departure delay (passing 300 m past the first stop, minus scheduled start), minutes")
print("| direction | trips | median | mean | p10 | p25 | p75 | p90 | >2 min | >5 min |\n|---|---|---|---|---|---|---|---|---|---|")
byref = collections.defaultdict(list)
for (ref, day), v in depd.items(): byref[ref] += v
for ref, v in sorted(byref.items()) + [("all", [x for v in byref.values() for x in v])]:
    if not v: continue
    print(f"| {ref} | {len(v)} | {stt.median(v):.1f} | {sum(v)/len(v):.1f} | {pct(v,.1):.1f} | {pct(v,.25):.1f} | {pct(v,.75):.1f} | {pct(v,.9):.1f} | {sum(x>2 for x in v)/len(v):.0%} | {sum(x>5 for x in v)/len(v):.0%} |")
print("\nby hour of scheduled start (all directions):\n\n| hours | trips | median | p90 |\n|---|---|---|---|")
bh = collections.defaultdict(list)
for (ref, day, _), r in trips.items():
    if r.get("dep") is not None: bh[hrb((int(r["s0"] // 3600000) + 2) % 24)].append((r["dep"] - r["s0"]) / M)
for k in sorted(bh): print(f"| {k} | {len(bh[k])} | {stt.median(bh[k]):.1f} | {pct(bh[k],.9):.1f} |")
seenlate = sum(1 for r in trips.values() if r.get("dep") is None)
print(f"\n(no departure seen for {seenlate} trips: they first reported already past 300 m, or a gap > 3 min there)")

def table(title, rows, methods, keyf, keys, note=""):
    print(f"\n### {title}\n")
    if note: print(note + "\n")
    print("| " + " | ".join(["", "n (trips)"] + [m for m, _ in methods]) + " |")
    print("|" + "---|" * (len(methods) + 2))
    for k in keys:
        g = [r for r in rows if keyf(r) == k]
        if not g: continue
        nt = len({(r["day"], r["trip"]) for r in g})
        print(f"| {k} | {len(g)} ({nt}) | " + " | ".join(cell(agg([fn(r) for r in g])) for _, fn in methods) + " |")
    g = rows; nt = len({(r["day"], r["trip"]) for r in g})
    print(f"| **all** | {len(g)} ({nt}) | " + " | ".join(cell(agg([fn(r) for r in g])) for _, fn in methods) + " |")

hkeys = [hb(a + .01) for a, _ in HB]
def err(r, t): return None if t is None else (max(r["T"], t) - r["truth"]) / M
for r in R: r["h"] = (r["truth"] - r["T"]) / M

# ---------- pre ----------
P = [r for r in R if r["q"] == "pre" and r["h"] >= 0]
if P:
    for r in P: r["md"] = med_other(r["ref"], r["day"]) * M; r["rd"] = (r["dep"] - r["s0"]) if r.get("dep") is not None else None
    tr = lambda r: r["s0"] + r["travel"] * 1000
    PM = [("sched", lambda r: err(r, r["gtfs"])), ("traffic", lambda r: err(r, tr(r))),
          ("sched+dep", lambda r: err(r, r["gtfs"] + r["md"] if r["gtfs"] else None)), ("traffic+dep", lambda r: err(r, tr(r) + r["md"])),
          ("sched+realdep", lambda r: err(r, r["gtfs"] + r["rd"] if r["gtfs"] and r["rd"] is not None else None)),
          ("traffic+realdep", lambda r: err(r, tr(r) + r["rd"] if r["rd"] is not None else None))]
    if any(r["gtfs"] != r["off"] for r in P if r["gtfs"]): PM.insert(1, ("off (app tt)", lambda r: err(r, r["off"])))
    if all("travelTerm" in r for r in P):
        PM.insert(2, ("traffic,term", lambda r: err(r, r["s0"] + r["travelTerm"] * 1000)))
    print("\n## Q1 - before departure. MAE (bias), minutes; rows = station predictions; cells: MAE (bias)")
    for Lm in sorted({r["L"] for r in P}):
        table(f"lead {Lm} min before scheduled start, by horizon", [r for r in P if r["L"] == Lm], PM, lambda r: hb(r["h"]), hkeys)
    table("all leads, by horizon", P, PM, lambda r: hb(r["h"]), hkeys)
    table("all leads, by hour band of the moment", P, PM, lambda r: hrb(r["hour"]), [f"{a:02d}-{b:02d}" for a, b in HOURS])
    print("\nshare of pre-departure traffic predictions with the profile measured on >= half the way:",
          f"{sum(r['probe'] for r in P)/len(P):.0%}")

# ---------- quiet ----------
Q = [r for r in R if r["q"] == "quiet" and r["h"] >= 0 and r["gtfs"] is not None and r["gtfsX"] is not None]
if Q:
    def delay(r):
        d = r["t0"] - r["gtfsX"]
        return max(0, d) if r["atStart"] else d
    A = lambda r: r["gtfs"] + delay(r)
    go = lambda r: max(r["t0"], r["s0"]) if r["atStart"] else r["t0"]
    Bg = lambda r: go(r) + r["travel"] * 1000
    QM = [("sched+delay", lambda r: err(r, A(r))), ("traffic@fix", lambda r: err(r, r["t0"] + r["travel"] * 1000)),
          ("traffic@go", lambda r: err(r, Bg(r))), ("traffic@now", lambda r: err(r, r["T"] + r["travel"] * 1000)),
          ("traffic@now,go", lambda r: err(r, max(r["T"], r["s0"] if r["atStart"] else r["T"]) + r["travel"] * 1000)),
          ("sched", lambda r: err(r, r["gtfs"])), ("blend", lambda r: err(r, (A(r) + Bg(r)) / 2)),
          ("switch15", lambda r: err(r, Bg(r) if max(r["T"], Bg(r)) - r["T"] < 15 * M else A(r)))]
    print("\n## Q2 - bus goes quiet. MAE (bias), minutes")
    for lab, sel in [("en route (fix > 300 m past the first stop)", lambda r: not r["atStart"]), ("not departed (fix at the first stop)", lambda r: r["atStart"])]:
        S = [r for r in Q if sel(r)]
        if not S: continue
        for G in sorted({r["G"] for r in S}):
            table(f"{lab}, silent {G} min, by horizon", [r for r in S if r["G"] == G], QM, lambda r: hb(r["h"]), hkeys)
        table(f"{lab}, all gaps, by hour band", S, QM, lambda r: hrb(r["hour"]), [f"{a:02d}-{b:02d}" for a, b in HOURS])
    print("\nshare of quiet traffic predictions with the profile measured on >= half the way:", f"{sum(r['probe'] for r in Q)/len(Q):.0%}")
    sil = {(r["day"], r["trip"], r["t0"], r["G"]): r["passedInGap"] for r in R if r["q"] == "quiet"}
    print(f"silences scored: {len(sil)}; stations the bus passed during the silence (not scored, horizon < 0): {sum(sil.values())}")

# ---------- robustness: per day and per line, and the median absolute error (one bad afternoon can dominate a mean) ----------
def medae(xs):
    xs = [abs(x) for x in xs if x is not None]
    return f"{stt.median(xs):.1f}" if xs else "-"
print("\n## Robustness: by day and line (MAE (bias); median abs error in brackets)")
groups = []
if P: groups.append(("Q1 pre, all leads", P, [m for m in PM if m[0] in ("sched", "traffic", "traffic,term", "traffic+dep")]))
if Q:
    groups.append(("Q2 en route, all gaps", [r for r in Q if not r["atStart"]], [m for m in QM if m[0] in ("sched+delay", "traffic@fix", "traffic@now", "blend")]))
    groups.append(("Q2 not departed, all gaps", [r for r in Q if r["atStart"]], [m for m in QM if m[0] in ("sched+delay", "traffic@go", "traffic@now,go")]))
for title, rows, ms in groups:
    print(f"\n### {title}\n")
    print("| " + " | ".join(["", "n (trips)"] + [m for m, _ in ms]) + " |"); print("|" + "---|" * (len(ms) + 2))
    keys = sorted({(r["line"], r["day"]) for r in rows}) + sorted({(r["line"], "all") for r in rows})
    for ln, d in keys:
        g = [r for r in rows if r["line"] == ln and (d == "all" or r["day"] == d)]
        nt = len({(r["day"], r["trip"]) for r in g})
        print(f"| {ln} {d} | {len(g)} ({nt}) | " + " | ".join(f"{cell(agg([fn(r) for r in g]))} [{medae([fn(r) for r in g])}]" for _, fn in ms) + " |")
