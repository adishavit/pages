"""Offline anonymous-ride ablation on immutable archived Pluribus replays."""
import gzip
import json
import math
import random
import statistics
from collections import defaultdict
from pathlib import Path
import numpy as np

LINES = {"10802": "19", "7020": "480", "19094": "484"}
HORIZONS = (5, 10, 20)
FIRST_TEST = "2026-11-25"

def read(path):
    with gzip.open(path, "rt") as f:
        for row in f:
            yield json.loads(row)

def gps_features(fixes, now):
    seen = sorted((t, lat, lon) for t, available, lat, lon in fixes
                  if available <= now and now-20*60000 <= t <= now)
    totals = [[0.,0.,0.], [0.,0.,0.]]
    for (a,lat,lon),(b,lat2,lon2) in zip(seen,seen[1:]):
        elapsed = (b-a)/1000
        if not 10 <= elapsed <= 120:
            continue
        metres = 111200*math.hypot(lat2-lat,(lon2-lon)*math.cos(math.radians((lat+lat2)/2)))
        speed = metres/elapsed
        if speed > 40:
            continue
        for group,lo,hi in [(0,now-4*60000,now),(1,now-20*60000,now-4*60000)]:
            duration = max(0,min(b,hi)-max(a,lo))/1000
            totals[group][0] += duration
            totals[group][1] += duration*(speed<1)
            totals[group][2] += duration*speed*(speed>=1)
    features=[]
    for seconds, stationary, distance in totals:
        reliability = seconds/(seconds+90)
        moving = seconds-stationary
        features.extend([reliability, reliability*stationary/max(seconds,1),
                         reliability*math.log1p(distance/max(moving,1))])
    return features

def records(directory, alternate=False):
    files=sorted(Path(directory).rglob("*.jsonl.gz"))
    for file in files:
        predictions=defaultdict(list)
        for row in read(file):
            if row["stop"] and not row["atStart"]:
                predictions[row["trip"]].append(row)
        if not predictions:
            continue
        first=next(iter(predictions.values()))[0]
        line,day=str(first["line"]),first["day"]
        tracks=by_day[day]
        for trip,rows in predictions.items():
            fixes=tracks.get((line,trip),[])
            cached={}
            for r in rows:
                error=r["err"]
                if alternate and not r["measured"]:
                    error=r.get("errFallback")
                    if error is None:
                        continue
                # Published ETA minus issue time, recovered from rounded archive fields.
                minutes=r["h"]+error
                horizon=min(HORIZONS,key=lambda v:abs(v-minutes))
                if abs(minutes-horizon)>({5:2,10:2,20:4}[horizon]):
                    continue
                T=r["T"]
                if T not in cached:
                    cached[T]=gps_features(fixes,T)
                short_long=cached[T]
                x=[1, minutes/10, r["age"]/120, int(r["measured"]),
                   math.log1p(max(0,r["from"])/1000), r["hour"]/12,
                   min(3,max(0,r["to"]-r["from"])/max(1,minutes)/600)]
                yield (day,line,trip,horizon,minutes,error,x+short_long)

def grouped(rows):
    groups=defaultdict(list)
    for row in rows:
        groups[row[:3]].append(row)
    return groups

def fit(rows,width):
    x=[];y=[];w=[]
    for ride in grouped(rows).values():
        for _,_,_,_,minutes,error,features in ride:
            x.append(features[:width]);y.append(np.clip(-error/minutes,-.7,.7));w.append(1/len(ride))
    X=np.array(x); W=np.array(w);Y=np.array(y)
    mu=np.average(X,axis=0,weights=W); scale=np.sqrt(np.average((X-mu)**2,axis=0,weights=W))
    mu[0]=0;scale[scale<1e-6]=1
    Z=(X-mu)/scale
    penalty=np.eye(width)*sum(W)*.05;penalty[0,0]=0
    coef=np.linalg.solve((Z.T*W)@Z+penalty,Z.T@(W*Y))
    return lambda features: np.clip(((features[:width]-mu)/scale)@coef,-.35,.35)

def score(data,training):
    models={(line,width):fit([r for r in training if r[1]==line],width)
            for line in sorted(set(r[1] for r in data)) for width in (7,10,13)}
    scores=defaultdict(list)
    for day,line,trip,h,minutes,error,x in data:
        values=[abs(error)]+[abs(error+minutes*models[line,w](np.array(x))) for w in (7,10,13)]
        scores[day,line,trip,h].append(values)
    return scores

def report(label,scores):
    print(label, "MAE in seconds: archive, calibrated, recent, recent+history")
    for h in HORIZONS:
        rides=[np.mean(v,axis=0)*60 for (*_,hh),v in scores.items() if hh==h]
        if not rides:continue
        values=np.array(rides); diff=values[:,2]-values[:,3]
        rng=np.random.default_rng(919)
        ci=np.percentile(rng.choice(diff,size=(3000,len(diff))).mean(axis=1),[2.5,97.5])
        print(h,len(rides),np.round(values.mean(axis=0),1).tolist(),"gain vs recent",round(diff.mean(),1),"ride bootstrap",np.round(ci,1).tolist())
    for line in sorted(set(k[1] for k in scores)):
        groups=defaultdict(list)
        for (day,l,trip,h),v in scores.items():
            if l==line: groups[day,trip].append(np.mean(v,axis=0))
        pairs=np.array([np.mean(g,axis=0) for g in groups.values()])*60
        print("line",line,"rides",len(pairs),"gain vs recent",round(np.mean(pairs[:,2]-pairs[:,3]),1))

by_day={}
for raw in sorted(Path("archive/raw").rglob("*.gz")):
    tracks=defaultdict(list)
    for t,snap,vehicle,ref,start,lat,lon,*_ in read(raw):
        if str(ref) in LINES and start is not None:
            tracks[LINES[str(ref)],f"{vehicle}|{start}"].append((t,snap+60000,lat,lon))
    by_day[raw.name[:10]]=tracks
rows=list(records("archive/predictions"))
train=[r for r in rows if r[0]<FIRST_TEST]
test=[r for r in rows if r[0]>=FIRST_TEST]
print("rides train/test",len(grouped(train)),len(grouped(test)),"observations",len(train),len(test),
      "test rows with earlier GPS",sum(r[-1][10]>0 for r in test))
report("held out Nov 25-26",score(test,train))
# Same Nov 26 rides may recur here. This is a sensitivity check, not extra evidence.
alt=list(records("archive/alternate",True))
if alt: report("Nov 26 later replay, observed coverage/fallback",score(alt,train))
