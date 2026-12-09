"""Fit pooled motion priors from fetchraw rows. Geometry JSON contains road and stops.
Usage: fit.py REF geometry.json output.json day.jsonl[.gz] ..."""
import collections as c, gzip, json, math, sys
import numpy as np
from scipy.spatial import cKDTree

def project(road):
    xy=np.array(road)*[111195,111195*math.cos(math.radians(road[0][0]))]
    ds=np.linalg.norm(np.diff(xy,axis=0),axis=1)
    valid=ds>0
    a,b=xy[:-1][valid],xy[1:][valid]
    v=b-a
    length=ds[valid]
    start=np.cumsum(length)-length
    idx=np.repeat(np.arange(len(a)),np.ceil(length/25).astype(int))
    offsets=np.arange(len(idx))-np.searchsorted(idx,idx)
    tree=cKDTree(a[idx]+v[idx]*(25*offsets/length[idx])[:,None])
    def match(lat,lon):
        p=np.array([lat,lon])*[111195,111195*math.cos(math.radians(road[0][0]))]
        i=idx[tree.query(p,k=min(len(idx),16))[1]]
        f=np.clip(((p-a[i])*v[i]).sum(1)/length[i]**2,0,1)
        d=np.linalg.norm(p-a[i]-v[i]*f[:,None],axis=1)
        j=d.argmin()
        return float(start[i[j]]+length[i[j]]*f[j]),float(d[j]),float(np.linalg.norm(p-xy[0]))
    return match

def rows(ref,files):
    trips=c.defaultdict(dict)
    for file in files:
        with (gzip.open if file.endswith('.gz') else open)(file,'rt') as stream:
            for line in stream:
                t,p,b,r,s,lat,lon,_,speed,odo,*extra=json.loads(line)
                if str(r)!=ref or not s:continue
                trips[str(b)+'|'+str(s)].setdefault(t,dict(t=t,available=max(t,p+60000),lat=lat,lon=lon,v=speed,o=odo,code=extra[0] if extra else None,
                    order=int(extra[1]) if len(extra)>1 and str(extra[1]).isdigit() else None,
                    operator=str(extra[2]) if len(extra)>2 else 'unknown'))
    return {k:sorted(v.values(),key=lambda x:x['t']) for k,v in trips.items()}

def prepare(geo,trips):
    snap=project(geo['road'])
    for trip in trips.values():
        for f in trip:f['a'],f['off'],f['origin']=snap(f['lat'],f['lon'])

def quant(xs,n=11):
    return [round(float(x),1) for x in np.quantile(xs,np.linspace(0,1,n))] if xs else []

def fit(geo,trips):
    stops=geo['stops']
    pos=np.array([s['along'] for s in stops])
    odo=[];velocity=[];terminal=[];holds=[];waits=[[] for _ in range(5)]
    dwell=c.defaultdict(list);zero=wrong=bad=0;seconds=0
    for key,trip in trips.items():
        start=int(key.split('|')[1])
        left=False;first=None;linger=None;near={};visited=set()
        for i,f in enumerate(trip):
            a,t,o=f['a'],f['t'],f['o']
            if f['origin']<100:first=t
            if first and f['origin']>200 and a>150 and f['off']<100 and not left:
                left=True
                for g in trip[:i]:
                    delay=(t-max(start,g['t']))/1000
                    if 0<delay<3600:waits[int(np.searchsorted([150,400,1500,4000],g['origin']))].append(delay)
            if o==0:
                zero+=1;wrong+=int(left)
            if f['off']>90 or a<140 or a>pos[-1]-100:
                linger=None;continue
            if o and o>0:
                odo.append(abs(a-o))
                if a>pos[-1]*.95:terminal.append(abs(a-o)/pos[-1])
            if not i:continue
            g=trip[i-1];dt=(t-g['t'])/1000;dx=a-g['a']
            if not (15<=dt<=120 and g['off']<90 and -60<=dx<=45*dt):
                linger=None;continue
            seconds+=dt
            if f['v'] is not None and 0<=f['v']<=170:
                velocity.append(abs(f['v']-max(0,3.6*dx/dt)))
                bad+=int(f['v']==0 and dx/dt>3)
            for j in np.flatnonzero((pos>g['a'])&(pos<=a)):visited.add(j)
            if abs(dx)<45:
                if linger is None:linger=(g['t'],g['a'])
                if abs(a-linger[1])>90:linger=(g['t'],g['a'])
                j=int(np.argmin(abs(pos-a)))
                if abs(pos[j]-a)<55:near[j]=near.get(j,0)+dt
            elif linger:
                if min(abs(pos-linger[1]))>55:holds.append((g['t']-linger[0])/1000)
                linger=None
        for j in visited:dwell[str(stops[j]['code'])].append(near.get(j,0))
    return dict(trips=len(trips),odoN=len(odo),odoAbs=quant(odo),terminalN=len(terminal),terminalPermille=quant([1000*x for x in terminal]),
        velocityN=len(velocity),velocityAbs=quant(velocity),zeroWhileMoving=bad,zero=zero,zeroAfterDeparture=wrong,
        exposure=round(seconds),holds=quant(holds,41),holdN=len(holds),waits=[quant(x,21) for x in waits],
        dwell={k:[len(v),sum(x>0 for x in v),quant([x for x in v if x])] for k,v in dwell.items()})
if __name__=='__main__':
    ref,geometry,out,*files=sys.argv[1:]
    geo=json.load(open(geometry));trips=rows(ref,files);prepare(geo,trips)
    json.dump(fit(geo,trips),open(out,'w'),separators=(',',':'))
