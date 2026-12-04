#!/usr/bin/env python3
"""Ministry of Transport GTFS -> small static timetable files for PluriBus.

One file per line number, tt/l/<number>.json: every route (direction/variant) with that number, its distinct
timetables ([departure seconds after the day's midnight, trip duration s, trip number]; the trip number is the live
feed's journey ref) and which of the coming DAYS uses which, and the
stops of a mid-day trip with offsets from the first stop. Find and
loadLine read it in one request instead of 4-6 Stride calls (15-30 s each when Stride is busy), and it holds future
days, which Stride publishes only once each day starts.

Usage: build.py <gtfs.zip> <out dir> [first day YYYY-MM-DD]   (first day defaults to today in Israel)
"""
import csv, io, json, os, sys, zipfile, datetime as dt, collections

DAYS = 14

def rows(z, name):
    with z.open(name) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"))

def secs(t):
    h, m, s = map(int, t.split(":")); return h * 3600 + m * 60 + s

def main(src, out, first=None):
    il = dt.timezone(dt.timedelta(hours=2))
    d0 = dt.date.fromisoformat(first) if first else dt.datetime.now(il).date()
    days = [d0 + dt.timedelta(days=k) for k in range(DAYS)]
    z = zipfile.ZipFile(src)
    agency = {r["agency_id"]: r["agency_name"] for r in rows(z, "agency.txt")}
    routes = {}
    for r in rows(z, "routes.txt"):
        mkt, direction, alt = (r["route_desc"].split("-") + ["", "", ""])[:3]
        routes[r["route_id"]] = dict(line_ref=int(r["route_id"]), route_short_name=r["route_short_name"], route_long_name=r["route_long_name"],
                                     route_mkt=mkt, route_direction=direction, route_alternative=alt, agency_name=agency.get(r["agency_id"], ""),
                                     route_type=r["route_type"])
    runs = {}   # service_id -> set of day indexes it runs on
    for r in rows(z, "calendar.txt"):
        a, b = dt.date.fromisoformat(r["start_date"][:4] + "-" + r["start_date"][4:6] + "-" + r["start_date"][6:]), \
               dt.date.fromisoformat(r["end_date"][:4] + "-" + r["end_date"][4:6] + "-" + r["end_date"][6:])
        wd = [r[k] == "1" for k in ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")]
        on = {i for i, d in enumerate(days) if a <= d <= b and wd[d.weekday()]}
        if on: runs[r["service_id"]] = on
    trip = {}   # trip_id -> (route_id, day indexes)
    for r in rows(z, "trips.txt"):
        on = runs.get(r["service_id"])
        if on and r["route_id"] in routes: trip[r["trip_id"]] = (r["route_id"], on)
    # pass 1: each trip's first departure and last arrival
    first_dep, last_arr = {}, {}
    for r in rows(z, "stop_times.txt"):
        t = r["trip_id"]
        if t not in trip: continue
        if r["stop_sequence"] == "1": first_dep[t] = secs(r["departure_time"])
        a = secs(r["arrival_time"])
        if a > last_arr.get(t, -1): last_arr[t] = a
    # a mid-day trip per route (the timing and stops reference), as the app does with Stride's rides
    by_route = collections.defaultdict(list)
    for t, (rid, on) in trip.items():
        if t in first_dep: by_route[rid].append(t)
    ref = {}
    for rid, ts in by_route.items():
        ts.sort(key=lambda t: first_dep[t]); ref[rid] = ts[len(ts) // 2]
    want = {t: rid for rid, t in ref.items()}
    # pass 2: the reference trips' stops
    stops_of = collections.defaultdict(list)
    for r in rows(z, "stop_times.txt"):
        if r["trip_id"] in want:
            stops_of[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], secs(r["arrival_time"]), int(r["pickup_type"] or 0), int(r["drop_off_type"] or 0)))
    stop = {}
    for r in rows(z, "stops.txt"):
        desc = r["stop_desc"]; city = desc.split("עיר:")[1].split("רציף:")[0].strip() if "עיר:" in desc else ""
        stop[r["stop_id"]] = (r["stop_code"], r["stop_name"], city, float(r["stop_lat"]), float(r["stop_lon"]))
    lines = collections.defaultdict(list)
    for rid, ts in by_route.items():
        rows_ = sorted(stops_of[ref[rid]]); t0 = rows_[0][2]
        sched = collections.defaultdict(list)
        for t in ts:
            for i in trip[t][1]: sched[days[i].isoformat()].append((first_dep[t], last_arr[t] - first_dep[t], int(t.split("_")[0])))   # trip number = SIRI journey ref
        # most days repeat one of a few timetables: each distinct one once, days point at it
        tables, day_of = [], {}
        for d in sorted(sched):
            v = [list(x) for x in sorted(sched[d])]
            if v not in tables: tables.append(v)
            day_of[d] = tables.index(v)
        lines[routes[rid]["route_short_name"]].append(dict(route=routes[rid],
            stops=[[seq, *stop[sid][:5], a - t0, pu, do] for seq, sid, a, pu, do in rows_],
            tables=tables, days=day_of))
    os.makedirs(os.path.join(out, "l"), exist_ok=True)
    for name, rs in lines.items():
        if not name.strip(): continue
        safe = "".join(c if c.isalnum() else "_" for c in name)
        with open(os.path.join(out, "l", safe + ".json"), "w", encoding="utf-8") as f:
            json.dump({"line": name, "first": days[0].isoformat(), "last": days[-1].isoformat(), "routes": rs}, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out, "meta.json"), "w") as f:
        json.dump({"built": dt.datetime.now(il).isoformat(timespec="seconds"), "first": days[0].isoformat(), "last": days[-1].isoformat(),
                   "lines": len(lines), "routes": sum(map(len, lines.values()))}, f)
    print(f"{len(lines)} line numbers, {sum(map(len, lines.values()))} routes, {len(trip)} trips in {DAYS} days")

if __name__ == "__main__":
    main(*sys.argv[1:])
