"""Run from a directory containing pred/ and raw/ from Actions run 46133308868."""
import bisect, collections, gzip, glob, json, math, os, pickle
import numpy as np
from scipy.spatial import cKDTree
from sklearn.ensemble import HistGradientBoostingRegressor as GB

REF={'19':'10802','480':'7020','484':'19094'}
TEST='2026-11-25'
def read(p):
    with gzip.open(p,'rt') as f:
        for s in f: yield json.loads(s)
rows=[r for p in sorted(glob.glob('pred/*.gz')) for r in read(p)]
rides=collections.defaultdict(list)
stations=collections.defaultdict(set); mids=collections.defaultdict(set)
for r in rows:
    l=str(r['line']); (stations if r['stop'] else mids)[l].add(r['to'])
    rides[r['day'],l,r['trip']].append(r)
for d,l,tr in rides:
    for r in rides[d,l,tr]:
        if r['at'] not in mids[l]:stations[l].add(r['at'])
def moments(rr):
    return {r['T']:r for r in rr}
def xy(lat,lon):return (lon*94300.,lat*111200.)
def geometry():
    points=collections.defaultdict(list)
    for path in sorted(glob.glob('raw/*.gz')):
        day=os.path.basename(path)[:10]
        if day>=TEST:continue
        selected={(REF[l],tr) for d,l,tr in rides if d==day}
        fixes=collections.defaultdict(dict)
        for t,s,v,ref,start,lat,lon,*_ in read(path):
            if str(ref) not in REF.values():continue
            key=(str(ref),f'{v}|{start}')
            if key in selected:fixes[key][t]=xy(lat,lon)
        for (d,l,tr),rr in rides.items():
            if d!=day:continue
            fix=fixes[REF[l],tr]; ts=sorted(fix)
            for T,r in moments(rr).items():
                est=T-r['age']*1000; i=bisect.bisect_left(ts,est)
                near=ts[max(0,i-1):i+1]
                if near:
                    t=min(near,key=lambda t:abs(t-est))
                    if abs(t-est)<=505: points[l,round(r['from']/200)].append(fix[t])
    result={}
    for l in REF:
        bins=sorted(k for ll,k in points if l==ll)
        anchors=np.array([np.median(points[l,k],axis=0) for k in bins])
        ix=np.arange(max(bins)+1)
        result[l]=np.column_stack([np.interp(ix,bins,anchors[:,j]) for j in (0,1)])
    return result

def traffic(geom):
    # Only outside lines contribute. Each observation becomes visible after archive publication + 60 s.
    trees={l:cKDTree(g) for l,g in geom.items()}
    tangents={l:np.gradient(g,axis=0) for l,g in geom.items()}
    result={}
    for path in sorted(glob.glob('raw/*.gz')):
        day=os.path.basename(path)[:10]
        prev={}; batch=[]
        accum=collections.defaultdict(lambda:collections.defaultdict(list))
        def flush():
            if not batch:return
            a=np.array(batch); coords=a[:,0:2]; vec=a[:,2:4]; length=np.linalg.norm(vec,axis=1)
            for l,tree in trees.items():
                dist,idx=tree.query(coords,distance_upper_bound=180)
                good=np.flatnonzero((dist<180)&(a[:,6]!=int(REF[l])))
                tan=tangents[l][idx[good]]
                good=good[np.sum(tan*vec[good],axis=1)>.60*np.linalg.norm(tan,axis=1)*length[good]]
                for j in good:
                    accum[int(a[j,5]),l,int(idx[j])][int(a[j,7])].append(a[j,4])
            batch.clear()
        for t,s,v,ref,start,lat,lon,*_ in read(path):
            try: bus=int(v); line=int(ref)
            except (ValueError,TypeError):continue
            x,y=xy(lat,lon);key=(bus,line); last=prev.get(key); prev[key]=(t,s,x,y)
            if not last:continue
            t0,s0,x0,y0=last;dt=(t-t0)/1000
            if not 10<=dt<=120:continue
            dx,dy=x-x0,y-y0;vms=math.hypot(dx,dy)/dt
            if not .5<=vms<=38:continue
            available=max(s,s0)+60000
            if available-t>240000 or available<t:continue
            batch.append(((x+x0)/2,(y+y0)/2,dx,dy,vms,available//120000,line,bus))
            if len(batch)==25000:flush()
        flush()
        for (bucket,l,k),buses in accum.items():
            result[day,bucket,l,k]=float(np.median([np.mean(v) for v in buses.values()]))
        print('processed peers',day,len(accum),flush=True)
    return result
if os.path.exists('traffic.pkl'):
    with open('traffic.pkl','rb') as f:geo,cong=pickle.load(f)
else:
    geo=geometry();cong=traffic(geo)
    with open('traffic.pkl','wb') as f:pickle.dump((geo,cong),f)
from functools import lru_cache
from sklearn.metrics import mean_absolute_error
# Frozen route-pair norms. Cross-fit by day for training; use all training days for evaluation.
@lru_cache(None)
def reference(exclude):
    bypair=collections.defaultdict(list)
    for (d,l,tr),rr in rides.items():
        if d>=TEST or d==exclude:continue
        for r in rr:
            if r['stop'] and r['at'] in stations[l]:
                bypair[l,r['at'],r['to']].append(r['h'])
    return {k:np.median(v) for k,v in bypair.items()}
@lru_cache(30000)
def peer_profile(day,l,bucket):
    speeds=np.full(len(geo[l]),np.nan)
    for k in range(len(speeds)):
        obs=[cong[day,b,l,k] for b in range(bucket-6,bucket) if (day,b,l,k) in cong]
        if obs:speeds[k]=np.median(obs)
    return speeds

def stats(vals):
    return [float(np.median(vals)),float(np.mean(vals))] if vals else [np.nan,np.nan]

def make():
    X=[]; Y=[]; base=[]; ids=[]
    for (d,l,tr),rr in rides.items():
        prior=reference(d if d<TEST else 'test')
        epochs=collections.defaultdict(list)
        for r in rr:
            if r['stop'] and r['at'] in stations[l] and r['at']<r['to']:epochs[r['T']].append(r)
        past=[];issued={}; ratios=[]; eta_err=[]
        for T,targets in sorted(epochs.items()):
            i=targets[0]['at']
            # This experiment conditions on the current station crossing being observed.
            ending=[]; ending_eta=[]
            for t0,origin in past:
                if origin>=i:continue
                actual=(T-t0)/60000; expected=prior.get((l,origin,i))
                if expected and expected>.25:ending.append(np.clip(actual/expected,.2,5))
                estimate=issued.get((origin,i))
                if estimate is not None:ending_eta.append(actual-estimate)
            ratios.extend(ending); eta_err.extend(ending_eta)
            hist=[len(past), (T-past[0][0])/60000 if past else 0,
                  (T-past[-1][0])/60000 if past else np.nan,
                  *stats(ratios),*stats(ending),ending[-1] if ending else np.nan]
            peers=peer_profile(d,l,int(T//120000))
            for r in targets:
                j=r['to'];expected=prior.get((l,i,j),np.nan)
                # Archive stores rounded truth and signed error. Recover ETA at issue, rounding to 5 s.
                eta=round((r['h']+r['err'])*12)/12
                issued[i,j]=eta
                interval=peers[max(0,round(i/200)):max(round(i/200)+1,round(j/200)+1)]
                v=interval[np.isfinite(interval)]
                traffic=[len(v)/max(1,len(interval)),np.mean(v) if len(v) else np.nan,
                         np.percentile(v,20) if len(v) else np.nan,
                         np.mean(v<4) if len(v) else np.nan]
                # Same station pairs, weights and model family in every cell.
                X.append([int(l),i,j,j-i,r['hour'],r['from'],r['age'],expected]+hist+
                         [eta,*stats(eta_err),*stats(ending_eta)]+traffic)
                base.append(eta);Y.append(r['h']);ids.append((d,l,tr))
            past.append((T,i))
    return np.array(X),np.array(Y),np.array(base),ids
X,y,eta,ids=make()
tr=np.array([d<TEST for d,l,t in ids]);te=~tr
unique,test_group=np.unique(['/'.join(ids[i]) for i in np.flatnonzero(te)],return_inverse=True)
n=np.bincount(test_group)
weights=collections.Counter(ids)
w=np.array([1/weights[k] for k in ids])[tr];w/=np.mean(w)
def ride_mae(pred):
    return np.bincount(test_group,weights=60*abs(pred-y[te]))/n
def evaluate(cols):
    mdl=GB(max_iter=160,max_leaf_nodes=15,min_samples_leaf=35,l2_regularization=2,
           learning_rate=.07,early_stopping=False,random_state=33)
    mdl.fit(X[tr][:,cols],np.log1p(y[tr]),sample_weight=w)
    return np.maximum(0,np.expm1(mdl.predict(X[te][:,cols])))
print('train/test rides',len(set(k for k,t in zip(ids,tr) if t)),len(unique),
      'pairs',tr.sum(),te.sum(),'traffic coverage',round((X[te,-4]>0).mean(),3))
recent=list(range(8)); ride=list(range(16)); eta_cols=list(range(16,21)); traffic_cols=list(range(21,25))
models={'archive':eta[te],'no ride history':evaluate(recent),
        'eta+traffic without history':evaluate(recent+[16]+traffic_cols),'ride':evaluate(ride),'ride+eta':evaluate(ride+eta_cols),
        'ride+traffic':evaluate(ride+traffic_cols),'ride+both':evaluate(ride+eta_cols+traffic_cols)}
assert X.shape[1]==25
m={k:ride_mae(v) for k,v in models.items()}
for k,vals in m.items():
    print(k,'ride-balanced MAE seconds',round(vals.mean(),1),
          'by-line', {l:round(vals[[u.split('/')[1]==l for u in unique]].mean(),1) for l in REF})
rng=np.random.default_rng(3)
for a,b in [('ride','ride+eta'),('ride','ride+traffic'),('ride+eta','ride+both'),('archive','ride+both'),('eta+traffic without history','ride+both'),('no ride history','ride')]:
    delta=m[a]-m[b]
    ci=np.percentile(rng.choice(delta,(5000,len(delta))).mean(axis=1),[2.5,97.5])
    print('gain',a,'to',b,round(delta.mean(),1),'95% paired ride interval',ci.round(1).tolist())
# Describe how the rider-facing error varies with the true time still to travel.
for lo,hi in [(0,7.5),(7.5,15),(15,30),(30,91)]:
    mask=(y[te]>=lo)&(y[te]<hi)
    if not mask.any(): continue
    counts=np.bincount(test_group[mask],minlength=len(unique)); keep=counts>0
    values={}
    for k,p in models.items():
        sums=np.bincount(test_group[mask],weights=abs(p[mask]-y[te][mask])*60,minlength=len(unique))
        values[k]=round((sums[keep]/counts[keep]).mean(),1)
    print('minutes',lo,hi,'rides',sum(keep),'errors',values)
