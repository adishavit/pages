"""Regular clock samples. Arguments: ref, geometry, BAYES_CASES profile archive, raw day."""
from fit import rows,prepare
import sys,json,bisect
ref,geometry,archive,day=sys.argv[1:]
geo=json.load(open(geometry));trips=rows(ref,[day]);prepare(geo,trips)
profiles={d['at']:d['legs'] for d in map(json.loads,open(archive))}
epochs=sorted(profiles)
for trip,fx in trips.items():
    truth={}
    for a,b in zip(fx,fx[1:]):
        dt=b['t']-a['t'];dx=b['a']-a['a']
        if dt>150000 or abs(dx)>40*dt/1000 or max(a['off'],b['off'])>100:continue
        for i,s in enumerate(geo['stops']):
            if a['a']<s['along']<=b['a']:truth.setdefault(i,a['t']+dt*(s['along']-a['a'])/dx)
    for a,b in zip(fx,fx[1:]):
        dt=b['t']-a['t'];dx=b['a']-a['a']
        if dt>150000 or abs(dx)>40*dt/1000 or max(a['off'],b['off'])>100:continue
        for at in range((a['t']//60000+1)*60000,b['t']+1,60000):
            j=bisect.bisect_right(epochs,at)-1
            if j<0 or at-epochs[j]>180000:continue
            fixes=[f for f in fx if f['available']<=at and at-f['t']<=1800000]
            if not fixes or at-fixes[-1]['t']>300000 or fixes[-1]['off']>150:continue
            actual=a['a']+dx*(at-a['t'])/dt
            targets=[dict(i=i,truth=(t-at)/1000) for i,t in truth.items() if 0<t-at<=5400000 and geo['stops'][i]['along']>fixes[-1]['a']]
            print(json.dumps(dict(ref=ref,trip=trip,start=int(trip.split('|')[1]),at=at,actual=actual,targets=targets,
                stops=geo['stops'],legs=profiles[epochs[j]],profileAt=epochs[j],fixes=fixes),separators=(',',':')))
