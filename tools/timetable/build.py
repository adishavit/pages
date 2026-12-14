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
    # Search: every line number (instant suggestions, and "no such line" without asking Stride), and every stop with
    # the routes that pick up there (stop search: name, city or the code on the stop's sign -> its lines).
    names = sorted((n for n in lines if n.strip()), key=lambda n: (len(n), n))
    with open(os.path.join(out, "lines.json"), "w", encoding="utf-8") as f:
        json.dump({"first": days[0].isoformat(), "lines": names}, f, ensure_ascii=False, separators=(",", ":"))
    try:   # the search files; the timetables above stand without them
        write_stops(out, days, routes, by_route, ref, stops_of, stop, english_names(z))
    except Exception as e:
        print("search files not written:", repr(e), file=sys.stderr)
    with open(os.path.join(out, "meta.json"), "w") as f:
        json.dump({"built": dt.datetime.now(il).isoformat(timespec="seconds"), "first": days[0].isoformat(), "last": days[-1].isoformat(),
                   "lines": len(lines), "routes": sum(map(len, lines.values()))}, f)
    print(f"{len(lines)} line numbers, {sum(map(len, lines.values()))} routes, {len(trip)} trips in {DAYS} days")

def english_names(z):
    """Hebrew text -> English, from translations.txt if the feed has one: the GTFS form (table_name, field_name,
    language, translation, field_value) or the older Google form (trans_id = the Hebrew text, lang, translation)."""
    en = {}
    if "translations.txt" not in z.namelist(): return en
    try:
        for r in rows(z, "translations.txt"):
            lang = (r.get("language") or r.get("lang") or "").lower()
            if lang != "en": continue
            if r.get("table_name") not in (None, "", "stops") or r.get("field_name") not in (None, "", "stop_name"): continue
            he = r.get("field_value") or r.get("trans_id") or ""
            if he and r.get("translation"): en[he] = r["translation"].strip()
    except Exception as e:
        print("translations.txt not read:", e)
    return en

def write_stops(out, days, routes, by_route, ref, stops_of, stop, en={}):
    """tt/stops.json: {"routes": [[line_ref, number, agency#, last stop name, last stop city, loop]],
    "agencies": [...], "cities": [...], "stops": [[code, name, city#, lat*1e5, lon*1e5, [route#...]]]}.
    A route is listed at every stop it serves: as its index where passengers board, as -(index+1) where they only get
    off (its last stop, or where the timetable says no boarding: pickup_type 1). Coordinates as integers (1e-5 degree,
    about 1 m) to keep the file small."""
    agencies, cities, rt, at = [], [], [], collections.defaultdict(list)
    def idx(lst, v):
        if v not in lst: lst.append(v)
        return lst.index(v)
    for rid in sorted(by_route, key=lambda r: routes[r]["line_ref"]):
        rows_ = sorted(stops_of[ref[rid]])
        if len(rows_) < 2: continue
        r = routes[rid]; a, b = stop[rows_[0][1]], stop[rows_[-1][1]]
        loop = abs(a[3] - b[3]) < 0.003 and abs(a[4] - b[4]) < 0.003   # ends where it starts (about 300 m)
        k = len(rt); rt.append([r["line_ref"], r["route_short_name"], idx(agencies, r["agency_name"]), b[1], b[2], 1 if loop else 0])
        for i, (seq, sid, _, pu, do) in enumerate(rows_):
            board = i < len(rows_) - 1 and pu != 1
            if not board and (do == 1 or i == 0): continue          # neither boards nor gets off here
            v = k if board else -(k + 1)
            if k not in at[sid] and -(k + 1) not in at[sid]: at[sid].append(v)
            elif board and -(k + 1) in at[sid]: at[sid][at[sid].index(-(k + 1))] = k   # a loop: boards here too
    out_stops = []
    for sid, ks in at.items():
        code, name, city, lat, lon = stop[sid]
        row = [code, name, idx(cities, city), round(lat * 1e5), round(lon * 1e5), ks]
        if en.get(name): row.append(en[name])                        # English name, where the Ministry gives one
        out_stops.append(row)
    order = sorted(at, key=lambda sid: stop[sid][0].zfill(6))
    out_stops.sort(key=lambda s: (s[0].zfill(6)))
    with open(os.path.join(out, "stops.json"), "w", encoding="utf-8") as f:
        json.dump({"first": days[0].isoformat(), "agencies": agencies, "cities": cities, "routes": rt, "stops": out_stops},
                  f, ensure_ascii=False, separators=(",", ":"))
    # tt/net.json, for trips with a change: each route of stops.json (same order) as its stops in order (indexes into
    # stops.json's stops; -1 for a stop where nobody boards or gets off) and minutes from its first stop.
    pos = {sid: i for i, sid in enumerate(order)}
    net = []
    for rid in sorted(by_route, key=lambda r: routes[r]["line_ref"]):
        rows_ = sorted(stops_of[ref[rid]])
        if len(rows_) < 2: continue
        t0 = rows_[0][2]
        net.append([[pos.get(sid, -1) for _, sid, _, _, _ in rows_], [round((a - t0) / 60) for _, _, a, _, _ in rows_]])
    with open(os.path.join(out, "net.json"), "w", encoding="utf-8") as f:
        json.dump({"first": days[0].isoformat(), "routes": net}, f, separators=(",", ":"))

if __name__ == "__main__":
    main(*sys.argv[1:])
